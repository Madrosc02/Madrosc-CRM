import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Columns3,
  Download,
  ExternalLink,
  FileText,
  IndianRupee,
  Mail,
  MessageCircle,
  PackageCheck,
  PackageSearch,
  Pencil,
  Phone,
  Printer,
  Repeat,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatINR } from '../lib/currencyFormat';
import { openPurchaseOrderPrintWindow } from '../lib/purchaseOrderPrint';
import { exportFilteredPosToXlsx } from '../lib/poRegisterExport';
import { usePurchaseVaultData } from '../hooks/usePurchaseVaultData';
import { useCanonicalProducts } from '../hooks/useCanonicalProducts';
import type { PurchaseOrder } from '../types/purchase';
import {
  ACTIVE_PIPELINE_STAGES,
  addDaysToIsoDate,
  daysSinceDate,
  formatTelUrl,
  formatWhatsAppUrl,
  getCurrentIndianFyBounds,
  isArrivingWithinDays,
  isDateInCurrentMonth,
  isPoClosed,
  isPoDelivered,
  isPoOverdue,
  SHORT_STAGE_LABELS,
} from '../utils/purchaseNormalization';
import { PurchaseHeaderBar } from '../components/purchase/PurchaseHeaderBar';
import { SharedPoBuilderModal } from '../components/purchase/SharedPoBuilderModal';
import { OrderControlDrawer } from '../components/purchase/OrderControlDrawer';
import { GrnProductSyncModal } from '../components/purchase/GrnProductSyncModal';
import { ManualPoModal } from '../components/purchase/ManualPoModal';
import { PurchaseRegisterImporterModal } from '../components/purchase/PurchaseRegisterImporterModal';
import { ManufacturerModal } from '../components/purchase/ManufacturerModal';

type OrdersSubView = 'active' | 'overdue' | 'delivered' | 'reorder' | 'deleted';

const PO_COLUMNS_STORAGE_KEY = 'madrosc_po_cols_v2';

interface PoColumnPrefs {
  rateMrp: boolean;
  etaAging: boolean;
  cylinderRemark: boolean;
  followUp: boolean;
  eway: boolean;
}

const DEFAULT_COL_PREFS: PoColumnPrefs = {
  rateMrp: true,
  etaAging: true,
  cylinderRemark: true,
  followUp: false,
  eway: false,
};

function getLocalTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function formatReadablePoDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function normBrandKey(s: string | null | undefined): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isCompositionLong(comp: string): boolean {
  const plusCount = (comp.match(/\+/g) || []).length;
  return comp.length > 55 || plusCount >= 3;
}

function loadPoColumnPrefs(): PoColumnPrefs {
  try {
    const raw = localStorage.getItem(PO_COLUMNS_STORAGE_KEY);
    if (!raw) return DEFAULT_COL_PREFS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_COL_PREFS, ...parsed };
  } catch {
    return DEFAULT_COL_PREFS;
  }
}

const STAGE_PROGRESS: Record<string, number> = {
  'PO Issued': 14,
  'Confirmed on Mail': 28,
  'Artwork & Cylinder Pending': 40,
  'Artwork Approved': 54,
  'Under Production': 70,
  'QC / COA Ready': 84,
  'Dispatched / Bilty': 93,
  'GRN Received in Marg': 100,
  Cancelled: 0,
};

function getStageBadgeClass(stage: string): string {
  switch (stage) {
    case 'GRN Received in Marg':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300';
    case 'Dispatched / Bilty':
      return 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-900/40 dark:text-teal-300';
    case 'QC / COA Ready':
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-900/40 dark:text-sky-300';
    case 'Under Production':
      return 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300';
    case 'Artwork Approved':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-900/40 dark:text-indigo-300';
    case 'Artwork & Cylinder Pending':
    case 'PO Issued':
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-300';
    case 'Cancelled':
      return 'bg-slate-200 text-slate-600 border-slate-300';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-muted dark:text-foreground';
  }
}

export const PurchasePage: React.FC = () => {
  const { user, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    String(user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const {
    manufacturers,
    approvals,
    purchaseOrders,
    loading,
    schemaMissing,
    poSchemaMissing,
    stagedItems,
    activeOrdersCount,
    activeVendorsCount,
    fetchData,
    clearStagedForManufacturer,
    clearAllStaged,
  } = usePurchaseVaultData();

  // Table sub-view & filters
  const [subView, setSubView] = useState<OrdersSubView>('active');
  const [stageFilter, setStageFilter] = useState<string>('');
  const [mfgFilter, setMfgFilter] = useState<string>('');
  const [orderTypeFilter, setOrderTypeFilter] = useState<string>('');
  const [paymentFilter, setPaymentFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [preProdOnly, setPreProdOnly] = useState(false);
  const [arrivingOnly, setArrivingOnly] = useState(false);
  const [followUpDueOnly, setFollowUpDueOnly] = useState(false);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [colPrefs, setColPrefs] = useState<PoColumnPrefs>(() => loadPoColumnPrefs());
  const [expandedSaltPoIds, setExpandedSaltPoIds] = useState<Set<string>>(() => new Set());
  const [openRemarkPoId, setOpenRemarkPoId] = useState<string | null>(null);
  const [openItemsPoId, setOpenItemsPoId] = useState<string | null>(null);
  const { products: canonicalProducts } = useCanonicalProducts();

  const toggleSaltExpand = (poId: string) => {
    setExpandedSaltPoIds((prev) => {
      const next = new Set(prev);
      if (next.has(poId)) next.delete(poId);
      else next.add(poId);
      return next;
    });
  };

  const toggleColPref = (key: keyof PoColumnPrefs) => {
    setColPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(PO_COLUMNS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const manufacturerById = useMemo(() => {
    const map = new Map<string, (typeof manufacturers)[number]>();
    for (const m of manufacturers) {
      map.set(m.id, m);
    }
    return map;
  }, [manufacturers]);

  const productByBrandKey = useMemo(() => {
    const map = new Map<string, { franchiseRate: number; mrp: number; composition: string }>();
    for (const p of canonicalProducts) {
      const key = normBrandKey(p.brandName);
      if (!key) continue;
      const franchiseRate = Number((p as any).purchaseRate || (p as any).ptr || 0);
      map.set(key, {
        franchiseRate,
        mrp: Number(p.mrp) || 0,
        composition: String(p.composition || '').trim(),
      });
    }
    return map;
  }, [canonicalProducts]);

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  // Modals & Drawers
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poModalSubView, setPoModalSubView] = useState<'builder' | 'tracker' | 'reorder'>('builder');
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [repeatPo, setRepeatPo] = useState<PurchaseOrder | null>(null);
  const [deleteTargetPo, setDeleteTargetPo] = useState<PurchaseOrder | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingPo, setDeletingPo] = useState(false);

  // Phase 7E: Manual PO Entry & Historical PO Master Excel Importer
  const [manualPoOpen, setManualPoOpen] = useState(false);
  const [importerOpen, setImporterOpen] = useState(false);
  const [quickMfgModalOpen, setQuickMfgModalOpen] = useState(false);
  const [newlyCreatedMfgId, setNewlyCreatedMfgId] = useState<string | null>(null);

  const selectedPo = useMemo(
    () => purchaseOrders.find((p) => p.id === selectedPoId) || null,
    [purchaseOrders, selectedPoId],
  );

  // Separate non-deleted & deleted POs
  const livePos = useMemo(
    () => purchaseOrders.filter((po) => !po.deleted_at),
    [purchaseOrders],
  );
  const deletedPos = useMemo(
    () => purchaseOrders.filter((po) => Boolean(po.deleted_at)),
    [purchaseOrders],
  );

  // Non-cancelled active KPI base
  const nonCancelledPos = useMemo(
    () => livePos.filter((po) => po.production_stage !== 'Cancelled'),
    [livePos],
  );

  const fyBounds = useMemo(() => getCurrentIndianFyBounds(), []);

  // Section 1: 6 Executive KPIs
  const kpis = useMemo(() => {
    const openPos = nonCancelledPos.filter((po) => !isPoClosed(po.production_stage));
    const newCount = openPos.filter((po) => po.order_type === 'New Order').length;
    const repeatCount = openPos.filter((po) => po.order_type !== 'New Order').length;
    const activeValue = openPos.reduce((s, po) => s + (Number(po.grand_total) || 0), 0);
    const totalAdvance = openPos.reduce((s, po) => s + (Number(po.advance_paid) || 0), 0);
    const totalBalance = Math.max(0, activeValue - totalAdvance);

    const preProdStages = new Set(['PO Issued', 'Confirmed on Mail', 'Artwork & Cylinder Pending']);
    const pendingMailArtwork = openPos.filter((po) => preProdStages.has(po.production_stage)).length;
    const overduePos = openPos.filter((po) => isPoOverdue(po).overdue);
    const arrivingPos = openPos.filter((po) => isArrivingWithinDays(po, 14));
    const arrivingValue = arrivingPos.reduce((s, po) => s + (Number(po.grand_total) || 0), 0);

    const mtdSpend = nonCancelledPos
      .filter((po) => isDateInCurrentMonth(po.po_date))
      .reduce((s, po) => s + (Number(po.grand_total) || 0), 0);
    const fySpend = nonCancelledPos
      .filter((po) => po.po_date >= fyBounds.startIso && po.po_date <= fyBounds.endIso)
      .reduce((s, po) => s + (Number(po.grand_total) || 0), 0);

    const deliveredCount = nonCancelledPos.filter((po) => isPoDelivered(po.production_stage)).length;

    return {
      openCount: openPos.length,
      newCount,
      repeatCount,
      activeValue,
      totalAdvance,
      totalBalance,
      pendingMailArtwork,
      overdueCount: overduePos.length,
      arrivingCount: arrivingPos.length,
      arrivingValue,
      mtdSpend,
      fySpend,
      deliveredCount,
    };
  }, [nonCancelledPos, fyBounds]);

  // Section 2 Left: Production Stage Pipeline stats
  const pipelineStats = useMemo(() => {
    const openPos = nonCancelledPos.filter((po) => !isPoClosed(po.production_stage));
    return ACTIVE_PIPELINE_STAGES.map((stage) => {
      const matching = openPos.filter((po) => po.production_stage === stage);
      const value = matching.reduce((s, po) => s + (Number(po.grand_total) || 0), 0);
      return { stage, label: SHORT_STAGE_LABELS[stage] || stage, count: matching.length, value };
    });
  }, [nonCancelledPos]);

  // Section 2 Right: Top 5 Active Manufacturers by Exposure
  const topExposureVendors = useMemo(() => {
    const openPos = nonCancelledPos.filter((po) => !isPoClosed(po.production_stage));
    const map = new Map<
      string,
      { id: string; name: string; value: number; count: number; hasAlert: boolean }
    >();
    for (const po of openPos) {
      const id = po.manufacturer_id;
      const name = po.manufacturer_snapshot?.manufacturer_name || 'Unknown Plant';
      const entry = map.get(id) || { id, name, value: 0, count: 0, hasAlert: false };
      entry.value += Number(po.grand_total) || 0;
      entry.count += 1;
      if (
        isPoOverdue(po).overdue ||
        (po.manufacturer_snapshot?.schedule_m_status &&
          po.manufacturer_snapshot.schedule_m_status !== 'Verified Compliant')
      ) {
        entry.hasAlert = true;
      }
      map.set(id, entry);
    }
    const list = Array.from(map.values()).sort((a, b) => b.value - a.value).slice(0, 5);
    const maxVal = list[0]?.value || 1;
    return list.map((item) => ({ ...item, pct: Math.max(6, Math.round((item.value / maxVal) * 100)) }));
  }, [nonCancelledPos]);

  const followUpDueCount = useMemo(
    () =>
      nonCancelledPos.filter(
        (po) =>
          !isPoClosed(po.production_stage) &&
          po.next_follow_up_date &&
          po.next_follow_up_date <= todayIso,
      ).length,
    [nonCancelledPos, todayIso],
  );

  const resetTableFilters = () => {
    setStageFilter('');
    setMfgFilter('');
    setOrderTypeFilter('');
    setPaymentFilter('');
    setSearchQuery('');
    setPreProdOnly(false);
    setArrivingOnly(false);
    setFollowUpDueOnly(false);
  };

  // Filtered Orders for Section 3 Master Table
  const filteredOrders = useMemo(() => {
    const preProdStages = new Set(['PO Issued', 'Confirmed on Mail', 'Artwork & Cylinder Pending']);
    let base: PurchaseOrder[] = [];
    if (subView === 'deleted') {
      base = deletedPos;
    } else if (subView === 'delivered') {
      base = nonCancelledPos.filter((po) => isPoDelivered(po.production_stage));
    } else if (subView === 'overdue') {
      base = nonCancelledPos.filter(
        (po) => !isPoClosed(po.production_stage) && isPoOverdue(po).overdue,
      );
    } else {
      base = nonCancelledPos.filter((po) => !isPoClosed(po.production_stage));
    }

    const q = searchQuery.trim().toLowerCase();
    return base.filter((po) => {
      if (stageFilter && po.production_stage !== stageFilter) return false;
      if (mfgFilter && po.manufacturer_id !== mfgFilter) return false;
      if (orderTypeFilter && po.order_type !== orderTypeFilter) return false;
      if (paymentFilter && (po.payment_status || 'Unpaid') !== paymentFilter) return false;
      if (preProdOnly && !preProdStages.has(po.production_stage)) return false;
      if (arrivingOnly && !isArrivingWithinDays(po, 14)) return false;
      if (followUpDueOnly && (!po.next_follow_up_date || po.next_follow_up_date > todayIso)) {
        return false;
      }
      if (q) {
        const itemsText = (po.items || [])
          .map((i) => `${i.brand_name} ${i.composition}`)
          .join(' ');
        const hay = `${po.po_number} ${po.manufacturer_snapshot?.manufacturer_name || ''} ${itemsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    subView,
    deletedPos,
    nonCancelledPos,
    stageFilter,
    mfgFilter,
    orderTypeFilter,
    paymentFilter,
    preProdOnly,
    arrivingOnly,
    followUpDueOnly,
    todayIso,
    searchQuery,
  ]);

  const visibleTotals = useMemo(() => {
    const totalValue = filteredOrders.reduce((s, po) => s + (Number(po.grand_total) || 0), 0);
    const totalAdvance = filteredOrders.reduce((s, po) => s + (Number(po.advance_paid) || 0), 0);
    const totalBalance = Math.max(0, totalValue - totalAdvance);
    return { count: filteredOrders.length, totalValue, totalAdvance, totalBalance };
  }, [filteredOrders]);

  const visibleColCount = useMemo(() => {
    let n = 6; // Sticky Left PO#, Brand/Composition, Mfg/Contact, Total/Balance, Stage/Checkpoints, Sticky Right Actions
    if (colPrefs.rateMrp) n += 1;
    if (colPrefs.etaAging) n += 1;
    if (colPrefs.cylinderRemark) n += 1;
    if (colPrefs.followUp) n += 1;
    if (colPrefs.eway) n += 1;
    return n;
  }, [colPrefs]);

  const handleSoftDelete = async () => {
    if (!deleteTargetPo || !isSuperAdmin) return;
    setDeletingPo(true);
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          deleted_at: new Date().toISOString(),
          deleted_by: user?.id ?? null,
          delete_reason: deleteReason.trim() || 'Soft-deleted by Super Admin',
        })
        .eq('id', deleteTargetPo.id);
      if (error) throw error;
      addToast(`Moved ${deleteTargetPo.po_number} to Deleted POs.`, 'success');
      setDeleteTargetPo(null);
      setDeleteReason('');
      void fetchData();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to delete PO.', 'error');
    } finally {
      setDeletingPo(false);
    }
  };

  const handleRestorePo = async (po: PurchaseOrder) => {
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({ deleted_at: null, deleted_by: null, delete_reason: null })
        .eq('id', po.id);
      if (error) throw error;
      addToast(`Restored PO ${po.po_number}.`, 'success');
      void fetchData();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to restore PO.', 'error');
    }
  };

  const openPoBuilder = (opts?: {
    subView?: 'builder' | 'reorder';
    editPo?: PurchaseOrder | null;
    repeatPo?: PurchaseOrder | null;
  }) => {
    setPoModalSubView(opts?.subView || 'builder');
    setEditingPo(opts?.editPo || null);
    setRepeatPo(opts?.repeatPo || null);
    setPoModalOpen(true);
  };

  const hasActiveFilter = Boolean(
    stageFilter ||
      mfgFilter ||
      orderTypeFilter ||
      paymentFilter ||
      preProdOnly ||
      arrivingOnly ||
      followUpDueOnly ||
      searchQuery,
  );

  return (
    <div className="space-y-5 pb-20">
      <PurchaseHeaderBar
        mode="orders"
        activeOrdersCount={activeOrdersCount}
        vendorsCount={activeVendorsCount}
        approvalsCount={approvals.length}
        loading={loading}
        onRefresh={() => void fetchData()}
        onGeneratePo={() => openPoBuilder({ subView: 'builder' })}
        onLogManualPo={() => setManualPoOpen(true)}
        onImportPoRegister={() => setImporterOpen(true)}
      />

      {schemaMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required</p>
            <p className="mt-0.5">
              Run <code className="font-mono font-semibold">supabase/migrations/migration_phase7a_purchase_foundation.sql</code> and{' '}
              <code className="font-mono font-semibold">migration_phase7d_purchase_control_tower.sql</code> in Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {/* Section 1: 6 Click-to-Filter Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
          }}
          className="text-left rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm hover:border-blue-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Active Orders</span>
            <ClipboardList className="size-4 text-slate-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-foreground tabular-nums">
            {kpis.openCount}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
            {kpis.newCount} New · {kpis.repeatCount} Repeat
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
          }}
          className="text-left rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm hover:border-blue-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Active Order Value</span>
            <IndianRupee className="size-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900 dark:text-foreground tabular-nums truncate">
            {formatINR(kpis.activeValue)}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-slate-500 tabular-nums truncate">
            Adv: {formatINR(kpis.totalAdvance)} · Bal: {formatINR(kpis.totalBalance)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
            setPreProdOnly(true);
          }}
          className={`text-left rounded-xl border p-3.5 shadow-sm transition-colors cursor-pointer ${
            kpis.pendingMailArtwork > 0
              ? 'border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-950/25'
              : 'border-slate-200 dark:border-border bg-white dark:bg-card'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Pending Mail / Art</span>
            <Mail className="size-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
            {kpis.pendingMailArtwork}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-slate-500">
            Pre-production bottleneck
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('overdue');
          }}
          className={`text-left rounded-xl border p-3.5 shadow-sm transition-colors cursor-pointer ${
            kpis.overdueCount > 0
              ? 'border-rose-300 bg-rose-50/70 dark:border-rose-500/50 dark:bg-rose-950/25'
              : 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-500/40 dark:bg-emerald-950/15'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Overdue / &gt;60d</span>
            <AlertTriangle
              className={`size-4 ${kpis.overdueCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}
            />
          </div>
          <div
            className={`mt-1.5 text-xl font-extrabold tabular-nums ${
              kpis.overdueCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {kpis.overdueCount > 0 ? `${kpis.overdueCount} Critical` : 'All On Track'}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-slate-500">
            Artwork &gt;60d or past ETA
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
            setArrivingOnly(true);
          }}
          className="text-left rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/40 dark:bg-teal-950/20 p-3.5 shadow-sm hover:border-teal-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Arriving Next 14d</span>
            <CalendarClock className="size-4 text-teal-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">
            {kpis.arrivingCount}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-teal-700/80 dark:text-teal-400 tabular-nums">
            {formatINR(kpis.arrivingValue)} in-bound
          </div>
        </button>

        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>{fyBounds.label} / MTD Spend</span>
            <TrendingUp className="size-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900 dark:text-foreground tabular-nums truncate">
            {formatINR(kpis.fySpend)}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
            MTD: {formatINR(kpis.mtdSpend)}
          </div>
        </div>
      </div>

      {/* Section 2: Interactive Visual Intelligence Row (65% / 35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 65%: Interactive Production Stage Pipeline */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
              Interactive Production Stage Pipeline
            </h2>
            {stageFilter && (
              <button
                type="button"
                onClick={() => setStageFilter('')}
                className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
              >
                Clear stage filter
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
            {pipelineStats.map((st, idx) => {
              const active = stageFilter === st.stage;
              return (
                <button
                  key={st.stage}
                  type="button"
                  onClick={() => {
                    setSubView('active');
                    setStageFilter(active ? '' : st.stage);
                  }}
                  className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-500 dark:bg-blue-950/40'
                      : st.count > 0
                        ? 'border-slate-200 bg-slate-50/70 hover:border-blue-300 dark:border-border dark:bg-muted/30'
                        : 'border-slate-100 bg-slate-50/30 opacity-70 dark:border-border/60'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                    <span>0{idx + 1}</span>
                    {st.count > 0 && (
                      <span className="size-1.5 rounded-full bg-blue-600" />
                    )}
                  </div>
                  <div className="mt-1 text-[10.5px] font-bold text-slate-700 dark:text-foreground leading-tight min-h-[26px]">
                    {st.label}
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                    {st.count}
                  </div>
                  <div className="text-[9.5px] font-semibold text-slate-500 tabular-nums truncate">
                    {formatINR(st.value)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 35%: Top 5 Active Manufacturers by Exposure */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
              Top Active Manufacturers (₹ Exposure)
            </h2>
            {mfgFilter && (
              <button
                type="button"
                onClick={() => setMfgFilter('')}
                className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          {topExposureVendors.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No active manufacturer exposure yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {topExposureVendors.map((v) => {
                const active = mfgFilter === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSubView('active');
                      setMfgFilter(active ? '' : v.id);
                    }}
                    className={`w-full text-left rounded-lg p-1.5 transition-colors cursor-pointer ${
                      active ? 'bg-blue-50 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-muted/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-foreground truncate">
                        {v.hasAlert && (
                          <span
                            className="size-2 rounded-full bg-rose-500 shrink-0"
                            title="Has overdue PO or unverified Schedule M"
                          />
                        )}
                        <span className="truncate">{v.name}</span>
                      </span>
                      <span className="font-bold text-slate-900 dark:text-foreground tabular-nums shrink-0">
                        {formatINR(v.value)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${v.hasAlert ? 'bg-rose-500' : 'bg-[#0F172A] dark:bg-blue-500'}`}
                          style={{ width: `${v.pct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 tabular-nums w-12 text-right">
                        {v.count} PO{v.count === 1 ? '' : 's'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Live Current Orders Command Workspace */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden">
        {/* Sub-views & Filters */}
        <div className="border-b border-slate-200 dark:border-border p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'active', label: `Current Active Orders (${kpis.openCount})` },
                  { id: 'overdue', label: `Overdue >60d (${kpis.overdueCount})` },
                  { id: 'delivered', label: `Delivered / GRN History (${kpis.deliveredCount})` },
                ] as { id: OrdersSubView; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    subView === tab.id
                      ? tab.id === 'overdue' && kpis.overdueCount > 0
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#0F172A] text-white dark:bg-primary'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-muted dark:text-muted-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => openPoBuilder({ subView: 'reorder' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <PackageSearch className="size-3.5" />
                Marg Reorder Queue
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubView('active');
                  setFollowUpDueOnly((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  followUpDueOnly
                    ? 'border-amber-500 bg-amber-500 text-white'
                    : followUpDueCount > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Clock className="size-3.5" />
                Follow-Up Due Today ({followUpDueCount})
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setSubView('deleted')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    subView === 'deleted'
                      ? 'bg-rose-700 text-white'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-muted'
                  }`}
                >
                  Deleted POs ({deletedPos.length})
                </button>
              )}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetTableFilters}
                className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO #, Manufacturer, Brand, or Composition..."
                className="w-full rounded-lg border border-slate-200 dark:border-border bg-slate-50 dark:bg-background pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            <select
              value={mfgFilter}
              onChange={(e) => setMfgFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2.5 py-1.5 text-xs"
            >
              <option value="">All Manufacturers</option>
              {manufacturers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.manufacturer_name}
                </option>
              ))}
            </select>

            <select
              value={orderTypeFilter}
              onChange={(e) => setOrderTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2.5 py-1.5 text-xs"
            >
              <option value="">All Types</option>
              <option value="New Order">New Order</option>
              <option value="Repeat Order">Repeat Order</option>
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2.5 py-1.5 text-xs"
            >
              <option value="">All Payment Status</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Advance Paid">Advance Paid</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Fully Paid">Fully Paid</option>
            </select>

            <div className="relative">
              <button
                type="button"
                onClick={() => setColumnsMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-foreground hover:bg-slate-50 cursor-pointer"
              >
                <Columns3 className="size-3.5" /> Columns
              </button>
              {columnsMenuOpen && (
                <div className="absolute right-0 mt-1.5 z-40 w-60 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-2.5 shadow-xl space-y-1.5 text-xs">
                  <div className="flex items-center justify-between px-1.5 pb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Customize PO Sheet
                    </span>
                    <button
                      type="button"
                      onClick={() => setColumnsMenuOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.rateMrp}
                      onChange={() => toggleColPref('rateMrp')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Purchase Rate &amp; MRP
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.etaAging}
                      onChange={() => toggleColPref('etaAging')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Expected Delivery (ETA) &amp; Aging
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.cylinderRemark}
                      onChange={() => toggleColPref('cylinderRemark')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Cylinder / Inv &amp; Last Remark
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.followUp}
                      onChange={() => toggleColPref('followUp')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Next Follow-Up
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.eway}
                      onChange={() => toggleColPref('eway')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    E-Way Bill / Bilty
                  </label>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                exportFilteredPosToXlsx(filteredOrders);
                addToast(`Exported ${filteredOrders.length} PO(s) to Excel (.xlsx).`, 'success');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-xs font-bold text-emerald-800 cursor-pointer"
            >
              <Download className="size-3.5" /> Export (.xlsx)
            </button>
          </div>
        </div>

        {/* MNC Boxed Scrollable PO Sheet with Sticky Soft Header, Edge Columns & Totals Footer */}
        <div className="max-h-[68vh] min-h-[420px] overflow-auto">
          <table className="w-full min-w-[1380px] border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-20 bg-[#EEF3FB] text-[#1E3A5F] text-[11px] font-semibold uppercase tracking-wider dark:bg-slate-800/95 dark:text-slate-200">
              <tr>
                <th className="sticky left-0 top-0 z-30 min-w-[138px] border-b-2 border-[#CBD9F0] bg-[#EEF3FB] px-3.5 py-3 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] dark:border-slate-700 dark:bg-slate-800">
                  PO # &amp; Date
                </th>
                <th className="min-w-[260px] max-w-[330px] border-b-2 border-[#CBD9F0] px-3 py-3 dark:border-slate-700">
                  Brand, Packing &amp; Composition
                </th>
                <th className="min-w-[210px] max-w-[240px] border-b-2 border-[#CBD9F0] px-3 py-3 dark:border-slate-700">
                  Manufacturer &amp; Contact
                </th>
                {colPrefs.rateMrp && (
                  <th className="min-w-[140px] border-b-2 border-[#CBD9F0] px-3 py-3 text-right dark:border-slate-700">
                    Rate &amp; MRP
                  </th>
                )}
                <th className="min-w-[152px] border-b-2 border-[#CBD9F0] px-3 py-3 text-right dark:border-slate-700">
                  Total Value &amp; Balance
                </th>
                <th className="min-w-[172px] border-b-2 border-[#CBD9F0] px-3 py-3 dark:border-slate-700">
                  Stage &amp; Checkpoints
                </th>
                {colPrefs.etaAging && (
                  <th className="min-w-[148px] border-b-2 border-[#CBD9F0] px-3 py-3 dark:border-slate-700">
                    ETA &amp; Aging
                  </th>
                )}
                {colPrefs.cylinderRemark && (
                  <th className="min-w-[175px] max-w-[215px] border-b-2 border-[#CBD9F0] px-3 py-3 dark:border-slate-700">
                    Cylinder / Inv &amp; Remark
                  </th>
                )}
                {colPrefs.followUp && (
                  <th className="min-w-[116px] border-b-2 border-[#CBD9F0] px-2.5 py-3 dark:border-slate-700">
                    Next Follow-Up
                  </th>
                )}
                {colPrefs.eway && (
                  <th className="min-w-[130px] border-b-2 border-[#CBD9F0] px-2.5 py-3 dark:border-slate-700">
                    E-Way / Bilty
                  </th>
                )}
                <th className="sticky right-0 top-0 z-30 min-w-[184px] border-b-2 border-[#CBD9F0] bg-[#EEF3FB] px-3.5 py-3 text-right shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.12)] dark:border-slate-700 dark:bg-slate-800">
                  Quick Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColCount}
                    className="border-b border-slate-100 px-4 py-16 text-center text-xs text-slate-400 dark:border-border"
                  >
                    {loading
                      ? 'Loading Purchase Control Tower...'
                      : 'No purchase orders match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredOrders.map((po, rowIdx) => {
                  const isEvenRow = rowIdx % 2 === 1;
                  const stickyCellBg = isEvenRow
                    ? 'bg-slate-50 group-hover:bg-[#EEF5FF] dark:bg-slate-900/70 dark:group-hover:bg-slate-800'
                    : 'bg-white group-hover:bg-[#EEF5FF] dark:bg-card dark:group-hover:bg-slate-800';
                  const rowBg = isEvenRow
                    ? 'bg-slate-50/70 hover:bg-blue-50/45 dark:bg-slate-900/40 dark:hover:bg-slate-800/70'
                    : 'bg-white hover:bg-blue-50/45 dark:bg-card dark:hover:bg-slate-800/70';

                  const mfgSnap = po.manufacturer_snapshot;
                  const mfgLive = manufacturerById.get(po.manufacturer_id);
                  const mfgName = mfgLive?.manufacturer_name || mfgSnap?.manufacturer_name || '—';
                  const mfgScheduleM =
                    mfgLive?.schedule_m_status || mfgSnap?.schedule_m_status || 'Audit Pending';
                  const mfgContactPerson =
                    mfgLive?.contact_person || mfgSnap?.contact_person || '';
                  const mfgPhone = mfgLive?.phone || mfgLive?.whatsapp || mfgSnap?.phone || '';
                  const mfgWaPhone = mfgLive?.whatsapp || mfgLive?.phone || mfgSnap?.phone || '';
                  const mfgCityState = [
                    mfgLive?.city || mfgSnap?.city,
                    mfgLive?.state || mfgSnap?.state,
                  ]
                    .filter(Boolean)
                    .join(', ');
                  const telUrl = formatTelUrl(mfgPhone);

                  const items = po.items || [];
                  const primaryItem = items[0];
                  const moreCount = Math.max(0, items.length - 1);
                  const matchedProd = productByBrandKey.get(normBrandKey(primaryItem?.brand_name));
                  const rawItemComp = String(primaryItem?.composition || '').trim();
                  const isPlaceholderComp =
                    !rawItemComp || /^not specified\b/i.test(rawItemComp);
                  const resolvedComp = isPlaceholderComp
                    ? matchedProd?.composition || ''
                    : rawItemComp;
                  const compIsFromCatalog = isPlaceholderComp && Boolean(matchedProd?.composition);
                  const compNeedsCollapse = Boolean(resolvedComp && isCompositionLong(resolvedComp));
                  const isSaltExpanded = expandedSaltPoIds.has(po.id);

                  const unitRate = Number(primaryItem?.unit_rate || 0);
                  const gstPct = Number(primaryItem?.gst_percent ?? 5);
                  const mrp = Number(primaryItem?.mrp_printed || matchedProd?.mrp || 0);
                  const sellRate = Number(matchedProd?.franchiseRate || 0);
                  const marginPct =
                    sellRate > 0 && unitRate > 0
                      ? Math.round(((sellRate - unitRate) / sellRate) * 100)
                      : null;
                  const mrpMultiplier =
                    mrp > 0 && unitRate > 0 ? mrp / unitRate : null;

                  const grandTotal = Number(po.grand_total) || 0;
                  const adv = Number(po.advance_paid) || 0;
                  const bal = Math.max(0, grandTotal - adv);
                  const payStatus = po.payment_status || 'Unpaid';
                  const overdueInfo = isPoOverdue(po);
                  const delivered = isPoDelivered(po.production_stage);
                  const cancelled = po.production_stage === 'Cancelled';
                  const daysPo = daysSinceDate(po.po_date) ?? 0;
                  const daysArt = daysSinceDate(po.artwork_approved_at);
                  const daysShown = daysArt ?? daysPo;
                  const isEstimatedEta = !po.expected_delivery_date && !delivered && !cancelled;
                  const etaIso = po.expected_delivery_date
                    ? po.expected_delivery_date
                    : isEstimatedEta
                      ? addDaysToIsoDate(po.po_date, po.order_type === 'New Order' ? 45 : 25)
                      : null;
                  const isPastEta = Boolean(etaIso && !delivered && !cancelled && etaIso < todayIso);
                  const isCriticalAge = !delivered && !cancelled && (overdueInfo.overdue || daysShown > 60 || isPastEta);

                  const progress = STAGE_PROGRESS[po.production_stage] ?? 0;
                  const waUrl = formatWhatsAppUrl(
                    mfgWaPhone,
                    `Namaste from Madrosc Pharma! Follow-up on PO ${po.po_number} (${po.production_stage}). Please share update & COA status.`,
                  );

                  return (
                    <tr
                      key={po.id}
                      onClick={() => setSelectedPoId(po.id)}
                      className={`group cursor-pointer transition-colors ${rowBg}`}
                    >
                      {/* Col 1 — PO # & Date (Sticky Left) */}
                      <td
                        className={`sticky left-0 z-10 border-b border-slate-100 px-3.5 py-3 align-top whitespace-nowrap shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] transition-colors dark:border-border ${stickyCellBg}`}
                      >
                        <div className="font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                          {po.po_number}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-500 tabular-nums">
                          {formatReadablePoDate(po.po_date)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              po.order_type === 'New Order'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-muted dark:text-slate-300'
                            }`}
                          >
                            {po.order_type === 'New Order' ? 'NEW' : 'REPEAT'}
                          </span>
                          {(po.revision_no ?? 1) > 1 && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              Rev {po.revision_no}
                            </span>
                          )}
                          {po.entry_source === 'Manual Entry' && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                              Manual
                            </span>
                          )}
                          {po.entry_source === 'Excel Import' && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                              Imported
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Col 2 — Brand, Packing & Collapsible Composition */}
                      <td className="relative border-b border-slate-100 px-3 py-3 align-top max-w-[330px] dark:border-border">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-slate-900 dark:text-foreground">
                            {primaryItem?.brand_name || '—'}
                          </span>
                          {moreCount > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenItemsPoId((cur) => (cur === po.id ? null : po.id));
                              }}
                              className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[9.5px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer dark:border-blue-700/60 dark:bg-blue-950/40 dark:text-blue-300"
                              title={items.map((it) => it.brand_name).join(', ')}
                            >
                              +{moreCount} more
                            </button>
                          )}
                        </div>

                        {openItemsPoId === po.id && moreCount > 0 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1.5 rounded-lg border border-blue-200 bg-blue-50/90 p-2 text-[10.5px] space-y-1 shadow-sm dark:border-blue-800 dark:bg-slate-800"
                          >
                            <div className="flex items-center justify-between font-bold text-blue-900 dark:text-blue-200">
                              <span>All {items.length} Items in {po.po_number}</span>
                              <button
                                type="button"
                                onClick={() => setOpenItemsPoId(null)}
                                className="text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                <X className="size-3" />
                              </button>
                            </div>
                            {items.map((it, idx) => (
                              <div
                                key={`${po.id}-it-${idx}`}
                                className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                              >
                                <span className="truncate font-semibold">{it.brand_name}</span>
                                <span className="shrink-0 tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                                  {Number(it.batch_qty || 0).toLocaleString('en-IN')} × {it.packing || '—'} · ₹{Number(it.unit_rate || 0).toFixed(2)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {primaryItem && (
                          <div className="mt-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-muted-foreground tabular-nums">
                            {[primaryItem.dosage_form, `${Number(primaryItem.batch_qty || 0).toLocaleString('en-IN')} × ${primaryItem.packing || '—'}`]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}

                        {/* Line 3: Composition / Salt with Smart Auto-Collapse */}
                        <div className="mt-1">
                          {resolvedComp ? (
                            <div className="space-y-0.5">
                              <p
                                className={`text-[10.5px] leading-snug text-slate-600 dark:text-slate-300 ${
                                  compNeedsCollapse && !isSaltExpanded ? 'line-clamp-1' : ''
                                }`}
                                title={resolvedComp}
                              >
                                {resolvedComp}
                                {compIsFromCatalog && (
                                  <span className="ml-1 rounded bg-sky-100 px-1 py-0.5 text-[8.5px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                                    Catalog
                                  </span>
                                )}
                              </p>
                              {compNeedsCollapse && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSaltExpand(po.id);
                                  }}
                                  className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[9.5px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer dark:border-indigo-700/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                                >
                                  {isSaltExpanded ? 'Hide' : '+ View full salt'}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] italic text-slate-400">Salt not set</span>
                          )}
                        </div>
                      </td>

                      {/* Col 3 — Manufacturer & Live Contact Number */}
                      <td className="border-b border-slate-100 px-3 py-3 align-top max-w-[240px] dark:border-border">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-foreground">
                          <span
                            className={`size-2 rounded-full shrink-0 ${
                              mfgScheduleM === 'Verified Compliant'
                                ? 'bg-emerald-500'
                                : mfgScheduleM === 'High Risk - PO Blocked'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-400'
                            }`}
                            title={`Schedule M: ${mfgScheduleM}`}
                          />
                          <span className="truncate" title={mfgName}>
                            {mfgName}
                          </span>
                        </div>
                        <div className="mt-0.5 space-y-0.5 pl-3.5 text-[10.5px]">
                          {(mfgContactPerson || mfgCityState) && (
                            <div className="truncate text-slate-500 dark:text-muted-foreground">
                              {[mfgContactPerson, mfgCityState].filter(Boolean).join(' · ')}
                            </div>
                          )}
                          {mfgPhone ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                                {mfgPhone}
                              </span>
                              {telUrl && (
                                <a
                                  href={telUrl}
                                  onClick={(e) => e.stopPropagation()}
                                  title={`Call ${mfgPhone}`}
                                  className="inline-flex size-5 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                                >
                                  <Phone className="size-2.5" />
                                </a>
                              )}
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={`WhatsApp ${mfgName}`}
                                  className="inline-flex size-5 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                >
                                  <MessageCircle className="size-2.5" />
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">No phone saved</span>
                          )}
                        </div>
                      </td>

                      {/* Col 4 — Purchase Rate & MRP */}
                      {colPrefs.rateMrp && (
                        <td className="border-b border-slate-100 px-3 py-3 align-top text-right whitespace-nowrap dark:border-border">
                          <div className="flex items-center justify-end gap-1">
                            <span className="font-bold tabular-nums text-slate-900 dark:text-foreground">
                              Rate: ₹{unitRate.toFixed(2)}
                            </span>
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-bold text-slate-600 dark:bg-muted dark:text-slate-300">
                              {gstPct}% GST
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-600 dark:text-muted-foreground">
                            MRP: {mrp > 0 ? `₹${mrp.toFixed(2)}` : '—'}
                          </div>
                          {(marginPct !== null || mrpMultiplier !== null) && (
                            <div className="mt-1 flex items-center justify-end gap-1">
                              {marginPct !== null && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                    marginPct >= 30
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                  }`}
                                >
                                  {marginPct}% GM
                                </span>
                              )}
                              {mrpMultiplier !== null && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 tabular-nums">
                                  {mrpMultiplier.toFixed(1)}× MRP
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Col 5 — Total Value & Balance */}
                      <td className="border-b border-slate-100 px-3 py-3 align-top text-right whitespace-nowrap dark:border-border">
                        <div className="font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                          {formatINR(grandTotal)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          Adv: {formatINR(adv)} | Bal: {formatINR(bal)}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            payStatus === 'Fully Paid'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : payStatus === 'Advance Paid' || payStatus === 'Partially Paid'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-muted dark:text-slate-300'
                          }`}
                        >
                          {payStatus}
                        </span>
                      </td>

                      {/* Col 6 — Production Stage & Checkpoints */}
                      <td className="border-b border-slate-100 px-3 py-3 align-top min-w-[172px] dark:border-border">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${getStageBadgeClass(
                            po.production_stage,
                          )}`}
                        >
                          {SHORT_STAGE_LABELS[po.production_stage] || po.production_stage}
                        </span>
                        <div className="mt-1.5 h-1.5 w-full max-w-[140px] rounded-full bg-slate-200/80 dark:bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              delivered
                                ? 'bg-emerald-500'
                                : isCriticalAge
                                  ? 'bg-rose-500'
                                  : 'bg-[#1E3A5F] dark:bg-blue-500'
                            }`}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-[9.5px] font-semibold">
                          <span
                            title={po.mail_confirmed ? 'Mail Confirmed' : 'Mail Pending'}
                            className={`inline-flex items-center gap-0.5 ${
                              po.mail_confirmed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          >
                            <Mail className="size-3" /> Mail
                          </span>
                          <span
                            title={po.coa_received ? 'COA Verified' : 'COA Pending'}
                            className={`inline-flex items-center gap-0.5 ${
                              po.coa_received ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          >
                            <ClipboardCheck className="size-3" /> COA
                          </span>
                          <span
                            title={po.bilty_number ? `Bilty: ${po.bilty_number}` : 'No Bilty yet'}
                            className={`inline-flex items-center gap-0.5 ${
                              po.bilty_number ? 'text-teal-700 dark:text-teal-400' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          >
                            <Truck className="size-3" /> Bilty
                          </span>
                          {po.purchase_invoice_pdf_url && (
                            <span
                              title="Purchase Invoice PDF Attached"
                              className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400"
                            >
                              <FileText className="size-3" />
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Col 7 — Expected Delivery (ETA) & Aging */}
                      {colPrefs.etaAging && (
                        <td className="border-b border-slate-100 px-3 py-3 align-top whitespace-nowrap dark:border-border">
                          {delivered ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Delivered
                              </span>
                              {po.delivered_at && (
                                <div className="text-[10px] text-slate-500 tabular-nums">
                                  {formatReadablePoDate(po.delivered_at)}
                                </div>
                              )}
                              {po.products_synced_at && (
                                <div className="text-[9.5px] font-bold text-emerald-700 dark:text-emerald-400">
                                  ✓ Synced to Products
                                </div>
                              )}
                            </div>
                          ) : cancelled ? (
                            <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              Cancelled
                            </span>
                          ) : (
                            <div className="space-y-1">
                              {etaIso && (
                                <div className="flex items-center gap-1 text-[10.5px] font-bold tabular-nums text-slate-800 dark:text-foreground">
                                  <span>{formatReadablePoDate(etaIso)}</span>
                                  {isEstimatedEta && (
                                    <span
                                      title={`Estimated from PO Date + ${po.order_type === 'New Order' ? 45 : 25}d`}
                                      className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-semibold text-slate-500 dark:bg-muted dark:text-slate-400"
                                    >
                                      Est.
                                    </span>
                                  )}
                                </div>
                              )}
                              {isCriticalAge ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 tabular-nums dark:bg-rose-900/40 dark:text-rose-300">
                                  <AlertTriangle className="size-3" /> PO: {daysPo}d
                                  {isPastEta ? ' · Past ETA' : ' · >60d'}
                                </span>
                              ) : daysShown >= 45 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 tabular-nums dark:bg-amber-900/40 dark:text-amber-300">
                                  <Clock className="size-3" /> PO: {daysPo}d
                                </span>
                              ) : (
                                <div className="text-[10.5px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                                  PO: {daysPo}d
                                </div>
                              )}
                              {daysArt !== null && (
                                <div className="text-[9.5px] text-slate-500 tabular-nums">
                                  Art: {daysArt}d
                                </div>
                              )}
                              {po.next_follow_up_date && po.next_follow_up_date <= todayIso && (
                                <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                  Follow-Up Due
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Col 8 — Cylinder / Inv & Last Remark */}
                      {colPrefs.cylinderRemark && (
                        <td className="border-b border-slate-100 px-3 py-3 align-top max-w-[215px] dark:border-border">
                          <div className="space-y-1">
                            {po.cylinder_inventory_note ? (
                              <span className="inline-block rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300">
                                {po.cylinder_inventory_note}
                              </span>
                            ) : (
                              <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-500 dark:bg-muted dark:text-slate-400">
                                Cyl: No
                              </span>
                            )}
                            {po.special_instructions ? (
                              <div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenRemarkPoId((cur) => (cur === po.id ? null : po.id));
                                  }}
                                  title={po.special_instructions}
                                  className={`w-full text-left text-[10.5px] text-slate-600 hover:text-slate-900 dark:text-muted-foreground dark:hover:text-foreground cursor-pointer ${
                                    openRemarkPoId === po.id ? '' : 'line-clamp-1'
                                  }`}
                                >
                                  {po.special_instructions}
                                </button>
                                {po.special_instructions.length > 36 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenRemarkPoId((cur) => (cur === po.id ? null : po.id));
                                    }}
                                    className="text-[9.5px] font-semibold text-blue-600 hover:underline cursor-pointer"
                                  >
                                    {openRemarkPoId === po.id ? 'Collapse' : 'Read full remark'}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="text-[10px] text-slate-300">No remarks</div>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Optional: Next Follow-Up */}
                      {colPrefs.followUp && (
                        <td className="border-b border-slate-100 px-2.5 py-3 align-top whitespace-nowrap text-[10.5px] tabular-nums dark:border-border">
                          {po.next_follow_up_date ? (
                            <span
                              className={
                                !delivered && po.next_follow_up_date <= todayIso
                                  ? 'font-bold text-rose-600'
                                  : 'text-slate-700 dark:text-foreground'
                              }
                            >
                              {formatReadablePoDate(po.next_follow_up_date)}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}

                      {/* Optional: E-Way Bill / Bilty */}
                      {colPrefs.eway && (
                        <td className="border-b border-slate-100 px-2.5 py-3 align-top whitespace-nowrap text-[10px] font-mono dark:border-border">
                          {po.eway_bill_no || po.bilty_number ? (
                            <div className="space-y-0.5">
                              {po.eway_bill_no && (
                                <div className="text-slate-700 dark:text-foreground">
                                  EWB: {po.eway_bill_no}
                                </div>
                              )}
                              {po.bilty_number && (
                                <div className="text-teal-700 dark:text-teal-400">
                                  LR: {po.bilty_number}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}

                      {/* Col 9 — Quick Actions (Sticky Right) */}
                      <td
                        className={`sticky right-0 z-10 border-b border-slate-100 px-3.5 py-3 align-top text-right whitespace-nowrap shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.12)] transition-colors dark:border-border ${stickyCellBg}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {subView === 'deleted' ? (
                            <button
                              type="button"
                              onClick={() => void handleRestorePo(po)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <RotateCcw className="size-3" /> Restore
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                title="Open Control Drawer"
                                onClick={() => setSelectedPoId(po.id)}
                                className="rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
                              >
                                <ExternalLink className="size-3.5" />
                              </button>
                              {!delivered && !cancelled && (
                                <button
                                  type="button"
                                  title="Mark Received & Upload Purchase PDF"
                                  onClick={() => setGrnPo(po)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 p-1.5 text-white cursor-pointer"
                                >
                                  <PackageCheck className="size-3.5" />
                                </button>
                              )}
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="WhatsApp Follow-Up"
                                  className="rounded-md border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                >
                                  <MessageCircle className="size-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                title="Download A4 PO PDF"
                                onClick={() => openPurchaseOrderPrintWindow({ po })}
                                className="rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
                              >
                                <Printer className="size-3.5" />
                              </button>
                              {isSuperAdmin && (
                                <>
                                  <button
                                    type="button"
                                    title="Edit PO (Super Admin)"
                                    onClick={() => openPoBuilder({ editPo: po })}
                                    className="rounded-md border border-amber-200 bg-amber-50 p-1.5 text-amber-700 hover:bg-amber-100 cursor-pointer dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                  >
                                    <Pencil className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete PO (Super Admin)"
                                    onClick={() => setDeleteTargetPo(po)}
                                    className="rounded-md border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 cursor-pointer dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {/* Sticky Summary Footer Row */}
            <tfoot className="sticky bottom-0 z-20 bg-[#F8FAFC] dark:bg-slate-800/95">
              <tr>
                <td
                  colSpan={visibleColCount}
                  className="border-t-2 border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span>
                      Showing <strong className="text-slate-900 dark:text-white">{visibleTotals.count}</strong> PO{visibleTotals.count === 1 ? '' : 's'}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        Total Value:{' '}
                        <strong className="text-slate-900 dark:text-white">
                          {formatINR(visibleTotals.totalValue)}
                        </strong>
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>
                        Advance Paid:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {formatINR(visibleTotals.totalAdvance)}
                        </strong>
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>
                        Balance Due:{' '}
                        <strong className="text-rose-700 dark:text-rose-400">
                          {formatINR(visibleTotals.totalBalance)}
                        </strong>
                      </span>
                    </div>
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Persistent PO Staging Tray Bar */}
      {stagedItems.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-2xl border border-blue-300 bg-white/95 dark:bg-card/95 backdrop-blur px-4 py-2.5 shadow-2xl">
          <ShoppingCart className="size-4 text-blue-600 shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-foreground whitespace-nowrap">
            {stagedItems.length} item{stagedItems.length === 1 ? '' : 's'} staged for PO
          </span>
          <button
            type="button"
            onClick={() => openPoBuilder({ subView: 'builder' })}
            className="rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load in PO Builder
          </button>
          <button
            type="button"
            onClick={clearAllStaged}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
            title="Clear staging tray"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}

      {/* Right-Side Order Control Drawer */}
      <OrderControlDrawer
        po={selectedPo}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setSelectedPoId(null)}
        onUpdated={() => void fetchData()}
        onOpenGrnModal={(po) => setGrnPo(po)}
        onEditPo={(po) => openPoBuilder({ editPo: po })}
      />

      {/* GRN Receipt & Purchase Invoice PDF -> Products Sync Modal */}
      <GrnProductSyncModal
        po={grnPo}
        onClose={() => setGrnPo(null)}
        onSynced={() => void fetchData()}
      />

      {/* Shared Proforma PO Builder Modal */}
      <SharedPoBuilderModal
        isOpen={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        initialSubView={poModalSubView}
        initialEditPo={editingPo}
        initialRepeatPo={repeatPo}
        manufacturers={manufacturers}
        approvals={approvals}
        purchaseOrders={purchaseOrders}
        poSchemaMissing={poSchemaMissing}
        stagedItems={stagedItems}
        onClearStagedForManufacturer={clearStagedForManufacturer}
        onRefreshOrders={() => void fetchData()}
      />

      {/* Phase 7E: Quick Manual PO Entry Modal */}
      <ManualPoModal
        isOpen={manualPoOpen}
        onClose={() => setManualPoOpen(false)}
        manufacturers={manufacturers}
        existingOrders={purchaseOrders}
        onSaved={() => void fetchData()}
        onQuickAddManufacturer={() => setQuickMfgModalOpen(true)}
        newlyCreatedManufacturerId={newlyCreatedMfgId}
      />

      {/* Phase 7E: Historical PO Master Excel Importer */}
      <PurchaseRegisterImporterModal
        isOpen={importerOpen}
        onClose={() => setImporterOpen(false)}
        manufacturers={manufacturers}
        existingOrders={purchaseOrders}
        onImported={() => void fetchData()}
      />

      {/* Quick Add Manufacturer Modal (triggered from Manual PO Entry) */}
      <ManufacturerModal
        isOpen={quickMfgModalOpen}
        editing={null}
        onClose={() => setQuickMfgModalOpen(false)}
        onSaved={(saved) => {
          setNewlyCreatedMfgId(saved.id);
          void fetchData();
        }}
      />

      {/* Super-Admin Soft Delete Confirm Modal */}
      {deleteTargetPo && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white dark:bg-card p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-extrabold text-rose-700">
              Soft-Delete PO {deleteTargetPo.po_number}?
            </h3>
            <p className="text-xs text-slate-600 dark:text-muted-foreground">
              This moves the PO to the Deleted POs bin (recoverable by Super Admin) and removes it from active KPIs.
            </p>
            <input
              type="text"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Optional reason for deletion..."
              className="w-full rounded-lg border border-slate-300 dark:border-border px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTargetPo(null);
                  setDeleteReason('');
                }}
                className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPo}
                onClick={() => void handleSoftDelete()}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                {deletingPo ? 'Deleting...' : 'Move to Deleted Bin'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurchasePage;
