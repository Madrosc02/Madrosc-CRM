import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Copy,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FilePlus2,
  FlaskConical,
  Layers,
  Minus,
  MoreHorizontal,
  Package,
  Plus,
  Sparkles,
  Stethoscope,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { PharmaSearchCombobox, type PharmaSearchOption } from '../common/PharmaSearchCombobox';
import { useToast } from '../../contexts/ToastContext';
import { calculateProductMetrics } from '../../utils/productAnalytics';
import {
  getProductQuadrant,
  ProductAnalyticsDashboard,
  type ProfitabilityQuadrant,
} from './ProductAnalyticsCharts';
import { SkuDossierDrawer } from './SkuDossierDrawer';
import { ProductIndicationModal } from './ProductIndicationModal';
import { PriceListExporterModal } from './PriceListExporterModal';
import { searchProductsSmart } from '../../lib/smartProductSearch';
import {
  AutoSchemeAdvisorBanner,
  SeasonalNewLaunchSpotlight,
  SpecialDemandNewLaunchRadar,
} from './ProductPortfolioWeaponsSection';
import { formatINR } from '../../lib/currencyFormat';
import {
  saveBulkPcdOverrides,
  savePcdProductOverride,
  type DosageForm,
  type StockExpiryStatus,
} from '../../lib/pcdUnitEconomics';
import type { Product } from '../../types';

type CatalogTab = 'catalog' | 'analytics' | 'radar';
type KpiStripFilter = 'all' | 'low-stock' | 'near-expiry' | 'reorder';

const DOSAGE_FORM_OPTIONS: Array<'All' | DosageForm> = [
  'All',
  'Tablets',
  'Capsules',
  'Syrups',
  'Injectables',
  'Ointments',
  'Nutraceuticals',
];

const STOCK_STATUS_OPTIONS: Array<'All' | StockExpiryStatus> = [
  'All',
  'In Stock',
  'Low Stock',
  'Near-Expiry Push',
];

const PERF_CATEGORY_OPTIONS = ['All', 'Top Selling', 'Slow Moving', 'Declining'] as const;
const SCHEME_PRESETS = ['10+1', '10+2', '5+1', 'Net Rate'] as const;

const QUADRANT_LABELS: Record<ProfitabilityQuadrant, string> = {
  star: 'Portfolio Stars',
  builder: 'Margin Builders',
  cow: 'Volume Cash Cows',
  review: 'Review / Phase-Out',
};

const ProductsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, enterpriseRole } = useAuth();
  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';

  // Screen-share safe privacy default: ALWAYS Hidden on load even for Super Admin!
  const [adminCostVisible, setAdminCostVisible] = useState(false);
  const showAdminCost = isSuperAdmin && adminCostVisible;

  const {
    products,
    invoices,
    allPayments,
    customers,
    specialDemands,
    updateSpecialDemandStatus,
    openAddProductModal,
    openEditProductModal,
    openBulkImportProductsModal,
    updateProduct,
    deleteProduct,
  } = useApp();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<CatalogTab>('catalog');
  const [searchTerm, setSearchTerm] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [manufacturerFilter, setManufacturerFilter] = useState('All');
  const [dosageFilter, setDosageFilter] = useState<'All' | DosageForm>('All');
  const [stockFilter, setStockFilter] = useState<'All' | StockExpiryStatus>('All');
  const [perfFilter, setPerfFilter] = useState<string>('All');
  const [kpiStripFilter, setKpiStripFilter] = useState<KpiStripFilter>('all');
  const [quadrantFilter, setQuadrantFilter] = useState<ProfitabilityQuadrant | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedSaltIds, setExpandedSaltIds] = useState<Set<string>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isSchemePopoverOpen, setIsSchemePopoverOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [overridesVersion, setOverridesVersion] = useState(0);
  const [dossierProduct, setDossierProduct] = useState<Product | null>(null);
  const [indicationProduct, setIndicationProduct] = useState<Product | null>(null);
  const [inlineRateEdit, setInlineRateEdit] = useState(false);
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [mrpDrafts, setMrpDrafts] = useState<Record<string, string>>({});
  const costInputRefs = React.useRef<Record<string, HTMLInputElement | null>>({});

  const [dateRange, setDateRange] = useState({
    start: new Date(new Date().setFullYear(new Date().getFullYear() - 1)).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0],
  });

  React.useEffect(() => {
    const onStorage = () => setOverridesVersion((v) => v + 1);
    window.addEventListener('pcd-product-overrides-updated', onStorage);
    return () => window.removeEventListener('pcd-product-overrides-updated', onStorage);
  }, []);

  React.useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = () => setOpenMenuId(null);
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [openMenuId]);

  const metricsMap = useMemo(() => {
    void overridesVersion;
    return calculateProductMetrics(products, invoices || [], customers || [], dateRange);
  }, [products, invoices, customers, dateRange, overridesVersion]);

  const totalPartnersCount = customers.length;

  const matrixThresholds = useMemo(() => {
    const pts = products
      .map((p) => metricsMap.get(p.id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m && (m.averageMonthlySale > 0 || m.totalRevenue > 0)));
    if (pts.length === 0) return { volumeThreshold: 50, marginThreshold: 40 };
    const sortedVol = pts.map((m) => Math.round(m.averageMonthlySale)).sort((a, b) => a - b);
    const mid = Math.floor(sortedVol.length / 2);
    const volMid =
      sortedVol.length % 2 === 0
        ? Math.round((sortedVol[mid - 1] + sortedVol[mid]) / 2)
        : sortedVol[mid];
    const avgMargin = pts.reduce((s, m) => s + m.averageMarginPercent, 0) / pts.length;
    return {
      volumeThreshold: Math.max(10, volMid),
      marginThreshold: Math.round(Math.min(50, Math.max(30, avgMargin))),
    };
  }, [products, metricsMap]);

  const executiveKpis = useMemo(() => {
    let marginSum = 0;
    let costedCount = 0;
    let activeCount = 0;
    let lowStockCount = 0;
    let nearExpiryCount = 0;
    let reorderIndentCount = 0;

    products.forEach((p) => {
      const m = metricsMap.get(p.id);
      if (!m) return;
      if (p.status !== 'Inactive') {
        activeCount++;
        if (m.economics.netPcdRate > 0 && m.economics.landingCost > 0) {
          marginSum += m.averageMarginPercent;
          costedCount++;
        }
      }
      if (m.economics.isLowStock) lowStockCount++;
      if (m.economics.isNearExpiry) nearExpiryCount++;
      if (m.economics.needsReorderIndent) reorderIndentCount++;
    });

    return {
      activeCount,
      lowStockCount,
      nearExpiryCount,
      reorderIndentCount,
      costedCount,
      avgNetMargin: costedCount > 0 ? marginSum / costedCount : 0,
    };
  }, [products, metricsMap]);

  const allSegments = useMemo(() => {
    const segments = new Set(products.map((p) => p.segment).filter(Boolean) as string[]);
    return ['All', ...Array.from(segments).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const manufacturerOptions = useMemo(() => {
    if (!showAdminCost) return [];
    const counts = new Map<string, number>();
    products.forEach((p) => {
      const mName = (p.manufacturerName || p.manufacturer || '').trim();
      if (!mName) return;
      counts.set(mName, (counts.get(mName) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, showAdminCost]);

  const smartMatchMap = useMemo(() => {
    const map = new Map<string, string | null>();
    if (!searchTerm.trim()) return map;
    const matches = searchProductsSmart(products, searchTerm, {
      includeManufacturer: showAdminCost,
    });
    matches.forEach((mt) => {
      if (mt.item.id) map.set(mt.item.id, mt.matchReason);
    });
    return map;
  }, [products, searchTerm, showAdminCost]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim();
    const smartIdSet = q
      ? new Set(
          searchProductsSmart(products, q, { includeManufacturer: showAdminCost }).map(
            (mt) => mt.item.id,
          ),
        )
      : null;

    return products.filter((p) => {
      const m = metricsMap.get(p.id);
      if (!m) return false;

      if (q) {
        const directHsn = (p.hsnCode || '').toLowerCase().includes(q.toLowerCase());
        if (!directHsn && smartIdSet && !smartIdSet.has(p.id)) return false;
      }

      if (segmentFilter !== 'All' && p.segment !== segmentFilter) return false;
      if (showAdminCost && manufacturerFilter !== 'All') {
        const mName = (p.manufacturerName || p.manufacturer || '').trim();
        if (mName !== manufacturerFilter) return false;
      }
      if (dosageFilter !== 'All' && m.economics.dosageForm !== dosageFilter) return false;
      if (stockFilter !== 'All' && m.economics.stockStatus !== stockFilter) return false;
      if (perfFilter !== 'All' && m.category !== perfFilter) return false;

      if (kpiStripFilter === 'low-stock' && !m.economics.isLowStock) return false;
      if (kpiStripFilter === 'near-expiry' && !m.economics.isNearExpiry) return false;
      if (kpiStripFilter === 'reorder' && !m.economics.needsReorderIndent) return false;

      if (showAdminCost && quadrantFilter) {
        const qMatch = getProductQuadrant(
          Math.round(m.averageMonthlySale),
          m.averageMarginPercent,
          matrixThresholds.volumeThreshold,
          matrixThresholds.marginThreshold,
        );
        if (qMatch !== quadrantFilter) return false;
      }

      return true;
    });
  }, [
    products,
    metricsMap,
    searchTerm,
    segmentFilter,
    manufacturerFilter,
    dosageFilter,
    stockFilter,
    perfFilter,
    kpiStripFilter,
    quadrantFilter,
    matrixThresholds,
    showAdminCost,
  ]);

  const handleToggleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSaltExpand = (id: string) => {
    setExpandedSaltIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyRateMrp = async (product: Product) => {
    const m = metricsMap.get(product.id);
    if (!m) return;
    const text = `${product.brandName} (${product.packing}) · ${product.composition} | Rate: ${formatINR(m.economics.netPcdRate)} | MRP: ${formatINR(m.economics.mrp)} | Scheme: ${m.economics.schemeLabel}`;
    try {
      await navigator.clipboard.writeText(text);
      addToast(`Copied Rate & MRP for ${product.brandName}`, 'success');
    } catch {
      addToast('Unable to copy to clipboard.', 'error');
    }
  };

  const handleInlineSheetSave = async (
    product: Product,
    field: 'cost' | 'rate' | 'mrp',
    rawVal: string,
  ) => {
    const trimmed = rawVal.trim();
    const parsed = trimmed === '' ? 0 : Math.max(0, Number(trimmed) || 0);
    const econ = metricsMap.get(product.id)?.economics;
    if (!econ) return;

    try {
      if (field === 'cost') {
        if (Math.abs(parsed - econ.landingCost) < 0.005) return;
        savePcdProductOverride(product.id, { landingCost: parsed });
        await updateProduct(product.id, { purchaseCost: parsed });
        window.dispatchEvent(new Event('pcd-product-overrides-updated'));
        addToast(`Saved Purchase Cost for ${product.brandName}`, 'success');
      } else if (field === 'rate') {
        if (Math.abs(parsed - econ.netPcdRate) < 0.005) return;
        savePcdProductOverride(product.id, { netPcdRate: parsed, ptr: parsed, pts: parsed });
        await updateProduct(product.id, { sellingRate: parsed, purchaseRate: parsed });
        window.dispatchEvent(new Event('pcd-product-overrides-updated'));
        addToast(`Saved Rate for ${product.brandName}`, 'success');
      } else if (field === 'mrp') {
        if (Math.abs(parsed - econ.mrp) < 0.005) return;
        await updateProduct(product.id, { mrp: parsed });
        window.dispatchEvent(new Event('pcd-product-overrides-updated'));
        addToast(`Saved MRP for ${product.brandName}`, 'success');
      }
    } catch {
      addToast('Saved locally; could not sync column to server yet.', 'info');
    }
  };

  const handleBulkApplyScheme = (schemeLabel: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    saveBulkPcdOverrides(ids, { schemeLabel });
    setOverridesVersion((v) => v + 1);
    setIsSchemePopoverOpen(false);
    addToast(`Applied "${schemeLabel}" trade scheme to ${ids.length} SKU(s).`, 'success');
  };

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    segmentFilter !== 'All' ||
    (showAdminCost && manufacturerFilter !== 'All') ||
    dosageFilter !== 'All' ||
    stockFilter !== 'All' ||
    perfFilter !== 'All' ||
    kpiStripFilter !== 'all' ||
    Boolean(showAdminCost && quadrantFilter);

  const clearAllFilters = () => {
    setSearchTerm('');
    setSegmentFilter('All');
    setManufacturerFilter('All');
    setDosageFilter('All');
    setStockFilter('All');
    setPerfFilter('All');
    setKpiStripFilter('all');
    setQuadrantFilter(null);
  };

  const toggleKpiFilter = (next: KpiStripFilter) => {
    setActiveTab('catalog');
    setKpiStripFilter((prev) => (prev === next ? 'all' : next));
  };

  const activeDossierMetrics = dossierProduct ? metricsMap.get(dossierProduct.id) || null : null;

  return (
    <div className="w-full max-w-full min-w-0 space-y-3.5">
      {/* Compact Single-Row Executive Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Product Catalog
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Rate card, FEFO stock health &amp; SKU master
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setAdminCostVisible((prev) => {
                  const next = !prev;
                  if (!next) {
                    setManufacturerFilter('All');
                    setQuadrantFilter(null);
                  }
                  return next;
                });
              }}
              title="Toggle internal Cost, Margin & Manufacturer visibility (defaults to Hidden for safe screen-sharing)"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                showAdminCost
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0e1525] text-slate-600 dark:text-slate-300 hover:bg-slate-50'
              }`}
            >
              {showAdminCost ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{showAdminCost ? 'Admin Cost: Visible' : 'Admin Cost: Hidden'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setInlineRateEdit((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-colors text-xs font-semibold cursor-pointer ${
              inlineRateEdit
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'bg-white dark:bg-[#0e1525] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#141e33]'
            }`}
          >
            <Edit2 className="w-3.5 h-3.5" />
            {inlineRateEdit ? 'Editing Rate & MRP' : 'Edit Rate & MRP'}
          </button>

          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-[#141e33] transition-colors text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            Export Price List
          </button>
          <button
            type="button"
            onClick={openBulkImportProductsModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-[#141e33] transition-colors text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-slate-400" />
            Import Sheet
          </button>
          <button
            type="button"
            onClick={openAddProductModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white rounded-lg transition-colors text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Product
          </button>
        </div>
      </div>

      {/* Slim Unified Executive Metric Strip */}
      <div className="bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-x-auto">
        <div className="flex items-stretch divide-x divide-slate-200 dark:divide-slate-800 min-w-[600px] tabular-nums">
          <button
            type="button"
            onClick={() => toggleKpiFilter('all')}
            className={`flex-1 px-4 py-2.5 text-left transition-colors cursor-pointer hover:bg-slate-50 dark:hover:bg-[#141e33]/60 ${
              kpiStripFilter === 'all' ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
            }`}
          >
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Active SKUs
            </span>
            <span className="text-lg font-bold text-slate-900 dark:text-white">
              {executiveKpis.activeCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleKpiFilter('low-stock')}
            className={`flex-1 px-4 py-2.5 text-left transition-colors cursor-pointer hover:bg-rose-50/40 dark:hover:bg-rose-950/20 ${
              kpiStripFilter === 'low-stock' ? 'bg-rose-50/70 dark:bg-rose-950/30' : ''
            }`}
          >
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Low Stock (&lt;15d)
            </span>
            <span className="text-lg font-bold text-rose-600 dark:text-rose-400">
              {executiveKpis.lowStockCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleKpiFilter('near-expiry')}
            className={`flex-1 px-4 py-2.5 text-left transition-colors cursor-pointer hover:bg-amber-50/40 dark:hover:bg-amber-950/20 ${
              kpiStripFilter === 'near-expiry' ? 'bg-amber-50/70 dark:bg-amber-950/30' : ''
            }`}
          >
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Near Expiry (&lt;180d)
            </span>
            <span className="text-lg font-bold text-amber-600 dark:text-amber-400">
              {executiveKpis.nearExpiryCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleKpiFilter('reorder')}
            className={`flex-1 px-4 py-2.5 text-left transition-colors cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 ${
              kpiStripFilter === 'reorder' ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
            }`}
          >
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              90d Reorder Indent
            </span>
            <span className="text-lg font-bold text-indigo-700 dark:text-indigo-300">
              {executiveKpis.reorderIndentCount}
            </span>
          </button>

          {showAdminCost && (
            <div className="flex-1 px-4 py-2.5 text-left bg-amber-50/35 dark:bg-amber-950/15">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 block">
                Avg. Net Margin ({executiveKpis.costedCount}/{executiveKpis.activeCount} costed)
              </span>
              <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {executiveKpis.costedCount > 0 ? `${executiveKpis.avgNetMargin.toFixed(1)}%` : '—'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Clean 3-Tab Workspace Switcher */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'catalog' as const, label: `SKU Catalog (${products.length})`, icon: Package },
          { id: 'analytics' as const, label: 'Performance & Velocity', icon: TrendingUp },
          { id: 'radar' as const, label: `New Launch Demand Radar (${specialDemands.length})`, icon: FlaskConical },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 -mb-px transition-colors cursor-pointer ${
                active
                  ? 'border-[#1E3A5F] text-[#1E3A5F] dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SKU CATALOG (Default — Immediately Visible Above the Fold) */}
      {activeTab === 'catalog' && (
        <div className="space-y-3">
          {/* Clean 2-Row Filter Bar */}
          <div className="bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[230px] max-w-lg">
                <PharmaSearchCombobox
                  value={searchTerm}
                  onChange={setSearchTerm}
                  onSelect={(opt) => setSearchTerm(opt.value)}
                  options={(() => {
                    const opts: PharmaSearchOption[] = [];
                    const saltCounts = new Map<string, number>();
                    for (const p of products) {
                      const s = (p.composition || '').trim();
                      if (!s) continue;
                      saltCounts.set(s, (saltCounts.get(s) || 0) + 1);
                      const qty = Number((p as any).stockQty ?? (p as any).stock_qty ?? (p as any).stock ?? 0);
                      opts.push({
                        id: `brand-${p.id}`,
                        group: 'Matching Brands',
                        label: p.brandName,
                        sublabel: `${s} · ${p.packing || '—'}`,
                        badge: qty <= 0 ? 'Out' : qty <= 50 ? 'Low' : 'In Stock',
                        badgeTone: qty <= 0 ? 'rose' : qty <= 50 ? 'amber' : 'emerald',
                        searchText: `${p.brandName} ${s} ${p.packing || ''}`,
                        value: p.brandName,
                      });
                    }
                    saltCounts.forEach((count, salt) => {
                      opts.push({
                        id: `salt-${salt}`,
                        group: 'Matching Salts / Compositions',
                        label: salt,
                        badge: `${count} Product${count === 1 ? '' : 's'}`,
                        badgeTone: 'blue',
                        searchText: salt,
                        value: salt,
                      });
                    });
                    return opts;
                  })()}
                  placeholder="Type brand or salt initials (e.g. cef, amox clav, rab dom)..."
                  inputClassName="w-full pl-9 pr-8 py-1.5 bg-slate-50/70 dark:bg-[#141e33] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: 'All' },
                  { id: 'low-stock' as const, label: 'Low Stock' },
                  { id: 'near-expiry' as const, label: 'Near Expiry' },
                  { id: 'reorder' as const, label: '90d Reorder' },
                ].map((pill) => {
                  const active = kpiStripFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setKpiStripFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white dark:bg-blue-600 dark:border-blue-600'
                          : 'bg-slate-50 dark:bg-[#141e33] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
                {quadrantFilter && showAdminCost && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                    {QUADRANT_LABELS[quadrantFilter]}
                    <button
                      type="button"
                      onClick={() => setQuadrantFilter(null)}
                      className="hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by Therapeutic Segment"
                value={segmentFilter}
                onChange={(e) => setSegmentFilter(e.target.value)}
                className="py-1.5 px-2.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {allSegments.map((s) => (
                  <option key={s} value={s}>
                    {s === 'All' ? 'Segment: All' : s}
                  </option>
                ))}
              </select>

              {showAdminCost && (
                <select
                  aria-label="Filter by Manufacturer"
                  value={manufacturerFilter}
                  onChange={(e) => setManufacturerFilter(e.target.value)}
                  className="py-1.5 px-2.5 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-800/70 rounded-lg text-[11.5px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer"
                >
                  <option value="All">Manufacturer: All ({products.length})</option>
                  {manufacturerOptions.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} ({m.count})
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filter by Dosage Form"
                value={dosageFilter}
                onChange={(e) => setDosageFilter(e.target.value as 'All' | DosageForm)}
                className="py-1.5 px-2.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {DOSAGE_FORM_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d === 'All' ? 'Dosage Form: All' : d}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Stock or Expiry Status"
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value as 'All' | StockExpiryStatus)}
                className="py-1.5 px-2.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {STOCK_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st === 'All' ? 'Stock / Expiry: All' : st}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Performance Category"
                value={perfFilter}
                onChange={(e) => setPerfFilter(e.target.value)}
                className="py-1.5 px-2.5 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {PERF_CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'Performance: All' : cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Boxed Scrollable MNC Data Grid */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] shadow-sm overflow-hidden">
            <div className="max-h-[62vh] min-h-[380px] overflow-auto custom-scrollbar">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all visible products"
                        checked={filteredProducts.length > 0 && selectedIds.size === filteredProducts.length}
                        onChange={handleToggleSelectAll}
                        className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-600 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 min-w-[260px]">Brand, Salt &amp; Pack</th>
                    <th className="py-2.5 px-3 text-right min-w-[140px]">Rate &amp; MRP</th>
                    {showAdminCost && (
                      <th className="py-2.5 px-3 text-right min-w-[175px] bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                        Purchase Cost &amp; Margin
                      </th>
                    )}
                    <th className="py-2.5 px-3 text-center min-w-[96px]">Scheme</th>
                    <th className="py-2.5 px-3 min-w-[155px]">Stock &amp; Expiry</th>
                    <th className="py-2.5 px-3 min-w-[140px]">Partner Penetration</th>
                    <th className="py-2.5 px-3 text-right min-w-[122px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredProducts.length > 0 ? (
                    filteredProducts.map((product, rowIdx) => {
                      const m = metricsMap.get(product.id)!;
                      const econ = m.economics;
                      const isSelected = selectedIds.has(product.id);
                      const compText = product.composition || '';
                      const isLongSalt = compText.length > 65;
                      const isSaltExpanded = expandedSaltIds.has(product.id);
                      const isNearBottom = rowIdx >= filteredProducts.length - 3 && filteredProducts.length > 4;

                      return (
                        <tr
                          key={product.id}
                          onClick={() => setDossierProduct(product)}
                          className={`transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50/60 dark:bg-blue-950/30'
                              : 'even:bg-slate-50/50 dark:even:bg-slate-800/20 hover:bg-blue-50/35 dark:hover:bg-[#141e33]/60'
                          }`}
                        >
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Select ${product.brandName}`}
                              checked={isSelected}
                              onChange={() => handleToggleRow(product.id)}
                              className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-600 cursor-pointer"
                            />
                          </td>

                          <td className="py-2.5 px-3 max-w-[340px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[13px] text-slate-900 dark:text-white">
                                {String(product.brandName || '').trim() || (
                                  <span className="text-amber-700 dark:text-amber-300 italic">(Unnamed SKU)</span>
                                )}
                              </span>
                              {showAdminCost && m.priceAnomalies > 0 && (
                                <span title="Billed below landing cost!" className="text-rose-500">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </span>
                              )}
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                                {product.segment || 'General'}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-slate-600 dark:text-slate-300">
                              <span className={isLongSalt && !isSaltExpanded ? 'line-clamp-1' : ''}>
                                {compText}
                              </span>
                              {isLongSalt && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSaltExpand(product.id);
                                  }}
                                  className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {isSaltExpanded ? 'Hide' : '+ Full salt'}
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                              <span className="text-slate-500 dark:text-slate-400 font-medium">
                                {product.packing} · {econ.dosageForm} · HSN {product.hsnCode || '30049099'} · {econ.gstPercentage}% GST
                              </span>
                              {showAdminCost && (product.manufacturerName || product.manufacturer) && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200/70 dark:border-amber-800/60 font-semibold">
                                  Mfr: {product.manufacturerName || product.manufacturer}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIndicationProduct(product);
                                }}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-700 font-semibold cursor-pointer"
                              >
                                <Stethoscope className="w-2.5 h-2.5" />
                                Indication
                              </button>
                              {smartMatchMap.get(product.id) && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                                  {smartMatchMap.get(product.id)}
                                </span>
                              )}
                            </div>
                          </td>

                          <td
                            className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                            onClick={inlineRateEdit ? (e) => e.stopPropagation() : undefined}
                          >
                            {inlineRateEdit ? (
                              <div className="inline-flex flex-col items-end gap-1">
                                <label className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                                  <span>Rate</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={
                                      rateDrafts[product.id] !== undefined
                                        ? rateDrafts[product.id]
                                        : econ.netPcdRate > 0
                                          ? String(econ.netPcdRate)
                                          : ''
                                    }
                                    placeholder="0"
                                    onChange={(e) =>
                                      setRateDrafts((prev) => ({ ...prev, [product.id]: e.target.value }))
                                    }
                                    onBlur={() => {
                                      if (rateDrafts[product.id] !== undefined) {
                                        void handleInlineSheetSave(product, 'rate', rateDrafts[product.id]);
                                      }
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const val = rateDrafts[product.id] ?? (econ.netPcdRate > 0 ? String(econ.netPcdRate) : '');
                                        void handleInlineSheetSave(product, 'rate', val);
                                      }
                                    }}
                                    className="w-20 rounded border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-right text-xs font-bold text-slate-900 dark:text-white"
                                  />
                                </label>
                                <label className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                                  <span>MRP</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={
                                      mrpDrafts[product.id] !== undefined
                                        ? mrpDrafts[product.id]
                                        : econ.mrp > 0
                                          ? String(econ.mrp)
                                          : ''
                                    }
                                    placeholder="0"
                                    onChange={(e) =>
                                      setMrpDrafts((prev) => ({ ...prev, [product.id]: e.target.value }))
                                    }
                                    onBlur={() => {
                                      if (mrpDrafts[product.id] !== undefined) {
                                        void handleInlineSheetSave(product, 'mrp', mrpDrafts[product.id]);
                                      }
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const val = mrpDrafts[product.id] ?? (econ.mrp > 0 ? String(econ.mrp) : '');
                                        void handleInlineSheetSave(product, 'mrp', val);
                                      }
                                    }}
                                    className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-right text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                                  />
                                </label>
                              </div>
                            ) : (
                              <>
                                <p
                                  className={`text-[12.5px] font-bold ${
                                    econ.netPcdRate > 0
                                      ? 'text-slate-900 dark:text-white'
                                      : 'text-amber-700 dark:text-amber-300 font-sans font-semibold text-[11px]'
                                  }`}
                                >
                                  {econ.netPcdRate > 0 ? `Rate: ${formatINR(econ.netPcdRate)}` : 'Rate: Not set'}
                                </p>
                                <p
                                  className={`text-[11px] ${
                                    econ.mrp > 0
                                      ? 'text-slate-500 dark:text-slate-400'
                                      : 'text-slate-400 dark:text-slate-500 font-sans'
                                  }`}
                                >
                                  {econ.mrp > 0 ? `MRP: ${formatINR(econ.mrp)}` : 'MRP: Not set'}
                                </p>
                              </>
                            )}
                          </td>

                          {showAdminCost && (
                            <td
                              className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap bg-amber-50/35 dark:bg-amber-950/15"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {(() => {
                                const draftStr = costDrafts[product.id];
                                const liveCost =
                                  draftStr !== undefined
                                    ? Math.max(0, Number(draftStr) || 0)
                                    : econ.landingCost;
                                const liveRate =
                                  rateDrafts[product.id] !== undefined
                                    ? Math.max(0, Number(rateDrafts[product.id]) || 0)
                                    : econ.effectiveNetRealization;
                                const marginAmt = liveRate - liveCost;
                                const marginPct =
                                  liveRate > 0 && liveCost > 0 ? (marginAmt / liveRate) * 100 : null;
                                return (
                                  <div className="inline-flex flex-col items-end gap-1">
                                    <div className="inline-flex items-center gap-1">
                                      <span className="text-[10px] font-sans font-semibold text-amber-800 dark:text-amber-200">
                                        ₹
                                      </span>
                                      <input
                                        ref={(el) => {
                                          costInputRefs.current[product.id] = el;
                                        }}
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        placeholder="Enter cost"
                                        value={
                                          draftStr !== undefined
                                            ? draftStr
                                            : econ.landingCost > 0
                                              ? String(econ.landingCost)
                                              : ''
                                        }
                                        onChange={(e) =>
                                          setCostDrafts((prev) => ({
                                            ...prev,
                                            [product.id]: e.target.value,
                                          }))
                                        }
                                        onBlur={() => {
                                          if (costDrafts[product.id] !== undefined) {
                                            void handleInlineSheetSave(
                                              product,
                                              'cost',
                                              costDrafts[product.id],
                                            );
                                          }
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            const val =
                                              costDrafts[product.id] ??
                                              (econ.landingCost > 0 ? String(econ.landingCost) : '');
                                            void handleInlineSheetSave(product, 'cost', val);
                                            const nextProd = filteredProducts[rowIdx + 1];
                                            if (nextProd) {
                                              costInputRefs.current[nextProd.id]?.focus();
                                              costInputRefs.current[nextProd.id]?.select();
                                            }
                                          }
                                        }}
                                        className="w-24 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 py-1 text-right text-xs font-bold text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/25"
                                      />
                                    </div>
                                    {marginPct !== null ? (
                                      <span
                                        className={`text-[10.5px] font-extrabold ${
                                          marginPct < 0
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : marginPct < 25
                                              ? 'text-amber-700 dark:text-amber-300'
                                              : 'text-emerald-700 dark:text-emerald-400'
                                        }`}
                                      >
                                        {marginPct.toFixed(1)}% ({marginAmt >= 0 ? '+' : ''}
                                        {formatINR(marginAmt)})
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-sans text-slate-400">
                                        {liveRate <= 0 ? 'Set Rate first' : 'Type cost + Enter'}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>
                          )}

                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {econ.schemeLabel && econ.schemeLabel !== 'Net Rate' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                                {econ.schemeLabel}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                            {showAdminCost && econ.schemeDilutionPct > 0 && (
                              <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
                                -{econ.schemeDilutionPct.toFixed(1)}% dil.
                              </p>
                            )}
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {econ.availableBoxes.toLocaleString('en-IN')} boxes
                            </p>
                            <p
                              className={`text-[10.5px] tabular-nums ${
                                econ.isLowStock
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {econ.daysOfCover}d cover · ROP {econ.reorderPointBoxes}
                            </p>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {econ.needsReorderIndent && (
                                <span
                                  title={`90-Day Reorder Indent: ${econ.indent90DayQty} boxes`}
                                  className="inline-flex px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50"
                                >
                                  Reorder ({econ.indent90DayQty})
                                </span>
                              )}
                              {econ.isNearExpiry && (
                                <span className="inline-flex px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50">
                                  Exp &lt;180d
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <p className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                              {m.buyers.length} / {totalPartnersCount} Partners
                            </p>
                            <p className="flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              <span>{Math.round(m.averageMonthlySale).toLocaleString('en-IN')}/mo</span>
                              {m.trend === 'up' && <ArrowUpRight className="w-3 h-3 text-emerald-500" />}
                              {m.trend === 'down' && <ArrowDownRight className="w-3 h-3 text-rose-500" />}
                              {m.trend === 'flat' && <Minus className="w-3 h-3 text-slate-400" />}
                            </p>
                          </td>

                          <td
                            className="py-2.5 px-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="relative inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setDossierProduct(product)}
                                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                              >
                                Dossier
                              </button>
                              <button
                                type="button"
                                aria-label={`More actions for ${product.brandName}`}
                                onClick={() =>
                                  setOpenMenuId((prev) => (prev === product.id ? null : product.id))
                                }
                                className="p-1 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>

                              {openMenuId === product.id && (
                                <div
                                  className={`absolute right-0 z-50 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1 text-left text-xs ${
                                    isNearBottom ? 'bottom-full mb-1' : 'top-full mt-1'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      openEditProductModal(product);
                                    }}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" /> Edit Product
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      navigate(`/proforma?sku=${encodeURIComponent(product.id)}`);
                                    }}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <FilePlus2 className="w-3.5 h-3.5" /> Add to Proforma
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void handleCopyRateMrp(product);
                                    }}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" /> Copy Rate &amp; MRP
                                  </button>
                                  {isSuperAdmin && (
                                    <>
                                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          setOpenMenuId(null);
                                          if (window.confirm(`Delete ${product.brandName} from catalog?`)) {
                                            try {
                                              await deleteProduct(product.id);
                                              addToast('Product deleted.', 'success');
                                            } catch {
                                              addToast('Failed to delete product.', 'error');
                                            }
                                          }
                                        }}
                                        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" /> Delete
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={showAdminCost ? 8 : 7} className="px-6 py-16 text-center">
                        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                          <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                            <Package className="w-6 h-6 text-slate-400" />
                          </div>
                          <h3 className="text-sm font-bold text-slate-800 dark:text-white mb-1">
                            No matching SKUs found
                          </h3>
                          <p className="text-slate-500 dark:text-slate-400 text-xs mb-4">
                            Try resetting filters or add a new product to the catalog.
                          </p>
                          <button
                            type="button"
                            onClick={hasActiveFilters ? clearAllFilters : openAddProductModal}
                            className="px-4 py-1.5 bg-slate-900 dark:bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            {hasActiveFilters ? 'Reset Filters' : 'Add Your First Product'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Sticky Bottom Footer Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 px-4 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                Showing <strong className="text-slate-900 dark:text-white">{filteredProducts.length}</strong> of{' '}
                <strong className="text-slate-900 dark:text-white">{products.length}</strong> SKUs
                {selectedIds.size > 0 && (
                  <span className="ml-2 text-blue-600 dark:text-blue-400">
                    · {selectedIds.size} selected
                  </span>
                )}
              </span>
              {selectedIds.size > 0 && (
                <div className="relative flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsSchemePopoverOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    Apply Scheme
                  </button>
                  {isSchemePopoverOpen && (
                    <div className="absolute bottom-full right-0 mb-1.5 w-36 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-50">
                      {SCHEME_PRESETS.map((scheme) => (
                        <button
                          key={scheme}
                          type="button"
                          onClick={() => handleBulkApplyScheme(scheme)}
                          className="w-full text-left px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between"
                        >
                          <span>{scheme}</span>
                          <Layers className="w-3 h-3 text-slate-400" />
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsExportModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Export Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds(new Set());
                      setIsSchemePopoverOpen(false);
                    }}
                    className="text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PERFORMANCE & VELOCITY */}
      {activeTab === 'analytics' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Performance Analytics &amp; 90-Day Velocity
            </h2>
            <div className="flex items-center bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-lg p-1 shadow-xs">
              <div className="pl-2 pr-1.5 flex items-center gap-1 text-slate-400 border-r border-slate-200 dark:border-slate-700">
                <Calendar className="w-3.5 h-3.5" />
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Period</span>
              </div>
              <input
                type="date"
                value={dateRange.start}
                onChange={(e) => setDateRange((prev) => ({ ...prev, start: e.target.value }))}
                className="text-[11px] font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 bg-transparent cursor-pointer pl-2 pr-1"
              />
              <span className="text-slate-400 px-0.5 text-[11px]">–</span>
              <input
                type="date"
                value={dateRange.end}
                onChange={(e) => setDateRange((prev) => ({ ...prev, end: e.target.value }))}
                className="text-[11px] font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 bg-transparent cursor-pointer pl-1 pr-2"
              />
            </div>
          </div>

          <AutoSchemeAdvisorBanner
            products={products}
            invoices={invoices}
            showAdminCost={showAdminCost}
            onOpenDossier={setDossierProduct}
          />

          <SeasonalNewLaunchSpotlight
            products={products}
            metricsMap={metricsMap}
            totalPartnersCount={totalPartnersCount}
            onOpenDossier={setDossierProduct}
          />

          <ProductAnalyticsDashboard
            products={products}
            metricsMap={metricsMap}
            showAdminCost={showAdminCost}
            onSelectProduct={setDossierProduct}
            activeQuadrant={quadrantFilter}
            onSelectQuadrant={(q) => {
              setQuadrantFilter(q);
              if (q) setActiveTab('catalog');
            }}
            thresholds={matrixThresholds}
          />
        </div>
      )}

      {/* TAB 3: NEW LAUNCH DEMAND RADAR (Live Supabase Only) */}
      {activeTab === 'radar' && (
        <SpecialDemandNewLaunchRadar
          specialDemands={specialDemands}
          customers={customers}
          isSuperAdmin={isSuperAdmin}
          onUpdateStatus={updateSpecialDemandStatus}
        />
      )}

      {/* 360° SKU Intelligence Slide-Over Drawer */}
      <SkuDossierDrawer
        product={dossierProduct}
        metrics={activeDossierMetrics}
        customers={customers}
        invoices={invoices}
        payments={allPayments}
        products={products}
        showAdminCost={showAdminCost}
        onClose={() => setDossierProduct(null)}
        onEdit={(p) => openEditProductModal(p)}
      />

      {/* Export Price List Modal (Rate & MRP only for non-admins) */}
      <PriceListExporterModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        products={products}
        metricsMap={metricsMap}
        preselectedIds={selectedIds}
      />

      <ProductIndicationModal
        product={indicationProduct}
        onClose={() => setIndicationProduct(null)}
      />
    </div>
  );
};

export default ProductsPage;
