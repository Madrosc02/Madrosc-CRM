import React, { useMemo, useState } from 'react';
import { Download, FileCheck2, History, Lock, Search } from 'lucide-react';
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
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  critical: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
};

export const AuditLogsTab: React.FC<AuditLogsTabProps> = ({
  logs,
  categoryFilter,
  setCategoryFilter,
  onExportAuditCsv,
}) => {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');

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
      {/* Filter & Export Header */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[240px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, target record, details..."
                className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <select
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as 'all' | 'info' | 'warning' | 'critical')
              }
              className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Severities</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Lock className="h-3 w-3" />
              Append-Only Trail
            </span>
            <button
              type="button"
              onClick={() => void onExportAuditCsv(filteredLogs)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export Audit CSV
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-indigo-500/40 bg-indigo-600 text-white'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Audit Timeline Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Timestamp</th>
                <th className="px-4 py-3.5 font-semibold">User</th>
                <th className="px-4 py-3.5 font-semibold">Action Category</th>
                <th className="px-4 py-3.5 font-semibold">Target Record</th>
                <th className="px-5 py-3.5 font-semibold">Details</th>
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
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs tabular-nums">
                        <div className="font-semibold text-foreground">
                          {!Number.isNaN(dt.getTime())
                            ? dt.toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : entry.timestamp}
                        </div>
                        <div className="text-muted-foreground">
                          {!Number.isNaN(dt.getTime())
                            ? dt.toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })
                            : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="text-xs font-semibold text-foreground">
                          {entry.actorName || entry.actorEmail}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{entry.actorEmail}</div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[entry.severity]}`}
                        >
                          <FileCheck2 className="h-3 w-3" />
                          {entry.category}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="text-xs font-semibold text-foreground">
                          {entry.targetRecord}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{entry.actionTitle}</div>
                      </td>

                      <td className="max-w-md px-5 py-3.5 text-xs leading-relaxed text-muted-foreground">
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
