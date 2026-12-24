import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Building2,
  ClipboardList,
  Download,
  Factory,
  FilePlus2,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { downloadApprovalTemplateXlsx } from '../../utils/purchaseExcelTemplate';

interface PurchaseHeaderBarProps {
  mode: 'orders' | 'vendors';
  activeOrdersCount: number;
  vendorsCount: number;
  approvalsCount: number;
  loading?: boolean;
  onRefresh: () => void;
  onGeneratePo: () => void;
  onLogManualPo?: () => void;
  onImportPoRegister?: () => void;
  onAddManufacturer?: () => void;
}

export const PurchaseHeaderBar: React.FC<PurchaseHeaderBarProps> = ({
  mode,
  activeOrdersCount,
  vendorsCount,
  approvalsCount,
  loading = false,
  onRefresh,
  onGeneratePo,
  onLogManualPo,
  onImportPoRegister,
  onAddManufacturer,
}) => {
  const location = useLocation();
  const isOrders = location.pathname === '/purchase' || mode === 'orders';
  const isVendors = location.pathname.startsWith('/purchase/vendors');

  return (
    <div className="-mx-4 md:-mx-6 px-4 md:px-6 py-2.5 bg-white dark:bg-card border-b border-slate-200 dark:border-border">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Title & Restricted Badge */}
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-[#0F172A] text-white dark:bg-primary">
              <Factory className="size-4" />
            </span>
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-foreground">
              {mode === 'orders' ? 'Purchase Control Tower' : 'Vendors & Composition Vault'}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:border-amber-500/40 dark:bg-amber-900/40 dark:text-amber-300">
              <Lock className="size-2.5" /> Trade-Secret Restricted
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-muted-foreground pl-9">
            {mode === 'orders'
              ? 'Executive procurement dashboard, live PO pipeline, cash-flow tracking & GRN PDF-to-Products sync.'
              : 'Approved third-party manufacturing plants, salt-initials rate finder & bulk Excel ingestion.'}
          </p>
        </div>

        {/* Center: Clean 2-Pill Segmented Switcher */}
        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-border bg-slate-100/80 dark:bg-muted p-1">
          <Link
            to="/purchase"
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
              isOrders && !isVendors
                ? 'bg-white text-slate-900 shadow-sm dark:bg-card dark:text-foreground'
                : 'text-slate-600 hover:text-slate-900 dark:text-muted-foreground dark:hover:text-foreground'
            }`}
          >
            <ClipboardList className="size-3.5" />
            <span>Orders &amp; Dashboard</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                isOrders && !isVendors
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                  : 'bg-slate-200/80 text-slate-700 dark:bg-background dark:text-muted-foreground'
              }`}
            >
              {activeOrdersCount}
            </span>
          </Link>

          <Link
            to="/purchase/vendors"
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
              isVendors
                ? 'bg-white text-slate-900 shadow-sm dark:bg-card dark:text-foreground'
                : 'text-slate-600 hover:text-slate-900 dark:text-muted-foreground dark:hover:text-foreground'
            }`}
          >
            <Building2 className="size-3.5" />
            <span>Vendors &amp; Approvals</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                isVendors
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                  : 'bg-slate-200/80 text-slate-700 dark:bg-background dark:text-muted-foreground'
              }`}
            >
              {vendorsCount}/{approvalsCount.toLocaleString('en-IN')}
            </span>
          </Link>
        </div>

        {/* Right: Persistent Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGeneratePo}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-primary dark:hover:bg-primary-hover px-3.5 py-2 text-xs font-bold text-white shadow-sm cursor-pointer transition-colors"
          >
            <Plus className="size-3.5" />
            Generate PO
          </button>

          {mode === 'orders' && onLogManualPo && (
            <button
              type="button"
              onClick={onLogManualPo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50/80 hover:bg-blue-100 dark:border-blue-500/40 dark:bg-blue-950/30 dark:hover:bg-blue-900/40 px-3 py-2 text-xs font-bold text-blue-800 dark:text-blue-300 cursor-pointer transition-colors"
            >
              <FilePlus2 className="size-3.5" />
              + Log Manual PO
            </button>
          )}

          {mode === 'orders' && onImportPoRegister && (
            <button
              type="button"
              onClick={onImportPoRegister}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/80 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/40 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="size-3.5" />
              Import PO Register (.xlsx)
            </button>
          )}

          {mode === 'vendors' && (
            <>
              <button
                type="button"
                onClick={() => downloadApprovalTemplateXlsx()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted cursor-pointer transition-colors"
              >
                <Download className="size-3.5 text-emerald-600" />
                Excel Template
              </button>
              {onAddManufacturer && (
                <button
                  type="button"
                  onClick={onAddManufacturer}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted cursor-pointer transition-colors"
                >
                  <Plus className="size-3.5" />
                  Add Manufacturer
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh data"
            className={`inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted cursor-pointer transition-colors ${
              mode === 'vendors' ? 'size-8' : 'gap-1.5 px-3 py-2 text-xs font-semibold'
            }`}
            title="Refresh data"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            {mode !== 'vendors' && 'Refresh'}
          </button>
        </div>
      </div>
    </div>
  );
};
