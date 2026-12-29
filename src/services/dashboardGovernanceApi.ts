import { supabase, isSupabaseConfigured } from '../lib/supabase'
import {
  type ExecutiveRole,
  getExecutiveQuotas,
  getExecutiveRoles,
  setExecutiveQuota as setLocalExecQuota,
  setExecutiveRole as setLocalExecRole,
} from '../lib/workspace'
import type {
  DashboardOpsPulse,
  ExecutiveTelemetryRollup,
  GrowthBridgeSummary,
  MargSyncRunSummary,
  ProformaPipelineSummary,
  TierThresholds,
} from '../components/crm-dashboard/types'

const TIER_CONFIG_STORAGE_KEY = 'madrosc_dashboard_tier_config_v1'
const RESOLVED_ALERTS_STORAGE_KEY = 'madrosc_resolved_attention_alerts'
const STATE_QUOTAS_STORAGE_KEY = 'madrosc_dashboard_state_quotas_v1'

export function loadLocalStateQuotas(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(STATE_QUOTAS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const clean: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v)
      if (Number.isFinite(n) && n > 0) clean[k] = n
    }
    return clean
  } catch {
    return {}
  }
}

function saveLocalStateQuotas(map: Record<string, number>): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STATE_QUOTAS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_TIER_THRESHOLDS: TierThresholds = {
  platinum90d: 300_000,
  gold90d: 150_000,
  silver90d: 50_000,
}

export function loadLocalTierThresholds(): TierThresholds {
  if (typeof window === 'undefined') return DEFAULT_TIER_THRESHOLDS
  try {
    const raw = localStorage.getItem(TIER_CONFIG_STORAGE_KEY)
    if (!raw) return DEFAULT_TIER_THRESHOLDS
    const parsed = JSON.parse(raw) as Partial<TierThresholds>
    const platinum90d = Number(parsed.platinum90d)
    const gold90d = Number(parsed.gold90d)
    const silver90d = Number(parsed.silver90d)
    if (
      Number.isFinite(platinum90d) &&
      Number.isFinite(gold90d) &&
      Number.isFinite(silver90d) &&
      platinum90d > gold90d &&
      gold90d > silver90d &&
      silver90d > 0
    ) {
      return { platinum90d, gold90d, silver90d }
    }
  } catch {
    // Ignore malformed localStorage
  }
  return DEFAULT_TIER_THRESHOLDS
}

function saveLocalTierThresholds(config: TierThresholds): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(TIER_CONFIG_STORAGE_KEY, JSON.stringify(config))
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalResolvedAlerts(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(RESOLVED_ALERTS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') clean[k] = v
    }
    return clean
  } catch {
    return {}
  }
}

function saveLocalResolvedAlerts(map: Record<string, string>): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(RESOLVED_ALERTS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota errors
  }
}

export interface DashboardGovernanceSnapshot {
  execQuotas: Record<string, number>
  execRoles: Record<string, ExecutiveRole>
  stateQuotas: Record<string, number>
  resolvedAlerts: Record<string, string>
  tierThresholds: TierThresholds
  source: 'supabase' | 'local'
}

/**
 * Loads Phase 12 governance settings from Supabase with graceful fallback to localStorage
 * if migration_phase12_dashboard_governance.sql has not been applied yet.
 */
export async function loadDashboardGovernance(): Promise<DashboardGovernanceSnapshot> {
  const localSnapshot: DashboardGovernanceSnapshot = {
    execQuotas: getExecutiveQuotas(),
    execRoles: getExecutiveRoles(),
    stateQuotas: loadLocalStateQuotas(),
    resolvedAlerts: loadLocalResolvedAlerts(),
    tierThresholds: loadLocalTierThresholds(),
    source: 'local',
  }

  if (!isSupabaseConfigured) return localSnapshot

  let anySupabaseOk = false
  const execQuotas = { ...localSnapshot.execQuotas }
  const execRoles = { ...localSnapshot.execRoles }
  let stateQuotas = { ...localSnapshot.stateQuotas }
  let resolvedAlerts = { ...localSnapshot.resolvedAlerts }
  let tierThresholds = { ...localSnapshot.tierThresholds }

  const [execRes, stateRes, resolvedRes, tierRes] = await Promise.allSettled([
    supabase
      .from('dashboard_executive_settings')
      .select('owner_name, monthly_quota, role_label'),
    supabase
      .from('dashboard_state_quotas')
      .select('state_name, monthly_quota'),
    supabase
      .from('dashboard_resolved_alerts')
      .select('partner_id, alert_signature'),
    supabase
      .from('dashboard_tier_config')
      .select('platinum_90d, gold_90d, silver_90d')
      .eq('id', 'default')
      .maybeSingle(),
  ])

  if (execRes.status === 'fulfilled' && !execRes.value.error && Array.isArray(execRes.value.data)) {
    anySupabaseOk = true
    for (const row of execRes.value.data as Array<{
      owner_name: string
      monthly_quota: number | null
      role_label: string | null
    }>) {
      if (row.monthly_quota && Number(row.monthly_quota) > 0) {
        execQuotas[row.owner_name] = Number(row.monthly_quota)
      } else if (row.monthly_quota === null) {
        delete execQuotas[row.owner_name]
      }
      if (row.role_label) {
        execRoles[row.owner_name] = row.role_label as ExecutiveRole
      }
    }
  }

  if (
    resolvedRes.status === 'fulfilled' &&
    !resolvedRes.value.error &&
    Array.isArray(resolvedRes.value.data)
  ) {
    anySupabaseOk = true
    const remoteMap: Record<string, string> = {}
    for (const row of resolvedRes.value.data as Array<{
      partner_id: string
      alert_signature: string
    }>) {
      if (row.partner_id && row.alert_signature) {
        remoteMap[row.partner_id] = row.alert_signature
      }
    }
    resolvedAlerts = remoteMap
    saveLocalResolvedAlerts(remoteMap)
  }

  if (tierRes.status === 'fulfilled' && !tierRes.value.error && tierRes.value.data) {
    anySupabaseOk = true
    const row = tierRes.value.data as {
      platinum_90d: number
      gold_90d: number
      silver_90d: number
    }
    const p = Number(row.platinum_90d)
    const g = Number(row.gold_90d)
    const s = Number(row.silver_90d)
    if (Number.isFinite(p) && Number.isFinite(g) && Number.isFinite(s) && p > g && g > s && s > 0) {
      tierThresholds = { platinum90d: p, gold90d: g, silver90d: s }
      saveLocalTierThresholds(tierThresholds)
    }
  }

  if (stateRes.status === 'fulfilled' && !stateRes.value.error && Array.isArray(stateRes.value.data)) {
    anySupabaseOk = true
    const remoteStateQuotas: Record<string, number> = {}
    for (const row of stateRes.value.data as Array<{
      state_name: string
      monthly_quota: number | null
    }>) {
      if (row.state_name && row.monthly_quota && Number(row.monthly_quota) > 0) {
        remoteStateQuotas[row.state_name] = Number(row.monthly_quota)
      }
    }
    stateQuotas = remoteStateQuotas
    saveLocalStateQuotas(remoteStateQuotas)
  }

  return {
    execQuotas,
    execRoles,
    stateQuotas,
    resolvedAlerts,
    tierThresholds,
    source: anySupabaseOk ? 'supabase' : 'local',
  }
}

export async function persistStateQuota(
  stateName: string,
  quota: number | null,
  nextMap: Record<string, number>,
  userId?: string | null,
): Promise<boolean> {
  saveLocalStateQuotas(nextMap)
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase.from('dashboard_state_quotas').upsert(
      {
        state_name: stateName,
        monthly_quota: quota && quota > 0 ? quota : null,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'state_name' },
    )
    return !error
  } catch {
    return false
  }
}

export async function persistExecutiveQuota(
  ownerName: string,
  quota: number | null,
  userId?: string | null,
): Promise<boolean> {
  setLocalExecQuota(ownerName, quota)
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase.from('dashboard_executive_settings').upsert(
      {
        owner_name: ownerName,
        monthly_quota: quota && quota > 0 ? quota : null,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'owner_name' },
    )
    return !error
  } catch {
    return false
  }
}

export async function persistExecutiveRole(
  ownerName: string,
  role: ExecutiveRole,
  userId?: string | null,
): Promise<boolean> {
  setLocalExecRole(ownerName, role)
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase.from('dashboard_executive_settings').upsert(
      {
        owner_name: ownerName,
        role_label: role,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'owner_name' },
    )
    return !error
  } catch {
    return false
  }
}

export async function persistResolvedAlert(
  partnerId: string,
  alertSignature: string,
  nextMap: Record<string, string>,
  user?: { id?: string; email?: string } | null,
): Promise<boolean> {
  saveLocalResolvedAlerts(nextMap)
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase.from('dashboard_resolved_alerts').upsert(
      {
        partner_id: partnerId,
        alert_signature: alertSignature,
        resolved_by: user?.id || null,
        resolved_by_email: user?.email || null,
        resolved_at: new Date().toISOString(),
      },
      { onConflict: 'partner_id' },
    )
    return !error
  } catch {
    return false
  }
}

export async function clearAllResolvedAlerts(): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(RESOLVED_ALERTS_STORAGE_KEY)
    } catch {
      // Ignore
    }
  }
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase
      .from('dashboard_resolved_alerts')
      .delete()
      .neq('partner_id', '')
    return !error
  } catch {
    return false
  }
}

export async function persistTierThresholds(
  config: TierThresholds,
  userId?: string | null,
): Promise<boolean> {
  saveLocalTierThresholds(config)
  if (!isSupabaseConfigured) return false
  try {
    const { error } = await supabase.from('dashboard_tier_config').upsert(
      {
        id: 'default',
        platinum_90d: config.platinum90d,
        gold_90d: config.gold90d,
        silver_90d: config.silver90d,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    )
    return !error
  } catch {
    return false
  }
}

function normalizeDistrictPairKey(state?: string | null, district?: string | null): string {
  const s = (state || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  const d = (district || '').trim().toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ')
  return `${s}::${d}`
}

/**
 * Fetches live operational pulse (Marg sync health, open proformas, Growth leads funnel,
 * and immutable crm_activity_events telemetry rollup) — strictly zero trade-secret/cost fields.
 */
export async function fetchDashboardOpsPulse(
  isDemoMode: boolean,
  cutoffEnd: Date,
): Promise<DashboardOpsPulse> {
  const emptyGrowth: GrowthBridgeSummary = {
    totalOpenLeads: 0,
    qualifiedCount: 0,
    monopolyReservedCount: 0,
    convertedMtdCount: 0,
    pipelineValue: 0,
    activeLeadDistrictKeys: [],
    available: false,
  }

  const fallback: DashboardOpsPulse = {
    margSyncRuns: [],
    latestMargSyncAt: null,
    margSyncHoursAgo: null,
    margSyncAvailable: false,
    proformaPipeline: null,
    growthBridge: emptyGrowth,
    activityTelemetryByOwner: {},
    telemetrySource: 'remarks_fallback',
    fetchedAt: new Date().toISOString(),
  }

  if (!isSupabaseConfigured || isDemoMode) return fallback

  const monthStartIso = new Date(
    cutoffEnd.getFullYear(),
    cutoffEnd.getMonth(),
    1,
    0,
    0,
    0,
    0,
  ).toISOString()

  const fetchChunked = async <T,>(
    buildQuery: (from: number, to: number) => any,
  ): Promise<{ data: T[] | null; error: any }> => {
    const all: T[] = []
    const step = 1000
    for (let i = 0; i < 30; i += 1) {
      const from = i * step
      const to = from + step - 1
      const { data, error } = await buildQuery(from, to)
      if (error) return { data: all.length > 0 ? all : null, error }
      const batch = Array.isArray(data) ? (data as T[]) : []
      all.push(...batch)
      if (batch.length < step) break
    }
    return { data: all, error: null }
  }

  const [margRes, proformaRes, leadsRes, eventsRes] = await Promise.allSettled([
    supabase
      .from('marg_daily_sync_runs')
      .select('sync_type, sync_date, created_at, status, unmatched_rows, matched_rows, total_rows, file_name')
      .order('created_at', { ascending: false })
      .limit(12),
    fetchChunked((from, to) =>
      supabase
        .from('lead_proformas')
        .select('status, grand_total, customer_id, lead_id, entity_context, proforma_number')
        .eq('is_demo', false)
        .is('deleted_at', null)
        .in('status', ['Draft', 'Pending Approval', 'Approved', 'Shared', 'Sent', 'Accepted'])
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchChunked((from, to) =>
      supabase
        .from('leads')
        .select('stage, state, district, expected_first_order_value, converted_at')
        .eq('is_demo', false)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchChunked((from, to) =>
      supabase
        .from('crm_activity_events')
        .select('user_email, user_name, action_type, outcome, created_at')
        .eq('workspace', 'partner_crm')
        .gte('created_at', monthStartIso)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    ),
  ])

  let margSyncRuns: MargSyncRunSummary[] = []
  let latestMargSyncAt: string | null = null
  let margSyncHoursAgo: number | null = null
  let margSyncAvailable = false

  if (margRes.status === 'fulfilled' && !margRes.value.error && Array.isArray(margRes.value.data)) {
    margSyncAvailable = true
    const latestByType = new Map<string, MargSyncRunSummary>()
    for (const row of margRes.value.data as Array<{
      sync_type: MargSyncRunSummary['syncType']
      sync_date: string
      created_at: string
      status: string
      unmatched_rows: number
      matched_rows: number
      total_rows: number
      file_name: string
    }>) {
      if (!latestByType.has(row.sync_type)) {
        latestByType.set(row.sync_type, {
          syncType: row.sync_type,
          syncDate: row.sync_date,
          createdAt: row.created_at,
          status: row.status,
          unmatchedRows: Number(row.unmatched_rows) || 0,
          matchedRows: Number(row.matched_rows) || 0,
          totalRows: Number(row.total_rows) || 0,
          fileName: row.file_name || '',
        })
      }
    }
    margSyncRuns = Array.from(latestByType.values())
    if (margSyncRuns.length > 0) {
      const sorted = [...margSyncRuns].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      latestMargSyncAt = sorted[0].createdAt
      const diffMs = Date.now() - new Date(latestMargSyncAt).getTime()
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        margSyncHoursAgo = Math.round((diffMs / 3_600_000) * 10) / 10
      }
    }
  }

  let proformaPipeline: ProformaPipelineSummary | null = null
  if (
    proformaRes.status === 'fulfilled' &&
    !proformaRes.value.error &&
    Array.isArray(proformaRes.value.data)
  ) {
    const summary: ProformaPipelineSummary = {
      totalOpen: 0,
      draftCount: 0,
      pendingApprovalCount: 0,
      approvedCount: 0,
      sharedCount: 0,
      openValue: 0,
    }
    for (const row of proformaRes.value.data as Array<{
      status: string
      grand_total: number
      customer_id?: string | null
      lead_id?: string | null
      entity_context?: string | null
      proforma_number?: string | null
    }>) {
      summary.totalOpen += 1
      summary.openValue += Number(row.grand_total) || 0
      if (row.status === 'Draft') summary.draftCount += 1
      else if (row.status === 'Pending Approval') summary.pendingApprovalCount += 1
      else if (row.status === 'Approved' || row.status === 'Accepted') summary.approvedCount += 1
      else if (row.status === 'Shared' || row.status === 'Sent') summary.sharedCount += 1
    }
    proformaPipeline = summary
  }

  let growthBridge: GrowthBridgeSummary = emptyGrowth
  if (leadsRes.status === 'fulfilled' && !leadsRes.value.error && Array.isArray(leadsRes.value.data)) {
    const activeKeys = new Set<string>()
    const monthStartMs = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1).getTime()
    let totalOpenLeads = 0
    let qualifiedCount = 0
    let monopolyReservedCount = 0
    let convertedMtdCount = 0
    let pipelineValue = 0

    for (const row of leadsRes.value.data as Array<{
      stage: string
      state: string
      district: string
      expected_first_order_value: number
      converted_at: string | null
    }>) {
      if (row.stage === 'Converted') {
        if (row.converted_at && new Date(row.converted_at).getTime() >= monthStartMs) {
          convertedMtdCount += 1
        }
        continue
      }
      if (row.stage === 'Lost') continue
      totalOpenLeads += 1
      pipelineValue += Number(row.expected_first_order_value) || 0
      if (row.stage === 'Qualified' || row.stage === 'Price List / Sample Kit Sent' || row.stage === 'Pitching & Negotiation') {
        qualifiedCount += 1
      }
      if (row.stage === 'Monopoly Reserved') {
        monopolyReservedCount += 1
      }
      if (row.state && row.district) {
        activeKeys.add(normalizeDistrictPairKey(row.state, row.district))
      }
    }

    growthBridge = {
      totalOpenLeads,
      qualifiedCount,
      monopolyReservedCount,
      convertedMtdCount,
      pipelineValue: Math.round(pipelineValue),
      activeLeadDistrictKeys: Array.from(activeKeys),
      available: true,
    }
  }

  const activityTelemetryByOwner: Record<string, ExecutiveTelemetryRollup> = {}
  let telemetrySource: DashboardOpsPulse['telemetrySource'] = 'remarks_fallback'
  if (
    eventsRes.status === 'fulfilled' &&
    !eventsRes.value.error &&
    Array.isArray(eventsRes.value.data) &&
    eventsRes.value.data.length > 0
  ) {
    telemetrySource = 'activity_events'
    for (const row of eventsRes.value.data as Array<{
      user_email: string | null
      user_name: string | null
      action_type: string
      outcome: string | null
    }>) {
      const emailPrefix = row.user_email ? row.user_email.split('@')[0].trim() : ''
      const key = (emailPrefix || row.user_name || '').trim().toLowerCase()
      if (!key) continue
      const bucket = activityTelemetryByOwner[key] || {
        callsLogged: 0,
        connectedCalls: 0,
        whatsappSent: 0,
        quotesSent: 0,
        emailsSent: 0,
      }
      const action = (row.action_type || '').toLowerCase()
      const outcome = (row.outcome || '').toLowerCase()
      if (action.includes('call')) {
        bucket.callsLogged += 1
        if (
          outcome &&
          !/(no answer|busy|not reachable|switched off|missed|invalid|wrong)/i.test(outcome)
        ) {
          bucket.connectedCalls += 1
        }
      }
      if (action.includes('whatsapp')) bucket.whatsappSent += 1
      if (action.includes('email')) bucket.emailsSent += 1
      if (action.includes('quote') || action.includes('proforma')) bucket.quotesSent += 1
      activityTelemetryByOwner[key] = bucket
    }
  }

  return {
    margSyncRuns,
    latestMargSyncAt,
    margSyncHoursAgo,
    margSyncAvailable,
    proformaPipeline,
    growthBridge,
    activityTelemetryByOwner,
    telemetrySource,
    fetchedAt: new Date().toISOString(),
  }
}
