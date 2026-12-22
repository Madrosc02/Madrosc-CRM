import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Download,
  Edit2,
  FileText,
  Layers,
  Minus,
  Package,
  Plus,
  Search,
  Sparkles,
  Stethoscope,
  Trash2,
  TrendingDown,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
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
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import {
  saveBulkPcdOverrides,
  type DosageForm,
  type StockExpiryStatus,
} from '../../lib/pcdUnitEconomics';
import type { Product } from '../../types';

type KpiStripFilter = 'all' | 'top-selling' | 'declining-push' | 'low-stock';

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
    deleteProduct,
  } = useApp();
  const { addToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [manufacturerFilter, setManufacturerFilter] = useState('All');
  const [dosageFilter, setDosageFilter] = useState<'All' | DosageForm>('All');
  const [stockFilter, setStockFilter] = useState<'All' | StockExpiryStatus>('All');
  const [perfFilter, setPerfFilter] = useState<string>('All');
  const [kpiStripFilter, setKpiStripFilter] = useState<KpiStripFilter>('all');
  const [quadrantFilter, setQuadrantFilter] = useState<ProfitabilityQuadrant | null>(null);
  const [reorderIndentOnly, setReorderIndentOnly] = useState<boolean>(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSchemePopoverOpen, setIsSchemePopoverOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [overridesVersion, setOverridesVersion] = useState(0);
  const [dossierProduct, setDossierProduct] = useState<Product | null>(null);
  const [indicationProduct, setIndicationProduct] = useState<Product | null>(null);

  const [dateRange, setDateRange] = useState({
    start: new Date(new Date().setFullYear(new Date().getFullYear() - 1)).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0],
  });

  // Listen for AddProductDrawer / bulk scheme override saves
  React.useEffect(() => {
    const onStorage = () => setOverridesVersion(v => v + 1);
    window.addEventListener('pcd-product-overrides-updated', onStorage);
    return () => window.removeEventListener('pcd-product-overrides-updated', onStorage);
  }, []);

  const metricsMap = useMemo(() => {
    void overridesVersion;
    return calculateProductMetrics(products, invoices || [], customers || [], dateRange);
  }, [products, invoices, customers, dateRange, overridesVersion]);

  // Exact total CRM partner count (e.g. 12 Partners)
  const totalPartnersCount = customers.length;

  // Shared thresholds for Profitability Matrix quadrant filtering
  const matrixThresholds = useMemo(() => {
    const pts = products
      .map(p => metricsMap.get(p.id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m && (m.averageMonthlySale > 0 || m.totalRevenue > 0)));
    if (pts.length === 0) return { volumeThreshold: 50, marginThreshold: 40 };
    const sortedVol = pts.map(m => Math.round(m.averageMonthlySale)).sort((a, b) => a - b);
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

  const reorderIndentCount = useMemo(
    () =>
      products.filter(p => metricsMap.get(p.id)?.economics.needsReorderIndent).length,
    [products, metricsMap],
  );

  // Unified 5-Card Executive KPI Strip calculations
  const executiveKpis = useMemo(() => {
    let totalRevenue = 0;
    let totalNetProfit = 0;
    let marginSum = 0;
    let activeCount = 0;
    let topSellingCount = 0;
    let topSellingRevenue = 0;
    let decliningPushCount = 0;
    let dropOver20Count = 0;
    let nearExpiryCount = 0;
    let lowStockCount = 0;

    products.forEach(p => {
      const m = metricsMap.get(p.id);
      if (!m) return;
      if (p.status === 'Active') {
        activeCount++;
        marginSum += m.averageMarginPercent;
      }
      totalRevenue += m.totalRevenue;
      totalNetProfit += m.totalNetProfit;

      if (m.category === 'Top Selling') {
        topSellingCount++;
        topSellingRevenue += m.totalRevenue;
      }
      const hasDrop20 = m.trendPercentage < -20;
      const hasNearExp = m.economics.isNearExpiry;
      if (hasDrop20) dropOver20Count++;
      if (hasNearExp) nearExpiryCount++;
      if (hasDrop20 || hasNearExp || m.category === 'Declining') {
        decliningPushCount++;
      }
      if (m.economics.isLowStock) {
        lowStockCount++;
      }
    });

    const avgNetMargin = activeCount > 0 ? marginSum / activeCount : 0;
    const topSellingSharePct = totalRevenue > 0 ? (topSellingRevenue / totalRevenue) * 100 : 0;

    return {
      totalRevenue,
      totalNetProfit,
      activeCount,
      avgNetMargin,
      topSellingCount,
      topSellingSharePct,
      decliningPushCount,
      dropOver20Count,
      nearExpiryCount,
      lowStockCount,
    };
  }, [products, metricsMap]);

  const allSegments = useMemo(() => {
    const segments = new Set(products.map(p => p.segment).filter(Boolean) as string[]);
    return ['All', ...Array.from(segments).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const manufacturerOptions = useMemo(() => {
    const counts = new Map<string, number>();
    products.forEach((p) => {
      const mName = (p.manufacturerName || p.manufacturer || '').trim();
      if (!mName) return;
      counts.set(mName, (counts.get(mName) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products]);

  const smartMatchMap = useMemo(() => {
    const map = new Map<string, string | null>();
    if (!searchTerm.trim()) return map;
    const matches = searchProductsSmart(products, searchTerm, { includeManufacturer: true });
    matches.forEach((mt) => {
      if (mt.item.id) map.set(mt.item.id, mt.matchReason);
    });
    return map;
  }, [products, searchTerm]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim();
    const smartIdSet = q
      ? new Set(
          searchProductsSmart(products, q, { includeManufacturer: true }).map((mt) => mt.item.id),
        )
      : null;

    return products.filter(p => {
      const m = metricsMap.get(p.id);
      if (!m) return false;

      if (q) {
        const directHsn = (p.hsnCode || '').toLowerCase().includes(q.toLowerCase());
        if (!directHsn && smartIdSet && !smartIdSet.has(p.id)) return false;
      }

      if (segmentFilter !== 'All' && p.segment !== segmentFilter) return false;
      if (manufacturerFilter !== 'All') {
        const mName = (p.manufacturerName || p.manufacturer || '').trim();
        if (mName !== manufacturerFilter) return false;
      }
      if (dosageFilter !== 'All' && m.economics.dosageForm !== dosageFilter) return false;
      if (stockFilter !== 'All' && m.economics.stockStatus !== stockFilter) return false;
      if (perfFilter !== 'All' && m.category !== perfFilter) return false;

      if (kpiStripFilter === 'top-selling' && m.category !== 'Top Selling') return false;
      if (
        kpiStripFilter === 'declining-push' &&
        !(m.trendPercentage < -20 || m.economics.isNearExpiry || m.category === 'Declining')
      ) {
        return false;
      }
      if (kpiStripFilter === 'low-stock' && !m.economics.isLowStock) return false;
      if (reorderIndentOnly && !m.economics.needsReorderIndent) return false;
      if (quadrantFilter) {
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
    reorderIndentOnly,
    quadrantFilter,
    matrixThresholds,
  ]);

  const handleToggleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(filteredProducts.map(p => p.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkApplyScheme = (schemeLabel: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    saveBulkPcdOverrides(ids, { schemeLabel });
    setOverridesVersion(v => v + 1);
    setIsSchemePopoverOpen(false);
    addToast(`Applied "${schemeLabel}" trade scheme to ${ids.length} SKU(s).`, 'success');
  };

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    segmentFilter !== 'All' ||
    manufacturerFilter !== 'All' ||
    dosageFilter !== 'All' ||
    stockFilter !== 'All' ||
    perfFilter !== 'All' ||
    kpiStripFilter !== 'all' ||
    reorderIndentOnly ||
    Boolean(quadrantFilter);

  const clearAllFilters = () => {
    setSearchTerm('');
    setSegmentFilter('All');
    setManufacturerFilter('All');
    setDosageFilter('All');
    setStockFilter('All');
    setPerfFilter('All');
    setKpiStripFilter('all');
    setReorderIndentOnly(false);
    setQuadrantFilter(null);
  };

  const activeDossierMetrics = dossierProduct ? metricsMap.get(dossierProduct.id) || null : null;

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Product Catalog
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            PCD Pharmaceutical unit economics, 90-day procurement reorder, FEFO batches &amp; SKU penetration
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-[#141e33] transition-colors text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-400" />
            Export Price List
          </button>
          <button
            type="button"
            onClick={openBulkImportProductsModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-[#141e33] transition-colors text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Upload className="w-4 h-4 text-slate-400" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={openAddProductModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {/* Unified 5-Card Clickable Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => setKpiStripFilter('all')}
          className={`bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 cursor-pointer relative overflow-hidden ${
            kpiStripFilter === 'all' ? 'ring-2 ring-blue-500/70 border-blue-400/70' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-blue-600" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Portfolio Revenue (Period)
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {formatLakhs(executiveKpis.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            Across {executiveKpis.activeCount} active SKUs
          </p>
        </button>

        <button
          type="button"
          onClick={() => setKpiStripFilter('all')}
          className="bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 cursor-pointer relative overflow-hidden"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-500" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Avg. Net Margin
          </p>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1.5 tabular-nums">
            {executiveKpis.avgNetMargin.toFixed(1)}%
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {formatLakhs(executiveKpis.totalNetProfit)} net profit realized
          </p>
        </button>

        <button
          type="button"
          onClick={() => setKpiStripFilter(prev => (prev === 'top-selling' ? 'all' : 'top-selling'))}
          className={`bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 cursor-pointer relative overflow-hidden ${
            kpiStripFilter === 'top-selling' ? 'ring-2 ring-indigo-500/70 border-indigo-400/70' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-500" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Top Selling SKUs
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {executiveKpis.topSellingCount}
          </p>
          <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-1 tabular-nums">
            {executiveKpis.topSellingSharePct.toFixed(1)}% of portfolio revenue
          </p>
        </button>

        <button
          type="button"
          onClick={() => setKpiStripFilter(prev => (prev === 'declining-push' ? 'all' : 'declining-push'))}
          className={`bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 cursor-pointer relative overflow-hidden ${
            kpiStripFilter === 'declining-push' ? 'ring-2 ring-amber-500/70 border-amber-400/70' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Declining / Push Priority
          </p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1.5 tabular-nums">
            {executiveKpis.decliningPushCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {executiveKpis.dropOver20Count} &gt;20% drop · {executiveKpis.nearExpiryCount} &lt;180d exp
          </p>
        </button>

        <button
          type="button"
          onClick={() => setKpiStripFilter(prev => (prev === 'low-stock' ? 'all' : 'low-stock'))}
          className={`bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 cursor-pointer relative overflow-hidden ${
            kpiStripFilter === 'low-stock' ? 'ring-2 ring-rose-500/70 border-rose-400/70' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-rose-500" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stockout / Low Stock Alerts
          </p>
          <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1.5 tabular-nums">
            {executiveKpis.lowStockCount}
          </p>
          <p className="text-[11px] text-rose-600/90 dark:text-rose-400/90 font-medium mt-1">
            SKUs with &lt;15 days stock cover
          </p>
        </button>
      </div>

      {/* 90-Day Slow/Non-Moving Auto-Scheme Engine Banner */}
      <AutoSchemeAdvisorBanner
        products={products}
        invoices={invoices}
        onOpenDossier={setDossierProduct}
      />

      {/* Seasonal & New Launch Spotlight Strip (Portfolio Adoption %) */}
      <SeasonalNewLaunchSpotlight
        products={products}
        metricsMap={metricsMap}
        totalPartnersCount={totalPartnersCount}
        onOpenDossier={setDossierProduct}
      />

      {/* Performance Analytics Charts */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Performance Analytics
          </h2>
          <div className="flex items-center bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 shadow-xs">
            <div className="pl-2.5 pr-2 flex items-center gap-1.5 text-slate-400 border-r border-slate-200 dark:border-slate-700">
              <Calendar className="w-3.5 h-3.5" />
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Period</span>
            </div>
            <input
              type="date"
              value={dateRange.start}
              onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
              className="text-xs font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 bg-transparent cursor-pointer pl-2.5 pr-1"
            />
            <span className="text-slate-400 px-1 text-xs">–</span>
            <input
              type="date"
              value={dateRange.end}
              onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
              className="text-xs font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 bg-transparent cursor-pointer pl-1 pr-2.5"
            />
          </div>
        </div>

        <ProductAnalyticsDashboard
          products={products}
          metricsMap={metricsMap}
          onSelectProduct={setDossierProduct}
          activeQuadrant={quadrantFilter}
          onSelectQuadrant={setQuadrantFilter}
          thresholds={matrixThresholds}
        />
      </div>

      {/* Main Product Catalog Table Card */}
      <div className="min-w-0 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* Multi-Filter Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/65 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  PCD Pharma SKU Master (
                  {filteredProducts.length === products.length
                    ? products.length
                    : `${filteredProducts.length} of ${products.length}`}
                  )
                </h3>
                {quadrantFilter && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                    Quadrant: {QUADRANT_LABELS[quadrantFilter]}
                    <button
                      type="button"
                      onClick={() => setQuadrantFilter(null)}
                      className="ml-0.5 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any SKU row or &ldquo;360° SKU Dossier&rdquo; to inspect FEFO batches, Scheme Simulator &amp; Combo Basket
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setReorderIndentOnly(prev => !prev)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer tabular-nums ${
                  reorderIndentOnly
                    ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                    : 'bg-white dark:bg-[#0e1525] border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                }`}
              >
                90-Day Reorder Indent ({reorderIndentCount})
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex-1 min-w-[240px] max-w-lg">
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
                inputClassName="w-full pl-9 pr-8 py-2 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>

            <select
              aria-label="Filter by Therapeutic Segment"
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="py-2 px-3 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              {allSegments.map(s => (
                <option key={s} value={s}>
                  {s === 'All' ? 'All Segments' : s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Manufacturer"
              value={manufacturerFilter}
              onChange={(e) => setManufacturerFilter(e.target.value)}
              className="py-2 px-3 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              <option value="All">All Manufacturers ({products.length})</option>
              {manufacturerOptions.map(m => (
                <option key={m.name} value={m.name}>
                  {m.name} ({m.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Dosage Form"
              value={dosageFilter}
              onChange={(e) => setDosageFilter(e.target.value as 'All' | DosageForm)}
              className="py-2 px-3 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              {DOSAGE_FORM_OPTIONS.map(d => (
                <option key={d} value={d}>
                  {d === 'All' ? 'All Dosage Forms' : d}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Stock or Expiry Status"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'All' | StockExpiryStatus)}
              className="py-2 px-3 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              {STOCK_STATUS_OPTIONS.map(st => (
                <option key={st} value={st}>
                  {st === 'All' ? 'All Stock / Expiry' : st}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Performance Category"
              value={perfFilter}
              onChange={(e) => setPerfFilter(e.target.value)}
              className="py-2 px-3 bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              {PERF_CATEGORY_OPTIONS.map(cat => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Performance' : cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Data Grid */}
        <div className="w-full max-w-full overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-[#141e33]/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <th className="p-3.5 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible products"
                    checked={filteredProducts.length > 0 && selectedIds.size === filteredProducts.length}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-3 min-w-[265px]">Brand, Salt &amp; Pack</th>
                <th className="py-3.5 px-3 min-w-[225px]">Rate Ladder &amp; Net Margin</th>
                <th className="py-3.5 px-3 min-w-[110px]">Trade Scheme</th>
                <th className="py-3.5 px-3 min-w-[160px]">Stock &amp; Expiry</th>
                <th className="py-3.5 px-3 min-w-[155px]">Partner Penetration</th>
                <th className="py-3.5 px-3 text-right min-w-[205px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {filteredProducts.length > 0 ? (
                filteredProducts.map(product => {
                  const m = metricsMap.get(product.id)!;
                  const econ = m.economics;
                  const isSelected = selectedIds.has(product.id);

                  const marginBadgeClass =
                    m.averageMarginPercent >= 40
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                      : m.averageMarginPercent >= 30
                        ? 'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/50'
                        : 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50';

                  return (
                    <tr
                      key={product.id}
                      onClick={() => setDossierProduct(product)}
                      className={`transition-colors group cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/50 dark:bg-blue-950/25'
                          : 'hover:bg-slate-50/80 dark:hover:bg-[#141e33]/55'
                      }`}
                    >
                      <td className="p-3.5" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.brandName}`}
                          checked={isSelected}
                          onChange={() => handleToggleRow(product.id)}
                          className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">
                            {product.brandName}
                          </span>
                          {m.priceAnomalies > 0 && (
                            <span title="Billed below landing cost!" className="text-rose-500">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-purple-50 text-purple-700 border border-purple-200/70 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/50">
                            {product.segment || 'General'}
                          </span>
                        </div>
                        <p
                          className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate max-w-[260px]"
                          title={product.composition}
                        >
                          {product.composition}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                            {product.packing} · {econ.dosageForm}
                          </span>
                          {(product.manufacturerName || product.manufacturer) && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 font-semibold">
                              Mfr: {product.manufacturerName || product.manufacturer}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                            HSN {product.hsnCode || '30049099'} · {econ.gstPercentage}% GST
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIndicationProduct(product);
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 border border-cyan-200/70 dark:border-cyan-800/50 font-semibold hover:bg-cyan-100 dark:hover:bg-cyan-950 cursor-pointer"
                          >
                            <Stethoscope className="w-2.5 h-2.5" />
                            Indication
                          </button>
                          {smartMatchMap.get(product.id) && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold">
                              {smartMatchMap.get(product.id)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">
                            MRP: <strong className="text-slate-900 dark:text-slate-100">{formatINR(econ.mrp)}</strong>
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            PTR: <strong className="text-slate-800 dark:text-slate-200">{formatINR(econ.ptr)}</strong>
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            PTS/Net: <strong className="text-blue-600 dark:text-blue-400">{formatINR(econ.netPcdRate)}</strong>
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Cost: <strong className="text-slate-700 dark:text-slate-300">{formatINR(econ.landingCost)}</strong>
                          </span>
                        </div>
                        <div className="mt-1.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border tabular-nums ${marginBadgeClass}`}>
                            Net Margin: {m.averageMarginPercent.toFixed(1)}%
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50 whitespace-nowrap">
                          {econ.schemeLabel}
                        </span>
                        {econ.schemeDilutionPct > 0 && (
                          <p className="text-[10px] text-slate-400 mt-1 tabular-nums">
                            -{econ.schemeDilutionPct.toFixed(1)}% dilution
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {econ.availableBoxes.toLocaleString('en-IN')} boxes
                        </div>
                        <div className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                          econ.isLowStock
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}>
                          {econ.daysOfCover}d cover · ROP {econ.reorderPointBoxes}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {econ.needsReorderIndent && (
                            <span
                              title={`90-Day Indent: ${econ.indent90DayQty} boxes from ${econ.vendorName}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50 whitespace-nowrap"
                            >
                              Reorder Alert / 90d ({econ.indent90DayQty})
                            </span>
                          )}
                          {econ.isNearExpiry && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50 whitespace-nowrap">
                              Near Expiry (&lt;6m)
                            </span>
                          )}
                          {econ.isLowStock && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/50 whitespace-nowrap">
                              Low Stock (&lt;15d)
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 tabular-nums">
                          {m.buyers.length} / {totalPartnersCount} Partners
                        </span>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          <span>{Math.round(m.averageMonthlySale).toLocaleString('en-IN')} units/mo</span>
                          {m.trend === 'up' && <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />}
                          {m.trend === 'down' && <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />}
                          {m.trend === 'flat' && <Minus className="w-3.5 h-3.5 text-slate-400" />}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right" onClick={e => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDossierProduct(product)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            360° SKU Dossier
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProductModal(product)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:text-slate-400 dark:hover:text-blue-400 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Edit SKU & Pricing Calculator"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (window.confirm(`Delete ${product.brandName} from catalog?`)) {
                                try {
                                  await deleteProduct(product.id);
                                  addToast('Product deleted.', 'success');
                                } catch {
                                  addToast('Failed to delete product.', 'error');
                                }
                              }
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete SKU"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="px-6 py-20 text-center">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                      <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-950/40 rounded-full flex items-center justify-center mb-4">
                        <Package className="w-8 h-8 text-indigo-500 dark:text-indigo-400" />
                      </div>
                      <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-1">
                        No matching SKUs found
                      </h3>
                      <p className="text-slate-500 dark:text-slate-400 text-xs mb-5">
                        Try clearing filters or add a new PCD pharmaceutical product to the catalog.
                      </p>
                      <button
                        type="button"
                        onClick={hasActiveFilters ? clearAllFilters : openAddProductModal}
                        className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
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
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,660px)] bg-slate-900 dark:bg-[#0e1525] text-white border border-slate-700 rounded-2xl shadow-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-full bg-blue-600 text-xs font-bold tabular-nums">
              {selectedIds.size} SKU{selectedIds.size === 1 ? '' : 's'} Selected
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setIsSchemePopoverOpen(false);
              }}
              className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 relative">
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsSchemePopoverOpen(prev => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Apply Trade Scheme
              </button>
              {isSchemePopoverOpen && (
                <div className="absolute bottom-full mb-2 left-0 w-44 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                  {SCHEME_PRESETS.map(scheme => (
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
            </div>

            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Price List / Rate Card
            </button>
          </div>
        </div>
      )}

      {/* Special Customer Demand & New Launch Radar (Captured mid-call) */}
      <SpecialDemandNewLaunchRadar
        specialDemands={specialDemands}
        customers={customers}
        onUpdateStatus={updateSpecialDemandStatus}
      />

      {/* 360° SKU Intelligence Slide-Over Drawer */}
      <SkuDossierDrawer
        product={dossierProduct}
        metrics={activeDossierMetrics}
        customers={customers}
        invoices={invoices}
        payments={allPayments}
        products={products}
        onClose={() => setDossierProduct(null)}
        onEdit={(p) => openEditProductModal(p)}
      />

      {/* Upgrade Export Price List Modal (Segment/Scheme/Confidential/WhatsApp Rate Card) */}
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
