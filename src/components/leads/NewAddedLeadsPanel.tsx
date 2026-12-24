import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  MapPin,
  MessageCircle,
  PhoneCall,
  Sparkles,
  UserX,
} from 'lucide-react';
import type { Lead } from '../../types';
import { buildWhatsAppUrl } from '../../utils';

import {
  isStrictNewUncalledLead,
  matchesNewLeadsWindow,
  type NewLeadsWindowId,
} from '../../lib/leadQueueRules';

export type NewLeadsTimeWindow = 'today' | '48h' | '7d' | 'all_uncalled';

function toUrlWindow(w: NewLeadsTimeWindow): NewLeadsWindowId {
  return w === 'all_uncalled' ? 'all' : w;
}

interface NewAddedLeadsPanelProps {
  leads: Lead[];
  calledLeadIds: Set<string>;
  isManager: boolean;
  onDialNewLeads: (windowId: NewLeadsWindowId) => void;
  onOpenLeadInCallMode: (leadId: string) => void;
  onOpenDossier: (leadId: string) => void;
  onViewAllInPipeline: () => void;
}

const MAX_DISPLAYED_ROWS = 50;

const WINDOW_OPTIONS: { id: NewLeadsTimeWindow; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '48h', label: '48h' },
  { id: '7d', label: '7d' },
  { id: 'all_uncalled', label: 'All Uncalled' },
];

function formatFreshnessAge(createdAt?: string | null): string {
  if (!createdAt) return '—';
  const d = new Date(createdAt);
  const ts = d.getTime();
  if (Number.isNaN(ts)) return '—';

  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - ts);
  const diffMins = Math.floor(diffMs / 60_000);

  if (diffMins < 2) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;

  if (ts >= startOfToday) {
    return `Today ${d.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })}`;
  }
  if (ts >= startOfYesterday) {
    return 'Yesterday';
  }
  const diffDays = Math.floor((startOfToday - ts) / 86_400_000) + 1;
  if (diffDays <= 30) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function isLeadUnassigned(lead: Lead): boolean {
  const val = (lead.assignedTo || '').trim().toLowerCase();
  return !val || val === 'unassigned' || val === 'none';
}

function formatSourceBadge(lead: Lead): string {
  const campaign = (lead.campaignName || '').toLowerCase();
  if (lead.source === 'Meta Ads') {
    if (campaign.includes('instagram') || campaign.includes('ig ')) return 'Instagram Ads';
    if (campaign.includes('facebook') || campaign.includes('fb ')) return 'Facebook Ads';
    return 'Meta Ads';
  }
  if (lead.source === 'Bulk CSV') return 'Bulk Import';
  if (lead.source === 'Walk-In / Direct') return 'Manual';
  return lead.source || 'Manual';
}

export const NewAddedLeadsPanel: React.FC<NewAddedLeadsPanelProps> = ({
  leads,
  calledLeadIds,
  isManager,
  onDialNewLeads,
  onOpenLeadInCallMode,
  onOpenDossier,
  onViewAllInPipeline,
}) => {
  // Strictly use shared matchesNewLeadsWindow for identical Dashboard <-> Call Mode counts
  const matchesWindow = (lead: Lead, windowId: NewLeadsTimeWindow, nowMs: number, startOfTodayMs: number) =>
    matchesNewLeadsWindow(lead, toUrlWindow(windowId), nowMs, startOfTodayMs);

  // Active (non-Lost, non-Converted) leads sorted newest first
  const activeNewestFirst = useMemo(
    () =>
      leads
        .filter((l) => l.stage !== 'Lost' && l.stage !== 'Converted')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [leads],
  );

  // Smart initial window: wait until leads load, then default once to Today -> 7d -> All Uncalled
  const hasAutoPickedWindowRef = useRef(false);
  const [timeWindow, setTimeWindow] = useState<NewLeadsTimeWindow>('all_uncalled');
  const [uncalledOnly, setUncalledOnly] = useState(true);
  const [unassignedOnly, setUnassignedOnly] = useState(false);

  useEffect(() => {
    if (hasAutoPickedWindowRef.current) return;
    if (activeNewestFirst.length === 0) return;
    hasAutoPickedWindowRef.current = true;
    const now = new Date();
    const nowMs = now.getTime();
    const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const strictUntouched = activeNewestFirst.filter((l) => isStrictNewUncalledLead(l, calledLeadIds));
    if (strictUntouched.some((l) => matchesWindow(l, 'today', nowMs, startOfTodayMs))) {
      setTimeWindow('today');
    } else if (strictUntouched.some((l) => matchesWindow(l, '7d', nowMs, startOfTodayMs))) {
      setTimeWindow('7d');
    } else {
      setTimeWindow('all_uncalled');
    }
  }, [activeNewestFirst, calledLeadIds]);

  const { filteredLeads, windowCounts, unassignedInWindow, uncalledTotalCount } = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const strictUntouchedAll = activeNewestFirst.filter((l) =>
      isStrictNewUncalledLead(l, calledLeadIds),
    );
    const basePool = uncalledOnly ? strictUntouchedAll : activeNewestFirst;

    const counts: Record<NewLeadsTimeWindow, number> = {
      today: 0,
      '48h': 0,
      '7d': 0,
      all_uncalled: strictUntouchedAll.length,
    };

    for (const l of basePool) {
      if (matchesWindow(l, 'today', nowMs, startOfTodayMs)) counts.today += 1;
      if (matchesWindow(l, '48h', nowMs, startOfTodayMs)) counts['48h'] += 1;
      if (matchesWindow(l, '7d', nowMs, startOfTodayMs)) counts['7d'] += 1;
    }

    const inWindow =
      timeWindow === 'all_uncalled'
        ? strictUntouchedAll
        : basePool.filter((l) => matchesWindow(l, timeWindow, nowMs, startOfTodayMs));

    const unassigned = inWindow.filter(isLeadUnassigned).length;
    const finalList = unassignedOnly ? inWindow.filter(isLeadUnassigned) : inWindow;

    return {
      filteredLeads: finalList,
      windowCounts: counts,
      unassignedInWindow: unassigned,
      uncalledTotalCount: counts.all_uncalled,
    };
  }, [activeNewestFirst, calledLeadIds, timeWindow, uncalledOnly, unassignedOnly]);

  const displayedLeads = useMemo(
    () => filteredLeads.slice(0, MAX_DISPLAYED_ROWS),
    [filteredLeads],
  );

  return (
    <section
      aria-label="New Added Leads"
      className="relative h-[440px] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm"
    >
      {/* Subtle Emerald/Teal Top Accent */}
      <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 z-10" />

      {/* Fixed Header */}
      <div className="shrink-0 border-b border-slate-200/80 dark:border-border px-4 pt-3.5 pb-2.5 space-y-2 bg-white dark:bg-card">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex size-6 items-center justify-center rounded-md bg-emerald-50 dark:bg-emerald-950/45 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Sparkles className="size-3.5" />
            </span>
            <h2 className="text-sm font-bold text-slate-900 dark:text-foreground truncate">
              New Added Leads
            </h2>
            <span className="inline-flex items-center rounded-full border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
              {filteredLeads.length}
            </span>
          </div>

          <button
            type="button"
            disabled={windowCounts[timeWindow] === 0 && uncalledTotalCount === 0}
            onClick={() => onDialNewLeads(toUrlWindow(timeWindow))}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Dial New</span>
            <ArrowRight className="size-3" />
          </button>
        </div>

        {/* Time-Window Filter Pills */}
        <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
          {WINDOW_OPTIONS.map((opt) => {
            const active = timeWindow === opt.id;
            const count = windowCounts[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  hasAutoPickedWindowRef.current = true;
                  setTimeWindow(opt.id);
                  if (opt.id === 'all_uncalled') setUncalledOnly(true);
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/50 text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`tabular-nums ${
                    active ? 'text-emerald-100' : 'text-slate-400 dark:text-muted-foreground'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Uncalled Only + Super Admin Unassigned Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <label className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={timeWindow === 'all_uncalled' ? true : uncalledOnly}
              disabled={timeWindow === 'all_uncalled'}
              onChange={(e) => setUncalledOnly(e.target.checked)}
              className="size-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-60"
            />
            <span>Zero-Action Only</span>
          </label>

          {isManager && unassignedInWindow > 0 && (
            <button
              type="button"
              onClick={() => setUnassignedOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                unassignedOnly
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/55'
              }`}
            >
              <UserX className="size-3" />
              <span>Unassigned: {unassignedInWindow}</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-border custom-scrollbar">
        {displayedLeads.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center space-y-2">
            <Sparkles className="size-7 text-emerald-500/70" />
            <p className="text-xs font-semibold text-slate-700 dark:text-foreground">
              No fresh leads in this filter
            </p>
            <p className="text-[11px] text-slate-500 dark:text-muted-foreground max-w-[230px]">
              {uncalledOnly
                ? 'All leads in this window have been dialed or try switching to "All Uncalled".'
                : 'No leads were added during this window.'}
            </p>
            {(timeWindow !== 'all_uncalled' || uncalledOnly || unassignedOnly) && (
              <button
                type="button"
                onClick={() => {
                  setTimeWindow('all_uncalled');
                  setUncalledOnly(true);
                  setUnassignedOnly(false);
                }}
                className="mt-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
              >
                Show All Uncalled ({uncalledTotalCount})
              </button>
            )}
          </div>
        ) : (
          displayedLeads.map((lead) => {
            const isUnassigned = isLeadUnassigned(lead);
            const hasLocation = Boolean(lead.district && lead.state);
            const isCalled = calledLeadIds.has(lead.id);
            const sourceLabel = formatSourceBadge(lead);
            const waUrl = lead.phoneNormalized ? buildWhatsAppUrl(lead.phoneNormalized) : null;

            return (
              <div
                key={lead.id}
                className="px-4 py-2.5 hover:bg-emerald-50/40 dark:hover:bg-muted/30 transition-colors space-y-1"
              >
                {/* Line 1: Bold Firm/Lead Name + Freshness Age */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDossier(lead.id)}
                      className="text-[13px] font-bold text-slate-900 dark:text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 truncate max-w-[190px] text-left cursor-pointer"
                      title={lead.firmName}
                    >
                      {lead.firmName || lead.contactPerson || 'Unnamed Lead'}
                    </button>
                    {lead.firmNameConfirmed === false && (
                      <span className="inline-flex items-center rounded border border-amber-300/80 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                        Firm Pending
                      </span>
                    )}
                    {!uncalledOnly && isCalled && (
                      <span className="inline-flex items-center rounded border border-slate-200 dark:border-border bg-slate-100 dark:bg-muted px-1.5 py-0 text-[9.5px] font-semibold text-slate-600 dark:text-muted-foreground whitespace-nowrap">
                        Called
                      </span>
                    )}
                  </div>

                  <span
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500 dark:text-muted-foreground whitespace-nowrap shrink-0 tabular-nums"
                    title={lead.createdAt ? new Date(lead.createdAt).toLocaleString('en-IN') : ''}
                  >
                    <Clock className="size-2.5 text-emerald-600/80 dark:text-emerald-400/80" />
                    {formatFreshnessAge(lead.createdAt)}
                  </span>
                </div>

                {/* Line 2: Clean 10-Digit Phone + Location / Location Pending */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-muted-foreground">
                  <span className="font-mono font-semibold text-slate-800 dark:text-foreground tabular-nums">
                    {lead.phoneNormalized || '—'}
                  </span>
                  <span className="text-slate-300 dark:text-border">·</span>
                  {hasLocation ? (
                    <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                      <MapPin className="size-3 text-slate-400 shrink-0" />
                      <span className="truncate">
                        {lead.district}, {lead.state}
                      </span>
                    </span>
                  ) : (
                    <span
                      title={
                        lead.rawLocationHint
                          ? `Location hint: ${lead.rawLocationHint}`
                          : 'Location not confirmed yet'
                      }
                      className="inline-flex items-center gap-1 rounded border border-amber-300/80 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                    >
                      <MapPin className="size-2.5 shrink-0" />
                      Location Pending
                    </span>
                  )}
                </div>

                {/* Line 3: Source/Campaign, Assignee + Quick Actions */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <span
                      title={lead.campaignName ? `Campaign: ${lead.campaignName}` : sourceLabel}
                      className="inline-flex items-center rounded-md border border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[130px]"
                    >
                      {sourceLabel}
                    </span>

                    {isManager && (
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold truncate max-w-[110px] ${
                          isUnassigned
                            ? 'border-amber-300/80 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-border bg-white dark:bg-background text-slate-600 dark:text-muted-foreground'
                        }`}
                      >
                        {isUnassigned ? 'Unassigned' : lead.assignedTo}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={`WhatsApp ${lead.phoneNormalized}`}
                        className="inline-flex size-6 items-center justify-center rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                      >
                        <MessageCircle className="size-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenLeadInCallMode(lead.id);
                      }}
                      title="Open in Acquisition Call Mode"
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[10.5px] font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <PhoneCall className="size-3" />
                      Call
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Compact Footer */}
      <div className="shrink-0 border-t border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-muted/30 px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-500 dark:text-muted-foreground tabular-nums truncate">
          Showing {displayedLeads.length} of {filteredLeads.length} leads
        </span>
        <button
          type="button"
          onClick={onViewAllInPipeline}
          className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
        >
          {filteredLeads.length > MAX_DISPLAYED_ROWS
            ? `View all ${filteredLeads.length} new leads in Pipeline →`
            : 'Open Pipeline →'}
        </button>
      </div>
    </section>
  );
};
