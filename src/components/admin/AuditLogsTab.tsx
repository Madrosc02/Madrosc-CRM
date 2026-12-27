import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileCheck2,
  FileDown,
  History,
  Lock,
  Search,
  Users,
} from 'lucide-react';
import type { AuditCategory, AuditLogEntry } from '../../lib/adminGovernance';

interface AuditLogsTabProps {
  logs: AuditLogEntry[];
  categoryFilter: 'All' | AuditCategory;
  setCategoryFilter: (cat: 'All' | AuditCategory) => void;
  onExportAuditCsv: (filteredLogs: AuditLogEntry[]) => Promise<void>;
}

const CATEGORIES: ('All' | AuditCategory)[] = [
  'All',
  'CSV Exports',
  'Invoices',
  'Credit Limits',
  'Monopoly Territory',
  'User & RBAC',
  'Approvals',
  'Security',
];

const SEVERITY_BADGE: Record<AuditLogEntry['severity'], string> = {
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  critical: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
};

const SEVERITY_DOT: Record<AuditLogEntry['severity'], string> = {
  info: 'bg-sky-500',
  warning: 'bg-amber-500',
  critical: 'bg-rose-500',
};

export const AuditLogsTab: React.FC<AuditLogsTabProps> = ({
  logs,
  categoryFilter,
  setCategoryFilter,
  onExportAuditCsv,
}) => {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');

  const summary = useMemo(() => {
    const elevated = logs.filter((l) => l.severity === 'warning' || l.severity === 'critical').length;
    const csvPulls = logs.filter((l) => l.category === 'CSV Exports').length;
    const actors = new Set(logs.map((l) => (l.actorEmail || l.actorName || '').toLowerCase()).filter(Boolean)).size;
    return { total: logs.length, elevated, csvPulls, actors };
  }, [logs]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { All: logs.length };
    for (const entry of logs) {
      map[entry.category] = (map[entry.category] || 0) + 1;
    }
    return map;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (categoryFilter !== 'All' && entry.category !== categoryFilter) return false;
      if (severityFilter !== 'all' && entry.severity !== severityFilter) return false;
      if (!q) return true;
      const haystack = [
        entry.actorEmail,
        entry.actorName,
        entry.category,
        entry.actionTitle,
        entry.targetRecord,
        entry.details,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [logs, categoryFilter, severityFilter, search]);

  return (
    <div className="space-y-4">
      {/* Mini Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-xs">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Unique Events</span>
            <History className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 text-xl font-bold text-foreground tabular-nums">{summary.total}</p>
        </div>
        <button
          type="button"
          onClick={() => setSeverityFilter((prev) => (prev === 'warning' ? 'all' : 'warning'))}
          className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-left shadow-xs hover:bg-muted/30 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Warnings / Critical</span>
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <p className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {summary.elevated}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setCategoryFilter((prev) => (prev === 'CSV Exports' ? 'All' : 'CSV Exports'))}
          className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-left shadow-xs hover:bg-muted/30 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>CSV Export Pulls</span>
            <FileDown className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <p className="mt-1 text-xl font-bold text-foreground tabular-nums">{summary.csvPulls}</p>
        </button>
        <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-xs">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Distinct Actors</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 text-xl font-bold text-foreground tabular-nums">{summary.actors}</p>
        </div>
      </div>

      {/* Filter & Export Header */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, target record, details..."
                className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <select
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as 'all' | 'info' | 'warning' | 'critical')
              }
              className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Severities</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Lock className="h-3 w-3" />
              Deduplicated · Append-Only
            </span>
            <button
              type="button"
              onClick={() => void onExportAuditCsv(filteredLogs)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Category Filter Pills with Live Counts */}
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = categoryFilter === cat;
            const count = categoryCounts[cat] || 0;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-indigo-600 dark:bg-indigo-600'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span>{cat}</span>
                <span className={`tabular-nums text-[10px] ${active ? 'opacity-80' : 'opacity-60'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Audit Timeline Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="w-[140px] px-4 py-2.5">Timestamp</th>
                <th className="w-[190px] px-3 py-2.5">Actor</th>
                <th className="w-[155px] px-3 py-2.5">Category</th>
                <th className="w-[215px] px-3 py-2.5">Target &amp; Action</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-muted-foreground">
                    <History className="mx-auto mb-2 h-7 w-7 opacity-60" />
                    No audit records match the active filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((entry) => {
                  const dt = new Date(entry.timestamp);
                  return (
                    <tr key={entry.id} className="transition-colors hover:bg-muted/30">
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                        <div className="font-semibold text-foreground">
                          {!Number.isNaN(dt.getTime())
                            ? dt.toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : entry.timestamp}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {!Number.isNaN(dt.getTime())
                            ? dt.toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })
                            : ''}
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="truncate font-semibold text-foreground">
                          {entry.actorName || entry.actorEmail}
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-muted-foreground">
                          {entry.actorEmail}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${SEVERITY_BADGE[entry.severity]}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_DOT[entry.severity]}`} />
                          {entry.category}
                        </span>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1 font-semibold text-foreground">
                          <FileCheck2 className="h-3 w-3 shrink-0 text-muted-foreground" />
                          <span className="truncate" title={entry.targetRecord}>
                            {entry.targetRecord}
                          </span>
                        </div>
                        <div className="truncate text-[10.5px] text-muted-foreground">
                          {entry.actionTitle}
                        </div>
                      </td>

                      <td className="px-4 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                        {entry.details}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
