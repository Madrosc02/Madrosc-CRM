import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileText,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { formatPartnerDisplayName } from '../../lib/partnerDisplay';
import { formatShortDateIN, type ProformaWorkspaceMode } from '../../lib/partnerProforma';
import {
  computeRegisterSummary,
  filterProformasForRegister,
  getProformaTerritoryFromRecord,
  getProformaValidityInfo,
  getRegisterDateBounds,
  resolveEffectiveRegisterStatus,
  type ProformaDatePreset,
  type ProformaRegisterStatusFilter,
} from '../../lib/proformaCommandHub';
import type { LeadProforma, ProformaStatus } from '../../types';

const STATUS_BADGE_MAP: Record<ProformaStatus, string> = {
  Draft:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
  'Pending Approval':
    'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  Sent:
    'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Accepted:
    'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Approved:
    'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Shared:
    'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Converted:
    'bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-700',
  Expired:
    'bg-orange-50 text-orange-800 border-orange-300 dark:bg-orange-950/50 dark:text-orange-200 dark:border-orange-700',
  Cancelled:
    'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
};

const DATE_PRESETS: Array<{ id: ProformaDatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'all', label: 'All Dates' },
];

const PARTNER_STATUS_PILLS: Array<{ id: ProformaRegisterStatusFilter; label: string }> = [
  { id: 'All', label: 'All' },
  { id: 'Draft', label: 'Draft' },
  { id: 'Sent', label: 'Sent' },
  { id: 'Converted', label: 'Converted' },
  { id: 'Expiring', label: 'Expiring / Expired' },
  { id: 'Cancelled', label: 'Cancelled' },
];

const ACQUISITION_STATUS_PILLS: Array<{ id: ProformaRegisterStatusFilter; label: string }> = [
  { id: 'All', label: 'All' },
  { id: 'Draft', label: 'Draft' },
  { id: 'Sent', label: 'Sent' },
  { id: 'Accepted', label: 'Accepted' },
  { id: 'Expiring', label: 'Expiring / Expired' },
  { id: 'Cancelled', label: 'Cancelled' },
];

interface ProformaRegisterViewProps {
  workspaceMode: ProformaWorkspaceMode;
  proformas: LeadProforma[];
  totalServerCount?: number;
  isLoading?: boolean;
  datePreset: ProformaDatePreset;
  customFrom: string;
  customTo: string;
  onDatePresetChange: (preset: ProformaDatePreset) => void;
  onCustomDatesChange: (from: string, to: string) => void;
  onOpenNewProformaGate: () => void;
  onOpenAlterationHub: (proforma: LeadProforma) => void;
}

const PAGE_SIZE = 50;

export const ProformaRegisterView: React.FC<ProformaRegisterViewProps> = ({
  workspaceMode,
  proformas,
  totalServerCount,
  isLoading = false,
  datePreset,
  customFrom,
  customTo,
  onDatePresetChange,
  onCustomDatesChange,
  onOpenNewProformaGate,
  onOpenAlterationHub,
}) => {
  const isAcquisition = workspaceMode === 'acquisition';
  const statusPills = isAcquisition ? ACQUISITION_STATUS_PILLS : PARTNER_STATUS_PILLS;
  const [statusFilter, setStatusFilter] = useState<ProformaRegisterStatusFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [page, setPage] = useState(0);

  useEffect(() => {
    setStatusFilter('All');
    setSearchQuery('');
    setPage(0);
    setHighlightedIdx(0);
  }, [workspaceMode]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  const bounds = useMemo(
    () => getRegisterDateBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  // Date-scoped proformas (before status/search pills) strictly isolated to workspaceMode
  const dateScopedProformas = useMemo(
    () =>
      filterProformasForRegister({
        proformas,
        workspaceMode,
        bounds,
        statusFilter: 'All',
        searchQuery: '',
      }),
    [proformas, workspaceMode, bounds],
  );

  const summary = useMemo(
    () => computeRegisterSummary(dateScopedProformas),
    [dateScopedProformas],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<ProformaRegisterStatusFilter, number> = {
      All: dateScopedProformas.length,
      Draft: 0,
      Sent: 0,
      Accepted: 0,
      Converted: 0,
      Expiring: 0,
      Cancelled: 0,
    };
    const now = new Date();
    for (const p of dateScopedProformas) {
      const val = getProformaValidityInfo(p, now);
      if (p.status === 'Draft' || p.status === 'Pending Approval') counts.Draft += 1;
      if (p.status === 'Sent' || p.status === 'Shared') counts.Sent += 1;
      if (p.status === 'Accepted' || p.status === 'Approved') counts.Accepted += 1;
      if (p.status === 'Converted') counts.Converted += 1;
      if (p.status === 'Cancelled') counts.Cancelled += 1;
      if (val.isExpiringSoon || val.isExpired) counts.Expiring += 1;
    }
    return counts;
  }, [dateScopedProformas]);

  const filteredRows = useMemo(
    () =>
      filterProformasForRegister({
        proformas,
        workspaceMode,
        bounds,
        statusFilter,
        searchQuery,
      }),
    [proformas, workspaceMode, bounds, statusFilter, searchQuery],
  );

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = useMemo(
    () => filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filteredRows, safePage],
  );

  useEffect(() => {
    setPage(0);
    setHighlightedIdx(0);
  }, [datePreset, customFrom, customTo, statusFilter, searchQuery]);

  useEffect(() => {
    if (highlightedIdx >= visibleRows.length) {
      setHighlightedIdx(Math.max(0, visibleRows.length - 1));
    }
  }, [visibleRows.length, highlightedIdx]);

  // Marg-style keyboard navigation (↑ / ↓ rows, Enter -> Alteration Hub, Alt+N -> Party Gate)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        onOpenNewProformaGate();
        return;
      }

      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      if (activeTag === 'INPUT' && (document.activeElement as HTMLInputElement)?.type === 'date') {
        return;
      }

      if (e.key === 'ArrowDown') {
        if (visibleRows.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.min(prev + 1, visibleRows.length - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        if (visibleRows.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.max(0, prev - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter' && visibleRows.length > 0) {
        if (activeTag === 'BUTTON' || activeTag === 'A') return;
        e.preventDefault();
        const picked = visibleRows[highlightedIdx];
        if (picked) onOpenAlterationHub(picked);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleRows, highlightedIdx, onOpenNewProformaGate, onOpenAlterationHub]);

  return (
    <div className="min-h-[calc(100vh-5rem)] rounded-2xl bg-[#F3F6FA] dark:bg-[#070D19] p-3 sm:p-4 space-y-3">
      {/* Stage 1 Sticky Single-Row Command Bar */}
      <div className="sticky top-2 z-20 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md px-3.5 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Register Title + Matching Count */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl shadow-xs ${
                isAcquisition ? 'bg-[#0F3A3C] text-emerald-300' : 'bg-[#0F1E3D] text-sky-300'
              }`}
            >
              <FileSpreadsheet className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {isAcquisition ? 'Lead Quote Register' : 'Proforma Register'}
                </h1>
                <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
                  {filteredRows.length}
                  {typeof totalServerCount === 'number' && totalServerCount > filteredRows.length && datePreset === 'all'
                    ? ` / ${totalServerCount}`
                    : ''}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                ↑↓ Select row · Enter Alteration Hub · Alt+N {isAcquisition ? 'New Lead Quote' : 'New Proforma'}
              </p>
            </div>
          </div>

          {/* Center: Date-Range Filter Presets + Calendar Inputs + Search */}
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-center min-w-[280px]">
            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onDatePresetChange(preset.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    datePreset === preset.id
                      ? isAcquisition
                        ? 'bg-[#0F3A3C] text-white shadow-xs dark:bg-emerald-600'
                        : 'bg-[#0F1E3D] text-white shadow-xs dark:bg-blue-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-[11px]">
              <Calendar className="size-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                aria-label="Register from date"
                value={bounds.fromDate}
                onChange={(e) => onCustomDatesChange(e.target.value, bounds.toDate)}
                className="bg-transparent font-mono text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none w-[112px]"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                aria-label="Register to date"
                value={bounds.toDate}
                onChange={(e) => onCustomDatesChange(bounds.fromDate, e.target.value)}
                className="bg-transparent font-mono text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none w-[112px]"
              />
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-[290px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isAcquisition
                    ? 'Search LPI No., Lead, Firm, Territory, SKU...'
                    : 'Search PI No., Partner, Territory, SKU...'
                }
                className="h-8 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {/* Right: Primary New Proforma / Lead Quote CTA (single + icon only!) */}
          <button
            type="button"
            onClick={onOpenNewProformaGate}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 text-xs font-extrabold text-white shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="size-4 shrink-0" />
            <span>{isAcquisition ? 'New Lead Quote' : 'New Proforma'}</span>
            <kbd className="hidden sm:inline-block rounded bg-emerald-800/70 px-1.5 py-0.5 font-mono text-[10px] text-emerald-100">
              Alt+N
            </kbd>
          </button>
        </div>
      </div>

      {/* Compact 4-Card Summary Strip (Scoped to Selected Date Window & Workspace) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div
          className={`rounded-xl border border-slate-200 dark:border-slate-800 border-t-[3px] bg-white dark:bg-[#0F172A] px-4 py-3 shadow-xs ${
            isAcquisition
              ? 'border-t-[#0F3A3C] dark:border-t-emerald-500'
              : 'border-t-[#0F1E3D] dark:border-t-sky-500'
          }`}
        >
          <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>{isAcquisition ? 'Lead Quotes Raised' : 'Proformas Raised'}</span>
            <FileText className={`size-3.5 ${isAcquisition ? 'text-[#0F3A3C] dark:text-emerald-400' : 'text-[#0F1E3D] dark:text-sky-400'}`} />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-xl font-black text-slate-900 dark:text-white">
              {formatINR(summary.raisedValue)}
            </span>
            <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {summary.raisedCount} {isAcquisition ? 'LPI' : 'PI'}
              {summary.raisedCount === 1 ? '' : 's'}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            Total quoted value in selected dates
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 border-t-[3px] border-t-blue-600 bg-white dark:bg-[#0F172A] px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Pending / Open Quotes</span>
            <Clock className="size-3.5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-xl font-black text-slate-900 dark:text-white">
              {formatINR(summary.openValue)}
            </span>
            <span className="rounded-md bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:text-blue-300">
              {summary.openCount} active
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            Draft &amp; Sent quotes within validity
          </p>
        </div>

        {isAcquisition ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 border-t-[3px] border-t-emerald-600 bg-white dark:bg-[#0F172A] px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Accepted / Approved</span>
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-xl font-black text-slate-900 dark:text-white">
                {formatINR(summary.acceptedValue + summary.convertedValue)}
              </span>
              <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                {summary.acceptedCount + summary.convertedCount} ready
              </span>
            </div>
            <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {summary.acceptedCount} accepted · {summary.convertedCount} converted
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 border-t-[3px] border-t-emerald-600 bg-white dark:bg-[#0F172A] px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Converted to Order</span>
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-xl font-black text-slate-900 dark:text-white">
                {formatINR(summary.convertedValue)}
              </span>
              <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                {summary.conversionRatePct.toFixed(1)}% conv.
              </span>
            </div>
            <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {summary.convertedCount} converted · {summary.convertedWithMargBillCount} Marg Bill linked
            </p>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 border-t-[3px] border-t-amber-500 bg-white dark:bg-[#0F172A] px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Expiring Soon / Cancelled</span>
            <AlertTriangle className="size-3.5 text-amber-500" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-xl font-black text-slate-900 dark:text-white">
              {summary.expiringSoonCount + summary.expiredCount}
              <span className="ml-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                expiring/exp.
              </span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
              <XCircle className="size-3" />
              {summary.cancelledCount} cancelled
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.expiringSoonCount} due within 48h · {summary.expiredCount} lapsed
          </p>
        </div>
      </div>

      {/* Status Filter Pills + Boxed Sticky-Header Register Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusPills.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? isAcquisition
                        ? 'border-[#0F3A3C] bg-[#0F3A3C] text-white dark:border-emerald-500 dark:bg-emerald-600'
                        : 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-500 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0 text-[10px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {statusCounts[pill.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            {isLoading && <span className="font-semibold text-blue-600">Syncing register...</span>}
            <span>
              Click any row or press <kbd className="rounded border px-1 font-mono text-[10px]">Enter</kbd> to alter / print / convert
            </span>
          </div>
        </div>

        <div className="max-h-[460px] overflow-y-auto overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#EBF2FC] text-[#1E3A5F] border-b border-[#C7D9F2] text-[10.5px] font-extrabold uppercase tracking-wider dark:bg-slate-800/95 dark:text-slate-200 dark:border-slate-700">
                <th className="px-3.5 py-2.5">{isAcquisition ? 'LPI No. & Rev' : 'PI No. & Rev'}</th>
                <th className="px-3 py-2.5">Date</th>
                <th className="px-3 py-2.5">{isAcquisition ? 'Prospect / Lead & Territory' : 'Franchise Partner & Territory'}</th>
                <th className="px-3 py-2.5 text-right">SKUs / Qty</th>
                <th className="px-3 py-2.5 text-right">Grand Total (₹)</th>
                <th className="px-3 py-2.5">Validity</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center">
                    <div className="mx-auto max-w-md space-y-2">
                      <Layers className="mx-auto size-8 text-slate-300 dark:text-slate-600" />
                      <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                        {isAcquisition && dateScopedProformas.length === 0 && !searchQuery.trim() && statusFilter === 'All'
                          ? 'No lead proformas in this date range — press Alt+N to quote a prospect'
                          : isAcquisition
                            ? 'No lead quotes match this date window or filter'
                            : 'No proformas match this date window or filter'}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Try switching the preset to <strong>All Dates</strong> or click{' '}
                        <strong>{isAcquisition ? 'New Lead Quote' : 'New Proforma'}</strong> to create one.
                      </p>
                      <button
                        type="button"
                        onClick={onOpenNewProformaGate}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <Plus className="size-3.5 shrink-0" />
                        <span>{isAcquisition ? 'New Lead Quote' : 'New Proforma'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                visibleRows.map((p, idx) => {
                  const isHighlighted = idx === highlightedIdx;
                  const territory = getProformaTerritoryFromRecord(p);
                  const validity = getProformaValidityInfo(p);
                  const effectiveStatus = resolveEffectiveRegisterStatus(p);
                  const totalQty = (p.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0);

                  return (
                    <tr
                      key={p.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      onClick={() => {
                        setHighlightedIdx(idx);
                        onOpenAlterationHub(p);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isHighlighted
                          ? 'bg-blue-50/90 dark:bg-blue-950/45 border-l-4 border-l-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent'
                      }`}
                    >
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {p.proformaNumber}
                          </span>
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                            Rev {p.revisionNo || 1}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatShortDateIN(p.createdAt)}
                      </td>

                      <td className="px-3 py-2.5 min-w-[210px] max-w-[300px]">
                        <div className="truncate font-bold text-slate-900 dark:text-white">
                          {formatPartnerDisplayName(p.billToFirm)}
                        </div>
                        <div className="truncate text-[10.5px] text-slate-500 dark:text-slate-400">
                          {territory}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          {(p.items || []).length}
                        </span>
                        <span className="text-slate-400"> / </span>
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {totalQty}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-black text-slate-900 dark:text-white tabular-nums">
                        {formatINR(p.grandTotal)}
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                            validity.isExpired
                              ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300'
                              : validity.isExpiringSoon
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {validity.label}
                        </span>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {p.status === 'Converted' ? (
                            p.finalizedByMarg || Boolean(p.margBillNo) ? (
                              <span
                                title="Superseded / finalized by authoritative Marg ERP upload"
                                className="inline-flex items-center rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200"
                              >
                                Finalized in Marg ✓
                              </span>
                            ) : (
                              <span
                                title="Provisional CRM booking — will automatically finalize when Marg ERP data covering this date is uploaded"
                                className="inline-flex items-center rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200"
                              >
                                Converted · Temporary
                              </span>
                            )
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE_MAP[effectiveStatus]}`}
                            >
                              {effectiveStatus}
                            </span>
                          )}
                          {p.status === 'Converted' && p.margBillNo && (
                            <span className="rounded bg-emerald-100 dark:bg-emerald-950/70 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                              #{p.margBillNo}
                            </span>
                          )}
                        </div>
                        {p.status === 'Cancelled' && p.cancelReason && (
                          <div className="mt-0.5 truncate max-w-[170px] text-[10px] text-rose-600 dark:text-rose-400">
                            {p.cancelReason}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenAlterationHub(p);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-2.5 py-1 text-[11px] font-bold text-[#0F1E3D] dark:text-sky-300 cursor-pointer"
                        >
                          <SlidersHorizontal className="size-3" />
                          Alter / View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer when > PAGE_SIZE rows */}
        {filteredRows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>
              Showing {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filteredRows.length)} of{' '}
              {filteredRows.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="size-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 disabled:opacity-40 cursor-pointer"
              >
                Next <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
