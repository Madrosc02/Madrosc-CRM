import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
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
  Maximize2,
  MessageCircle,
  Minimize2,
  MoreHorizontal,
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
  Users,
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
import type { Manufacturer, PurchaseOrder } from '../types/purchase';
import {
  ACTIVE_PIPELINE_STAGES,
  addDaysToIsoDate,
  daysSinceDate,
  formatTelUrl,
  formatWhatsAppUrl,
  getCurrentIndianFyBounds,
  getPreferredVendorPhone,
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
import { VendorDepartmentContactsModal } from '../components/purchase/VendorDepartmentContactsModal';

type OrdersSubView = 'active' | 'overdue' | 'delivered' | 'reorder' | 'deleted';

const PO_COLUMNS_STORAGE_KEY = 'madrosc_po_cols_v3';

interface PoColumnPrefs {
  rateMrp: boolean;
  etaAging: boolean;
  cylinder: boolean;
  remarks: boolean;
  followUp: boolean;
  eway: boolean;
}

const DEFAULT_COL_PREFS: PoColumnPrefs = {
  rateMrp: true,
  etaAging: true,
  cylinder: false,
  remarks: false,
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
      return 'bg-slate-200 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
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
    exactApprovalsCount,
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
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [density, setDensity] = useState<'compact' | 'comfortable'>('comfortable');
  const [expandedSaltPoIds, setExpandedSaltPoIds] = useState<Set<string>>(() => new Set());
  const [openRemarkPoId, setOpenRemarkPoId] = useState<string | null>(null);
  const [openItemsPoId, setOpenItemsPoId] = useState<string | null>(null);
  const [actionMenuState, setActionMenuState] = useState<{
    po: PurchaseOrder;
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);
  const { products: canonicalProducts } = useCanonicalProducts();

  // Close portal overflow menu & fullscreen sheet on Escape, and close menu on scroll
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (actionMenuState) setActionMenuState(null);
        else if (columnsMenuOpen) setColumnsMenuOpen(false);
        else if (sheetExpanded) setSheetExpanded(false);
      }
    };
    const onScrollOrResize = () => {
      if (actionMenuState) setActionMenuState(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [actionMenuState, columnsMenuOpen, sheetExpanded]);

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
  const [deptContactsMfg, setDeptContactsMfg] = useState<Manufacturer | null>(null);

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

  // Section 2 Right: Top 5 Active Manufacturers by Exposure (On-Track vs Overdue Stacked!)
  const topExposureVendors = useMemo(() => {
    const openPos = nonCancelledPos.filter((po) => !isPoClosed(po.production_stage));
    const totalOpenValue = Math.max(
      1,
      openPos.reduce((s, po) => s + (Number(po.grand_total) || 0), 0),
    );
    const map = new Map<
      string,
      { id: string; name: string; value: number; overdueValue: number; overdueCount: number; count: number; scheduleMPending: boolean }
    >();
    for (const po of openPos) {
      const id = po.manufacturer_id;
      const val = Number(po.grand_total) || 0;
      const name = po.manufacturer_snapshot?.manufacturer_name || 'Unknown Plant';
      const entry = map.get(id) || {
        id,
        name,
        value: 0,
        overdueValue: 0,
        overdueCount: 0,
        count: 0,
        scheduleMPending: false,
      };
      entry.value += val;
      entry.count += 1;
      if (isPoOverdue(po).overdue) {
        entry.overdueValue += val;
        entry.overdueCount += 1;
      }
      if (
        po.manufacturer_snapshot?.schedule_m_status &&
        po.manufacturer_snapshot.schedule_m_status !== 'Verified Compliant'
      ) {
        entry.scheduleMPending = true;
      }
      map.set(id, entry);
    }
    const list = Array.from(map.values()).sort((a, b) => b.value - a.value).slice(0, 5);
    const maxVal = list[0]?.value || 1;
    return list.map((item) => ({
      ...item,
      pct: Math.max(6, Math.round((item.value / maxVal) * 100)),
      overdueSharePct: item.value > 0 ? Math.round((item.overdueValue / item.value) * 100) : 0,
      portfolioPct: Math.round((item.value / totalOpenValue) * 1000) / 10,
    }));
  }, [nonCancelledPos]);

  const pipelineBottleneck = useMemo(() => {
    const sorted = [...pipelineStats].sort((a, b) => b.count - a.count);
    return sorted[0]?.count > 0 ? sorted[0] : null;
  }, [pipelineStats]);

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

  // In Expand Sheet view, surface Cylinder / Inv & Last Remark automatically for full visibility
  const showCylinderCol = sheetExpanded || colPrefs.cylinder;
  const showRemarksCol = sheetExpanded || colPrefs.remarks;
  const showRateMrpCol = colPrefs.rateMrp;
  const showEtaAgingCol = colPrefs.etaAging;
  const showFollowUpCol = colPrefs.followUp;
  const showEwayCol = colPrefs.eway;

  const visibleColCount = useMemo(() => {
    let n = 6; // PO#, Brand/Composition, Mfg/Contact, Total/Balance, Stage, Actions
    if (showRateMrpCol) n += 1;
    if (showEtaAgingCol) n += 1;
    if (showCylinderCol) n += 1;
    if (showRemarksCol) n += 1;
    if (showFollowUpCol) n += 1;
    if (showEwayCol) n += 1;
    return n;
  }, [showRateMrpCol, showEtaAgingCol, showCylinderCol, showRemarksCol, showFollowUpCol, showEwayCol]);

  const tableMinWidthPx = useMemo(() => {
    let w = 108 + 220 + 172 + 144 + 134 + 88; // 866px fixed core without Rate & ETA
    if (showRateMrpCol) w += 122;
    if (showEtaAgingCol) w += 108; // 1096px total for the 8 core columns!
    if (showCylinderCol) w += 112;
    if (showRemarksCol) w += 185;
    if (showFollowUpCol) w += 112;
    if (showEwayCol) w += 130;
    return w;
  }, [showRateMrpCol, showEtaAgingCol, showCylinderCol, showRemarksCol, showFollowUpCol, showEwayCol]);

  const cellPadY = density === 'compact' ? 'py-1.5' : 'py-2.5';

  const openRowActionMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    po: PurchaseOrder,
    rowIdx: number,
    totalRows: number,
  ) => {
    e.stopPropagation();
    if (actionMenuState?.po.id === po.id) {
      setActionMenuState(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedMenuHeight = 256;
    const isLastRows = totalRows >= 4 && rowIdx >= totalRows - 3;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = isLastRows || spaceBelow < estimatedMenuHeight;
    const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rect.right - menuWidth));
    const top = openUp ? rect.top - 6 : rect.bottom + 6;
    setActionMenuState({ po, top, left, openUp });
  };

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

  const getNextPipelineStage = (stage: string): string | null => {
    const idx = ACTIVE_PIPELINE_STAGES.indexOf(stage as (typeof ACTIVE_PIPELINE_STAGES)[number]);
    if (idx < 0 || idx >= ACTIVE_PIPELINE_STAGES.length - 1) return null;
    return ACTIVE_PIPELINE_STAGES[idx + 1];
  };

  const handleQuickAdvanceStage = async (po: PurchaseOrder, nextStage: string) => {
    try {
      const patch: Record<string, unknown> = { production_stage: nextStage };
      if (nextStage === 'Confirmed on Mail' && !po.mail_confirmed) {
        patch.mail_confirmed = true;
        patch.mail_confirmed_at = po.mail_confirmed_at || new Date().toISOString();
      }
      if (nextStage === 'QC / COA Ready' && !po.coa_received) {
        patch.coa_received = true;
      }
      const { error } = await supabase.from('purchase_orders').update(patch).eq('id', po.id);
      if (error) throw error;
      addToast(`Moved ${po.po_number} → ${SHORT_STAGE_LABELS[nextStage] || nextStage}`, 'success');
      void fetchData();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to update PO stage.', 'error');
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
        approvalsCount={exactApprovalsCount}
        loading={loading}
        onRefresh={() => void fetchData()}
        onGeneratePo={() => openPoBuilder({ subView: 'builder' })}
        onLogManualPo={() => setManualPoOpen(true)}
        onImportPoRegister={() => setImporterOpen(true)}
      />

      {schemaMissing && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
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

      {/* Section 1: Calm Executive 6-Card KPI Strip (Neutral Hairlines + 2px Top Accents) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
          }}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Active POs</span>
            <ClipboardList className="size-3.5 text-slate-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
            {kpis.openCount}
          </div>
          <div className="mt-1 text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.newCount} New · {kpis.repeatCount} Repeat
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
          }}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-400" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Active Value</span>
            <IndianRupee className="size-3.5 text-[#1D4ED8] dark:text-blue-400" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums truncate leading-tight">
            {formatINR(kpis.activeValue)}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
            Adv {formatINR(kpis.totalAdvance)} · Bal {formatINR(kpis.totalBalance)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
            setPreProdOnly(true);
          }}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Pre-Prod Gate</span>
            <Mail className="size-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums leading-none">
            {kpis.pendingMailArtwork}
          </div>
          <div className="mt-1 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
            Mail / Artwork pending
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('overdue');
          }}
          className={`relative overflow-hidden text-left rounded-xl border p-3.5 shadow-xs transition-all cursor-pointer ${
            kpis.overdueCount > 0
              ? 'border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#0E1525] hover:border-rose-300'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]'
          }`}
        >
          <div className={`absolute inset-x-0 top-0 h-[2px] ${kpis.overdueCount > 0 ? 'bg-[#BE123C]' : 'bg-emerald-500'}`} />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Overdue / &gt;60d</span>
            <AlertTriangle
              className={`size-3.5 ${kpis.overdueCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}
            />
          </div>
          <div
            className={`mt-1.5 text-xl font-bold tabular-nums leading-tight ${
              kpis.overdueCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {kpis.overdueCount > 0 ? `${kpis.overdueCount} Critical` : 'On Track'}
          </div>
          <div className="mt-0.5 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
            Past ETA or &gt;60d art
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetTableFilters();
            setSubView('active');
            setArrivingOnly(true);
          }}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-teal-300 dark:hover:border-teal-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-teal-600" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Arriving 14d</span>
            <CalendarClock className="size-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
            {kpis.arrivingCount}
          </div>
          <div className="mt-1 text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {formatINR(kpis.arrivingValue)} inbound
          </div>
        </button>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>{fyBounds.label} Spend</span>
            <TrendingUp className="size-3.5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums truncate leading-tight">
            {formatINR(kpis.fySpend)}
          </div>
          <div
            className="mt-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate"
            title={
              kpis.activeValue > kpis.fySpend
                ? `Active POs include ${formatINR(kpis.activeValue - kpis.fySpend)} from prior-FY or undated imported POs.`
                : undefined
            }
          >
            MTD {formatINR(kpis.mtdSpend)}
            {kpis.activeValue > kpis.fySpend ? ' · +prior*' : ''}
          </div>
        </div>
      </div>

      {/* Section 2: Interactive Visual Intelligence Row (65% / 35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 65%: Interactive Production Stage Pipeline */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Interactive Production Stage Pipeline
                </h2>
                {pipelineBottleneck && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Bottleneck:{' '}
                    <strong className="text-amber-700 dark:text-amber-400">
                      {pipelineBottleneck.count} POs ({formatINR(pipelineBottleneck.value)})
                    </strong>{' '}
                    in {pipelineBottleneck.label} — click any stage to filter
                  </p>
                )}
              </div>
              {stageFilter && (
                <button
                  type="button"
                  onClick={() => setStageFilter('')}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Clear stage filter
                </button>
              )}
            </div>

            {/* Proportional Pipeline Distribution Bar */}
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 mb-3">
              {pipelineStats.map((st, idx) => {
                if (st.count <= 0) return null;
                const colors = [
                  'bg-[#0F1E3D]',
                  'bg-blue-600',
                  'bg-amber-500',
                  'bg-indigo-500',
                  'bg-sky-500',
                  'bg-cyan-500',
                  'bg-emerald-500',
                ];
                const share = (st.count / Math.max(1, kpis.openCount)) * 100;
                return (
                  <div
                    key={st.stage}
                    className={colors[idx % colors.length]}
                    style={{ width: `${share}%` }}
                    title={`${st.label}: ${st.count} POs (${formatINR(st.value)})`}
                  />
                );
              })}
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
                        ? 'border-[#1D4ED8] bg-blue-50 ring-1 ring-[#1D4ED8]/30 dark:bg-blue-950/40'
                        : st.count > 0
                          ? 'border-slate-300 dark:border-slate-700 bg-slate-50/70 hover:border-blue-400 dark:bg-slate-800/50'
                          : 'border-slate-100 bg-slate-50/30 opacity-60 hover:opacity-100 dark:border-slate-800 dark:bg-slate-900/30'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                      <span>0{idx + 1}</span>
                      {st.count > 0 && (
                        <span className="size-1.5 rounded-full bg-[#1D4ED8]" />
                      )}
                    </div>
                    <div className="mt-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 leading-tight min-h-[26px]">
                      {st.label}
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-none">
                      {st.count}
                    </div>
                    <div className="mt-0.5 text-[9.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {formatINR(st.value)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right 35%: Top 5 Active Manufacturers (Stacked On-Track vs Overdue!) */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Top Vendors (₹ Exposure)
              </h2>
              <div className="mt-0.5 flex items-center gap-2.5 text-[9.5px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-[#0F1E3D] dark:bg-blue-500" /> On-track
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-rose-500" /> Overdue
                </span>
              </div>
            </div>
            {mfgFilter && (
              <button
                type="button"
                onClick={() => setMfgFilter('')}
                className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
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
            <div className="space-y-2">
              {topExposureVendors.map((v) => {
                const active = mfgFilter === v.id;
                const onTrackPct = Math.max(0, 100 - v.overdueSharePct);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSubView('active');
                      setMfgFilter(active ? '' : v.id);
                    }}
                    className={`w-full text-left rounded-lg p-1.5 transition-colors cursor-pointer ${
                      active ? 'bg-blue-50 dark:bg-blue-950/35' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100 truncate">
                        <span
                          className={`size-1.5 rounded-full shrink-0 ${
                            v.overdueCount > 0 ? 'bg-rose-500' : v.scheduleMPending ? 'bg-amber-400' : 'bg-emerald-500'
                          }`}
                          title={
                            v.overdueCount > 0
                              ? `${v.overdueCount} overdue PO(s)`
                              : v.scheduleMPending
                                ? 'Schedule M pending verification'
                                : 'On track'
                          }
                        />
                        <span className="truncate">{v.name}</span>
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatINR(v.value)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="flex h-full rounded-full overflow-hidden" style={{ width: `${v.pct}%` }}>
                          {onTrackPct > 0 && (
                            <div
                              className="h-full bg-[#0F1E3D] dark:bg-blue-500"
                              style={{ width: `${onTrackPct}%` }}
                            />
                          )}
                          {v.overdueSharePct > 0 && (
                            <div
                              className="h-full bg-rose-500"
                              style={{ width: `${v.overdueSharePct}%` }}
                              title={`Overdue exposure: ${formatINR(v.overdueValue)}`}
                            />
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {v.portfolioPct}% · {v.count} PO{v.count === 1 ? '' : 's'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Live Current Orders Command Workspace (Supports Fullscreen Expand Sheet) */}
      <div
        className={
          sheetExpanded
            ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px]'
            : ''
        }
        onClick={sheetExpanded ? () => setSheetExpanded(false) : undefined}
      >
      <div
        onClick={sheetExpanded ? (e) => e.stopPropagation() : undefined}
        className={`rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden flex flex-col ${
          sheetExpanded ? 'w-[96vw] h-[88vh] shadow-2xl border-slate-300 dark:border-slate-700' : ''
        }`}
      >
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 px-3 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 cursor-pointer"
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
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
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
                      checked={colPrefs.cylinder}
                      onChange={() => toggleColPref('cylinder')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Cylinder / Inv
                  </label>
                  <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colPrefs.remarks}
                      onChange={() => toggleColPref('remarks')}
                      className="size-3.5 accent-[#1E3A5F]"
                    />
                    Last Remark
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

            <div
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-border bg-slate-100/80 dark:bg-muted p-0.5 text-[11px] font-semibold"
              role="group"
              aria-label="Row density"
            >
              <button
                type="button"
                onClick={() => setDensity('compact')}
                className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  density === 'compact'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-card dark:text-foreground'
                    : 'text-slate-500 hover:text-slate-800 dark:text-muted-foreground'
                }`}
              >
                Compact
              </button>
              <button
                type="button"
                onClick={() => setDensity('comfortable')}
                className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  density === 'comfortable'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-card dark:text-foreground'
                    : 'text-slate-500 hover:text-slate-800 dark:text-muted-foreground'
                }`}
              >
                Comfortable
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSheetExpanded((v) => !v)}
              title={sheetExpanded ? 'Exit fullscreen sheet (Esc)' : 'Expand sheet to inspect all columns'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                sheetExpanded
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white hover:bg-slate-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground'
              }`}
            >
              {sheetExpanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              {sheetExpanded ? 'Close' : 'Expand'}
            </button>

            <button
              type="button"
              onClick={() => {
                exportFilteredPosToXlsx(filteredOrders);
                addToast(`Exported ${filteredOrders.length} PO(s) to Excel (.xlsx).`, 'success');
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              title="Export filtered POs to Excel"
            >
              <Download className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden 2xl:inline">Export</span> .xlsx
            </button>
          </div>
        </div>

        {/* Top-Grade MNC Boxed Scrollable PO Sheet */}
        <div
          className={`po-sheet-scrollbar overflow-auto ${
            sheetExpanded ? 'flex-1 min-h-0' : 'max-h-[68vh] min-h-[420px]'
          }`}
        >
          <table
            className="w-full table-fixed border-separate border-spacing-0 text-left text-xs"
            style={{ minWidth: `${tableMinWidthPx}px` }}
          >
            <thead className="sticky top-0 z-20 bg-[#EBF2FC] text-[#1E3A5F] text-[10.5px] font-semibold uppercase tracking-wider dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="sticky left-0 top-0 z-30 w-[108px] min-w-[104px] border-b border-[#C7D9F2] bg-[#EBF2FC] px-3 py-2.5 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:border-slate-700 dark:bg-slate-800">
                  PO # &amp; Date
                </th>
                <th className="w-[220px] min-w-[205px] max-w-[240px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                  Brand, Packing &amp; Composition
                </th>
                <th className="w-[172px] min-w-[162px] max-w-[185px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                  Manufacturer &amp; Contact
                </th>
                {showRateMrpCol && (
                  <th className="w-[122px] min-w-[116px] border-b border-[#C7D9F2] px-3 py-2.5 text-right dark:border-slate-700">
                    Rate &amp; MRP
                  </th>
                )}
                <th className="w-[144px] min-w-[138px] border-b border-[#C7D9F2] px-3 py-2.5 text-right dark:border-slate-700">
                  Total &amp; Balance
                </th>
                <th className="w-[134px] min-w-[128px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                  Stage
                </th>
                {showEtaAgingCol && (
                  <th className="w-[108px] min-w-[102px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                    ETA &amp; Aging
                  </th>
                )}
                {showCylinderCol && (
                  <th className="w-[112px] min-w-[110px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                    Cylinder / Inv
                  </th>
                )}
                {showRemarksCol && (
                  <th className="w-[185px] min-w-[175px] max-w-[205px] border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">
                    Last Remark
                  </th>
                )}
                {showFollowUpCol && (
                  <th className="w-[112px] min-w-[108px] border-b border-[#C7D9F2] px-2.5 py-2.5 dark:border-slate-700">
                    Follow-Up
                  </th>
                )}
                {showEwayCol && (
                  <th className="w-[130px] min-w-[124px] border-b border-[#C7D9F2] px-2.5 py-2.5 dark:border-slate-700">
                    E-Way / Bilty
                  </th>
                )}
                <th className="sticky right-0 top-0 z-30 w-[88px] min-w-[88px] border-b border-[#C7D9F2] bg-[#EBF2FC] px-2 py-2.5 text-center shadow-[-6px_0_10px_-4px_rgba(15,23,42,0.10)] dark:border-slate-700 dark:bg-slate-800">
                  Actions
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
                    ? 'bg-slate-50 group-hover:bg-[#EEF5FF] dark:bg-slate-900/80 dark:group-hover:bg-slate-800'
                    : 'bg-white group-hover:bg-[#EEF5FF] dark:bg-card dark:group-hover:bg-slate-800';
                  const rowBg = isEvenRow
                    ? 'bg-slate-50/65 hover:bg-blue-50/40 dark:bg-slate-900/40 dark:hover:bg-slate-800/70'
                    : 'bg-white hover:bg-blue-50/40 dark:bg-card dark:hover:bg-slate-800/70';

                  const mfgSnap = po.manufacturer_snapshot;
                  const mfgLive = manufacturerById.get(po.manufacturer_id);
                  const mfgName = mfgLive?.manufacturer_name || mfgSnap?.manufacturer_name || '—';
                  const mfgScheduleM =
                    mfgLive?.schedule_m_status || mfgSnap?.schedule_m_status || 'Audit Pending';
                  const preferredFollowUpCall = getPreferredVendorPhone(
                    mfgLive || {
                      phone: mfgSnap?.phone,
                      whatsapp: mfgSnap?.phone,
                      contact_person: mfgSnap?.contact_person,
                    },
                    'Order Follow-Up',
                    'call',
                  );
                  const preferredFollowUpWa = getPreferredVendorPhone(
                    mfgLive || {
                      phone: mfgSnap?.phone,
                      whatsapp: mfgSnap?.phone,
                      contact_person: mfgSnap?.contact_person,
                    },
                    'Order Follow-Up',
                    'whatsapp',
                  );
                  const mfgContactPerson =
                    preferredFollowUpCall.name || mfgLive?.contact_person || mfgSnap?.contact_person || '';
                  const mfgPhone =
                    preferredFollowUpCall.phone || mfgLive?.phone || mfgLive?.whatsapp || mfgSnap?.phone || '';
                  const mfgWaPhone =
                    preferredFollowUpWa.phone || mfgLive?.whatsapp || mfgLive?.phone || mfgSnap?.phone || '';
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
                  const isCriticalAge =
                    !delivered && !cancelled && (overdueInfo.overdue || daysShown > 60 || isPastEta);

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
                      {/* Col 1 — PO # & DATE (Sticky Left) */}
                      <td
                        className={`sticky left-0 z-10 w-[108px] min-w-[104px] border-b border-slate-100 px-3 ${cellPadY} align-top whitespace-nowrap shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] transition-colors dark:border-border ${stickyCellBg}`}
                      >
                        <div className="font-bold text-slate-900 dark:text-foreground tabular-nums text-[11.5px]">
                          {po.po_number}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          {formatReadablePoDate(po.po_date)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {po.order_type === 'New Order' ? 'NEW' : 'REPEAT'}
                          </span>
                          {po.entry_source === 'Manual Entry' && (
                            <span className="rounded bg-indigo-50/80 px-1 py-0.5 text-[8.5px] font-semibold text-indigo-700/80 dark:bg-indigo-950/40 dark:text-indigo-300">
                              Manual
                            </span>
                          )}
                          {po.entry_source === 'Excel Import' && (
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              Imported
                            </span>
                          )}
                          {(po.revision_no ?? 1) > 1 && (
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              Rev {po.revision_no}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Col 2 — BRAND, PACKING & COMPOSITION */}
                      <td className={`w-[220px] min-w-[205px] max-w-[240px] border-b border-slate-100 px-3 ${cellPadY} align-top dark:border-border`}>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-bold text-slate-900 dark:text-foreground leading-tight">
                            {primaryItem?.brand_name || '—'}
                          </span>
                          {moreCount > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenItemsPoId((cur) => (cur === po.id ? null : po.id));
                              }}
                              className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              title={items.map((it) => it.brand_name).join(', ')}
                            >
                              +{moreCount} more
                            </button>
                          )}
                        </div>

                        {openItemsPoId === po.id && moreCount > 0 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 text-[10px] space-y-1 shadow-xs dark:border-slate-700 dark:bg-slate-800"
                          >
                            <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                              <span>{items.length} Items</span>
                              <button
                                type="button"
                                onClick={() => setOpenItemsPoId(null)}
                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="size-3" />
                              </button>
                            </div>
                            {items.map((it, idx) => (
                              <div
                                key={`${po.id}-it-${idx}`}
                                className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                              >
                                <span className="truncate font-medium">{it.brand_name}</span>
                                <span className="shrink-0 tabular-nums text-[9.5px] text-slate-500 dark:text-slate-400">
                                  {Number(it.batch_qty || 0).toLocaleString('en-IN')} × {it.packing || '—'} · ₹{Number(it.unit_rate || 0).toFixed(2)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {primaryItem && (
                          <div className="mt-0.5 text-[10.5px] font-medium text-slate-600 dark:text-muted-foreground tabular-nums truncate">
                            {[
                              primaryItem.dosage_form,
                              `${Number(primaryItem.batch_qty || 0).toLocaleString('en-IN')} × ${primaryItem.packing || '—'}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}

                        <div className="mt-1">
                          {resolvedComp ? (
                            <div className="space-y-0.5">
                              <p
                                className={`text-[10.5px] leading-snug text-slate-500 dark:text-slate-400 ${
                                  compNeedsCollapse && !isSaltExpanded ? 'line-clamp-1' : ''
                                }`}
                                title={resolvedComp}
                              >
                                {resolvedComp}
                                {compIsFromCatalog && (
                                  <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 text-[8.5px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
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
                                  className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer dark:bg-slate-800 dark:text-indigo-300"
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

                      {/* Col 3 — MANUFACTURER & CONTACT (Balanced Compact) */}
                      <td className={`w-[172px] min-w-[162px] max-w-[185px] border-b border-slate-100 px-3 ${cellPadY} align-top dark:border-border`}>
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-foreground">
                          <span
                            className={`size-1.5 rounded-full shrink-0 ${
                              mfgScheduleM === 'Verified Compliant'
                                ? 'bg-emerald-500'
                                : mfgScheduleM === 'High Risk - PO Blocked'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-400'
                            }`}
                            title={`Schedule M: ${mfgScheduleM}`}
                          />
                          <span className="truncate text-[11.5px]" title={mfgName}>
                            {mfgName}
                          </span>
                        </div>
                        <div className="mt-0.5 pl-3 space-y-0.5 text-[10px]">
                          {mfgContactPerson && (
                            <div
                              className="truncate text-slate-500 dark:text-muted-foreground"
                              title={mfgContactPerson}
                            >
                              {mfgContactPerson}
                            </div>
                          )}
                          {mfgPhone ? (
                            <div className="flex items-center gap-1">
                              <span className="font-mono font-medium tabular-nums text-slate-600 dark:text-slate-300 truncate">
                                {mfgPhone}
                              </span>
                              {telUrl && (
                                <a
                                  href={telUrl}
                                  onClick={(e) => e.stopPropagation()}
                                  title={`Call ${mfgPhone}`}
                                  className="inline-flex size-4.5 shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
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
                                  className="inline-flex size-4.5 shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-emerald-600 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-400"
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

                      {/* Col 4 — RATE & MRP */}
                      {showRateMrpCol && (
                        <td className={`w-[122px] min-w-[116px] border-b border-slate-100 px-3 ${cellPadY} align-top text-right whitespace-nowrap dark:border-border`}>
                          <div className="tabular-nums">
                            <span className="font-bold text-slate-900 dark:text-foreground">
                              ₹{unitRate.toFixed(2)}
                            </span>
                            <span className="ml-1 text-[9px] font-medium text-slate-400">
                              +{gstPct}%
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] tabular-nums text-slate-500 dark:text-muted-foreground">
                            MRP {mrp > 0 ? `₹${mrp.toFixed(0)}` : '—'}
                          </div>
                          {(mrpMultiplier !== null || marginPct !== null) && (
                            <div className="mt-1 flex items-center justify-end gap-1">
                              {mrpMultiplier !== null ? (
                                <span
                                  title={
                                    mrpMultiplier > 25
                                      ? 'Unusually high MRP-to-Rate multiple (>25×) — verify strip/unit rate vs box MRP.'
                                      : undefined
                                  }
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold tabular-nums ${
                                    mrpMultiplier > 25
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
                                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                  }`}
                                >
                                  {mrpMultiplier.toFixed(1)}× MRP{mrpMultiplier > 25 ? ' ?' : ''}
                                </span>
                              ) : (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                  {marginPct}% GM
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Col 5 — TOTAL & BALANCE */}
                      <td className={`w-[144px] min-w-[138px] border-b border-slate-100 px-3 ${cellPadY} align-top text-right whitespace-nowrap dark:border-border`}>
                        <div className="font-bold text-slate-900 dark:text-foreground tabular-nums">
                          {formatINR(grandTotal)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          Adv {formatINR(adv)} · Bal {formatINR(bal)}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                            payStatus === 'Fully Paid'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : payStatus === 'Advance Paid' || payStatus === 'Partially Paid'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {payStatus}
                        </span>
                      </td>

                      {/* Col 6 — STAGE */}
                      <td className={`w-[134px] min-w-[128px] border-b border-slate-100 px-3 ${cellPadY} align-top dark:border-border`}>
                        <span
                          className={`inline-block max-w-full truncate rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getStageBadgeClass(
                            po.production_stage,
                          )}`}
                          title={po.production_stage}
                        >
                          {SHORT_STAGE_LABELS[po.production_stage] || po.production_stage}
                        </span>
                        <div className="mt-1.5 h-1 w-full rounded-full bg-slate-200/80 dark:bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              delivered
                                ? 'bg-emerald-500'
                                : isCriticalAge
                                  ? 'bg-rose-500'
                                  : 'bg-blue-600 dark:bg-blue-500'
                            }`}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[9.5px] font-medium">
                          <span
                            title={po.mail_confirmed ? 'Mail Confirmed' : 'Mail Pending'}
                            className={
                              po.mail_confirmed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }
                          >
                            Mail
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span
                            title={po.coa_received ? 'COA Verified' : 'COA Pending'}
                            className={
                              po.coa_received
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }
                          >
                            COA
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span
                            title={po.bilty_number ? `Bilty: ${po.bilty_number}` : 'No Bilty yet'}
                            className={
                              po.bilty_number
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }
                          >
                            Bilty
                          </span>
                        </div>
                      </td>

                      {/* Col 7 — ETA & AGING */}
                      {showEtaAgingCol && (
                        <td className={`w-[108px] min-w-[102px] border-b border-slate-100 px-3 ${cellPadY} align-top whitespace-nowrap dark:border-border`}>
                          {delivered ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Delivered
                              </span>
                              {po.delivered_at && (
                                <div className="text-[10px] text-slate-500 tabular-nums">
                                  {formatReadablePoDate(po.delivered_at)}
                                </div>
                              )}
                            </div>
                          ) : cancelled ? (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              Cancelled
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              {etaIso && (
                                <div className="flex items-center gap-1 text-[10px] font-semibold tabular-nums text-slate-800 dark:text-foreground">
                                  <span>{formatReadablePoDate(etaIso)}</span>
                                  {isEstimatedEta && (
                                    <span
                                      title={`Estimated from PO Date + ${po.order_type === 'New Order' ? 45 : 25}d`}
                                      className="text-[8.5px] font-medium text-slate-400"
                                    >
                                      Est.
                                    </span>
                                  )}
                                </div>
                              )}
                              {isCriticalAge ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 tabular-nums dark:bg-rose-900/40 dark:text-rose-300">
                                  PO: {daysPo}d{isPastEta ? '!' : ''}
                                </span>
                              ) : daysShown >= 45 ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-800 tabular-nums dark:bg-amber-900/40 dark:text-amber-300">
                                  PO: {daysPo}d
                                </span>
                              ) : (
                                <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                                  PO: {daysPo}d
                                </div>
                              )}
                              {daysArt !== null && (
                                <div className="text-[9.5px] text-slate-400 tabular-nums">
                                  Art: {daysArt}d
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Optional — Cylinder / Inv */}
                      {showCylinderCol && (
                        <td className={`w-[112px] min-w-[110px] border-b border-slate-100 px-3 ${cellPadY} align-top whitespace-nowrap dark:border-border`}>
                          {po.cylinder_inventory_note ? (
                            <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {po.cylinder_inventory_note}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400">No</span>
                          )}
                        </td>
                      )}

                      {/* Optional — Last Remark */}
                      {showRemarksCol && (
                        <td className={`w-[185px] min-w-[175px] max-w-[205px] overflow-hidden border-b border-slate-100 px-3 ${cellPadY} align-top dark:border-border`}>
                          {po.special_instructions ? (
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenRemarkPoId((cur) => (cur === po.id ? null : po.id));
                                }}
                                title={po.special_instructions}
                                className={`block w-full text-left text-[10.5px] text-slate-600 hover:text-slate-900 dark:text-slate-300 cursor-pointer ${
                                  openRemarkPoId === po.id ? 'whitespace-normal break-words' : 'truncate'
                                }`}
                              >
                                {po.special_instructions}
                              </button>
                              {po.special_instructions.length > 34 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenRemarkPoId((cur) => (cur === po.id ? null : po.id));
                                  }}
                                  className="text-[9.5px] font-medium text-blue-600 hover:underline cursor-pointer"
                                >
                                  {openRemarkPoId === po.id ? 'Collapse' : 'Read full'}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">—</span>
                          )}
                        </td>
                      )}

                      {/* Optional — Next Follow-Up */}
                      {showFollowUpCol && (
                        <td className={`w-[112px] min-w-[108px] border-b border-slate-100 px-2.5 ${cellPadY} align-top whitespace-nowrap text-[10px] tabular-nums dark:border-border`}>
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

                      {/* Optional — E-Way Bill / Bilty */}
                      {showEwayCol && (
                        <td className={`w-[130px] min-w-[124px] border-b border-slate-100 px-2.5 ${cellPadY} align-top whitespace-nowrap text-[10px] font-mono dark:border-border`}>
                          {po.eway_bill_no || po.bilty_number ? (
                            <div className="space-y-0.5">
                              {po.eway_bill_no && (
                                <div className="text-slate-700 dark:text-foreground truncate">
                                  EWB: {po.eway_bill_no}
                                </div>
                              )}
                              {po.bilty_number && (
                                <div className="text-blue-700 dark:text-blue-400 truncate">
                                  LR: {po.bilty_number}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}

                      {/* Col 8 — ACTIONS (Sticky Right — Sleek 2-Icon + ⋯ Overflow Menu) */}
                      <td
                        className={`sticky right-0 z-10 w-[88px] min-w-[88px] border-b border-slate-100 px-2 ${cellPadY} align-top text-center whitespace-nowrap shadow-[-6px_0_10px_-4px_rgba(15,23,42,0.10)] transition-colors dark:border-border ${stickyCellBg}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1">
                          {subView === 'deleted' ? (
                            <button
                              type="button"
                              title="Restore PO"
                              onClick={() => void handleRestorePo(po)}
                              className="inline-flex size-7 items-center justify-center rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 cursor-pointer"
                            >
                              <RotateCcw className="size-3.5" />
                            </button>
                          ) : (
                            <>
                              {!delivered && !cancelled ? (
                                <button
                                  type="button"
                                  title="Mark Received (PDF)"
                                  onClick={() => setGrnPo(po)}
                                  className="inline-flex size-7 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
                                >
                                  <PackageCheck className="size-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title="View / Download A4 PO PDF"
                                  onClick={() => openPurchaseOrderPrintWindow({ po })}
                                  className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <FileText className="size-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                title="More actions"
                                aria-haspopup="menu"
                                aria-expanded={actionMenuState?.po.id === po.id}
                                onClick={(e) =>
                                  openRowActionMenu(e, po, rowIdx, filteredOrders.length)
                                }
                                className={`inline-flex size-7 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                                  actionMenuState?.po.id === po.id
                                    ? 'border-slate-400 bg-slate-200 text-slate-900 dark:border-slate-500 dark:bg-slate-700 dark:text-white'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                }`}
                              >
                                <MoreHorizontal className="size-4" />
                              </button>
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

        {/* Non-Clipping Pinned Summary Footer Bar (Outside overflow-auto so Balance Due NEVER clips!) */}
        <div className="shrink-0 border-t-2 border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              Showing{' '}
              <strong className="text-slate-900 dark:text-white">
                {visibleTotals.count}
              </strong>{' '}
              PO{visibleTotals.count === 1 ? '' : 's'}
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
        </div>
      </div>
      </div>

      {/* High-Z Portal Overflow Action Menu (Never Clipped by Scroll Box) */}
      {actionMenuState &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[85]"
              onClick={() => setActionMenuState(null)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                left: `${actionMenuState.left}px`,
                top: `${actionMenuState.top}px`,
                transform: actionMenuState.openUp ? 'translateY(-100%)' : 'none',
                width: '224px',
              }}
              className="z-[90] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              {(() => {
                const po = actionMenuState.po;
                const mfgLive = manufacturerById.get(po.manufacturer_id);
                const preferredFollowUpWa = getPreferredVendorPhone(
                  mfgLive || {
                    phone: po.manufacturer_snapshot?.phone,
                    whatsapp: po.manufacturer_snapshot?.phone,
                    contact_person: po.manufacturer_snapshot?.contact_person,
                  },
                  'Order Follow-Up',
                  'whatsapp',
                );
                const waPhone = preferredFollowUpWa.phone;
                const waUrl = formatWhatsAppUrl(
                  waPhone,
                  `Namaste ${preferredFollowUpWa.name ? `${preferredFollowUpWa.name} ji, ` : ''}from Madrosc Pharma! Follow-up on PO ${po.po_number} (${po.production_stage}). Please share update & COA status.`,
                );
                const isOpen =
                  !isPoDelivered(po.production_stage) && po.production_stage !== 'Cancelled';
                return (
                  <>
                    <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1 truncate">
                      {po.po_number}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setSelectedPoId(po.id);
                        setActionMenuState(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ExternalLink className="size-3.5 text-slate-500" />
                      Open Order Control Drawer
                    </button>
                    {mfgLive && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setDeptContactsMfg(mfgLive);
                          setActionMenuState(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Users className="size-3.5" />
                        Dept Contacts
                      </button>
                    )}
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        onClick={() => setActionMenuState(null)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <MessageCircle className="size-3.5 text-emerald-600" />
                        {preferredFollowUpWa.department ? 'WhatsApp Follow-Up' : 'WhatsApp Vendor Follow-Up'}
                      </a>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        openPurchaseOrderPrintWindow({ po });
                        setActionMenuState(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Printer className="size-3.5 text-slate-500" />
                      Download A4 PO PDF
                    </button>
                    {(() => {
                      const nextStage = isOpen ? getNextPipelineStage(po.production_stage) : null;
                      return nextStage ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            void handleQuickAdvanceStage(po, nextStage);
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-semibold text-[#1D4ED8] hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <ArrowRight className="size-3.5" />
                          Advance → {SHORT_STAGE_LABELS[nextStage] || nextStage}
                        </button>
                      ) : null;
                    })()}
                    {isOpen && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setGrnPo(po);
                          setActionMenuState(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <PackageCheck className="size-3.5" />
                        Mark Received &amp; Sync Products
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        openPoBuilder({ repeatPo: po });
                        setActionMenuState(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Repeat className="size-3.5 text-slate-500" />
                      Repeat PO (Clone)
                    </button>
                    {isSuperAdmin && (
                      <>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            openPoBuilder({ editPo: po });
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="size-3.5" />
                          Edit PO
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setDeleteTargetPo(po);
                            setActionMenuState(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                          Delete PO
                        </button>
                      </>
                    )}
                  </>
                );
              })()}
            </div>
          </>,
          document.body,
        )}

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
        liveManufacturer={selectedPo ? manufacturerById.get(selectedPo.manufacturer_id) || null : null}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setSelectedPoId(null)}
        onUpdated={() => void fetchData()}
        onOpenGrnModal={(po) => setGrnPo(po)}
        onEditPo={(po) => openPoBuilder({ editPo: po })}
        onOpenDeptContacts={(mfg) => setDeptContactsMfg(mfg)}
      />

      <VendorDepartmentContactsModal
        isOpen={Boolean(deptContactsMfg)}
        manufacturer={deptContactsMfg}
        onClose={() => setDeptContactsMfg(null)}
        onSaved={(updated) => {
          setDeptContactsMfg(updated);
          void fetchData();
        }}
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
        approvals={approvals}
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
