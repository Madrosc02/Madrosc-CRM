import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  MoreHorizontal,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { formatShortDateIN, type ProformaWorkspaceMode } from '../../lib/partnerProforma';
import {
  classifyEntityProforma,
  computeEntityProformaMetrics,
  filterAndSortEntityProformas,
  summarizeProformaItemsPreview,
  type EntityProformaCategory,
  type EntityProformaFilter,
} from '../../lib/callModeProformaHelpers';
import type { LeadProforma } from '../../types';

const CATEGORY_BADGE_CLASSES: Record<EntityProformaCategory, string> = {
  pending:
    'bg-amber-50 text-amber-800 border-amber-300/80 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700/70',
  expired:
    'bg-orange-50 text-orange-800 border-orange-300/80 dark:bg-orange-950/50 dark:text-orange-200 dark:border-orange-700/70',
  converted:
    'bg-emerald-50 text-emerald-700 border-emerald-300/80 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700/70',
  cancelled:
    'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/45 dark:text-rose-200 dark:border-rose-800/70',
};

interface PendingProformaCalloutBarProps {
  workspaceMode: ProformaWorkspaceMode;
  proformas: LeadProforma[];
  onView: (proforma: LeadProforma) => void;
  onModify: (proforma: LeadProforma) => void;
  onDownloadPdf: (proforma: LeadProforma) => void;
  onCancel: (proforma: LeadProforma) => void;
  onOpenAllTab: () => void;
}

/**
 * Ultra-compact single-line executive banner rendered in Call Mode whenever the
 * active client or prospect has open pending / expired proforma invoices.
 */
export const PendingProformaCalloutBar: React.FC<PendingProformaCalloutBarProps> = ({
  workspaceMode,
  proformas,
  onView,
  onModify,
  onDownloadPdf,
  onCancel,
  onOpenAllTab,
}) => {
  const isGrowth = workspaceMode === 'acquisition';
  const metrics = useMemo(() => computeEntityProformaMetrics(proformas), [proformas]);

  if (metrics.openCount === 0 || !metrics.latestOpen) return null;

  const latest = metrics.latestOpen;
  const info = classifyEntityProforma(latest);
  const moreCount = Math.max(0, metrics.openCount - 1);

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/75 dark:border-amber-700/65 bg-[#FEF3C7] dark:bg-amber-950/40 px-3.5 py-2 text-xs text-[#78350F] dark:text-amber-100 shadow-xs"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shrink-0">
          <Clock className="size-3" />
          Pending Proforma
        </span>
        <span className="font-mono font-bold text-[#451A03] dark:text-amber-50 tabular-nums shrink-0">
          {latest.proformaNumber}
        </span>
        {(latest.revisionNo || 1) > 1 && (
          <span className="rounded bg-amber-200/80 dark:bg-amber-900/70 px-1 py-0.5 font-mono text-[9.5px] font-bold tabular-nums">
            Rev {latest.revisionNo}
          </span>
        )}
        <span className="font-mono font-extrabold text-[#451A03] dark:text-amber-50 tabular-nums">
          {formatINR(latest.grandTotal)}
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
            info.category === 'expired'
              ? 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-700 dark:bg-rose-950/70 dark:text-rose-200'
              : 'border-amber-400/70 bg-white/75 text-[#78350F] dark:border-amber-700 dark:bg-slate-900/60 dark:text-amber-200'
          }`}
        >
          {info.validity.label}
        </span>
        {moreCount > 0 && (
          <span className="text-[11px] font-semibold text-amber-900/90 dark:text-amber-200 tabular-nums">
            +{moreCount} more pending ({formatINR(metrics.openValue)} total)
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onView(latest)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-400/80 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
          title="View A4 Preview"
        >
          <Eye className="size-3" />
          View
        </button>
        <button
          type="button"
          onClick={() => onModify(latest)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-400/80 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
          title="Modify line items & rates"
        >
          <Edit3 className="size-3" />
          Modify
        </button>
        <button
          type="button"
          onClick={() => onDownloadPdf(latest)}
          className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-white cursor-pointer ${
            isGrowth
              ? 'bg-[#0F6B54] hover:bg-[#0C5A46]'
              : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
          }`}
          title="Download A4 PDF (Rate & MRP only)"
        >
          <Download className="size-3" />
          PDF
        </button>
        <button
          type="button"
          onClick={() => onCancel(latest)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/90 dark:bg-rose-950/60 px-2 text-[11px] font-semibold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950 cursor-pointer"
          title="Cancel proforma (audit-safe with reason)"
        >
          <XCircle className="size-3" />
          Cancel
        </button>
        <button
          type="button"
          onClick={onOpenAllTab}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-[#78350F] dark:text-amber-200 hover:bg-amber-200/70 dark:hover:bg-amber-900/50 cursor-pointer whitespace-nowrap"
        >
          All ({proformas.length})
          <ArrowRight className="size-3" />
        </button>
      </div>
    </div>
  );
};

interface CallModeProformasPanelProps {
  workspaceMode: ProformaWorkspaceMode;
  entityName: string;
  proformas: LeadProforma[];
  cartCount?: number;
  onCreateNew: () => void;
  onView: (proforma: LeadProforma) => void;
  onModify: (proforma: LeadProforma) => void;
  onDownloadPdf: (proforma: LeadProforma) => void;
  onCancel: (proforma: LeadProforma) => void;
  onOpenHub: (proforma: LeadProforma) => void;
  /** Optional contextual conversion action (Convert PI to Sale or Convert & Onboard) */
  renderPrimaryConvertAction?: (proforma: LeadProforma) => React.ReactNode;
}

/**
 * MNC-Grade Per-Entity Proforma Command Panel shared by Partner CRM Call Mode
 * and Madrosc Growth Acquisition Call Mode.
 * Strict Trade-Secret Rule: displays ONLY Rate & MRP — zero PTS/PTR/cost/margin/manufacturer.
 */
export const CallModeProformasPanel: React.FC<CallModeProformasPanelProps> = ({
  workspaceMode,
  entityName,
  proformas,
  cartCount = 0,
  onCreateNew,
  onView,
  onModify,
  onDownloadPdf,
  onCancel,
  onOpenHub,
  renderPrimaryConvertAction,
}) => {
  const isGrowth = workspaceMode === 'acquisition';
  const [filter, setFilter] = useState<EntityProformaFilter>('all');
  const [query, setQuery] = useState('');

  const metrics = useMemo(() => computeEntityProformaMetrics(proformas), [proformas]);
  const rows = useMemo(
    () => filterAndSortEntityProformas(proformas, filter, query),
    [proformas, filter, query],
  );

  const primaryCtaClass = isGrowth
    ? 'bg-[#0F6B54] hover:bg-[#0C5A46] text-white'
    : 'bg-[#1D4ED8] hover:bg-[#1E40AF] text-white';

  const filterPills: { id: EntityProformaFilter; label: string; count: number; amber?: boolean }[] = [
    { id: 'all', label: 'All', count: metrics.totalCount },
    { id: 'pending', label: 'Pending', count: metrics.openCount, amber: metrics.openCount > 0 },
    { id: 'converted', label: 'Converted', count: metrics.convertedCount },
    { id: 'cancelled', label: 'Cancelled', count: metrics.cancelledCount },
  ];

  return (
    <div className="space-y-3.5">
      {/* Executive 4-Card Proforma Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className={`rounded-xl border p-3.5 shadow-xs ${
            metrics.openCount > 0
              ? 'border-amber-300/80 dark:border-amber-700/70 bg-amber-50/60 dark:bg-amber-950/25'
              : 'border-border bg-card'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Pending Proformas</span>
            <Clock
              className={`size-3.5 ${
                metrics.openCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-black text-foreground">{metrics.openCount}</span>
            <span className="font-mono text-xs font-bold text-amber-800 dark:text-amber-200">
              {formatINR(metrics.openValue)}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.expiredCount > 0
              ? `${metrics.expiredCount} expired · review or cancel`
              : metrics.expiringSoonCount > 0
                ? `${metrics.expiringSoonCount} expiring within 48h`
                : metrics.openCount > 0
                  ? 'Awaiting confirmation or billing'
                  : 'No pending quotations'}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Converted</span>
            <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-black text-foreground">{metrics.convertedCount}</span>
            <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {formatINR(metrics.convertedValue)}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
            {isGrowth ? 'Onboarded & booked to Ledger' : 'Booked to Party Ledger'}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Total Active Value</span>
            <FileSpreadsheet className="size-3.5 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="font-mono text-lg font-black text-foreground">
              {formatINR(metrics.totalActiveValue)}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.totalCount - metrics.cancelledCount} active quote(s) (excl. cancelled)
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Cancelled</span>
            <AlertTriangle
              className={`size-3.5 ${
                metrics.cancelledCount > 0 ? 'text-rose-500' : 'text-slate-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-black text-foreground">{metrics.cancelledCount}</span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
            Sequential numbers preserved for audit
          </p>
        </div>
      </div>

      {/* Main Boxed Register Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
        {/* Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-3 bg-card">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((pill) => {
              const active = filter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? isGrowth
                        ? 'border-[#0F6B54] bg-[#0F6B54] text-white'
                        : 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : pill.amber
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none ${
                      active
                        ? 'bg-white/20 text-white'
                        : pill.amber
                          ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-900 dark:text-amber-100'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search PI #, brand, bill #..."
                aria-label="Search proformas"
                className="h-8 w-44 sm:w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 pl-8 pr-2.5 text-xs text-foreground placeholder:text-slate-400 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={onCreateNew}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold shadow-xs transition-colors cursor-pointer whitespace-nowrap ${primaryCtaClass}`}
            >
              <Plus className="size-3.5" />
              {isGrowth ? 'New Lead Quote' : 'New Proforma'}
              {cartCount > 0 && (
                <span className="rounded bg-white/25 px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Table Body */}
        {rows.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-2">
            <FileSpreadsheet className="mx-auto size-7 text-slate-300 dark:text-slate-600" />
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {proformas.length === 0
                ? `No Proforma Invoices raised for ${entityName} yet.`
                : 'No proformas match your current filter or search.'}
            </p>
            {proformas.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Click &ldquo;{isGrowth ? 'New Lead Quote' : 'New Proforma'}&rdquo; to build a GST-ready quote with Rate &amp; MRP only.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="max-h-[58vh] overflow-auto">
            <table className="w-full min-w-[780px] text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-[#EBF2FC] text-[#1E3A5F] border-b border-[#C7D9F2] dark:bg-slate-800/95 dark:text-slate-200 dark:border-slate-700 text-[10.5px] uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-2.5 text-left font-bold">Proforma # &amp; Date</th>
                  <th className="px-3 py-2.5 text-left font-bold">Status &amp; Validity</th>
                  <th className="px-3 py-2.5 text-left font-bold">Items (Rate &amp; MRP)</th>
                  <th className="px-3 py-2.5 text-right font-bold">Grand Total</th>
                  <th className="px-4 py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ proforma: pf, category, statusLabel, isOpenActionable, validity }) => {
                  const preview = summarizeProformaItemsPreview(pf, 2);
                  const gstTotal =
                    pf.taxType === 'CGST_SGST'
                      ? (Number(pf.cgstAmount) || 0) + (Number(pf.sgstAmount) || 0)
                      : Number(pf.igstAmount) || 0;

                  return (
                    <tr
                      key={pf.id}
                      onClick={() => onOpenHub(pf)}
                      className={`transition-colors cursor-pointer ${
                        category === 'cancelled'
                          ? 'bg-slate-50/40 dark:bg-slate-900/30 opacity-80 hover:opacity-100 hover:bg-muted/35'
                          : category === 'pending' || category === 'expired'
                            ? 'bg-amber-50/20 dark:bg-amber-950/10 hover:bg-amber-50/45 dark:hover:bg-amber-950/25'
                            : 'hover:bg-muted/35'
                      }`}
                    >
                      {/* Proforma # & Date */}
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-extrabold text-foreground tabular-nums">
                            {pf.proformaNumber}
                          </span>
                          {(pf.revisionNo || 1) > 1 && (
                            <span className="rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                              Rev {pf.revisionNo}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          {formatShortDateIN(pf.createdAt)}
                        </div>
                      </td>

                      {/* Status & Validity */}
                      <td className="px-3 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${CATEGORY_BADGE_CLASSES[category]}`}
                          >
                            {statusLabel}
                          </span>
                          {isOpenActionable && category !== 'expired' && (
                            <span
                              className={`text-[10.5px] font-medium tabular-nums ${
                                validity.isExpiringSoon
                                  ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {validity.label}
                            </span>
                          )}
                        </div>
                        {pf.status === 'Converted' && pf.margBillNo && (
                          <div className="mt-1 text-[10.5px] font-mono text-emerald-700 dark:text-emerald-300 truncate max-w-[200px]">
                            Marg #{pf.margBillNo}
                          </div>
                        )}
                        {pf.status === 'Cancelled' && pf.cancelReason && (
                          <div
                            className="mt-1 text-[10.5px] text-rose-700 dark:text-rose-300 truncate max-w-[220px]"
                            title={pf.cancelReason}
                          >
                            {pf.cancelReason}
                          </div>
                        )}
                      </td>

                      {/* Items Preview */}
                      <td className="px-3 py-3 align-top max-w-[240px]">
                        <div className="font-semibold text-foreground tabular-nums">
                          {preview.skuCount} SKU{preview.skuCount === 1 ? '' : 's'} · {preview.totalQty} qty
                          {preview.freeQty > 0 && (
                            <span className="ml-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                              +{preview.freeQty} free
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-0.5 truncate text-[10.5px] text-muted-foreground"
                          title={preview.brandsText}
                        >
                          {preview.brandsText}
                        </div>
                      </td>

                      {/* Grand Total */}
                      <td className="px-3 py-3 text-right align-top tabular-nums">
                        <div className="font-mono text-xs font-black text-foreground">
                          {formatINR(pf.grandTotal)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground font-mono">
                          GST {formatINR(gstTotal)}
                        </div>
                      </td>

                      {/* Quick 1-Click MNC Actions */}
                      <td
                        className="px-4 py-3 text-right align-top whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {renderPrimaryConvertAction?.(pf)}
                          <button
                            type="button"
                            onClick={() => onView(pf)}
                            title="View A4 Preview (Rate & MRP)"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="size-3 text-blue-600 dark:text-blue-400" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => onModify(pf)}
                            title="Modify items, rates or scheme"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="size-3 text-slate-600 dark:text-slate-300" />
                            Modify
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(pf)}
                            title="Download A4 PDF (Rate & MRP only)"
                            className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold cursor-pointer ${primaryCtaClass}`}
                          >
                            <Download className="size-3" />
                            PDF
                          </button>
                          {isOpenActionable && (
                            <button
                              type="button"
                              onClick={() => onCancel(pf)}
                              title="Cancel proforma (audit-safe reason)"
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950 cursor-pointer"
                            >
                              <XCircle className="size-3" />
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenHub(pf)}
                            title="More actions (Duplicate, Excel, WhatsApp, Convert, Admin Delete)"
                            aria-label={`More actions for ${pf.proformaNumber}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <MoreHorizontal className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
