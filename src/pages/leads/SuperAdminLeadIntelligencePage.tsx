import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Flame,
  MapPin,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import { getIstDateKey } from '../../services/activityLogger';
import {
  bulkUpdateLeadsSuperAdminInDb,
  fetchAcquisitionAdSpendForMonthFromDb,
  fetchAcquisitionFunnelBriefFromAi,
  fetchSuperAdminLeadExplorerFromDb,
  fetchSuperAdminLeadIntelligenceFromDb,
  formatPhase11fRpcError,
  type FormattedRpcDiagnostic,
  upsertAcquisitionAdSpendBatchInDb,
  upsertAcquisitionIntelligenceSettingsInDb,
} from '../../services/leadsApi';
import {
  buildBreakupWhatsAppMessage,
  computeSuperAdminIntelligenceLocal,
  DEAD_REASON_BUCKETS,
  exportLeadIntelligenceCsv,
  formatIndianLocationClean,
  getDeadReasonMeta,
} from '../../lib/superAdminIntelligenceEngine';
import { formatLeadStageLabel } from '../../lib/leadsEngine';
import { IntelligenceSettingsModal } from '../../components/leads/IntelligenceSettingsModal';
import { AiFunnelBriefDrawer } from '../../components/leads/AiFunnelBriefDrawer';
import { TransferLeadsModal } from '../../components/leads/TransferLeadsModal';
import { ReactivateDeadLeadModal } from '../../components/leads/ReactivateDeadLeadModal';
import type {
  AcquisitionIntelligenceSettings,
  ExplorerBucketKey,
  Lead,
  LeadStage,
  SuperAdminLeadExplorerRow,
  SuperAdminLeadIntelligencePayload,
} from '../../types';

const OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';
const EXPLORER_PAGE_SIZE = 50;

type DatePresetId = 'today' | '7d' | 'mtd' | 'qtd' | 'fytd' | 'all' | 'custom';
type LeftTabId = 'sources' | 'executives' | 'districts' | 'funnel';
type RightTabId = 'autopsy' | 'radar';

const DATE_PRESETS: Array<{ id: DatePresetId; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: 'mtd', label: 'MTD' },
  { id: 'qtd', label: 'QTD' },
  { id: 'fytd', label: 'FYTD' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom' },
];

const BUCKET_PILLS: Array<{ id: ExplorerBucketKey; label: string }> = [
  { id: 'all', label: 'All Leads' },
  { id: 'negotiating', label: 'Negotiating' },
  { id: 'lpi_shared', label: 'Proforma Shared (LPI)' },
  { id: 'unresponsive_7x', label: 'Unresponsive (7×)' },
  { id: 'dead', label: 'Dead / Lost' },
  { id: 'onboarded', label: 'Onboarded' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'junk_duplicates', label: 'Duplicates / Junk' },
];

function computeDateWindowBounds(
  preset: DatePresetId,
  customFrom: string,
  customTo: string,
): { dateFromIso: string | null; dateToIso: string | null; label: string } {
  const istToday = getIstDateKey();
  const [yStr, mStr] = istToday.split('-');
  const y = Number(yStr);
  const m = Number(mStr);

  if (preset === 'all') {
    return { dateFromIso: null, dateToIso: null, label: 'All Time' };
  }
  if (preset === 'today') {
    return {
      dateFromIso: `${istToday}T00:00:00+05:30`,
      dateToIso: `${istToday}T23:59:59+05:30`,
      label: 'Today (IST)',
    };
  }
  if (preset === '7d') {
    const dt = new Date(`${istToday}T00:00:00+05:30`);
    dt.setDate(dt.getDate() - 6);
    const fromYmd = dt.toISOString().slice(0, 10);
    return {
      dateFromIso: `${fromYmd}T00:00:00+05:30`,
      dateToIso: `${istToday}T23:59:59+05:30`,
      label: 'Last 7 Days',
    };
  }
  if (preset === 'mtd') {
    const mPad = String(m).padStart(2, '0');
    return {
      dateFromIso: `${y}-${mPad}-01T00:00:00+05:30`,
      dateToIso: `${istToday}T23:59:59+05:30`,
      label: 'Month-to-Date',
    };
  }
  if (preset === 'qtd') {
    // Indian FY quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
    const qStartMonth = m >= 10 ? 10 : m >= 7 ? 7 : m >= 4 ? 4 : 1;
    const mPad = String(qStartMonth).padStart(2, '0');
    return {
      dateFromIso: `${y}-${mPad}-01T00:00:00+05:30`,
      dateToIso: `${istToday}T23:59:59+05:30`,
      label: 'Quarter-to-Date',
    };
  }
  if (preset === 'fytd') {
    const fyStartYear = m >= 4 ? y : y - 1;
    return {
      dateFromIso: `${fyStartYear}-04-01T00:00:00+05:30`,
      dateToIso: `${istToday}T23:59:59+05:30`,
      label: `FY ${fyStartYear}–${String(fyStartYear + 1).slice(-2)}`,
    };
  }
  // Custom
  const fromIso = customFrom ? `${customFrom}T00:00:00+05:30` : null;
  const toIso = customTo ? `${customTo}T23:59:59+05:30` : null;
  return {
    dateFromIso: fromIso,
    dateToIso: toIso,
    label: customFrom && customTo ? `${customFrom} → ${customTo}` : 'Custom Range',
  };
}

function buildDeterministicBrief(payload: SuperAdminLeadIntelligencePayload, rangeLabel: string): string {
  const s = payload.summary;
  const topSource = payload.by_source
    .filter((r) => r.raw_leads > 0)
    .slice()
    .sort((a, b) => b.first_bill_roas - a.first_bill_roas || b.first_bill_value - a.first_bill_value)[0];
  const worstJunkSource = payload.by_source
    .filter((r) => r.raw_leads >= 3)
    .slice()
    .sort((a, b) => b.junk_pct - a.junk_pct)[0];
  const topExec = payload.by_executive[0];
  const outlierExec = payload.by_executive.find((e) => e.is_dead_outlier);
  const topReason = payload.dead_autopsy.reasons[0];
  const topHotspot = payload.district_demand.vacant_hotspots[0];

  const lines = [
    `1. Top Ad-Spend Move (${rangeLabel}): ${
      topSource
        ? `${topSource.source} leads revenue (${formatINR(topSource.first_bill_value)}, ${topSource.onboarded_count} partners, ${topSource.qual_conv_pct}% Qual Conv${topSource.ad_spend > 0 ? `, ${topSource.first_bill_roas}x First-Bill ROAS` : ''}).`
        : 'Log monthly ad spend to unlock live ROAS ranking.'
    }${worstJunkSource && worstJunkSource.junk_pct >= 20 ? ` Audit ${worstJunkSource.source} (${worstJunkSource.junk_pct}% junk/invalid leads).` : ''}${topHotspot ? ` Scale ads into ${topHotspot.district}, ${topHotspot.state} (${topHotspot.inquiry_count} vacant inquiries).` : ''}`,
    `2. Executive Coaching Priority: ${
      topExec
        ? `${topExec.executive} anchors conversions (${formatINR(topExec.first_bill_value)} first-bill · ${topExec.connected_pct}% connected · ${topExec.median_speed_to_lead_mins ?? '—'}m median response).`
        : 'No executive activity recorded yet.'
    }${outlierExec ? ` Coach ${outlierExec.executive}: ${outlierExec.dead_pct}% dead rate (>1.75× team median).` : ''}`,
    `3. Dead-Reason Root Cause: ${
      payload.dead_autopsy.price_skew_flag
        ? `ALERT: Rate/Price Mismatch drives ${payload.dead_autopsy.price_pct_of_commercial}% of commercial losses — enforce scheme-adjusted MRP margin calculator before quoting.`
        : topReason
          ? `Top disqualifier is "${getDeadReasonMeta(topReason.reason_code, topReason.category).label}" (${topReason.count} leads, ${topReason.pct}% of Dead · ${formatINR(topReason.lost_lpi_value)} LPI lost).`
          : 'Zero Dead leads logged in this scope.'
    }`,
    `4. Immediate Cash & LPI Closing Priority: ${s.negotiating_count} active negotiating prospects (${formatINR(s.negotiating_value)} pipeline; ${s.negotiating_stalled_count} stalled >${payload.settings.negotiation_stall_days}d) and ${s.lpi_expiring_count} LPIs expiring within ${payload.settings.lpi_expiry_warn_hours}h — trigger immediate manager follow-up.`,
    `5. Cleanup & Breakup Queue: ${s.unresponsive_count} open leads crossed ${payload.settings.unresponsive_streak_threshold}× consecutive missed calls — fire 8th-Touch Breakup WhatsApp to release monopoly slots cleanly; ${s.duplicate_junk_count} junk/duplicate records detected (${s.unassigned_count} active leads still unassigned).`,
  ];

  return lines.join('\n');
}

const EMPTY_PAYLOAD: SuperAdminLeadIntelligencePayload = {
  settings: {
    unresponsive_streak_threshold: 7,
    negotiation_stall_days: 7,
    speed_to_lead_warn_mins: 15,
    speed_to_lead_crit_mins: 60,
    lpi_expiry_warn_hours: 48,
  },
  summary: {
    raw_leads: 0,
    unique_leads: 0,
    duplicate_junk_count: 0,
    dl_qualified_count: 0,
    dl_qualified_pct: 0,
    booked_district_count: 0,
    qualified_base_count: 0,
    unassigned_count: 0,
    negotiating_count: 0,
    negotiating_value: 0,
    negotiating_avg_days: 0,
    negotiating_stalled_count: 0,
    lpi_shared_count: 0,
    lpi_quoted_value: 0,
    lpi_expiring_count: 0,
    lpi_to_order_pct: 0,
    unresponsive_count: 0,
    dead_count: 0,
    dead_pct_of_closed: 0,
    dead_lost_lpi_value: 0,
    onboarded_count: 0,
    total_first_bill_value: 0,
    avg_first_bill: 0,
    raw_conversion_pct: 0,
    qualified_conversion_pct: 0,
    median_speed_to_lead_mins: null,
    weighted_pipeline_forecast: 0,
    total_ad_spend: 0,
    overall_roas: 0,
    cost_per_partner: 0,
    top_dead_reason_code: null,
    price_skew_flag: false,
  },
  by_executive: [],
  by_source: [],
  funnel_stages: [],
  dead_autopsy: { total_dead: 0, price_skew_flag: false, price_pct_of_commercial: 0, reasons: [] },
  district_demand: { booked_inquiries: 0, vacant_inquiries: 0, vacant_hotspots: [] },
  critical_alerts: { unresponsive_7x: [], stalled_negotiations: [], expiring_lpis: [] },
  filter_options: { executives: [], sources: [], states: [] },
};

export const SuperAdminLeadIntelligencePage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isDemoMode, customers, invoices } = useApp();
  const {
    leads,
    leadActivities,
    leadProformas,
    channelSpend,
    districtAvailabilityMap,
    reassignLeads,
    updateLeadStage,
    logLeadWhatsApp,
    refreshLeads,
  } = useLeads();
  const { addToast } = useToast();

  const isOwnerSuperAdmin =
    (user?.email || '').trim().toLowerCase() === OWNER_EMAIL;

  // Command Ribbon Filters
  const [datePreset, setDatePreset] = useState<DatePresetId>('mtd');
  const [customFrom, setCustomFrom] = useState(() => getIstDateKey().slice(0, 8) + '01');
  const [customTo, setCustomTo] = useState(() => getIstDateKey());
  const [execFilter, setExecFilter] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<string>('');
  const [stateFilter, setStateFilter] = useState<string>('');

  // Zone 3 Tabs
  const [leftTab, setLeftTab] = useState<LeftTabId>('sources');
  const [rightTab, setRightTab] = useState<RightTabId>('autopsy');

  // Zone 4 Explorer State
  const [bucket, setBucket] = useState<ExplorerBucketKey>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkExecTarget, setBulkExecTarget] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [transferModalLeads, setTransferModalLeads] = useState<Lead[]>([]);
  const [reactivateModalLead, setReactivateModalLead] = useState<Lead | null>(null);

  const explorerRowToLeadStub = useCallback(
    (row: SuperAdminLeadExplorerRow): Lead => {
      const existing = leads.find((l) => l.id === row.id);
      if (existing) return existing;
      return {
        id: row.id,
        leadCode: row.lead_code,
        firmName: row.firm_name,
        contactPerson: row.contact_person || row.firm_name,
        phoneNormalized: row.phone_normalized,
        alternatePhone: null,
        whatsappNumber: row.phone_normalized,
        email: null,
        state: row.state,
        district: row.district,
        cityTown: null,
        source: row.source as Lead['source'],
        campaignName: row.meta_campaign_name ?? null,
        businessProfile: 'Prospect · Wholesale Medical',
        licenseReadiness: (row.license_readiness || 'Applied / Under Process') as Lead['licenseReadiness'],
        expectedFirstOrderValue: Number(row.lpi_total) || 0,
        interestedSegments: [],
        demandedMolecules: [],
        demandNotes: row.demand_notes ?? null,
        readinessScore: 60,
        callAttempts: 0,
        callsConnected: 0,
        lastCallDisposition: row.last_call_disposition ?? null,
        sequenceId: null,
        sequenceStep: 0,
        nextBestAction: null,
        stage: row.stage,
        assignedTo: row.executive || 'Unassigned',
        assignedAt: row.created_at,
        nextFollowupAt: null,
        slaBreached: false,
        deadReasonCategory: row.dead_reason_category ?? null,
        deadReasonCode: row.dead_reason_code ?? null,
        deadNote: row.dead_note ?? null,
        markedDeadAt: row.stage === 'Lost' ? row.created_at : null,
        whatsappOptIn: true,
        consentSource: row.source,
        consentCapturedAt: row.created_at,
        doNotDisturb: false,
        isDemo: isDemoMode,
        createdAt: row.created_at,
        updatedAt: row.created_at,
      };
    },
    [leads, isDemoMode],
  );

  // Settings & Ad Spend + AI Brief State
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [spendMonthYmd, setSpendMonthYmd] = useState(() => `${getIstDateKey().slice(0, 7)}-01`);
  const [adSpendMap, setAdSpendMap] = useState<Record<string, number>>({});
  const [localSettings, setLocalSettings] = useState<AcquisitionIntelligenceSettings>(
    EMPTY_PAYLOAD.settings,
  );
  const [briefDrawerOpen, setBriefDrawerOpen] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefText, setBriefText] = useState('');
  const [briefSource, setBriefSource] = useState<'ai' | 'fallback' | null>(null);
  const [briefModelUsed, setBriefModelUsed] = useState<string | undefined>(undefined);

  // Live DB Query State
  const [loadingHub, setLoadingHub] = useState(false);
  const [loadingExplorer, setLoadingExplorer] = useState(false);
  const [dbPayload, setDbPayload] = useState<SuperAdminLeadIntelligencePayload | null>(null);
  const [dbExplorerRows, setDbExplorerRows] = useState<SuperAdminLeadExplorerRow[]>([]);
  const [dbExplorerTotal, setDbExplorerTotal] = useState(0);
  const [rpcDiagnostic, setRpcDiagnostic] = useState<FormattedRpcDiagnostic | null>(null);
  const lastToastDiagRef = React.useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const [reloadNonce, setReloadNonce] = useState(0);

  const reportRpcFailure = useCallback(
    (diag: FormattedRpcDiagnostic, isPrimary = true) => {
      setRpcDiagnostic((prev) => (isPrimary ? diag : prev || diag));
      const now = Date.now();
      const key = `${diag.code}:${diag.message}`;
      if (lastToastDiagRef.current.key !== key || now - lastToastDiagRef.current.ts > 2000) {
        lastToastDiagRef.current = { key, ts: now };
        addToast(diag.displayMessage, 'error');
      }
    },
    [addToast],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(0);
    }, 260);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(0);
    setSelectedIds(new Set());
  }, [datePreset, customFrom, customTo, execFilter, sourceFilter, stateFilter, bucket]);

  const dateBounds = useMemo(
    () => computeDateWindowBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  // Demo-mode booked district set built cleanly from existing territoryIntelligence map
  const demoBookedKeys = useMemo(() => {
    const s = new Set<string>();
    districtAvailabilityMap.forEach((info) => {
      if (info.availabilityStatus === 'Locked') {
        s.add(`${info.state.trim().toLowerCase()}::${info.district.trim().toLowerCase()}`);
      }
    });
    return s;
  }, [districtAvailabilityMap]);

  // Demo-mode local calculation
  const demoComputed = useMemo(() => {
    if (!isDemoMode) return null;
    const spendLookup: Record<string, number> = { ...adSpendMap };
    const monthPrefix = spendMonthYmd.slice(0, 7);
    for (const cs of channelSpend) {
      if (cs.monthKey === monthPrefix && spendLookup[cs.source] === undefined) {
        spendLookup[cs.source] = cs.spendAmount;
      }
    }
    return computeSuperAdminIntelligenceLocal({
      leads,
      activities: leadActivities,
      proformas: leadProformas.map((p) => ({
        id: p.id,
        leadId: p.leadId,
        proformaNumber: p.proformaNumber,
        workspace: p.workspace,
        grandTotal: p.grandTotal,
        validityDays: p.validityDays,
        status: p.status,
        createdAt: p.createdAt,
      })),
      customers,
      invoices,
      bookedDistrictKeys: demoBookedKeys,
      adSpendBySource: spendLookup,
      settings: localSettings,
      filters: {
        dateFromMs: dateBounds.dateFromIso ? new Date(dateBounds.dateFromIso).getTime() : null,
        dateToMs: dateBounds.dateToIso ? new Date(dateBounds.dateToIso).getTime() : null,
        executive: execFilter || null,
        source: sourceFilter || null,
        state: stateFilter || null,
      },
    });
  }, [
    isDemoMode,
    leads,
    leadActivities,
    leadProformas,
    customers,
    invoices,
    demoBookedKeys,
    adSpendMap,
    channelSpend,
    spendMonthYmd,
    localSettings,
    dateBounds,
    execFilter,
    sourceFilter,
    stateFilter,
  ]);

  // Fetch Live Supabase RPC Aggregate
  const loadLiveIntelligence = useCallback(async () => {
    if (isDemoMode || !isOwnerSuperAdmin) return;
    setLoadingHub(true);
    setRpcDiagnostic(null);
    try {
      const data = await fetchSuperAdminLeadIntelligenceFromDb({
        dateFrom: dateBounds.dateFromIso,
        dateTo: dateBounds.dateToIso,
        executive: execFilter || null,
        source: sourceFilter || null,
        state: stateFilter || null,
        isDemo: false,
      });
      if (data && typeof data === 'object') {
        const parsed = data as SuperAdminLeadIntelligencePayload;
        setDbPayload(parsed);
        if (parsed.settings) {
          setLocalSettings(parsed.settings);
        }
      }
    } catch (err) {
      const diag = formatPhase11fRpcError(err);
      reportRpcFailure(diag, true);
    } finally {
      setLoadingHub(false);
    }
  }, [
    isDemoMode,
    isOwnerSuperAdmin,
    dateBounds.dateFromIso,
    dateBounds.dateToIso,
    execFilter,
    sourceFilter,
    stateFilter,
    reportRpcFailure,
  ]);

  // Fetch Live Supabase Server-Paginated Explorer
  const loadLiveExplorer = useCallback(async () => {
    if (isDemoMode || !isOwnerSuperAdmin) return;
    setLoadingExplorer(true);
    try {
      const data = await fetchSuperAdminLeadExplorerFromDb({
        dateFrom: dateBounds.dateFromIso,
        dateTo: dateBounds.dateToIso,
        executive: execFilter || null,
        source: sourceFilter || null,
        state: stateFilter || null,
        bucket,
        search: debouncedSearch || undefined,
        streakThreshold: localSettings.unresponsive_streak_threshold,
        limit: EXPLORER_PAGE_SIZE,
        offset: page * EXPLORER_PAGE_SIZE,
        isDemo: false,
      });
      setDbExplorerTotal(Number(data?.total_count) || 0);
      setDbExplorerRows(Array.isArray(data?.rows) ? data.rows : []);
    } catch (err) {
      const diag = formatPhase11fRpcError(err);
      setDbExplorerTotal(0);
      setDbExplorerRows([]);
      reportRpcFailure(diag, false);
    } finally {
      setLoadingExplorer(false);
    }
  }, [
    isDemoMode,
    isOwnerSuperAdmin,
    dateBounds.dateFromIso,
    dateBounds.dateToIso,
    execFilter,
    sourceFilter,
    stateFilter,
    bucket,
    debouncedSearch,
    localSettings.unresponsive_streak_threshold,
    page,
    reportRpcFailure,
  ]);

  useEffect(() => {
    void loadLiveIntelligence();
  }, [loadLiveIntelligence, reloadNonce]);

  useEffect(() => {
    void loadLiveExplorer();
  }, [loadLiveExplorer, reloadNonce]);

  useEffect(() => {
    if (isDemoMode || !settingsModalOpen || !isOwnerSuperAdmin) return;
    void fetchAcquisitionAdSpendForMonthFromDb(spendMonthYmd)
      .then((rows) => {
        const next: Record<string, number> = {};
        for (const r of rows) next[r.source] = r.spend_amount;
        setAdSpendMap(next);
      })
      .catch(() => {});
  }, [isDemoMode, settingsModalOpen, spendMonthYmd, isOwnerSuperAdmin]);

  const payload = (isDemoMode ? demoComputed?.payload : dbPayload) || EMPTY_PAYLOAD;

  // Demo explorer bucket + search + pagination parity
  const { explorerRows, explorerTotal } = useMemo(() => {
    if (!isDemoMode) {
      return { explorerRows: dbExplorerRows, explorerTotal: dbExplorerTotal };
    }
    const all = demoComputed?.explorerRows || [];
    const thresh = payload.settings.unresponsive_streak_threshold;
    const q = debouncedSearch.toLowerCase();

    const filtered = all.filter((r) => {
      if (bucket === 'negotiating' && r.stage !== 'Pitching & Negotiation' && r.stage !== 'Monopoly Reserved') {
        return false;
      }
      if (bucket === 'lpi_shared' && !r.lpi_number) return false;
      if (
        bucket === 'unresponsive_7x' &&
        (r.stage === 'Converted' || r.stage === 'Lost' || r.consecutive_unanswered_streak < thresh)
      ) {
        return false;
      }
      if (bucket === 'dead' && r.stage !== 'Lost') return false;
      if (bucket === 'onboarded' && r.stage !== 'Converted' && !r.first_bill_source) return false;
      if (bucket === 'unassigned' && (r.executive !== 'Unassigned' || r.stage === 'Converted' || r.stage === 'Lost')) {
        return false;
      }
      if (
        bucket === 'junk_duplicates' &&
        !r.duplicate_of_lead_id &&
        r.dead_reason_code !== 'invalid_wrong_number' &&
        r.dead_reason_code !== 'non_pharma_spam' &&
        r.dead_reason_code !== 'duplicate_inquiry'
      ) {
        return false;
      }
      if (q) {
        const hay = `${r.firm_name} ${r.contact_person} ${r.lead_code} ${r.phone_normalized} ${r.district || ''} ${r.state || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const start = page * EXPLORER_PAGE_SIZE;
    return {
      explorerRows: filtered.slice(start, start + EXPLORER_PAGE_SIZE),
      explorerTotal: filtered.length,
    };
  }, [
    isDemoMode,
    dbExplorerRows,
    dbExplorerTotal,
    demoComputed,
    payload.settings.unresponsive_streak_threshold,
    bucket,
    debouncedSearch,
    page,
  ]);

  const executiveChoices = useMemo(() => {
    const names = new Set<string>(payload.filter_options.executives);
    for (const l of leads || []) {
      const label = (l.assignedTo || '').trim();
      if (label) names.add(label);
    }
    return Array.from(names).filter((n) => n !== 'Unassigned').sort();
  }, [payload.filter_options.executives, leads]);

  // Handlers
  const handleRefresh = () => {
    if (isDemoMode) {
      addToast('Refreshed Demo Sandbox intelligence view.', 'info');
    } else {
      void refreshLeads();
      setReloadNonce((n) => n + 1);
    }
  };

  const handleSaveSettings = async (next: AcquisitionIntelligenceSettings) => {
    setLocalSettings(next);
    if (!isDemoMode) {
      await upsertAcquisitionIntelligenceSettingsInDb(next);
      setReloadNonce((n) => n + 1);
    }
    addToast('Updated Acquisition Intelligence thresholds.', 'success');
  };

  const handleSaveAdSpend = async (
    monthYmd: string,
    entries: Array<{ source: string; spend_amount: number }>,
  ) => {
    const nextMap: Record<string, number> = {};
    for (const e of entries) nextMap[e.source] = e.spend_amount;
    setAdSpendMap(nextMap);
    if (!isDemoMode) {
      await upsertAcquisitionAdSpendBatchInDb(monthYmd, entries);
      setReloadNonce((n) => n + 1);
    }
    addToast(`Saved monthly ad spend for ${monthYmd.slice(0, 7)}.`, 'success');
  };

  const handleOpenBrief = async (forceRefresh = false) => {
    setBriefDrawerOpen(true);
    if (briefText && !forceRefresh) return;
    setBriefLoading(true);
    try {
      const fallback = buildDeterministicBrief(payload, dateBounds.label);
      if (isDemoMode) {
        setBriefText(fallback);
        setBriefSource('fallback');
        setBriefModelUsed(undefined);
        return;
      }
      const res = await fetchAcquisitionFunnelBriefFromAi({
        dateRangeLabel: dateBounds.label,
        summary: payload.summary as unknown as Record<string, unknown>,
        byExecutive: payload.by_executive as unknown as Array<Record<string, unknown>>,
        bySource: payload.by_source as unknown as Array<Record<string, unknown>>,
        deadAutopsy: payload.dead_autopsy as unknown as Record<string, unknown>,
        vacantHotspots: payload.district_demand.vacant_hotspots as unknown as Array<Record<string, unknown>>,
        criticalCounts: {
          unresponsive_7x: payload.critical_alerts.unresponsive_7x.length,
          stalled_negotiations: payload.critical_alerts.stalled_negotiations.length,
          expiring_lpis: payload.critical_alerts.expiring_lpis.length,
        },
      });
      if (res.brief && res.brief.trim()) {
        setBriefText(res.brief.trim());
        setBriefSource(res.source);
        setBriefModelUsed(res.modelUsed);
      } else {
        setBriefText(fallback);
        setBriefSource('fallback');
        setBriefModelUsed(undefined);
      }
    } catch {
      setBriefText(buildDeterministicBrief(payload, dateBounds.label));
      setBriefSource('fallback');
      setBriefModelUsed(undefined);
    } finally {
      setBriefLoading(false);
    }
  };

  const handleSendBreakupWa = async (item: {
    id: string;
    firm_name: string;
    contact_person?: string | null;
    district?: string | null;
    state?: string | null;
    phone_normalized: string;
  }) => {
    const msg = buildBreakupWhatsAppMessage({
      firmName: item.firm_name,
      contactPerson: item.contact_person || item.firm_name,
      district: item.district,
      state: item.state,
    });
    const url = buildWhatsAppUrl(item.phone_normalized, msg);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    await logLeadWhatsApp({
      leadId: item.id,
      templateName: '8th-Touch Breakup Message',
      renderedBody: msg,
      activityType: 'WhatsApp Pitch',
      outcome: 'Breakup Message Sent (7x Streak)',
    }).catch(() => {});
    addToast(`Breakup WhatsApp opened for ${item.firm_name}`, 'success');
  };

  const handleBulkReassign = async () => {
    const ids = Array.from(selectedIds);
    const targetExec = bulkExecTarget || executiveChoices[0];
    if (ids.length === 0 || !targetExec || bulkBusy) return;
    setBulkBusy(true);
    try {
      if (isDemoMode) {
        await reassignLeads(ids, targetExec);
      } else {
        await bulkUpdateLeadsSuperAdminInDb({
          leadIds: ids,
          action: 'reassign',
          assignedTo: targetExec,
        });
        setReloadNonce((n) => n + 1);
      }
      setSelectedIds(new Set());
      addToast(`Reassigned ${ids.length} lead(s) to ${targetExec}.`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Bulk reassign failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRetryPool = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      if (isDemoMode) {
        for (const id of ids) {
          const lead = leads.find((l) => l.id === id);
          if (lead && lead.stage === 'Lost') {
            await updateLeadStage(id, 'Qualified', null).catch(() => {});
          }
        }
      } else {
        await bulkUpdateLeadsSuperAdminInDb({
          leadIds: ids,
          action: 'move_to_retry_pool',
        });
        setReloadNonce((n) => n + 1);
      }
      setSelectedIds(new Set());
      addToast(`Moved ${ids.length} lead(s) into Retry Pool.`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Retry pool update failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkBreakupQueue = async () => {
    const selectedRows = explorerRows.filter((r) => selectedIds.has(r.id));
    if (selectedRows.length === 0) return;
    const first = selectedRows[0];
    await handleSendBreakupWa(first);
    if (selectedRows.length > 1) {
      addToast(
        `Opened WhatsApp for ${first.firm_name} (${selectedRows.length - 1} more selected — use per-row button to prevent browser popup block).`,
        'info',
      );
    }
  };

  const handleExportVacantCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['State', 'Vacant District', 'Inquiries', 'Unique Firms', 'Top Source', 'Pipeline Value (INR)'];
    const lines = payload.district_demand.vacant_hotspots.map((r) => [
      r.state,
      r.district,
      r.inquiry_count,
      r.unique_firms,
      r.top_source,
      r.pipeline_value,
    ]);
    const csv = [header.map(esc).join(','), ...lines.map((row) => row.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `madrosc-vacant-district-demand-${getIstDateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOwnerSuperAdmin) {
    return (
      <div className="mx-auto max-w-xl my-12 rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 text-center space-y-3 shadow-sm">
        <ShieldAlert className="size-10 text-rose-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Restricted to Super Admin Owner
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Super Admin Lead Intelligence Hub is locked exclusively to {OWNER_EMAIL}.
        </p>
      </div>
    );
  }

  const s = payload.summary;
  const totalPages = Math.max(1, Math.ceil(explorerTotal / EXPLORER_PAGE_SIZE));
  const funnelChartData = payload.funnel_stages.map((st, idx) => {
    const prev = idx > 0 ? payload.funnel_stages[idx - 1].count : st.count;
    const convPct = prev > 0 ? Math.round((st.count / prev) * 100) : 0;
    return {
      name:
        st.stage === 'Price List / Sample Kit Sent'
          ? 'Price List'
          : st.stage === 'Pitching & Negotiation'
            ? 'Negotiating'
            : st.stage === 'Monopoly Reserved'
              ? 'Closing Hold'
              : st.stage,
      count: st.count,
      median_days: st.median_days,
      convPct: idx === 0 ? 100 : convPct,
      value: st.pipeline_value,
    };
  });

  const FUNNEL_COLORS = ['#0284C7', '#4F46E5', '#0891B2', '#7C3AED', '#D97706', '#059669'];

  return (
    <div className="min-h-full bg-[#F3F6FA] dark:bg-[#070D19] text-slate-900 dark:text-slate-100 space-y-3.5 pb-6">
      {/* ===================================================================== */}
      {/* ZONE 1: SINGLE-ROW STICKY COMMAND RIBBON (56px)                       */}
      {/* ===================================================================== */}
      <div className="sticky top-0 z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3.5 py-2 shadow-xs">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 min-h-[40px]">
          {/* Left Identity + Refresh */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex size-8 items-center justify-center rounded-lg bg-[#162338] text-white dark:bg-emerald-500/20 dark:text-emerald-300">
              <BarChart3 className="size-4" />
            </div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                Lead Intelligence Hub
              </h1>
              <span className="rounded-full border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 dark:text-sky-200 tabular-nums whitespace-nowrap">
                All Company Leads · {s.raw_leads}
              </span>
              <button
                type="button"
                onClick={handleRefresh}
                title="Refresh Hub Data"
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${loadingHub ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Center Filters (Non-Wrapping Presets + Dropdowns) */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
              {DATE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    datePreset === p.id
                      ? 'bg-[#162338] text-white dark:bg-emerald-600'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {datePreset === 'custom' && (
              <div className="flex items-center gap-1">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono"
                />
                <span className="text-[10px] text-slate-400">–</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono"
                />
              </div>
            )}

            <select
              value={execFilter}
              onChange={(e) => setExecFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-foreground max-w-[138px]"
            >
              <option value="">All Executives</option>
              {payload.filter_options.executives.map((ex) => (
                <option key={ex} value={ex}>
                  {ex}
                </option>
              ))}
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-foreground max-w-[130px]"
            >
              <option value="">All Sources</option>
              {payload.filter_options.sources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>

            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-foreground max-w-[128px]"
            >
              <option value="">All States</option>
              {payload.filter_options.states.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="size-3.5 text-slate-500" />
              Rules &amp; Ad Spend
            </button>

            <button
              type="button"
              onClick={() =>
                exportLeadIntelligenceCsv(
                  explorerRows,
                  `madrosc-lead-intelligence-${bucket}-${getIstDateKey()}.csv`,
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Download className="size-3.5 text-slate-500" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={() => void handleOpenBrief(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="size-3.5" />
              AI Funnel Brief
            </button>
          </div>
        </div>
      </div>

      {/* Subtle Diagnostic Banner on Live RPC Failure (Exposes Exact Error Code & Message) */}
      {!isDemoMode && rpcDiagnostic && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200 shadow-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {rpcDiagnostic.code}
                </span>
                <span className="font-semibold">
                  {rpcDiagnostic.isMissingMigration
                    ? 'Phase 11F SQL migration required:'
                    : 'Supabase RPC diagnostic:'}
                </span>
                <span className="break-words">{rpcDiagnostic.message}</span>
              </div>
              {(rpcDiagnostic.hint || rpcDiagnostic.details) && (
                <p className="font-mono text-[10.5px] text-rose-700/90 dark:text-rose-300/90 break-words">
                  {[rpcDiagnostic.hint, rpcDiagnostic.details].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            <RefreshCw className="size-3" />
            Retry
          </button>
        </div>
      )}

      {/* Active filter chip strip when cross-filtered */}
      {(execFilter || sourceFilter || stateFilter) && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-500 font-semibold">
            <Filter className="size-3" /> Active Filters:
          </span>
          {execFilter && (
            <button
              type="button"
              onClick={() => setExecFilter('')}
              className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 dark:bg-slate-800 px-2.5 py-0.5 font-semibold cursor-pointer"
            >
              Exec: {execFilter} ×
            </button>
          )}
          {sourceFilter && (
            <button
              type="button"
              onClick={() => setSourceFilter('')}
              className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 dark:bg-slate-800 px-2.5 py-0.5 font-semibold cursor-pointer"
            >
              Source: {sourceFilter} ×
            </button>
          )}
          {stateFilter && (
            <button
              type="button"
              onClick={() => setStateFilter('')}
              className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 dark:bg-slate-800 px-2.5 py-0.5 font-semibold cursor-pointer"
            >
              State: {stateFilter} ×
            </button>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* ZONE 2: 6-CARD COMPANY-WIDE FUNNEL PULSE STRIP (CLICKABLE FILTERS)    */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {/* 1. All Company Leads */}
        <button
          type="button"
          onClick={() => setBucket('all')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-sky-600 ${
            bucket === 'all' ? 'ring-2 ring-sky-500/40 border-sky-300 dark:border-sky-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              All Company Leads
            </span>
            <Users className="size-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {s.raw_leads}
            </span>
            <span className="text-[10.5px] font-medium text-slate-500 tabular-nums">
              {s.unique_leads} uniq · {s.duplicate_junk_count} junk
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>DL-Qual {s.dl_qualified_pct}%</span>
            <span className={s.unassigned_count > 0 ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
              Unassigned {s.unassigned_count}
            </span>
          </div>
        </button>

        {/* 2. Negotiating Phase */}
        <button
          type="button"
          onClick={() => setBucket('negotiating')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-violet-600 ${
            bucket === 'negotiating' ? 'ring-2 ring-violet-500/40 border-violet-300 dark:border-violet-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Negotiating Phase
            </span>
            <TrendingUp className="size-3.5 text-violet-600 dark:text-violet-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {s.negotiating_count}
            </span>
            <span className="text-xs font-mono font-bold text-violet-700 dark:text-violet-300 tabular-nums truncate">
              {formatINR(s.negotiating_value)}
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>Avg {s.negotiating_avg_days}d</span>
            <span className={s.negotiating_stalled_count > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : ''}>
              Stalled &gt;{payload.settings.negotiation_stall_days}d: {s.negotiating_stalled_count}
            </span>
          </div>
        </button>

        {/* 3. Proforma Shared (LPI) */}
        <button
          type="button"
          onClick={() => setBucket('lpi_shared')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-cyan-600 ${
            bucket === 'lpi_shared' ? 'ring-2 ring-cyan-500/40 border-cyan-300 dark:border-cyan-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Proforma Shared (LPI)
            </span>
            <FileSpreadsheet className="size-3.5 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {s.lpi_shared_count}
            </span>
            <span className="text-xs font-mono font-bold text-cyan-700 dark:text-cyan-300 tabular-nums truncate">
              {formatINR(s.lpi_quoted_value)}
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span className={s.lpi_expiring_count > 0 ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
              Exp ≤{payload.settings.lpi_expiry_warn_hours}h: {s.lpi_expiring_count}
            </span>
            <span>LPI→Ord {s.lpi_to_order_pct}%</span>
          </div>
        </button>

        {/* 4. Unresponsive (7x Consecutive) */}
        <button
          type="button"
          onClick={() => setBucket('unresponsive_7x')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-amber-500 ${
            bucket === 'unresponsive_7x' ? 'ring-2 ring-amber-500/40 border-amber-300 dark:border-amber-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Unresponsive ({payload.settings.unresponsive_streak_threshold}×)
            </span>
            <Flame className="size-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
              {s.unresponsive_count}
            </span>
            <span className="text-[10px] font-medium text-slate-500 truncate">
              No Ans / Busy / Off
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>Excl. Invalid No.</span>
            <span className="font-bold text-rose-600 dark:text-rose-400">
              Breakup Ready: {s.unresponsive_count}
            </span>
          </div>
        </button>

        {/* 5. Dead / Disqualified */}
        <button
          type="button"
          onClick={() => setBucket('dead')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-rose-600 ${
            bucket === 'dead' ? 'ring-2 ring-rose-500/40 border-rose-300 dark:border-rose-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Dead / Disqualified
            </span>
            <XCircle className="size-3.5 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
              {s.dead_count}
            </span>
            <span className="text-[10.5px] font-semibold text-slate-500 tabular-nums">
              {s.dead_pct_of_closed}% of closed
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span className="truncate">
              {s.top_dead_reason_code ? getDeadReasonMeta(s.top_dead_reason_code).label : 'None'}
            </span>
            <span className="shrink-0 font-mono">-{formatINR(s.dead_lost_lpi_value)}</span>
          </div>
        </button>

        {/* 6. Onboarded & First-Bill Business */}
        <button
          type="button"
          onClick={() => setBucket('onboarded')}
          className={`text-left rounded-xl border bg-white dark:bg-slate-900 p-3 shadow-xs transition-all cursor-pointer border-t-[3px] border-t-emerald-600 ${
            bucket === 'onboarded' ? 'ring-2 ring-emerald-500/40 border-emerald-300 dark:border-emerald-700' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Onboarded &amp; 1st-Bill
            </span>
            <UserCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
              {s.onboarded_count}
            </span>
            <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums truncate">
              {formatINR(s.total_first_bill_value)}
            </span>
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>Qual Conv {s.qualified_conversion_pct}%</span>
            <span>Avg {formatINR(s.avg_first_bill)}</span>
          </div>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* ZONE 3: EQUAL-HEIGHT ASYMMETRIC DIAGNOSTIC STAGE (62% / 38%)          */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
        {/* LEFT 60% (7 cols): Master Source / Exec / District / Funnel Stage */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col xl:h-[440px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3.5 pt-2.5 bg-slate-50/70 dark:bg-slate-800/35">
            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { id: 'sources' as LeftTabId, label: 'Source ROI & Business' },
                { id: 'executives' as LeftTabId, label: 'Executive Scorecard' },
                { id: 'districts' as LeftTabId, label: 'District Demand' },
                { id: 'funnel' as LeftTabId, label: 'Funnel & Forecast' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id)}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    leftTab === t.id
                      ? 'border-[#162338] dark:border-emerald-400 text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="text-[10.5px] font-mono font-semibold text-slate-500 dark:text-slate-400 pb-1.5">
              Med Speed-to-Lead: {s.median_speed_to_lead_mins !== null ? `${s.median_speed_to_lead_mins}m` : '—'} · Est. Forecast: {formatINR(s.weighted_pipeline_forecast)}
            </span>
          </div>

          <div className="flex-1 overflow-auto">
            {leftTab === 'sources' && (
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-[#EBF2FC] dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-2.5 py-2 text-left">Source</th>
                    <th className="px-2 py-2 text-right">Raw</th>
                    <th className="px-2 py-2 text-right">Junk%</th>
                    <th className="px-2 py-2 text-right">DL%</th>
                    <th className="px-2 py-2 text-right">Neg</th>
                    <th className="px-2 py-2 text-right">LPI</th>
                    <th className="px-2 py-2 text-right">7×</th>
                    <th className="px-2 py-2 text-right">Dead%</th>
                    <th className="px-2 py-2 text-right">Onb</th>
                    <th className="px-2 py-2 text-right">Qual%</th>
                    <th className="px-2 py-2 text-right">1st-Bill ₹</th>
                    <th className="px-2 py-2 text-right">Spend / ROAS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {payload.by_source.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-10 text-center text-xs text-slate-400">
                        No source metrics in selected date/filter window.
                      </td>
                    </tr>
                  ) : (
                    payload.by_source.map((r) => (
                      <tr
                        key={r.source}
                        onClick={() => setSourceFilter((prev) => (prev === r.source ? '' : r.source))}
                        className={`cursor-pointer transition-colors hover:bg-sky-50/60 dark:hover:bg-slate-800/60 ${
                          sourceFilter === r.source ? 'bg-sky-50 dark:bg-sky-950/30 font-semibold' : ''
                        }`}
                      >
                        <td className="px-2.5 py-2 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {r.source}
                          {r.booked_district_count > 0 && (
                            <span className="ml-1 text-[9.5px] text-amber-600 dark:text-amber-400" title="Inquiries from already booked monopoly districts">
                              ({r.booked_district_count} bkd)
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{r.raw_leads}</td>
                        <td className={`px-2 py-2 text-right font-mono ${r.junk_pct >= 25 ? 'text-rose-600 font-bold' : ''}`}>
                          {r.junk_pct}%
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{r.dl_qualified_pct}%</td>
                        <td className="px-2 py-2 text-right font-mono">{r.negotiating}</td>
                        <td className="px-2 py-2 text-right font-mono">{r.lpi_shared}</td>
                        <td className={`px-2 py-2 text-right font-mono ${r.unresponsive_7x > 0 ? 'text-amber-600 font-bold' : ''}`}>
                          {r.unresponsive_7x}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{r.dead_pct}%</td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          {r.onboarded_count}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-semibold">{r.qual_conv_pct}%</td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatINR(r.first_bill_value)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono whitespace-nowrap">
                          {r.ad_spend > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                              {r.first_bill_roas}×
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {leftTab === 'executives' && (
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-[#EBF2FC] dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-2.5 py-2 text-left">Executive</th>
                    <th className="px-2 py-2 text-right">Leads</th>
                    <th className="px-2 py-2 text-right">Med Spd</th>
                    <th className="px-2 py-2 text-right">Conn%</th>
                    <th className="px-2 py-2 text-right">Neg</th>
                    <th className="px-2 py-2 text-right">LPI ₹</th>
                    <th className="px-2 py-2 text-right">7×</th>
                    <th className="px-2 py-2 text-right">Dead%</th>
                    <th className="px-2 py-2 text-right">Onb</th>
                    <th className="px-2 py-2 text-right">1st-Bill ₹</th>
                    <th className="px-2 py-2 text-right">Qual%</th>
                    <th className="px-2 py-2 text-right">90d Rep%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {payload.by_executive.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-10 text-center text-xs text-slate-400">
                        No executive records in selected scope.
                      </td>
                    </tr>
                  ) : (
                    payload.by_executive.map((ex) => (
                      <tr
                        key={ex.executive}
                        onClick={() => setExecFilter((prev) => (prev === ex.executive ? '' : ex.executive))}
                        className={`cursor-pointer transition-colors hover:bg-sky-50/60 dark:hover:bg-slate-800/60 ${
                          execFilter === ex.executive ? 'bg-sky-50 dark:bg-sky-950/30 font-semibold' : ''
                        }`}
                      >
                        <td className="px-2.5 py-2 font-semibold text-slate-900 dark:text-white whitespace-nowrap flex items-center gap-1.5">
                          <span>{ex.executive}</span>
                          {ex.is_dead_outlier && (
                            <span
                              className="rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 dark:text-rose-300"
                              title="Dead rate exceeds 1.75× team median"
                            >
                              Outlier
                            </span>
                          )}
                          {ex.stall_alerts > 0 && (
                            <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:text-amber-300">
                              {ex.stall_alerts} stall
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{ex.assigned}</td>
                        <td
                          className={`px-2 py-2 text-right font-mono ${
                            ex.median_speed_to_lead_mins !== null &&
                            ex.median_speed_to_lead_mins > payload.settings.speed_to_lead_crit_mins
                              ? 'text-rose-600 font-bold'
                              : ''
                          }`}
                        >
                          {ex.median_speed_to_lead_mins !== null ? `${ex.median_speed_to_lead_mins}m` : '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{ex.connected_pct}%</td>
                        <td className="px-2 py-2 text-right font-mono">{ex.negotiating}</td>
                        <td className="px-2 py-2 text-right font-mono whitespace-nowrap">
                          {formatINR(ex.lpi_quoted_value)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{ex.unresponsive_7x}</td>
                        <td className={`px-2 py-2 text-right font-mono ${ex.is_dead_outlier ? 'text-rose-600 font-bold' : ''}`}>
                          {ex.dead_pct}%
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          {ex.onboarded_count}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatINR(ex.first_bill_value)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{ex.qual_conv_pct}%</td>
                        <td className="px-2 py-2 text-right font-mono">{ex.repeat_90d_pct}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {leftTab === 'districts' && (
              <div className="p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/40 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-4 tabular-nums">
                    <span>
                      Vacant District Inquiries:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-300">
                        {payload.district_demand.vacant_inquiries}
                      </strong>
                    </span>
                    <span>
                      Already Booked Wasted Inquiries:{' '}
                      <strong className="text-rose-600 dark:text-rose-400">
                        {payload.district_demand.booked_inquiries}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportVacantCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  >
                    <Download className="size-3" />
                    Export Unserved Districts CSV
                  </button>
                </div>

                <table className="w-full text-[11px] border-collapse rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                  <thead className="bg-[#EBF2FC] dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 text-left">Vacant District Hotspot (≥3 Inquiries)</th>
                      <th className="px-2.5 py-2 text-right">Inquiries</th>
                      <th className="px-2.5 py-2 text-right">Unique Firms</th>
                      <th className="px-2.5 py-2 text-left">Top Source</th>
                      <th className="px-3 py-2 text-right">Pipeline Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {payload.district_demand.vacant_hotspots.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                          No vacant district hotspots with ≥3 inquiries in this date window.
                        </td>
                      </tr>
                    ) : (
                      payload.district_demand.vacant_hotspots.map((d) => (
                        <tr key={`${d.state}-${d.district}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <MapPin className="size-3 text-emerald-600 shrink-0" />
                            <span>{formatIndianLocationClean(null, d.district, d.state)}</span>
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                            {d.inquiry_count}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono">{d.unique_firms}</td>
                          <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300">{d.top_source}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">
                            {formatINR(d.pipeline_value)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {leftTab === 'funnel' && (
              <div className="p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Stage Velocity &amp; Step Conversion
                  </span>
                  <span className="rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800 dark:text-indigo-200 tabular-nums">
                    Weighted Closing Forecast (Est.): {formatINR(s.weighted_pipeline_forecast)}
                  </span>
                </div>

                <div className="h-[230px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={funnelChartData} layout="vertical" margin={{ top: 4, right: 28, left: 10, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis dataKey="name" type="category" width={92} tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(value: unknown, _name: unknown, props: any) => [
                          `${value} leads · Med ${props?.payload?.median_days ?? 0}d`,
                          'Count',
                        ]}
                      />
                      <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                        {funnelChartData.map((entry, idx) => (
                          <Cell key={entry.name} fill={FUNNEL_COLORS[idx % FUNNEL_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  {funnelChartData.map((f) => (
                    <div
                      key={f.name}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 text-[10.5px] tabular-nums"
                    >
                      <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{f.name}</p>
                      <p className="font-mono text-xs font-bold text-sky-700 dark:text-sky-300">{f.count}</p>
                      <p className="text-[9.5px] text-slate-500">Med {f.median_days}d</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 40% (5 cols): Dead-Lead Autopsy & Critical Action Radar */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col xl:h-[440px] overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3.5 pt-2.5 bg-slate-50/70 dark:bg-slate-800/35">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRightTab('autopsy')}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  rightTab === 'autopsy'
                    ? 'border-[#162338] dark:border-rose-400 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Dead Lead Autopsy ({payload.dead_autopsy.total_dead})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('radar')}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  rightTab === 'radar'
                    ? 'border-[#162338] dark:border-amber-400 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Critical Action Radar (
                {payload.critical_alerts.unresponsive_7x.length +
                  payload.critical_alerts.stalled_negotiations.length +
                  payload.critical_alerts.expiring_lpis.length}
                )
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {rightTab === 'autopsy' ? (
              <>
                {/* Automatic Anomaly Callout Badges */}
                {payload.dead_autopsy.price_skew_flag && (
                  <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2 text-[11px] text-rose-900 dark:text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="size-4 shrink-0 text-rose-600 mt-0.5" />
                    <div>
                      <span className="font-bold">Price-Skew Anomaly Detected:</span>{' '}
                      <strong>{payload.dead_autopsy.price_pct_of_commercial}%</strong> of Commercial Losses cite Rate/Price Mismatch (&gt;50% threshold). Audit exec Rate vs. MRP framing.
                    </div>
                  </div>
                )}

                {payload.by_executive.some((e) => e.is_dead_outlier) && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/85 dark:bg-amber-950/35 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <ShieldAlert className="size-4 shrink-0 text-amber-600 mt-0.5" />
                    <div>
                      <span className="font-bold">Executive Dead-Rate Outlier:</span>{' '}
                      {payload.by_executive
                        .filter((e) => e.is_dead_outlier)
                        .map((e) => `${e.executive} (${e.dead_pct}%)`)
                        .join(', ')}
                    </div>
                  </div>
                )}

                {/* 3 Bucket Chips + Legacy */}
                <div className="grid grid-cols-2 gap-2">
                  {DEAD_REASON_BUCKETS.map((b) => {
                    const count = payload.dead_autopsy.reasons
                      .filter((r) => r.category === b.category)
                      .reduce((sum, r) => sum + r.count, 0);
                    return (
                      <div
                        key={b.category}
                        className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold ${b.badgeClass}`}
                      >
                        <span className="truncate">{b.label}</span>
                        <span className="font-mono font-bold tabular-nums">{count}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Grouped Horizontal Bars */}
                <div className="space-y-2">
                  {payload.dead_autopsy.reasons.length === 0 ? (
                    <p className="text-center text-xs text-slate-400 py-8">
                      No Dead / Lost leads in this date window.
                    </p>
                  ) : (
                    payload.dead_autopsy.reasons.map((r) => {
                      const meta = getDeadReasonMeta(r.reason_code, r.category);
                      return (
                        <div key={`${r.category}-${r.reason_code}`} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {meta.label}
                            </span>
                            <span className="font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                              <strong>{r.count}</strong> ({r.pct}%)
                              {r.lost_lpi_value > 0 ? ` · -${formatINR(r.lost_lpi_value)}` : ''}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                r.category === 'commercial_loss'
                                  ? 'bg-rose-500'
                                  : r.category === 'eligibility'
                                    ? 'bg-indigo-500'
                                    : r.category === 'contact_junk'
                                      ? 'bg-amber-500'
                                      : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(4, r.pct))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3 text-xs">
                {/* 7x Unresponsive */}
                <div className="space-y-1.5">
                  <h4 className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center justify-between">
                    <span>Hit {payload.settings.unresponsive_streak_threshold}× Unresponsive</span>
                    <span>{payload.critical_alerts.unresponsive_7x.length}</span>
                  </h4>
                  {payload.critical_alerts.unresponsive_7x.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Zero leads hit the consecutive streak cap.</p>
                  ) : (
                    payload.critical_alerts.unresponsive_7x.slice(0, 5).map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-rose-200/80 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20 px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate text-[11.5px]">
                            {item.firm_name}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {formatIndianLocationClean(null, item.district, item.state)} ·{' '}
                            {item.executive} ·{' '}
                            <strong className="text-rose-600">
                              {item.consecutive_unanswered_streak}× missed
                            </strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleSendBreakupWa(item)}
                            className="inline-flex items-center gap-1 rounded bg-rose-600 hover:bg-rose-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <MessageSquare className="size-2.5" />
                            Breakup WA
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/leads/call-mode?leadId=${item.id}`)}
                            className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                          >
                            Open
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Stalled Negotiations */}
                <div className="space-y-1.5">
                  <h4 className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center justify-between">
                    <span>Negotiation Stalled &gt;{payload.settings.negotiation_stall_days}d</span>
                    <span>{payload.critical_alerts.stalled_negotiations.length}</span>
                  </h4>
                  {payload.critical_alerts.stalled_negotiations.slice(0, 5).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-amber-200/80 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate text-[11.5px]">
                          {item.firm_name}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {item.executive} · {item.days_in_stage}d in stage ·{' '}
                          {formatINR(item.lpi_total || item.expected_first_order_value || 0)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/leads/call-mode?leadId=${item.id}`)}
                        className="shrink-0 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                      >
                        Call
                      </button>
                    </div>
                  ))}
                </div>

                {/* Expiring LPIs */}
                {payload.critical_alerts.expiring_lpis.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-[10.5px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300 flex items-center justify-between">
                      <span>LPI Expiring ≤{payload.settings.lpi_expiry_warn_hours}h</span>
                      <span>{payload.critical_alerts.expiring_lpis.length}</span>
                    </h4>
                    {payload.critical_alerts.expiring_lpis.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-cyan-200/80 dark:border-cyan-900 bg-cyan-50/40 dark:bg-cyan-950/20 px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate text-[11.5px]">
                            {item.firm_name} · {item.latest_lpi_number}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {item.executive} · {formatINR(item.lpi_total || 0)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate(`/leads/proforma?leadId=${item.id}`)}
                          className="shrink-0 rounded border border-cyan-300 bg-white dark:bg-slate-900 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                        >
                          Open LPI
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* ZONE 4: BOXED SUPER-ADMIN MASTER LEAD EXPLORER (SERVER PAGINATED)     */}
      {/* ===================================================================== */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {/* Bucket Filter Pills + Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/35">
          <div className="flex flex-wrap items-center gap-1">
            {BUCKET_PILLS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setBucket(p.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  bucket === p.id
                    ? 'bg-[#162338] text-white dark:bg-emerald-600'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="size-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search firm, phone, code, district..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* Bulk Action Bar */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 dark:border-sky-900 bg-sky-50/90 dark:bg-sky-950/40 px-3.5 py-2 text-xs">
            <span className="font-bold text-sky-900 dark:text-sky-200 tabular-nums">
              {selectedIds.size} lead(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <select
                  value={bulkExecTarget}
                  onChange={(e) => setBulkExecTarget(e.target.value)}
                  className="rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold"
                >
                  <option value="">Select Executive...</option>
                  {executiveChoices.map((ex) => (
                    <option key={ex} value={ex}>
                      {ex}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkExecTarget}
                  onClick={() => void handleBulkReassign()}
                  className="rounded-lg bg-[#162338] text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                >
                  Bulk Reassign
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    setTransferModalLeads(
                      explorerRows
                        .filter((r) => selectedIds.has(r.id))
                        .map(explorerRowToLeadStub),
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                >
                  <ArrowRightLeft className="size-3" />
                  Transfer + Audit Note
                </button>
              </div>

              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkBreakupQueue()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
              >
                <MessageSquare className="size-3" />
                Breakup WhatsApp Queue
              </button>

              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkRetryPool()}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
              >
                <RotateCcw className="size-3" />
                Move to Retry Pool
              </button>
            </div>
          </div>
        )}

        {/* Table Body (max-h-[450px], Sticky #EBF2FC Header, Zero Horizontal Scroll >=1280px) */}
        <div className="max-h-[450px] overflow-y-auto overflow-x-hidden">
          <table className="w-full table-fixed text-[11px] border-collapse">
            <thead className="sticky top-0 z-10 bg-[#EBF2FC] dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="w-8 px-2.5 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={
                      explorerRows.length > 0 &&
                      explorerRows.every((r) => selectedIds.has(r.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(explorerRows.map((r) => r.id)));
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                  />
                </th>
                <th className="w-[19%] px-2 py-2 text-left">Lead / Firm &amp; Territory</th>
                <th className="w-[10%] px-2 py-2 text-left">Source</th>
                <th className="w-[10%] px-2 py-2 text-left">Executive</th>
                <th className="w-[11%] px-2 py-2 text-left">DL &amp; District</th>
                <th className="w-[11%] px-2 py-2 text-left">Stage &amp; Age</th>
                <th className="w-[11%] px-2 py-2 text-left">Call Streak</th>
                <th className="w-[11%] px-2 py-2 text-right">LPI / 1st Bill ₹</th>
                <th className="w-[10%] px-2 py-2 text-left">Dead Reason / Note</th>
                <th className="w-[7%] px-2.5 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {loadingExplorer ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-xs text-slate-400">
                    Loading company leads...
                  </td>
                </tr>
              ) : explorerRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-400">
                    {!isDemoMode && rpcDiagnostic ? (
                      <div className="mx-auto max-w-xl rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/75 dark:bg-rose-950/30 px-4 py-3 text-left text-rose-900 dark:text-rose-200 space-y-1">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="size-3.5 text-rose-600 shrink-0" />
                          <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {rpcDiagnostic.code}
                          </span>
                          <span className="font-semibold text-xs">{rpcDiagnostic.message}</span>
                        </div>
                        {rpcDiagnostic.isMissingMigration && (
                          <p className="text-[11px] text-rose-700 dark:text-rose-300 pl-5">
                            Run <code className="font-mono font-semibold">migration_phase11f_super_admin_lead_intelligence.sql</code> once in Supabase SQL Editor.
                          </p>
                        )}
                        {(rpcDiagnostic.hint || rpcDiagnostic.details) && (
                          <p className="font-mono text-[10px] text-rose-700/85 dark:text-rose-300/85 pl-5 break-words">
                            {[rpcDiagnostic.hint, rpcDiagnostic.details].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    ) : (
                      'No leads match the selected filters & bucket.'
                    )}
                  </td>
                </tr>
              ) : (
                explorerRows.map((row) => {
                  const checked = selectedIds.has(row.id);
                  const deadLabel =
                    row.stage === 'Lost'
                      ? getDeadReasonMeta(row.dead_reason_code, row.dead_reason_category).label
                      : null;
                  const streak = row.consecutive_unanswered_streak || 0;
                  const threshold = payload.settings.unresponsive_streak_threshold;

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(row.id);
                            else next.delete(row.id);
                            setSelectedIds(next);
                          }}
                        />
                      </td>
                      <td className="px-2 py-2 truncate">
                        <p className="font-semibold text-slate-900 dark:text-white truncate" title={row.firm_name}>
                          {row.firm_name}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {formatIndianLocationClean(row.city_town, row.district, row.state)} ·{' '}
                          <span className="font-mono">{row.lead_code}</span>
                        </p>
                      </td>
                      <td className="px-2 py-2 truncate">
                        <p className="font-medium truncate">{row.source}</p>
                        {(row.meta_campaign_name || row.campaign_name) && (
                          <p className="text-[10px] text-slate-400 truncate">
                            {row.meta_campaign_name || row.campaign_name}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-2 truncate font-medium">
                        <span className={row.executive === 'Unassigned' ? 'text-amber-600 font-bold' : ''}>
                          {row.executive}
                        </span>
                      </td>
                      <td className="px-2 py-2 truncate">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                            row.is_booked_district
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          }`}
                        >
                          {row.is_booked_district ? 'Booked' : 'Vacant'}
                        </span>
                        <p className="text-[9.5px] text-slate-500 truncate mt-0.5">
                          {row.license_readiness === 'Verified 20B/21B + GST' ? 'DL Verified' : 'DL Pending'}
                        </p>
                      </td>
                      <td className="px-2 py-2 truncate">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                            row.stage === 'Converted'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : row.stage === 'Lost'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          {row.stage === 'Lost' ? 'Dead / Lost' : formatLeadStageLabel(row.stage)}
                        </span>
                        <p className="text-[9.5px] text-slate-400 mt-0.5">
                          {row.days_old}d old · {row.days_in_stage}d stg
                        </p>
                      </td>
                      <td className="px-2 py-2 truncate">
                        {streak >= threshold ? (
                          <span className="inline-flex items-center rounded bg-rose-100 dark:bg-rose-950/50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                            {streak}× Missed
                          </span>
                        ) : streak > 0 ? (
                          <span className="inline-flex items-center rounded bg-amber-100 dark:bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                            {streak}× Missed
                          </span>
                        ) : row.last_connected_at ? (
                          <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium">
                            Reset · Connected
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right truncate font-mono">
                        {row.first_bill_amount > 0 ? (
                          <>
                            <p className="font-bold text-emerald-700 dark:text-emerald-300">
                              {formatINR(row.first_bill_amount)}
                            </p>
                            <p className="text-[9px] text-slate-500">
                              {row.first_bill_source === 'proforma_conversion' ? 'Prov. LPI' : 'Marg Final'}
                            </p>
                          </>
                        ) : row.lpi_total > 0 ? (
                          <>
                            <p className="font-semibold text-cyan-700 dark:text-cyan-300">
                              {formatINR(row.lpi_total)}
                            </p>
                            <p className="text-[9px] text-slate-400 truncate">{row.lpi_number}</p>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2 truncate" title={deadLabel || row.dead_note || row.demand_notes || ''}>
                        {deadLabel ? (
                          <p className="font-medium text-rose-700 dark:text-rose-300 truncate">{deadLabel}</p>
                        ) : (
                          <p className="text-slate-500 truncate">{row.demand_notes || row.last_call_disposition || '—'}</p>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {row.stage === 'Lost' && (
                            <button
                              type="button"
                              onClick={() => setReactivateModalLead(explorerRowToLeadStub(row))}
                              title="Reactivate Lead from Dead Vault"
                              className="rounded bg-emerald-600 hover:bg-emerald-700 p-1 text-white cursor-pointer"
                            >
                              <RotateCcw className="size-3" />
                            </button>
                          )}
                          {row.stage !== 'Converted' && (
                            <button
                              type="button"
                              onClick={() => setTransferModalLeads([explorerRowToLeadStub(row)])}
                              title="Transfer Lead to Another Executive"
                              className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 p-1 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <ArrowRightLeft className="size-3" />
                            </button>
                          )}
                          {streak >= threshold && row.stage !== 'Lost' && row.stage !== 'Converted' && (
                            <button
                              type="button"
                              onClick={() => void handleSendBreakupWa(row)}
                              title="Send 8th-Touch Breakup WhatsApp"
                              className="rounded bg-rose-600 hover:bg-rose-700 p-1 text-white cursor-pointer"
                            >
                              <MessageSquare className="size-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => navigate(`/leads/call-mode?leadId=${row.id}`)}
                            title="Open Lead in Call Mode"
                            className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 p-1 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <ExternalLink className="size-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Server Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 px-3.5 py-2 text-[11px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-300">
            Showing{' '}
            <strong>
              {explorerTotal === 0 ? 0 : page * EXPLORER_PAGE_SIZE + 1}–
              {Math.min((page + 1) * EXPLORER_PAGE_SIZE, explorerTotal)}
            </strong>{' '}
            of <strong>{explorerTotal}</strong> leads
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span className="px-2 font-mono text-slate-500">
              Page {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Modals & Drawers */}
      <IntelligenceSettingsModal
        open={settingsModalOpen}
        settings={payload.settings}
        adSpendBySource={adSpendMap}
        monthStartYmd={spendMonthYmd}
        onChangeMonth={setSpendMonthYmd}
        onSaveSettings={handleSaveSettings}
        onSaveAdSpend={handleSaveAdSpend}
        onClose={() => setSettingsModalOpen(false)}
      />

      <AiFunnelBriefDrawer
        open={briefDrawerOpen}
        loading={briefLoading}
        brief={briefText}
        sourceMode={briefSource}
        modelUsed={briefModelUsed}
        dateRangeLabel={dateBounds.label}
        onRegenerate={() => void handleOpenBrief(true)}
        onClose={() => setBriefDrawerOpen(false)}
      />

      <TransferLeadsModal
        isOpen={transferModalLeads.length > 0}
        leadsToTransfer={transferModalLeads}
        onClose={() => setTransferModalLeads([])}
        onTransferred={() => {
          setSelectedIds(new Set());
          setReloadNonce((n) => n + 1);
        }}
      />

      <ReactivateDeadLeadModal
        isOpen={Boolean(reactivateModalLead)}
        lead={reactivateModalLead}
        onClose={() => setReactivateModalLead(null)}
        onReactivated={() => setReloadNonce((n) => n + 1)}
      />
    </div>
  );
};

export default SuperAdminLeadIntelligencePage;
