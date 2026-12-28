import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Info,
  MapPin,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { computeDaysSinceOrderDate, formatOrderRecency } from '../../lib/orderRecency';
import { formatPartnerDisplayName } from '../../lib/partnerDisplay';
import { extractPartnerMeta, isValidGstin } from '../../lib/partnerMetadata';
import {
  getCustomerTerritoryFromRecord,
  PROFORMA_INDIAN_STATES,
  type UnlistedProspectDraft,
} from '../../lib/proformaCommandHub';
import type { Customer, Invoice, LeadProforma } from '../../types';

interface PartySelectGateModalProps {
  isOpen: boolean;
  customers: Customer[];
  invoices: Invoice[];
  proformas: LeadProforma[];
  selectedCustomerId?: string | null;
  changeNotice?: string | null;
  onSelectCustomer: (customer: Customer) => void;
  onSelectUnlistedProspect: (prospect: UnlistedProspectDraft) => void;
  onClose: () => void;
}

export const PartySelectGateModal: React.FC<PartySelectGateModalProps> = ({
  isOpen,
  customers,
  invoices,
  proformas,
  selectedCustomerId,
  changeNotice,
  onSelectCustomer,
  onSelectUnlistedProspect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [showProspectForm, setShowProspectForm] = useState(false);

  // Unlisted prospect 1-step form state
  const [prospectFirm, setProspectFirm] = useState('');
  const [prospectCity, setProspectCity] = useState('');
  const [prospectState, setProspectState] = useState('');
  const [prospectPhone, setProspectPhone] = useState('');
  const [prospectGstin, setProspectGstin] = useState('');
  const [prospectError, setProspectError] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  // Precompute fast lookup maps for overdue status & rate memory presence
  const partnerDecisionMaps = useMemo(() => {
    const rateMemoryCustomerIds = new Set<string>();
    const overdueCustomerIds = new Set<string>();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();

    for (const inv of invoices || []) {
      if (inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
      if (inv.customerId) {
        if ((inv.lineItems && inv.lineItems.length > 0) || (inv.items && inv.items.length > 0)) {
          rateMemoryCustomerIds.add(inv.customerId);
        }
        if (inv.dueDate) {
          const dueMs = new Date(`${inv.dueDate.slice(0, 10)}T00:00:00`).getTime();
          if (!Number.isNaN(dueMs) && dueMs < todayMs) {
            overdueCustomerIds.add(inv.customerId);
          }
        }
      }
    }

    for (const pf of proformas || []) {
      if (pf.deletedAt || pf.status === 'Cancelled') continue;
      if (pf.customerId && pf.items && pf.items.length > 0) {
        rateMemoryCustomerIds.add(pf.customerId);
      }
    }

    return { rateMemoryCustomerIds, overdueCustomerIds };
  }, [invoices, proformas]);

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? customers.filter((c) => {
          const meta = extractPartnerMeta(c);
          const territory = getCustomerTerritoryFromRecord(c);
          return [
            c.firmName,
            c.name,
            c.personName,
            c.city,
            c.district,
            c.state,
            territory,
            c.contact,
            c.phone,
            meta.gstin,
            c.gstin,
          ]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(q));
        })
      : customers;

    return [...list]
      .sort((a, b) => (a.firmName || a.name).localeCompare(b.firmName || b.name))
      .slice(0, 60);
  }, [customers, query]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setShowProspectForm(false);
    setProspectFirm('');
    setProspectCity('');
    setProspectState('');
    setProspectPhone('');
    setProspectGstin('');
    setProspectError('');
    setHighlightedIdx(0);
    const t = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query, filteredCustomers.length]);

  useEffect(() => {
    if (!isOpen || showProspectForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown') {
        if (filteredCustomers.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.min(prev + 1, filteredCustomers.length - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        if (filteredCustomers.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.max(0, prev - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter' && filteredCustomers.length > 0) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === 'BUTTON' && document.activeElement?.getAttribute('data-prospect-toggle') === 'true') {
          return;
        }
        e.preventDefault();
        const picked = filteredCustomers[highlightedIdx];
        if (picked) onSelectCustomer(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, showProspectForm, filteredCustomers, highlightedIdx, onSelectCustomer, onClose]);

  const handleSubmitProspect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prospectFirm.trim()) {
      setProspectError('Firm Name is required.');
      return;
    }
    if (!prospectState.trim()) {
      setProspectError('State is required to calculate IGST vs. CGST/SGST tax.');
      return;
    }
    onSelectUnlistedProspect({
      firmName: prospectFirm.trim(),
      city: prospectCity.trim(),
      state: prospectState.trim(),
      phone: prospectPhone.trim(),
      gstin: prospectGstin.trim().toUpperCase(),
    });
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Ledgers - Select Party"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl">
        {/* Marg Ledgers Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-5 py-3.5 text-white">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-emerald-500/20 border border-emerald-300/40 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">
                  Ledgers
                </span>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                  Select Franchise Partner / Party First
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                ↑↓ Select · Enter to lock party &amp; start Row 1 billing (&lt;2s flow) · Esc to cancel
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Close Party Selection"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Change-Party Notice Banner (when invoked inside populated sheet) */}
        {changeNotice && (
          <div className="flex items-center gap-2 border-b border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
            <Info className="size-4 shrink-0 text-amber-600" />
            <span>{changeNotice}</span>
          </div>
        )}

        {!showProspectForm ? (
          <>
            {/* Auto-Focused Search Bar */}
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-blue-600" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search party name, city, state, phone, GSTIN..."
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 text-sm font-medium text-slate-900 dark:text-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
              </div>
            </div>

            {/* Partner Decision List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredCustomers.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <Building2 className="mx-auto size-8 text-slate-300 dark:text-slate-600" />
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    No matching partner ledgers
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Use <strong>+ Quote New / Unlisted Prospect</strong> below to quote a new buyer right away.
                  </p>
                </div>
              ) : (
                filteredCustomers.map((c, idx) => {
                  const meta = extractPartnerMeta(c);
                  const gstin = meta.gstin || c.gstin || '';
                  const gstOk = isValidGstin(gstin);
                  const dlOk = Boolean(meta.dl20bExpiry || meta.dl21bExpiry || c.dlExpiryDate);
                  const openBalance = Math.max(0, Number(c.outstandingBalance) || 0);
                  const hasOverdue =
                    openBalance > 0 &&
                    (partnerDecisionMaps.overdueCustomerIds.has(c.id) ||
                      (typeof c.daysSinceLastOrder === 'number' && c.daysSinceLastOrder > 30));
                  const hasRateMemory = partnerDecisionMaps.rateMemoryCustomerIds.has(c.id);
                  const lastBilledText = formatOrderRecency(
                    c.daysSinceLastOrder ?? computeDaysSinceOrderDate(c.lastOrderDate),
                  );
                  const territory = getCustomerTerritoryFromRecord(c);
                  const isHighlighted = idx === highlightedIdx;
                  const isCurrent = c.id === selectedCustomerId;

                  return (
                    <button
                      key={c.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => onSelectCustomer(c)}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-blue-50/90 dark:bg-blue-950/45 border-l-4 border-l-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                            {formatPartnerDisplayName(c.firmName || c.name)}
                          </span>
                          {isCurrent && (
                            <span className="rounded bg-blue-100 dark:bg-blue-900/60 px-1.5 py-0 text-[10px] font-bold text-blue-700 dark:text-blue-200">
                              Current
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <MapPin className="size-3 shrink-0 text-slate-400" />
                            {territory}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          {gstOk ? (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0 font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="size-3" /> GSTIN ✓
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0 font-semibold text-amber-800 dark:text-amber-300">
                              <AlertTriangle className="size-3" /> GSTIN Missing ⚠
                            </span>
                          )}

                          {dlOk && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0 font-semibold text-emerald-700 dark:text-emerald-300">
                              DL ✓
                            </span>
                          )}

                          {hasRateMemory && (
                            <span className="inline-flex items-center gap-1 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-1.5 py-0 font-semibold text-blue-700 dark:text-blue-300">
                              <Sparkles className="size-3" /> Rate Memory Active
                            </span>
                          )}

                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-slate-600 dark:text-slate-300 font-medium">
                            Last Billed: {lastBilledText}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Open Balance
                        </div>
                        <div className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                          {formatINR(openBalance)}
                        </div>
                        {hasOverdue && (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-800 px-2 py-0 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                            Overdue
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer Escape Hatch: + Quote New / Unlisted Prospect */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-4 py-3">
              <button
                type="button"
                data-prospect-toggle="true"
                onClick={() => setShowProspectForm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-blue-400 dark:border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 px-3.5 py-2 text-xs font-extrabold text-blue-700 dark:text-blue-300 cursor-pointer"
              >
                <UserPlus className="size-3.5" />
                + Quote New / Unlisted Prospect
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Showing {filteredCustomers.length} partner{filteredCustomers.length === 1 ? '' : 's'}
              </span>
            </div>
          </>
        ) : (
          /* Compact 1-step Unlisted Prospect Escape Hatch */
          <form onSubmit={handleSubmitProspect} className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Plus className="size-4 text-emerald-600" />
                  Quote New / Unlisted Prospect
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Locks Bill-To header and auto-sets IGST vs. CGST/SGST tax regime without leaving the sheet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProspectForm(false)}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                ← Back to Partner Ledgers
              </button>
            </div>

            {prospectError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {prospectError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Firm / Prospect Name *
                </label>
                <input
                  autoFocus
                  type="text"
                  value={prospectFirm}
                  onChange={(e) => setProspectFirm(e.target.value)}
                  placeholder="e.g., Apex Pharma Distributors"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-semibold focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  City / District
                </label>
                <input
                  type="text"
                  value={prospectCity}
                  onChange={(e) => setProspectCity(e.target.value)}
                  placeholder="e.g., Bhagalpur"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  State (Tax Regime Auto) *
                </label>
                <select
                  value={prospectState}
                  onChange={(e) => setProspectState(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Select State...</option>
                  {PROFORMA_INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={prospectPhone}
                  onChange={(e) => setProspectPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  GSTIN (Optional)
                </label>
                <input
                  type="text"
                  value={prospectGstin}
                  onChange={(e) => setProspectGstin(e.target.value.toUpperCase())}
                  placeholder="15-char GSTIN"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm uppercase focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowProspectForm(false)}
                className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 text-xs font-extrabold text-white cursor-pointer"
              >
                Start Quoting Prospect →
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
