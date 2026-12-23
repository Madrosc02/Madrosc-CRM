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
  FileText,
  IndianRupee,
  Mail,
  MessageCircle,
  PackageCheck,
  PackageSearch,
  Pencil,
  Printer,
  Repeat,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Truck,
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
  daysSinceDate,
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

const PO_COLUMNS_STORAGE_KEY = 'madrosc_po_columns_v1';

interface PoColumnPrefs {
  cylinder: boolean;
  remarks: boolean;
  margin: boolean;
  followUp: boolean;
  eway: boolean;
}

const DEFAULT_COL_PREFS: PoColumnPrefs = {
  cylinder: true,
  remarks: true,
  margin: false,
  followUp: false,
  eway: false,
};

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
  const { products: canonicalProducts } = useCanonicalProducts();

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

  const productByBrandKey = useMemo(() => {
    const map = new Map<string, { franchiseRate: number; mrp: number }>();
    for (const p of canonicalProducts) {
      const key = (p.brandName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!key) continue;
      const franchiseRate = Number((p as any).purchaseRate || (p as any).ptr || 0);
      map.set(key, { franchiseRate, mrp: Number(p.mrp) || 0 });
    }
    return map;
  }, [canonicalProducts]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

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
                <div className="absolute right-0 mt-1.5 z-30 w-56 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-2.5 shadow-xl space-y-1.5 text-xs">
                  <div className="px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Toggle Extra Columns
                  </div>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.cylinder}
                      onChange={() => toggleColPref('cylinder')}
                      className="size-3.5 accent-[#0F172A]"
                    />
                    Cylinder / Inv
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.remarks}
                      onChange={() => toggleColPref('remarks')}
                      className="size-3.5 accent-[#0F172A]"
                    />
                    Last Remark / Note
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.followUp}
                      onChange={() => toggleColPref('followUp')}
                      className="size-3.5 accent-[#0F172A]"
                    />
                    Next Follow-Up
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.eway}
                      onChange={() => toggleColPref('eway')}
                      className="size-3.5 accent-[#0F172A]"
                    />
                    E-Way Bill / Bilty
                  </label>
                  {isSuperAdmin && (
                    <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-amber-50 dark:hover:bg-amber-950/20 cursor-pointer border-t border-slate-100 pt-1.5">
                      <input
                        type="checkbox"
                        checked={colPrefs.margin}
                        onChange={() => toggleColPref('margin')}
                        className="size-3.5 accent-amber-600"
                      />
                      <span className="font-semibold text-amber-800 dark:text-amber-300">
                        Rate · MRP · Margin % (Admin)
                      </span>
                    </label>
                  )}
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

        {/* Ultra-Clean 8-Column Master Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] text-left text-xs">
            <thead className="bg-slate-50 dark:bg-muted/50 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-border">
              <tr>
                <th className="px-3.5 py-2.5">PO # &amp; Date</th>
                <th className="px-3 py-2.5">Manufacturer</th>
                <th className="px-3 py-2.5">Order Items Summary</th>
                <th className="px-3 py-2.5 text-right">Order Value &amp; Balance</th>
                <th className="px-3 py-2.5">Production Stage</th>
                <th className="px-3 py-2.5">Timeline / Days</th>
                {colPrefs.cylinder && <th className="px-2.5 py-2.5">Cylinder / Inv</th>}
                {colPrefs.remarks && <th className="px-2.5 py-2.5">Last Remark</th>}
                {colPrefs.followUp && <th className="px-2.5 py-2.5">Next Follow-Up</th>}
                {colPrefs.eway && <th className="px-2.5 py-2.5">E-Way / Bilty</th>}
                {isSuperAdmin && colPrefs.margin && (
                  <th className="px-2.5 py-2.5 text-right">Rate · MRP · Margin</th>
                )}
                <th className="px-3 py-2.5 text-center">Checkpoints</th>
                <th className="px-3.5 py-2.5 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-4 py-12 text-center text-xs text-slate-400">
                    {loading
                      ? 'Loading Purchase Control Tower...'
                      : 'No purchase orders match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredOrders.map((po) => {
                  const mfg = po.manufacturer_snapshot;
                  const items = po.items || [];
                  const primaryItem = items[0];
                  const moreCount = Math.max(0, items.length - 1);
                  const allBrandsTooltip = items.map((i) => i.brand_name).join(', ');
                  const grandTotal = Number(po.grand_total) || 0;
                  const adv = Number(po.advance_paid) || 0;
                  const bal = Math.max(0, grandTotal - adv);
                  const payStatus = po.payment_status || 'Unpaid';
                  const overdueInfo = isPoOverdue(po);
                  const delivered = isPoDelivered(po.production_stage);
                  const daysArt = daysSinceDate(po.artwork_approved_at);
                  const daysShown = daysArt ?? daysSinceDate(po.po_date) ?? 0;
                  const progress = STAGE_PROGRESS[po.production_stage] ?? 0;
                  const waUrl = formatWhatsAppUrl(
                    mfg?.phone,
                    `Namaste from Madrosc Pharma! Follow-up on PO ${po.po_number} (${po.production_stage}). Please share update & COA status.`,
                  );

                  return (
                    <tr
                      key={po.id}
                      onClick={() => setSelectedPoId(po.id)}
                      className="hover:bg-slate-50/90 dark:hover:bg-muted/30 cursor-pointer transition-colors"
                    >
                      {/* 1. PO # & Date */}
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                          {po.po_number}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-500 tabular-nums">
                          {po.po_date}
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              po.order_type === 'New Order'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {po.order_type === 'New Order' ? 'NEW' : 'REPEAT'}
                          </span>
                          {(po.revision_no ?? 1) > 1 && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                              Rev {po.revision_no}
                            </span>
                          )}
                          {po.entry_source === 'Manual Entry' && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700">
                              Manual
                            </span>
                          )}
                          {po.entry_source === 'Excel Import' && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                              Imported
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 2. Manufacturer */}
                      <td className="px-3 py-3 align-top max-w-[180px]">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-foreground">
                          <span
                            className={`size-2 rounded-full shrink-0 ${
                              mfg?.schedule_m_status === 'Verified Compliant'
                                ? 'bg-emerald-500'
                                : 'bg-amber-400'
                            }`}
                            title={`Schedule M: ${mfg?.schedule_m_status || 'Audit Pending'}`}
                          />
                          <span className="truncate">{mfg?.manufacturer_name || '—'}</span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-500 truncate pl-3.5">
                          {[mfg?.city, mfg?.state].filter(Boolean).join(', ') || '—'}
                        </div>
                      </td>

                      {/* 3. Order Items Summary */}
                      <td className="px-3 py-3 align-top max-w-[205px]" title={allBrandsTooltip}>
                        <div className="font-bold text-slate-800 dark:text-foreground truncate">
                          {primaryItem?.brand_name || '—'}
                        </div>
                        {primaryItem && (
                          <div className="mt-0.5 text-[10px] font-semibold text-slate-600 dark:text-muted-foreground tabular-nums truncate">
                            {Number(primaryItem.batch_qty || 0).toLocaleString('en-IN')} ×{' '}
                            {primaryItem.packing || '—'}
                          </div>
                        )}
                        {moreCount > 0 && (
                          <span className="mt-1 inline-block rounded-full bg-slate-100 dark:bg-muted px-2 py-0.5 text-[9.5px] font-bold text-slate-600 dark:text-muted-foreground">
                            +{moreCount} more item{moreCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>

                      {/* 4. Order Value & Balance */}
                      <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                        <div className="font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                          {formatINR(grandTotal)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          Adv: {formatINR(adv)} | Bal: {formatINR(bal)}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            payStatus === 'Fully Paid'
                              ? 'bg-emerald-100 text-emerald-700'
                              : payStatus === 'Advance Paid' || payStatus === 'Partially Paid'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {payStatus}
                        </span>
                      </td>

                      {/* 5. Production Stage */}
                      <td className="px-3 py-3 align-top min-w-[155px]">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${getStageBadgeClass(
                            po.production_stage,
                          )}`}
                        >
                          {SHORT_STAGE_LABELS[po.production_stage] || po.production_stage}
                        </span>
                        <div className="mt-1.5 h-1.5 w-full max-w-[130px] rounded-full bg-slate-100 dark:bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              delivered
                                ? 'bg-emerald-500'
                                : overdueInfo.overdue
                                  ? 'bg-rose-500'
                                  : 'bg-[#0F172A] dark:bg-blue-500'
                            }`}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      </td>

                      {/* 6. Timeline / Days Elapsed */}
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        {delivered ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              <CheckCircle2 className="size-3" /> Delivered
                            </span>
                            {po.products_synced_at && (
                              <div className="text-[9.5px] font-bold text-emerald-700">
                                ✓ Synced to Products
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            {overdueInfo.overdue ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 tabular-nums">
                                <AlertTriangle className="size-3" /> {daysShown}d Overdue
                              </span>
                            ) : daysShown >= 45 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 tabular-nums">
                                <Clock className="size-3" /> {daysShown}d elapsed
                              </span>
                            ) : (
                              <div className="text-[11px] font-bold text-slate-800 dark:text-foreground tabular-nums">
                                PO: {daysSinceDate(po.po_date) ?? 0}d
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

                      {/* Optional: Cylinder / Inv */}
                      {colPrefs.cylinder && (
                        <td className="px-2.5 py-3 align-top whitespace-nowrap">
                          {po.cylinder_inventory_note ? (
                            <span className="inline-block rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300">
                              {po.cylinder_inventory_note}
                            </span>
                          ) : (
                            <span className="text-slate-300 text-[10px]">—</span>
                          )}
                        </td>
                      )}

                      {/* Optional: Last Remark / Note */}
                      {colPrefs.remarks && (
                        <td
                          className="px-2.5 py-3 align-top max-w-[160px]"
                          title={po.special_instructions || ''}
                        >
                          <div className="truncate text-[10.5px] text-slate-600 dark:text-muted-foreground">
                            {po.special_instructions || <span className="text-slate-300">—</span>}
                          </div>
                        </td>
                      )}

                      {/* Optional: Next Follow-Up */}
                      {colPrefs.followUp && (
                        <td className="px-2.5 py-3 align-top whitespace-nowrap text-[10.5px] tabular-nums">
                          {po.next_follow_up_date ? (
                            <span
                              className={
                                !delivered && po.next_follow_up_date <= todayIso
                                  ? 'font-bold text-rose-600'
                                  : 'text-slate-700 dark:text-foreground'
                              }
                            >
                              {po.next_follow_up_date}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}

                      {/* Optional: E-Way Bill / Bilty */}
                      {colPrefs.eway && (
                        <td className="px-2.5 py-3 align-top whitespace-nowrap text-[10px] font-mono">
                          {po.eway_bill_no || po.bilty_number ? (
                            <div className="space-y-0.5">
                              {po.eway_bill_no && (
                                <div className="text-slate-700 dark:text-foreground">
                                  EWB: {po.eway_bill_no}
                                </div>
                              )}
                              {po.bilty_number && (
                                <div className="text-teal-700">LR: {po.bilty_number}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}

                      {/* Optional (Super Admin Only): Rate · MRP · Gross Margin % */}
                      {isSuperAdmin && colPrefs.margin && (
                        <td className="px-2.5 py-3 align-top text-right whitespace-nowrap tabular-nums">
                          {(() => {
                            const rate = Number(primaryItem?.unit_rate || 0);
                            const prodKey = (primaryItem?.brand_name || '')
                              .toLowerCase()
                              .replace(/[^a-z0-9]/g, '');
                            const matched = productByBrandKey.get(prodKey);
                            const mrp = Number(primaryItem?.mrp_printed || matched?.mrp || 0);
                            const sellRate = Number(matched?.franchiseRate || 0);
                            const marginPct =
                              sellRate > 0 && rate > 0
                                ? Math.round(((sellRate - rate) / sellRate) * 100)
                                : null;
                            return (
                              <div className="space-y-0.5 text-[10px]">
                                <div className="font-bold text-slate-800 dark:text-foreground">
                                  ₹{rate.toFixed(2)} {mrp > 0 ? `· ₹${mrp}` : ''}
                                </div>
                                {marginPct !== null && (
                                  <span
                                    className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                      marginPct >= 30
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {marginPct}% GM
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      )}

                      {/* 7. Checkpoints */}
                      <td className="px-3 py-3 align-top">
                        <div className="flex items-center justify-center gap-1.5">
                          <span
                            title={po.mail_confirmed ? 'Mail Confirmed' : 'Mail Pending'}
                            className={po.mail_confirmed ? 'text-emerald-600' : 'text-slate-300'}
                          >
                            <Mail className="size-3.5" />
                          </span>
                          <span
                            title={po.coa_received ? 'COA Verified' : 'COA Pending'}
                            className={po.coa_received ? 'text-emerald-600' : 'text-slate-300'}
                          >
                            <ClipboardCheck className="size-3.5" />
                          </span>
                          <span
                            title={po.bilty_number ? `Bilty: ${po.bilty_number}` : 'No Bilty yet'}
                            className={po.bilty_number ? 'text-teal-600' : 'text-slate-300'}
                          >
                            <Truck className="size-3.5" />
                          </span>
                          <span
                            title={
                              po.purchase_invoice_pdf_url
                                ? 'Purchase Invoice PDF Attached'
                                : 'No Purchase PDF attached'
                            }
                            className={
                              po.purchase_invoice_pdf_url ? 'text-blue-600' : 'text-slate-300'
                            }
                          >
                            <FileText className="size-3.5" />
                          </span>
                        </div>
                      </td>

                      {/* 8. Quick Actions */}
                      <td
                        className="px-3.5 py-3 align-top text-right whitespace-nowrap"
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
                              {!delivered && (
                                <button
                                  type="button"
                                  title="Mark Received & Upload Purchase PDF"
                                  onClick={() => setGrnPo(po)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  <PackageCheck className="size-3" /> Receive
                                </button>
                              )}
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="WhatsApp Follow-Up"
                                  className="rounded-md border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                                >
                                  <MessageCircle className="size-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                title="Download A4 PO PDF"
                                onClick={() => openPurchaseOrderPrintWindow({ po })}
                                className="rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Printer className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Repeat PO"
                                onClick={() => openPoBuilder({ repeatPo: po })}
                                className="rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Repeat className="size-3.5" />
                              </button>
                              {isSuperAdmin && (
                                <>
                                  <button
                                    type="button"
                                    title="Edit PO (Super Admin)"
                                    onClick={() => openPoBuilder({ editPo: po })}
                                    className="rounded-md border border-amber-200 bg-amber-50 p-1.5 text-amber-700 hover:bg-amber-100 cursor-pointer"
                                  >
                                    <Pencil className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete PO (Super Admin)"
                                    onClick={() => setDeleteTargetPo(po)}
                                    className="rounded-md border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 cursor-pointer"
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
