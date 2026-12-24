import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import type { Manufacturer } from '../../types/purchase';
import {
  daysUntilExpiry,
  formatTelUrl,
  formatWhatsAppUrl,
  getExpiryStatus,
  MANUFACTURING_SEGMENTS,
} from '../../utils/purchaseNormalization';
import { downloadApprovalTemplateXlsx } from '../../utils/purchaseExcelTemplate';

export type DirectoryComplianceFilter = 'all' | 'expired' | 'expiring' | 'schedule_m_pending';

interface ManufacturersDirectoryTabProps {
  manufacturers: Manufacturer[];
  approvalCounts: Map<string, number>;
  initialComplianceFilter?: DirectoryComplianceFilter;
  onAddManufacturer: () => void;
  onEditManufacturer: (m: Manufacturer) => void;
  onUploadForManufacturer: (manufacturerId: string) => void;
  onViewApprovals: (manufacturerId: string) => void;
  onOpenDeptContacts: (manufacturer: Manufacturer) => void;
  onCreatePoForManufacturer?: (manufacturerId: string) => void;
  loading: boolean;
}

export const ManufacturersDirectoryTab: React.FC<ManufacturersDirectoryTabProps> = ({
  manufacturers,
  approvalCounts,
  initialComplianceFilter = 'all',
  onAddManufacturer,
  onEditManufacturer,
  onUploadForManufacturer,
  onViewApprovals,
  onOpenDeptContacts,
  onCreatePoForManufacturer,
  loading,
}) => {
  const [search, setSearch] = useState('');
  const [selectedSegments, setSelectedSegments] = useState<string[]>([]);
  const [complianceFilter, setComplianceFilter] =
    useState<DirectoryComplianceFilter>(initialComplianceFilter);
  const [showInactive, setShowInactive] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

  React.useEffect(() => {
    setComplianceFilter(initialComplianceFilter);
  }, [initialComplianceFilter]);

  const toggleSegment = (seg: string) => {
    setSelectedSegments((prev) =>
      prev.includes(seg) ? prev.filter((s) => s !== seg) : [...prev, seg],
    );
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return manufacturers.filter((m) => {
      if (!showInactive && !m.is_active) return false;
      if (q) {
        const hay = `${m.manufacturer_name} ${m.city || ''} ${m.state || ''} ${m.gstin || ''} ${m.mfg_license_no || ''} ${m.contact_person || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedSegments.length > 0) {
        const segs = m.segments || [];
        if (!selectedSegments.some((s) => segs.includes(s))) return false;
      }
      if (complianceFilter === 'expired') {
        const licStatus = getExpiryStatus(m.mfg_license_expiry, 60);
        const certStatus = getExpiryStatus(m.certification_expiry, 60);
        if (licStatus !== 'expired' && certStatus !== 'expired') return false;
      } else if (complianceFilter === 'expiring') {
        const licStatus = getExpiryStatus(m.mfg_license_expiry, 60);
        const certStatus = getExpiryStatus(m.certification_expiry, 60);
        if (
          licStatus !== 'expired' &&
          licStatus !== 'expiring_soon' &&
          certStatus !== 'expired' &&
          certStatus !== 'expiring_soon'
        ) {
          return false;
        }
      } else if (complianceFilter === 'schedule_m_pending') {
        if (m.schedule_m_status === 'Verified Compliant') return false;
      }
      return true;
    });
  }, [manufacturers, showInactive, search, selectedSegments, complianceFilter]);

  const renderExpiryBadge = (label: string, isoDate: string | null) => {
    const status = getExpiryStatus(isoDate, 60);
    if (status === 'missing') return null;
    const days = daysUntilExpiry(isoDate);
    if (status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
          <AlertTriangle className="size-2.5" /> {label}: Expired ({isoDate})
        </span>
      );
    }
    if (status === 'expiring_soon') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
          <AlertTriangle className="size-2.5" /> {label}: {days}d left
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
        <CheckCircle2 className="size-2.5" /> {label}: Valid ({isoDate})
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search manufacturer name, city, GSTIN, or license no..."
              className="w-full rounded-xl border border-input bg-background pl-9 pr-3 py-2 text-xs text-foreground"
            />
          </div>

          <select
            value={complianceFilter}
            onChange={(e) => setComplianceFilter(e.target.value as DirectoryComplianceFilter)}
            className="rounded-lg border border-slate-300 dark:border-input bg-white dark:bg-background px-3 py-2 text-xs font-semibold text-foreground"
          >
            <option value="all">All Compliance Status</option>
            <option value="expired">Expired Licenses</option>
            <option value="expiring">Expiring &lt;60 Days / Expired</option>
            <option value="schedule_m_pending">Schedule M Pending</option>
          </select>

          <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-input text-primary"
            />
            Show Inactive
          </label>

          <div
            className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label="Directory view"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="size-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="size-3.5" /> Cards
            </button>
          </div>

          <button
            type="button"
            onClick={onAddManufacturer}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="size-4" />
            Add Manufacturer
          </button>
        </div>

        {/* Multi-select segment pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {MANUFACTURING_SEGMENTS.map((seg) => {
            const active = selectedSegments.includes(seg);
            return (
              <button
                key={seg}
                type="button"
                onClick={() => toggleSegment(seg)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                {seg}
              </button>
            );
          })}
          {selectedSegments.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedSegments([])}
              className="text-[11px] font-semibold text-primary hover:underline ml-1 cursor-pointer"
            >
              Clear ({selectedSegments.length})
            </button>
          )}
        </div>
      </div>

      {/* Table View (Default — Boxed Scrollable With Soft Sticky Header) or Cards View */}
      {loading ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center text-xs text-muted-foreground">
          Loading manufacturers directory...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <p className="text-sm font-semibold text-foreground">No manufacturers match your filters</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Click &ldquo;Add Manufacturer&rdquo; to register your first third-party manufacturing plant.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden">
          <div className="po-sheet-scrollbar max-h-[60vh] min-h-[380px] overflow-auto">
            <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-left text-xs">
              <thead className="sticky top-0 z-20 bg-[#EBF2FC] text-[#1E3A5F] text-[11px] font-semibold uppercase tracking-wider dark:bg-slate-800/95 dark:text-slate-200">
                <tr>
                  <th className="border-b border-[#C7D9F2] px-3.5 py-2.5 dark:border-slate-700">Manufacturer &amp; Location</th>
                  <th className="border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">Compliance / OTIF</th>
                  <th className="border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">Segments</th>
                  <th className="border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">Lead Time / GSTIN</th>
                  <th className="border-b border-[#C7D9F2] px-3 py-2.5 dark:border-slate-700">Contacts</th>
                  <th className="border-b border-[#C7D9F2] px-3 py-2.5 text-center dark:border-slate-700">Approvals</th>
                  <th className="border-b border-[#C7D9F2] px-3.5 py-2.5 text-right dark:border-slate-700">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => {
                  const count = approvalCounts.get(m.id) || 0;
                  const deptCount = Array.isArray(m.department_contacts)
                    ? m.department_contacts.length
                    : 0;
                  const telUrl = formatTelUrl(m.phone);
                  const waUrl = formatWhatsAppUrl(
                    m.whatsapp || m.phone,
                    `Hi ${m.contact_person || 'Team'}, reaching out from Madrosc Pharma procurement.`,
                  );

                  return (
                    <tr
                      key={m.id}
                      className={`even:bg-slate-50/50 hover:bg-blue-50/35 dark:even:bg-slate-900/30 dark:hover:bg-muted/25 transition-colors ${
                        !m.is_active ? 'opacity-70' : ''
                      }`}
                    >
                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top dark:border-border">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-foreground">
                          <span>{m.manufacturer_name}</span>
                          {!m.is_active && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">
                              Inactive
                            </span>
                          )}
                        </div>
                        {(m.city || m.state) ? (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 dark:text-muted-foreground">
                            <MapPin className="size-3 shrink-0" />
                            <span>
                              {[m.city, m.state].filter(Boolean).join(', ')}
                              {m.state_code ? ` (${m.state_code})` : ''}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[11px] text-slate-400">—</div>
                        )}
                      </td>

                      <td className="border-b border-slate-100 px-3 py-3 align-top dark:border-border">
                        <div className="flex flex-wrap gap-1">
                          {m.schedule_m_status && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                m.schedule_m_status === 'Verified Compliant'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                  : m.schedule_m_status === 'High Risk - PO Blocked'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                    : m.schedule_m_status === 'Upgrade In Progress'
                                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              }`}
                            >
                              {m.schedule_m_status}
                            </span>
                          )}
                          {m.otif_score !== null && m.otif_score !== undefined && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                              OTIF {Number(m.otif_score).toFixed(1)}%
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {renderExpiryBadge('Lic', m.mfg_license_expiry)}
                          {renderExpiryBadge('Cert', m.certification_expiry)}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-3 py-3 align-top max-w-[180px] dark:border-border">
                        <div className="flex flex-wrap gap-1">
                          {(m.segments || []).slice(0, 3).map((s) => (
                            <span
                              key={s}
                              className="rounded-full bg-primary/10 px-2 py-0.5 text-[9.5px] font-semibold text-primary"
                            >
                              {s}
                            </span>
                          ))}
                          {(m.segments || []).length > 3 && (
                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[9.5px] font-semibold text-muted-foreground">
                              +{(m.segments || []).length - 3}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-3 py-3 align-top whitespace-nowrap dark:border-border">
                        <div className="font-semibold text-foreground tabular-nums">
                          New {m.lead_time_new_days ?? 45}d · Rep {m.lead_time_repeat_days ?? 25}d
                        </div>
                        <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                          {m.gstin || '—'}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-3 py-3 align-top dark:border-border">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDeptContacts(m)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-bold transition-colors cursor-pointer ${
                              deptCount > 0
                                ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            <Users className="size-3" />
                            {deptCount > 0 ? `Dept Contacts (${deptCount})` : 'Dept Contacts'}
                          </button>
                          {telUrl && (
                            <a
                              href={telUrl}
                              title={`Call ${m.phone}`}
                              className="inline-flex size-6 items-center justify-center rounded border border-border bg-background text-foreground hover:bg-muted"
                            >
                              <Phone className="size-3" />
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`WhatsApp ${m.manufacturer_name}`}
                              className="inline-flex size-6 items-center justify-center rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                            >
                              <MessageCircle className="size-3" />
                            </a>
                          )}
                        </div>
                        {m.contact_person && (
                          <div className="mt-1 text-[10px] text-muted-foreground truncate max-w-[160px]">
                            {m.contact_person}
                          </div>
                        )}
                      </td>

                      <td className="border-b border-slate-100 px-3 py-3 align-top text-center dark:border-border">
                        <button
                          type="button"
                          onClick={() => onViewApprovals(m.id)}
                          className="text-xs font-bold text-primary hover:underline tabular-nums cursor-pointer"
                        >
                          {count.toLocaleString('en-IN')} →
                        </button>
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top text-right whitespace-nowrap dark:border-border">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onEditManufacturer(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10.5px] font-semibold hover:bg-muted cursor-pointer"
                          >
                            <Pencil className="size-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onUploadForManufacturer(m.id)}
                            title="Upload Approval List"
                            className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-[10.5px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                          >
                            <FileSpreadsheet className="size-3" />
                          </button>
                          {onCreatePoForManufacturer && (
                            <button
                              type="button"
                              onClick={() => onCreatePoForManufacturer(m.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-slate-800 dark:bg-primary cursor-pointer"
                            >
                              <ClipboardList className="size-3" /> Create PO
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((m) => {
            const count = approvalCounts.get(m.id) || 0;
            const deptCount = Array.isArray(m.department_contacts)
              ? m.department_contacts.length
              : 0;
            const telUrl = formatTelUrl(m.phone);
            const waUrl = formatWhatsAppUrl(
              m.whatsapp || m.phone,
              `Hi ${m.contact_person || 'Team'}, reaching out from Madrosc Pharma procurement.`,
            );

            return (
              <div
                key={m.id}
                className={`flex flex-col rounded-xl border bg-card p-4 shadow-sm space-y-3 ${
                  m.is_active ? 'border-border' : 'border-dashed border-muted-foreground/40 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground truncate">
                      {m.manufacturer_name}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <MapPin className="size-3 shrink-0" />
                      <span className="truncate">
                        {[m.city, m.state].filter(Boolean).join(', ') || '—'}
                        {m.state_code ? ` (${m.state_code})` : ''}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      m.is_active
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {m.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                {/* Compliance Badges */}
                <div className="flex flex-wrap gap-1.5">
                  {m.schedule_m_status && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        m.schedule_m_status === 'Verified Compliant'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : m.schedule_m_status === 'High Risk - PO Blocked'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                          : m.schedule_m_status === 'Upgrade In Progress'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}
                    >
                      Sched M: {m.schedule_m_status}
                    </span>
                  )}
                  {m.otif_score !== null && m.otif_score !== undefined && (
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                      OTIF: {Number(m.otif_score).toFixed(1)}%
                    </span>
                  )}
                  {renderExpiryBadge('Lic', m.mfg_license_expiry)}
                  {renderExpiryBadge('Cert', m.certification_expiry)}
                  {m.certifications?.map((c) => (
                    <span
                      key={c}
                      className="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-semibold text-foreground"
                    >
                      {c}
                    </span>
                  ))}
                </div>

                {/* Segments */}
                {m.segments && m.segments.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {m.segments.slice(0, 5).map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
                      >
                        {s}
                      </span>
                    ))}
                    {m.segments.length > 5 && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        +{m.segments.length - 5}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-[11px]">
                  <div>
                    <span className="block text-muted-foreground">Lead Time</span>
                    <span className="font-bold text-foreground">
                      New: {m.lead_time_new_days ?? 45}d / Rep: {m.lead_time_repeat_days ?? 25}d
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-muted-foreground">GSTIN</span>
                    <span className="font-mono font-semibold text-foreground">
                      {m.gstin || '—'}
                    </span>
                  </div>
                </div>

                {/* Contact & Quick Actions */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="truncate text-muted-foreground">
                    {m.contact_person || 'No primary contact'}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {telUrl && (
                      <a
                        href={telUrl}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-semibold text-foreground hover:bg-muted"
                      >
                        <Phone className="size-2.5" /> Call
                      </a>
                    )}
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        <MessageCircle className="size-2.5" /> WA
                      </a>
                    )}
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => onViewApprovals(m.id)}
                    className="text-xs font-bold text-primary hover:underline cursor-pointer"
                  >
                    {count.toLocaleString('en-IN')} Approval{count === 1 ? '' : 's'} →
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenDeptContacts(m)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold cursor-pointer ${
                        deptCount > 0
                          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
                          : 'border-slate-300 bg-background text-slate-700 hover:bg-muted dark:border-slate-700'
                      }`}
                    >
                      <Users className="size-3" /> {deptCount > 0 ? `Contacts (${deptCount})` : 'Dept Contacts'}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadApprovalTemplateXlsx(m)}
                      title={`Download pre-filled Excel template for ${m.manufacturer_name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
                    >
                      <Download className="size-3" /> Template
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditManufacturer(m)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                    >
                      <Pencil className="size-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onUploadForManufacturer(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1.5 text-[11px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                    >
                      <FileSpreadsheet className="size-3" /> Upload
                    </button>
                    {onCreatePoForManufacturer && (
                      <button
                        type="button"
                        onClick={() => onCreatePoForManufacturer(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 dark:bg-primary cursor-pointer"
                        title={`Generate PO for ${m.manufacturer_name}`}
                      >
                        <ClipboardList className="size-3" /> Create PO
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
