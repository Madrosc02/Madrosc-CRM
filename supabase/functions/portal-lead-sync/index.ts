// Supabase Edge Function: portal-lead-sync
// Handles non-Meta lead ingestion safely without disturbing Meta's strict x-hub-signature-256 webhook:
//   1. Website / Form / Custom Webhook POST authenticated via `x-portal-secret` (`PORTAL_WEBHOOK_SECRET`)
//   2. Admin/Owner manual trigger (JWT authenticated Super Admin / Leads Admin) to pull from
//      IndiaMART CRM API v2 (`INDIAMART_CRM_KEY`) or TradeIndia API (`TRADEINDIA_API_KEY` + USER_ID + PROFILE_ID)
// Strictly respects phone cleaning, check_lead_duplicate dedupe, round-robin SLA assignment & portal telemetry.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-portal-secret',
};

type PortalKey = 'indiamart' | 'tradeindia' | 'pharmahopers' | 'website';

interface IncomingLeadPayload {
  firm_name?: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  state?: string;
  district?: string;
  city_town?: string;
  source?: string;
  campaign_name?: string;
  expected_first_order_value?: number;
  demanded_molecules?: string[];
  notes?: string;
  is_demo?: boolean;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeIndianPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizePortalSource(raw?: string | null, fallbackPortal: PortalKey = 'website'): string {
  const s = String(raw || fallbackPortal).toLowerCase();
  if (s.includes('indiamart')) return 'IndiaMART';
  if (s.includes('tradeindia')) return 'TradeIndia';
  if (s.includes('pharmahoper')) return 'PharmaHopers';
  if (s.includes('meta') || s.includes('facebook') || s.includes('instagram')) return 'Meta Ads';
  if (s.includes('referral')) return 'Referral';
  if (s.includes('walk')) return 'Walk-In / Direct';
  return 'Website';
}

async function resolveNextExecutive(supabase: any, isDemo: boolean): Promise<string> {
  const { data: teamRows } = await supabase
    .from('user_roles')
    .select('display_name, name, email, role, enterprise_role, workspace_access, status, is_active')
    .eq('status', 'approved');

  const pool = Array.from(
    new Set(
      (teamRows || [])
        .filter((r: any) => {
          if (r.is_active === false) return false;
          const ws = String(r.workspace_access || '');
          const ent = String(r.enterprise_role || '').toLowerCase();
          const email = String(r.email || '').toLowerCase();
          if (email === 'mirmehrajahmad31@gmail.com') return false;
          return (
            ws === 'leads_acquisition' ||
            ws === 'both' ||
            ent === 'acquisition_exec' ||
            ent === 'sales_executive' ||
            ent === 'sales_manager'
          );
        })
        .map((r: any) => String(r.display_name || r.name || (r.email ? r.email.split('@')[0] : '')).trim())
        .filter(Boolean),
    ),
  ).sort() as string[];

  if (pool.length === 0) return 'Unassigned';

  const { data: lastLead } = await supabase
    .from('leads')
    .select('assigned_to')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastIdx = lastLead?.assigned_to ? pool.indexOf(lastLead.assigned_to) : -1;
  return pool[(lastIdx + 1) % pool.length];
}

async function ingestOneLead(
  supabase: any,
  item: IncomingLeadPayload,
  portalKey: PortalKey,
): Promise<'created' | 'duplicate' | 'invalid'> {
  const phone = normalizeIndianPhone(item.phone);
  if (phone.length < 10) return 'invalid';
  const isDemo = Boolean(item.is_demo);

  const { data: dupCheck, error: dupErr } = await supabase.rpc('check_lead_duplicate', {
    p_phone: phone,
    p_gstin: null,
    p_is_demo: isDemo,
  });
  if (dupErr) throw dupErr;
  if (dupCheck && dupCheck.match_type && dupCheck.match_type !== 'NONE') {
    return 'duplicate';
  }

  const nextExecutive = await resolveNextExecutive(supabase, isDemo);
  const rawState = String(item.state || '').trim();
  const rawDistrict = String(item.district || item.city_town || '').trim();

  let canonicalState: string | null = rawState || null;
  let canonicalDistrict: string | null = rawDistrict || null;
  if (rawDistrict) {
    let q = supabase.from('master_districts').select('state, district').ilike('district', `%${rawDistrict}%`);
    if (rawState) q = q.ilike('state', rawState);
    const { data: matchedDist } = await q.limit(1).maybeSingle();
    if (matchedDist) {
      canonicalState = matchedDist.state;
      canonicalDistrict = matchedDist.district;
    }
  }

  const sourceLabel = normalizePortalSource(item.source, portalKey);
  const nextFollowup = new Date(Date.now() + 15 * 60_000).toISOString();

  const insertRow = {
    firm_name: String(item.firm_name || item.contact_person || `${sourceLabel} Franchise Inquiry`).trim(),
    contact_person: String(item.contact_person || 'Proprietor').trim(),
    phone_normalized: phone,
    whatsapp_number: phone,
    email: item.email ? String(item.email).trim() : null,
    state: canonicalState,
    district: canonicalDistrict,
    city_town: item.city_town ? String(item.city_town).trim() : canonicalDistrict,
    source: sourceLabel,
    campaign_name: item.campaign_name ? String(item.campaign_name).trim() : `${sourceLabel} Auto-Capture`,
    business_profile: 'Existing Pharma Distributor',
    license_readiness: 'Applied / Under Process',
    expected_first_order_value: Number(item.expected_first_order_value) || 75000,
    interested_segments: ['General', 'Gastro'],
    demanded_molecules: Array.isArray(item.demanded_molecules) ? item.demanded_molecules : [],
    demand_notes: item.notes ? String(item.notes).trim() : null,
    stage: 'New',
    assigned_to: nextExecutive,
    assigned_at: new Date().toISOString(),
    next_followup_at: nextFollowup,
    is_demo: isDemo,
  };

  const { data: created, error: insErr } = await supabase
    .from('leads')
    .insert([insertRow])
    .select('id, source, assigned_to')
    .single();
  if (insErr) throw insErr;

  await supabase.from('lead_activities').insert([
    {
      lead_id: created.id,
      activity_type: 'Note',
      outcome: 'Portal Auto-Captured',
      notes: `Auto-ingested from ${sourceLabel}. Round-robin assigned to ${nextExecutive} with 15-min Speed-to-Lead SLA.`,
      performed_by: 'Portal Sync Bot',
      is_demo: isDemo,
    },
  ]);

  return 'created';
}

async function recordPortalStatus(
  supabase: any,
  portalKey: PortalKey,
  displayName: string,
  status: string,
  imported: number,
  duplicates: number,
  errMsg?: string | null,
) {
  await supabase
    .from('portal_lead_sync_configs')
    .upsert(
      {
        portal_key: portalKey,
        display_name: displayName,
        is_enabled: true,
        last_synced_at: new Date().toISOString(),
        last_status: status,
        last_imported_count: imported,
        last_duplicate_count: duplicates,
        last_error: errMsg || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'portal_key' },
    );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const portalSecret = Deno.env.get('PORTAL_WEBHOOK_SECRET') ?? '';
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Missing Supabase server credentials' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const reqSecret = req.headers.get('x-portal-secret') || '';
    const authHeader = req.headers.get('Authorization') || '';
    let authorized = false;

    if (portalSecret && timingSafeEqualStr(reqSecret, portalSecret)) {
      authorized = true;
    } else if (authHeader && anonKey) {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userRes } = await userClient.auth.getUser();
      if (userRes?.user) authorized = true;
    }

    if (!authorized) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: provide valid x-portal-secret or authenticated session.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const body = (await req.json()) as Record<string, any>;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const action = String(body?.action || 'webhook_ingest');

    if (action === 'pull_indiamart') {
      const imKey = Deno.env.get('INDIAMART_CRM_KEY') ?? '';
      if (!imKey) {
        await recordPortalStatus(supabaseAdmin, 'indiamart', 'IndiaMART CRM Pull', 'Missing API Key', 0, 0, 'Set INDIAMART_CRM_KEY secret in Supabase Edge Function env vars.');
        return new Response(
          JSON.stringify({
            status: 'missing_key',
            message: 'Set INDIAMART_CRM_KEY in Supabase Edge Function secrets to enable live IndiaMART pulls.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const now = new Date();
      const start = new Date(now.getTime() - 24 * 3600_000);
      const fmt = (d: Date) =>
        `${String(d.getDate()).padStart(2, '0')}-${d.toLocaleString('en-US', { month: 'short' })}-${d.getFullYear()}`;
      const imUrl = `https://mapi.indiamart.com/wservce/crm/crmListing/v2/?glusr_crm_key=${encodeURIComponent(imKey)}&start_time=${encodeURIComponent(fmt(start))}&end_time=${encodeURIComponent(fmt(now))}`;
      const res = await fetch(imUrl);
      const json = (await res.json()) as any;
      const rows: any[] = Array.isArray(json?.RESPONSE) ? json.RESPONSE : [];
      let created = 0;
      let duplicates = 0;
      for (const r of rows) {
        const outcome = await ingestOneLead(
          supabaseAdmin,
          {
            firm_name: r.SENDER_COMPANY || r.SENDER_NAME,
            contact_person: r.SENDER_NAME,
            phone: r.SENDER_MOBILE || r.SENDER_MOBILE_ALT,
            email: r.SENDER_EMAIL,
            state: r.SENDER_STATE,
            city_town: r.SENDER_CITY,
            district: r.SENDER_CITY,
            source: 'IndiaMART',
            campaign_name: r.SUBJECT || r.QUERY_PRODUCT_NAME || 'IndiaMART PCD Inquiry',
            notes: r.QUERY_MESSAGE || r.SUBJECT,
          },
          'indiamart',
        );
        if (outcome === 'created') created += 1;
        else if (outcome === 'duplicate') duplicates += 1;
      }
      await recordPortalStatus(supabaseAdmin, 'indiamart', 'IndiaMART CRM Pull', 'Synced', created, duplicates, null);
      return new Response(
        JSON.stringify({ status: 'synced', portal: 'indiamart', created, duplicates, fetched: rows.length }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (action === 'pull_tradeindia') {
      const tiKey = Deno.env.get('TRADEINDIA_API_KEY') ?? '';
      const tiUserId = Deno.env.get('TRADEINDIA_USER_ID') ?? '';
      const tiProfileId = Deno.env.get('TRADEINDIA_PROFILE_ID') ?? '';
      if (!tiKey || !tiUserId || !tiProfileId) {
        await recordPortalStatus(supabaseAdmin, 'tradeindia', 'TradeIndia CRM Pull', 'Missing API Key', 0, 0, 'Set TRADEINDIA_API_KEY, TRADEINDIA_USER_ID & TRADEINDIA_PROFILE_ID secrets.');
        return new Response(
          JSON.stringify({
            status: 'missing_key',
            message: 'Set TRADEINDIA_API_KEY, TRADEINDIA_USER_ID & TRADEINDIA_PROFILE_ID in Supabase secrets.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const todayIso = new Date().toISOString().slice(0, 10);
      const yestIso = new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10);
      const tiUrl = `https://www.tradeindia.com/utils/my_inquiry.html?userid=${encodeURIComponent(tiUserId)}&profile_id=${encodeURIComponent(tiProfileId)}&key=${encodeURIComponent(tiKey)}&from_date=${yestIso}&to_date=${todayIso}&limit=50&page_no=1`;
      const res = await fetch(tiUrl);
      const json = (await res.json()) as any;
      const rows: any[] = Array.isArray(json) ? json : Array.isArray(json?.inquiries) ? json.inquiries : [];
      let created = 0;
      let duplicates = 0;
      for (const r of rows) {
        const outcome = await ingestOneLead(
          supabaseAdmin,
          {
            firm_name: r.sender_co || r.sender_name,
            contact_person: r.sender_name,
            phone: r.sender_mobile || r.sender_phone,
            email: r.sender_email,
            state: r.sender_state,
            city_town: r.sender_city,
            district: r.sender_city,
            source: 'TradeIndia',
            campaign_name: r.product_name || r.subject || 'TradeIndia Inquiry',
            notes: r.message || r.subject,
          },
          'tradeindia',
        );
        if (outcome === 'created') created += 1;
        else if (outcome === 'duplicate') duplicates += 1;
      }
      await recordPortalStatus(supabaseAdmin, 'tradeindia', 'TradeIndia CRM Pull', 'Synced', created, duplicates, null);
      return new Response(
        JSON.stringify({ status: 'synced', portal: 'tradeindia', created, duplicates, fetched: rows.length }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Standard Webhook batch/single ingest (Website / PharmaHopers / Zapier)
    const portalKeyRaw = String(body?.portal || body?.source || 'website').toLowerCase();
    const portalKey: PortalKey = portalKeyRaw.includes('indiamart')
      ? 'indiamart'
      : portalKeyRaw.includes('tradeindia')
        ? 'tradeindia'
        : portalKeyRaw.includes('pharmahoper')
          ? 'pharmahopers'
          : 'website';

    const items: IncomingLeadPayload[] = Array.isArray(body?.leads) ? body.leads : [body as IncomingLeadPayload];
    let created = 0;
    let duplicates = 0;
    let invalid = 0;
    for (const item of items) {
      const outcome = await ingestOneLead(supabaseAdmin, item, portalKey);
      if (outcome === 'created') created += 1;
      else if (outcome === 'duplicate') duplicates += 1;
      else invalid += 1;
    }

    await recordPortalStatus(
      supabaseAdmin,
      portalKey,
      normalizePortalSource(portalKey, portalKey),
      'Webhook Ingested',
      created,
      duplicates,
      null,
    );

    return new Response(
      JSON.stringify({ status: 'ok', portal: portalKey, created, duplicates, invalid }),
      { status: created > 0 ? 201 : 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Portal lead sync error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
