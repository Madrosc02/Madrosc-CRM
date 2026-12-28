import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { formatLeadStageLabel } from '../../lib/leadsEngine';
import { isValidGstin } from '../../lib/partnerMetadata';
import { resolveProformaWorkspace } from '../../lib/partnerProforma';
import {
  getLeadTerritoryFromRecord,
  PROFORMA_INDIAN_STATES,
  type UnlistedProspectDraft,
} from '../../lib/proformaCommandHub';
import type { Lead, LeadProforma, LeadStage } from '../../types';

const STAGE_BADGE_MAP: Record<LeadStage, string> = {
  New: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  Qualified: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  'Price List / Sample Kit Sent': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  'Pitching & Negotiation': 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  'Monopoly Reserved': 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  Converted: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  Lost: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

interface LeadSelectGateModalProps {
  isOpen: boolean;
  leads: Lead[];
  acquisitionProformas: LeadProforma[];
  selectedLeadId?: string | null;
  changeNotice?: string | null;
  onSelectLead: (lead: Lead) => void;
  onSelectUnlistedProspect: (prospect: UnlistedProspectDraft) => void;
  onClose: () => void;
}

/**
 * Dedicated Stage 2 Selection Gate for Growth & Acquisition (/leads/proforma).
 * Strictly queries ONLY public.leads — ZERO Partner CRM customers, invoices,
 * or private partner rate memory are ever loaded or shown here.
 */
export const LeadSelectGateModal: React.FC<LeadSelectGateModalProps> = ({
  isOpen,
  leads,
  acquisitionProformas,
  selectedLeadId,
  changeNotice,
  onSelectLead,
  onSelectUnlistedProspect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [showProspectForm, setShowProspectForm] = useState(false);

  const [prospectFirm, setProspectFirm] = useState('');
  const [prospectCity, setProspectCity] = useState('');
  const [prospectState, setProspectState] = useState('');
  const [prospectPhone, setProspectPhone] = useState('');
  const [prospectGstin, setProspectGstin] = useState('');
  const [prospectError, setProspectError] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const priorQuotesByLeadId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pf of acquisitionProformas || []) {
      if (pf.deletedAt || pf.status === 'Cancelled') continue;
      if (resolveProformaWorkspace(pf) !== 'acquisition') continue;
      if (pf.leadId) {
        counts.set(pf.leadId, (counts.get(pf.leadId) || 0) + 1);
      }
    }
    return counts;
  }, [acquisitionProformas]);

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = (leads || []).filter((l) => l.stage !== 'Lost');
    const list = q
      ? base.filter((l) => {
          const territory = getLeadTerritoryFromRecord(l);
          return [
            l.firmName,
            l.contactPerson,
            l.leadCode,
            l.cityTown,
            l.district,
            l.state,
            territory,
            l.phoneNormalized,
            l.whatsappNumber,
            l.assignedTo,
            l.gstin,
            l.stage,
          ]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(q));
        })
      : base;

    return [...list]
      .sort((a, b) => {
        // Put active unconverted leads ahead of Converted, then newest updated first
        const aConv = a.stage === 'Converted' ? 1 : 0;
        const bConv = b.stage === 'Converted' ? 1 : 0;
        if (aConv !== bConv) return aConv - bConv;
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
      })
      .slice(0, 60);
  }, [leads, query]);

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
  }, [query, filteredLeads.length]);

  useEffect(() => {
    if (!isOpen || showProspectForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown') {
        if (filteredLeads.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.min(prev + 1, filteredLeads.length - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        if (filteredLeads.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.max(0, prev - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter' && filteredLeads.length > 0) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === 'BUTTON' && document.activeElement?.getAttribute('data-prospect-toggle') === 'true') {
          return;
        }
        e.preventDefault();
        const picked = filteredLeads[highlightedIdx];
        if (picked) onSelectLead(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, showProspectForm, filteredLeads, highlightedIdx, onSelectLead, onClose]);

  const handleSubmitProspect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prospectFirm.trim()) {
      setProspectError('Firm / Prospect Name is required.');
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
      aria-label="Select Acquisition Lead / Prospect"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl">
        {/* Pine-Emerald Acquisition Lead Gate Header */}
        <div className="border-b border-[#1E5C5E] bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] px-5 py-3.5 text-white">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-emerald-400/20 border border-emerald-300/40 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">
                  Acquisition Leads
                </span>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                  Select Acquisition Lead / Prospect
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-emerald-100/80">
                ↑↓ Select · Enter to lock lead &amp; quote standard Rate &amp; MRP · Esc to cancel
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-emerald-100/80 hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Close Lead Selection"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {changeNotice && (
          <div className="flex items-center gap-2 border-b border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
            <Info className="size-4 shrink-0 text-amber-600" />
            <span>{changeNotice}</span>
          </div>
        )}

        {!showProspectForm ? (
          <>
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-emerald-600" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search lead firm, contact person, city, state, phone, lead code..."
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 text-sm font-medium text-slate-900 dark:text-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLeads.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <Building2 className="mx-auto size-8 text-slate-300 dark:text-slate-600" />
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    No matching acquisition leads
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Use <strong>Quote Unlisted / Walk-in Prospect</strong> below to prepare a Lead Proforma right away.
                  </p>
                </div>
              ) : (
                filteredLeads.map((l, idx) => {
                  const territory = getLeadTerritoryFromRecord(l);
                  const isHighlighted = idx === highlightedIdx;
                  const isCurrent = l.id === selectedLeadId;
                  const gstOk = Boolean(l.gstin && isValidGstin(l.gstin));
                  const dlVerified = l.licenseReadiness === 'Verified 20B/21B + GST';
                  const priorQuotes = priorQuotesByLeadId.get(l.id) || 0;

                  return (
                    <button
                      key={l.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => onSelectLead(l)}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-l-4 border-l-emerald-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 font-mono text-[10px] font-bold text-slate-700 dark:text-slate-300">
                            {l.leadCode}
                          </span>
                          <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                            {l.firmName}
                          </span>
                          {isCurrent && (
                            <span className="rounded bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0 text-[10px] font-bold text-emerald-700 dark:text-emerald-200">
                              Current
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <MapPin className="size-3 shrink-0 text-slate-400" />
                            {territory}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0 font-bold ${STAGE_BADGE_MAP[l.stage]}`}
                          >
                            {formatLeadStageLabel(l.stage)}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0 font-semibold ${
                              dlVerified
                                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {dlVerified ? <ShieldCheck className="size-3" /> : <AlertTriangle className="size-3" />}
                            {l.licenseReadiness}
                          </span>

                          {gstOk && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0 font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="size-3" /> GSTIN ✓
                            </span>
                          )}

                          {priorQuotes > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 px-1.5 py-0 font-semibold text-sky-700 dark:text-sky-300 tabular-nums">
                              <FileSpreadsheet className="size-3" /> {priorQuotes} LPI{priorQuotes > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums space-y-0.5">
                        <div className="inline-flex items-center justify-end gap-1 font-mono text-xs font-bold text-slate-800 dark:text-slate-100">
                          <Phone className="size-3 text-slate-400" />
                          {l.phoneNormalized || '—'}
                        </div>
                        <div className="flex items-center justify-end gap-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                          <UserCheck className="size-3" />
                          <span>{l.assignedTo || 'Unassigned'}</span>
                        </div>
                        {l.expectedFirstOrderValue > 0 && (
                          <div className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Est. {formatINR(l.expectedFirstOrderValue)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-4 py-3">
              <button
                type="button"
                data-prospect-toggle="true"
                onClick={() => setShowProspectForm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-emerald-500 dark:border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 px-3.5 py-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-300 cursor-pointer"
              >
                <UserPlus className="size-3.5" />
                <span>Quote Unlisted / Walk-in Prospect</span>
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Showing {filteredLeads.length} lead{filteredLeads.length === 1 ? '' : 's'}
              </span>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmitProspect} className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Plus className="size-4 text-emerald-600" />
                  Quote Unlisted / Walk-in Prospect
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Saved strictly inside Growth &amp; Acquisition with an LPI quote number.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProspectForm(false)}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                ← Back to Acquisition Leads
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
                  placeholder="e.g., Sunrise Pharma Agencies"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-semibold focus:border-emerald-500 focus:outline-none"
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
                  placeholder="e.g., Karnal"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  State (Tax Regime Auto) *
                </label>
                <select
                  value={prospectState}
                  onChange={(e) => setProspectState(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:border-emerald-500 focus:outline-none"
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
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm focus:border-emerald-500 focus:outline-none"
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
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm uppercase focus:border-emerald-500 focus:outline-none"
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
