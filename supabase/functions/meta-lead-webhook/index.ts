// Supabase Edge Function: meta-lead-webhook
// Handles Meta Lead Ads GET verification challenge and POST lead ingestion
// from Meta Lead Ads, IndiaMART, PharmaHopers, TradeIndia, or Website portals.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hub-signature-256',
};

const EXECUTIVES = ['Sneha M.', 'Arjun V.', 'Rajesh K.'];

function normalizeIndianPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function extractMetaFieldValue(fieldData: Array<{ name?: string; values?: string[] }> | undefined, keys: string[]): string {
  if (!Array.isArray(fieldData)) return '';
  for (const key of keys) {
    const found = fieldData.find((f) => (f.name || '').toLowerCase() === key.toLowerCase());
    if (found && Array.isArray(found.values) && found.values[0]) {
      return String(found.values[0]).trim();
    }
  }
  return '';
}

function normalizeSource(raw?: string | null): string {
  const s = String(raw || '').toLowerCase();
  if (s.includes('meta') || s.includes('facebook') || s.includes('instagram')) return 'Meta Ads';
  if (s.includes('indiamart')) return 'IndiaMART';
  if (s.includes('pharmahoper')) return 'PharmaHopers';
  if (s.includes('tradeindia')) return 'TradeIndia';
  if (s.includes('referral')) return 'Referral';
  if (s.includes('walk')) return 'Walk-In / Direct';
  if (s.includes('csv')) return 'Bulk CSV';
  return 'Website';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // 1. Meta Lead Ads Webhook Verification Challenge (GET)
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expectedToken = Deno.env.get('META_WEBHOOK_VERIFY_TOKEN') || 'madrosc_meta_verify_2026';

    if (mode === 'subscribe' && token === expectedToken && challenge) {
      return new Response(challenge, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'text/plain' },
      });
    }
    return new Response(JSON.stringify({ error: 'Verification failed' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Missing Supabase server credentials' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();

    // Parse Meta Lead Ads envelope OR direct JSON webhook payload
    let normalizedPayload: Record<string, any> = body;
    if (Array.isArray(body?.entry) && body.entry[0]?.changes?.[0]?.value) {
      const val = body.entry[0].changes[0].value;
      const fields = val.field_data;
      normalizedPayload = {
        firm_name:
          extractMetaFieldValue(fields, ['company_name', 'firm_name', 'business_name']) ||
          extractMetaFieldValue(fields, ['full_name', 'name']) ||
          'Meta PCD Prospect',
        contact_person: extractMetaFieldValue(fields, ['full_name', 'contact_person', 'name']) || 'Proprietor',
        phone: extractMetaFieldValue(fields, ['phone_number', 'phone', 'mobile']),
        email: extractMetaFieldValue(fields, ['email']),
        state: extractMetaFieldValue(fields, ['state', 'region']) || 'Haryana',
        district: extractMetaFieldValue(fields, ['city', 'district']) || 'Ambala',
        city_town: extractMetaFieldValue(fields, ['city', 'town']),
        source: 'Meta Ads',
        campaign_name: val.ad_name || val.form_id || 'Meta PCD Franchise Lead Form',
      };
    }

    const phone = normalizeIndianPhone(normalizedPayload.phone || normalizedPayload.phone_normalized || normalizedPayload.mobile);
    if (phone.length < 10) {
      return new Response(JSON.stringify({ error: 'Valid 10-digit Indian mobile number is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const gstin = normalizedPayload.gstin ? String(normalizedPayload.gstin).trim().toUpperCase() : null;
    const isDemo = Boolean(normalizedPayload.is_demo);

    // 2. Cross-Table Deduplication Check against `customers` and `leads`
    const { data: dupCheck, error: dupErr } = await supabase.rpc('check_lead_duplicate', {
      p_phone: phone,
      p_gstin: gstin,
      p_is_demo: isDemo,
    });

    if (dupErr) throw dupErr;
    if (dupCheck && dupCheck.match_type && dupCheck.match_type !== 'NONE') {
      return new Response(
        JSON.stringify({
          status: 'duplicate',
          duplicate: dupCheck,
          message: `Duplicate ${dupCheck.match_type} detected (${dupCheck.name || dupCheck.firm_name})`,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // 3. Round-Robin Executive Assignment
    const { data: lastLead } = await supabase
      .from('leads')
      .select('assigned_to')
      .eq('is_demo', isDemo)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const lastIdx = lastLead?.assigned_to ? EXECUTIVES.indexOf(lastLead.assigned_to) : -1;
    const nextExecutive = EXECUTIVES[(lastIdx + 1) % EXECUTIVES.length];

    // 4. Canonicalize State/District against master_districts
    const rawState = String(normalizedPayload.state || 'Haryana').trim();
    const rawDistrict = String(normalizedPayload.district || normalizedPayload.city_town || 'Ambala').trim();

    const { data: matchedDist } = await supabase
      .from('master_districts')
      .select('state, district')
      .ilike('state', rawState)
      .ilike('district', `%${rawDistrict}%`)
      .limit(1)
      .maybeSingle();

    const canonicalState = matchedDist?.state || rawState;
    const canonicalDistrict = matchedDist?.district || rawDistrict;
    const nextFollowup = new Date(Date.now() + 15 * 60_000).toISOString();

    const insertRow = {
      firm_name: String(normalizedPayload.firm_name || normalizedPayload.company_name || 'PCD Franchise Inquiry').trim(),
      contact_person: String(normalizedPayload.contact_person || normalizedPayload.full_name || 'Proprietor').trim(),
      phone_normalized: phone,
      whatsapp_number: normalizeIndianPhone(normalizedPayload.whatsapp_number || phone),
      email: normalizedPayload.email ? String(normalizedPayload.email).trim() : null,
      state: canonicalState,
      district: canonicalDistrict,
      city_town: normalizedPayload.city_town ? String(normalizedPayload.city_town).trim() : canonicalDistrict,
      source: normalizeSource(normalizedPayload.source),
      campaign_name: normalizedPayload.campaign_name ? String(normalizedPayload.campaign_name).trim() : null,
      business_profile: normalizedPayload.business_profile || 'Existing Pharma Distributor',
      license_readiness: normalizedPayload.license_readiness || 'Applied / Under Process',
      gstin,
      expected_first_order_value: Number(normalizedPayload.expected_first_order_value) || 75000,
      interested_segments: Array.isArray(normalizedPayload.interested_segments)
        ? normalizedPayload.interested_segments
        : ['General', 'Gastro'],
      stage: 'New',
      assigned_to: nextExecutive,
      assigned_at: new Date().toISOString(),
      next_followup_at: nextFollowup,
      is_demo: isDemo,
    };

    const { data: createdLead, error: insErr } = await supabase
      .from('leads')
      .insert([insertRow])
      .select()
      .single();

    if (insErr) throw insErr;

    await supabase.from('lead_activities').insert([
      {
        lead_id: createdLead.id,
        activity_type: 'Note',
        outcome: 'Webhook Captured',
        notes: `Auto-ingested from ${insertRow.source}${insertRow.campaign_name ? ` (${insertRow.campaign_name})` : ''}. Round-robin assigned to ${nextExecutive} with 15-min Speed-to-Lead SLA.`,
        performed_by: 'Lead Ingestion Bot',
        is_demo: isDemo,
      },
    ]);

    return new Response(
      JSON.stringify({
        status: 'created',
        lead: createdLead,
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal webhook error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
