import { supabase, isSupabaseConfigured } from '../lib/supabase'

export interface PendingRateApproval {
  id: string
  requestCode: string
  leadId: string
  requestType: string
  productSummary: string
  standardOffer: string
  requestedOffer: string
  expectedOrderValue: number
  requestedBy: string
  status: string
  createdAt: string
}

export interface PendingProformaApproval {
  id: string
  proformaNumber: string
  billToFirm: string
  billToState: string
  grandTotal: number
  createdBy: string
  status: string
  createdAt: string
}

export interface TeamPulseToday {
  activeRepsCount: number
  totalDials: number
  connectedCalls: number
  whatsappSent: number
  connectRatePct: number | null
  byExec: Record<string, { dials: number; connected: number; whatsapp: number }>
  available: boolean
}

export interface InventoryRiskSummary {
  nearExpiryCount: number
  zeroStockCount: number
  totalAtRiskQty: number
  available: boolean
}

export interface IncentiveSlabRow {
  id: string
  slabName: string
  minAnnualTurnover: number
  maxAnnualTurnover: number | null
  incentivePercent: number
  bonusReward: string
}

export interface AllocatedLeadSummary {
  id: string
  firmName: string
  contactPerson: string
  phone: string
  state: string
  district: string
  stage: string
  expectedFirstOrderValue: number
  assignedTo: string
  nextFollowupAt: string | null
  slaBreached: boolean
}

export interface FounderControlSnapshot {
  rateApprovals: PendingRateApproval[]
  proformaApprovals: PendingProformaApproval[]
  pendingSignupsCount: number
  inventoryRisk: InventoryRiskSummary
  teamPulseToday: TeamPulseToday
  incentiveSlabs: IncentiveSlabRow[]
  openLeads: AllocatedLeadSummary[]
  myRateDecisions: PendingRateApproval[]
}

function getTodayIstStartIso(): string {
  const istDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  return new Date(`${istDate}T00:00:00+05:30`).toISOString()
}

export async function fetchFounderControlData(params: {
  isDemoMode: boolean
  isAdminOrManager: boolean
  isSuperAdmin: boolean
  currentExecName: string
}): Promise<FounderControlSnapshot> {
  const empty: FounderControlSnapshot = {
    rateApprovals: [],
    proformaApprovals: [],
    pendingSignupsCount: 0,
    inventoryRisk: { nearExpiryCount: 0, zeroStockCount: 0, totalAtRiskQty: 0, available: false },
    teamPulseToday: {
      activeRepsCount: 0,
      totalDials: 0,
      connectedCalls: 0,
      whatsappSent: 0,
      connectRatePct: null,
      byExec: {},
      available: false,
    },
    incentiveSlabs: [],
    openLeads: [],
    myRateDecisions: [],
  }

  if (!isSupabaseConfigured) return empty

  const todayIstIso = getTodayIstStartIso()
  const plus90dIso = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10)

  const [rateRes, piRes, signupRes, batchRes, todayActRes, slabRes, leadsRes, myRateRes] =
    await Promise.allSettled([
      params.isAdminOrManager
        ? supabase
            .from('acquisition_rate_approvals')
            .select('id, request_code, lead_id, request_type, product_summary, standard_offer, requested_offer, expected_order_value, requested_by, status, created_at')
            .eq('is_demo', params.isDemoMode)
            .eq('status', 'Pending')
            .order('created_at', { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [], error: null }),
      params.isAdminOrManager
        ? supabase
            .from('lead_proformas')
            .select('id, proforma_number, bill_to_firm, bill_to_state, grand_total, created_by, status, created_at')
            .eq('is_demo', params.isDemoMode)
            .eq('status', 'Pending Approval')
            .order('created_at', { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [], error: null }),
      params.isSuperAdmin
        ? supabase
            .from('user_roles')
            .select('user_id', { count: 'exact', head: true })
            .eq('status', 'pending')
        : Promise.resolve({ count: 0, error: null }),
      // Strictly Super Admin read-only expiry/stockout risk (NO ptr/pts selected!)
      params.isSuperAdmin && !params.isDemoMode
        ? supabase
            .from('product_batches')
            .select('expiry_date, qty_available')
            .limit(1000)
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from('crm_activity_events')
        .select('user_email, user_name, action_type, outcome, created_at')
        .gte('created_at', todayIstIso)
        .limit(2000),
      supabase
        .from('yearly_incentive_slabs')
        .select('id, slab_name, min_annual_turnover, max_annual_turnover, incentive_percent, bonus_reward')
        .eq('is_active', true)
        .eq('is_demo', params.isDemoMode)
        .order('sort_order', { ascending: true })
        .limit(12),
      supabase
        .from('leads')
        .select('id, firm_name, contact_person, phone_normalized, state, district, stage, expected_first_order_value, assigned_to, next_followup_at, sla_breached')
        .eq('is_demo', params.isDemoMode)
        .not('stage', 'in', '("Converted","Lost")')
        .order('next_followup_at', { ascending: true, nullsFirst: false })
        .limit(250),
      params.currentExecName
        ? supabase
            .from('acquisition_rate_approvals')
            .select('id, request_code, lead_id, request_type, product_summary, standard_offer, requested_offer, expected_order_value, requested_by, status, created_at')
            .eq('is_demo', params.isDemoMode)
            .order('created_at', { ascending: false })
            .limit(15)
        : Promise.resolve({ data: [], error: null }),
    ])

  const rateApprovals: PendingRateApproval[] =
    rateRes.status === 'fulfilled' && !rateRes.value.error && Array.isArray(rateRes.value.data)
      ? (rateRes.value.data as any[]).map((r) => ({
          id: r.id,
          requestCode: r.request_code || '',
          leadId: r.lead_id,
          requestType: r.request_type || 'Special Rate',
          productSummary: r.product_summary || '',
          standardOffer: r.standard_offer || '',
          requestedOffer: r.requested_offer || '',
          expectedOrderValue: Number(r.expected_order_value) || 0,
          requestedBy: r.requested_by || 'Rep',
          status: r.status || 'Pending',
          createdAt: r.created_at,
        }))
      : []

  const proformaApprovals: PendingProformaApproval[] =
    piRes.status === 'fulfilled' && !piRes.value.error && Array.isArray(piRes.value.data)
      ? (piRes.value.data as any[]).map((r) => ({
          id: r.id,
          proformaNumber: r.proforma_number || '',
          billToFirm: r.bill_to_firm || '',
          billToState: r.bill_to_state || '',
          grandTotal: Number(r.grand_total) || 0,
          createdBy: r.created_by || 'Rep',
          status: r.status || 'Pending Approval',
          createdAt: r.created_at,
        }))
      : []

  const pendingSignupsCount =
    signupRes.status === 'fulfilled' && !signupRes.value.error
      ? Number((signupRes.value as { count?: number | null }).count) || 0
      : 0

  let inventoryRisk: InventoryRiskSummary = empty.inventoryRisk
  if (
    params.isSuperAdmin &&
    batchRes.status === 'fulfilled' &&
    !batchRes.value.error &&
    Array.isArray(batchRes.value.data)
  ) {
    let nearExpiryCount = 0
    let zeroStockCount = 0
    let totalAtRiskQty = 0
    for (const row of batchRes.value.data as Array<{ expiry_date: string; qty_available: number }>) {
      const qty = Number(row.qty_available) || 0
      if (qty <= 0) {
        zeroStockCount += 1
      } else if (row.expiry_date && row.expiry_date <= plus90dIso) {
        nearExpiryCount += 1
        totalAtRiskQty += qty
      }
    }
    inventoryRisk = {
      nearExpiryCount,
      zeroStockCount,
      totalAtRiskQty: Math.round(totalAtRiskQty),
      available: true,
    }
  }

  let teamPulseToday: TeamPulseToday = empty.teamPulseToday
  if (
    todayActRes.status === 'fulfilled' &&
    !todayActRes.value.error &&
    Array.isArray(todayActRes.value.data)
  ) {
    const activeReps = new Set<string>()
    const byExec: Record<string, { dials: number; connected: number; whatsapp: number }> = {}
    let totalDials = 0
    let connectedCalls = 0
    let whatsappSent = 0

    for (const row of todayActRes.value.data as Array<{
      user_email: string | null
      user_name: string | null
      action_type: string
      outcome: string | null
    }>) {
      const emailPrefix = row.user_email ? row.user_email.split('@')[0].trim() : ''
      const execKey = (emailPrefix || row.user_name || '').trim().toLowerCase()
      if (!execKey) continue
      activeReps.add(execKey)
      if (!byExec[execKey]) byExec[execKey] = { dials: 0, connected: 0, whatsapp: 0 }

      const act = (row.action_type || '').toLowerCase()
      const outcome = (row.outcome || '').toLowerCase()
      if (act.includes('call')) {
        totalDials += 1
        byExec[execKey].dials += 1
        if (outcome && !/(no answer|busy|not reachable|switched off|missed|invalid|wrong)/i.test(outcome)) {
          connectedCalls += 1
          byExec[execKey].connected += 1
        }
      }
      if (act.includes('whatsapp')) {
        whatsappSent += 1
        byExec[execKey].whatsapp += 1
      }
    }

    teamPulseToday = {
      activeRepsCount: activeReps.size,
      totalDials,
      connectedCalls,
      whatsappSent,
      connectRatePct: totalDials > 0 ? Math.round((connectedCalls / totalDials) * 100) : null,
      byExec,
      available: true,
    }
  }

  const incentiveSlabs: IncentiveSlabRow[] =
    slabRes.status === 'fulfilled' && !slabRes.value.error && Array.isArray(slabRes.value.data)
      ? (slabRes.value.data as any[]).map((r) => ({
          id: r.id,
          slabName: r.slab_name || 'Slab',
          minAnnualTurnover: Number(r.min_annual_turnover) || 0,
          maxAnnualTurnover: r.max_annual_turnover !== null && r.max_annual_turnover !== undefined ? Number(r.max_annual_turnover) : null,
          incentivePercent: Number(r.incentive_percent) || 0,
          bonusReward: r.bonus_reward || '',
        }))
      : []

  const openLeads: AllocatedLeadSummary[] =
    leadsRes.status === 'fulfilled' && !leadsRes.value.error && Array.isArray(leadsRes.value.data)
      ? (leadsRes.value.data as any[]).map((r) => ({
          id: r.id,
          firmName: r.firm_name || 'Lead',
          contactPerson: r.contact_person || '',
          phone: r.phone_normalized || '',
          state: r.state || '',
          district: r.district || '',
          stage: r.stage || 'New',
          expectedFirstOrderValue: Number(r.expected_first_order_value) || 0,
          assignedTo: r.assigned_to || '',
          nextFollowupAt: r.next_followup_at || null,
          slaBreached: Boolean(r.sla_breached),
        }))
      : []

  const myRateDecisions: PendingRateApproval[] =
    myRateRes.status === 'fulfilled' && !myRateRes.value.error && Array.isArray(myRateRes.value.data)
      ? (myRateRes.value.data as any[]).map((r) => ({
          id: r.id,
          requestCode: r.request_code || '',
          leadId: r.lead_id,
          requestType: r.request_type || 'Special Rate',
          productSummary: r.product_summary || '',
          standardOffer: r.standard_offer || '',
          requestedOffer: r.requested_offer || '',
          expectedOrderValue: Number(r.expected_order_value) || 0,
          requestedBy: r.requested_by || 'Rep',
          status: r.status || 'Pending',
          createdAt: r.created_at,
        }))
      : []

  return {
    rateApprovals,
    proformaApprovals,
    pendingSignupsCount,
    inventoryRisk,
    teamPulseToday,
    incentiveSlabs,
    openLeads,
    myRateDecisions,
  }
}

export async function decideRateApproval(
  id: string,
  decision: 'Approved' | 'Rejected',
  decidedBy: string,
): Promise<boolean> {
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase
      .from('acquisition_rate_approvals')
      .update({
        status: decision,
        decided_by: decidedBy,
        decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
    return !error
  } catch {
    return false
  }
}

export async function decideProformaApproval(
  id: string,
  decision: 'Approved' | 'Draft',
): Promise<boolean> {
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase
      .from('lead_proformas')
      .update({
        status: decision,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
    return !error
  } catch {
    return false
  }
}
