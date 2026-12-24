import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Scale,
  Users,
  X,
} from 'lucide-react';
import { PharmaSearchCombobox, type PharmaSearchOption } from '../common/PharmaSearchCombobox';
import type { Manufacturer, ManufacturerApprovalWithVendor } from '../../types/purchase';
import {
  APPROVAL_TYPES,
  CERTIFICATIONS_LIST,
  formatTelUrl,
  formatWhatsAppUrl,
  getPreferredVendorPhone,
  isQuoteStale,
  MANUFACTURING_SEGMENTS,
  matchesInitialsQuery,
} from '../../utils/purchaseNormalization';

interface ApprovalFinderTabProps {
  approvals: ManufacturerApprovalWithVendor[];
  manufacturers: Manufacturer[];
  vendorCountByNormComp: Map<string, number>;
  initialManufacturerFilter?: string;
  onClearManufacturerFilter: () => void;
  stagedIds: Set<string>;
  onStage: (item: ManufacturerApprovalWithVendor) => void;
  onCompare: (normalizedComposition: string) => void;
  onAddSingle: () => void;
  onEditSingle: (item: ManufacturerApprovalWithVendor) => void;
  onOpenDeptContacts: (manufacturerId: string) => void;
  loading: boolean;
}

export const ApprovalFinderTab: React.FC<ApprovalFinderTabProps> = ({
  approvals,
  manufacturers,
  vendorCountByNormComp,
  initialManufacturerFilter,
  onClearManufacturerFilter,
  stagedIds,
  onStage,
  onCompare,
  onAddSingle,
  onEditSingle,
  onOpenDeptContacts,
  loading,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedSegment, setSelectedSegment] = useState<string>('All');
  const [selectedApprovalType, setSelectedApprovalType] = useState<string>('All');
  const [selectedCert, setSelectedCert] = useState<string>('All');
  const [onlyQuoted, setOnlyQuoted] = useState(false);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(rawQuery), 150);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const activeMfgFilterName = useMemo(() => {
    if (!initialManufacturerFilter) return null;
    return manufacturers.find((m) => m.id === initialManufacturerFilter)?.manufacturer_name || 'Selected Manufacturer';
  }, [initialManufacturerFilter, manufacturers]);

  const availableSegments = useMemo(() => {
    const set = new Set<string>();
    for (const a of approvals) {
      if (a.segment) set.add(a.segment);
    }
    const ordered = MANUFACTURING_SEGMENTS.filter((s) => set.has(s));
    return ordered.length > 0 ? ordered : MANUFACTURING_SEGMENTS.slice(0, 7);
  }, [approvals]);

  const searchOptions = useMemo<PharmaSearchOption[]>(() => {
    const saltMap = new Map<string, { raw: string; vendors: Set<string> }>();
    for (const a of approvals) {
      const key = a.normalized_composition;
      if (!key) continue;
      if (!saltMap.has(key)) {
        saltMap.set(key, { raw: a.raw_composition, vendors: new Set() });
      }
      saltMap.get(key)!.vendors.add(a.manufacturer_id);
    }

    const opts: PharmaSearchOption[] = [];
    saltMap.forEach((info, norm) => {
      const count = info.vendors.size;
      opts.push({
        id: `salt-${norm}`,
        group: 'Matching Salts / Compositions',
        label: info.raw,
        sublabel: norm !== info.raw.toLowerCase() ? norm : undefined,
        badge: `${count} Plant${count === 1 ? '' : 's'}`,
        badgeTone: 'emerald',
        searchText: `${info.raw} ${norm}`,
        value: info.raw,
      });
    });

    for (const m of manufacturers) {
      opts.push({
        id: `mfg-${m.id}`,
        group: 'Matching Manufacturers',
        label: m.manufacturer_name,
        sublabel: [m.city, m.state].filter(Boolean).join(', ') || undefined,
        badge: m.schedule_m_status || undefined,
        badgeTone: m.schedule_m_status === 'Verified Compliant' ? 'blue' : 'slate',
        searchText: `${m.manufacturer_name} ${m.city || ''} ${m.state || ''}`,
        value: m.manufacturer_name,
      });
    }
    return opts;
  }, [approvals, manufacturers]);

  const filtered = useMemo(() => {
    const qLower = debouncedQuery.trim().toLowerCase();
    return approvals.filter((a) => {
      if (initialManufacturerFilter && a.manufacturer_id !== initialManufacturerFilter) return false;
      if (selectedSegment !== 'All' && a.segment !== selectedSegment) return false;
      if (selectedApprovalType !== 'All' && a.approval_type !== selectedApprovalType) return false;
      if (selectedCert !== 'All') {
        const certs = a.manufacturer?.certifications || [];
        if (!certs.includes(selectedCert)) return false;
      }
      if (onlyQuoted && (a.quoted_rate === null || a.quoted_rate === undefined || Number(a.quoted_rate) <= 0)) {
        return false;
      }
      if (qLower) {
        const mfgMatch = (a.manufacturer?.manufacturer_name || '').toLowerCase().includes(qLower);
        if (!mfgMatch && !matchesInitialsQuery(debouncedQuery, a.normalized_composition, a.raw_composition)) {
          return false;
        }
      }
      return true;
    });
  }, [
    approvals,
    initialManufacturerFilter,
    selectedSegment,
    selectedApprovalType,
    selectedCert,
    onlyQuoted,
    debouncedQuery,
  ]);

  return (
    <div className="space-y-4">
      {/* Prominent Global Initials Search Bar */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[260px]">
            <PharmaSearchCombobox
              inputRef={searchInputRef}
              value={rawQuery}
              onChange={setRawQuery}
              onSelect={(opt) => {
                setRawQuery(opt.value);
                setDebouncedQuery(opt.value);
              }}
              options={searchOptions}
              placeholder="Type salt initials or manufacturer (e.g. acec, cef, rab dom, amox clav)..."
            />
          </div>
          <button
            type="button"
            onClick={onAddSingle}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer shrink-0"
          >
            <Plus className="size-4" />
            Add Single Approval
          </button>
        </div>

        {/* Segment Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedSegment('All')}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              selectedSegment === 'All'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted'
            }`}
          >
            All Segments
          </button>
          {availableSegments.map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSelectedSegment(selectedSegment === seg ? 'All' : seg)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                selectedSegment === seg
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
              }`}
            >
              {seg}
            </button>
          ))}
        </div>

        {/* Secondary Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground font-semibold">Approval:</span>
            <select
              value={selectedApprovalType}
              onChange={(e) => setSelectedApprovalType(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground"
            >
              <option value="All">All Types</option>
              {APPROVAL_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground font-semibold">Certification:</span>
            <select
              value={selectedCert}
              onChange={(e) => setSelectedCert(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground"
            >
              <option value="All">All Certs</option>
              {CERTIFICATIONS_LIST.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={onlyQuoted}
              onChange={(e) => setOnlyQuoted(e.target.checked)}
              className="rounded border-input text-primary"
            />
            Only show items with Quoted Rates
          </label>

          {activeMfgFilterName && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">
              Plant: {activeMfgFilterName}
              <button
                type="button"
                onClick={onClearManufacturerFilter}
                className="rounded-full hover:bg-primary/20 p-0.5 cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </span>
          )}

          <span className="ml-auto text-[11px] font-semibold text-muted-foreground">
            {filtered.length.toLocaleString('en-IN')} matching approval{filtered.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Results Table (Boxed Scrollable With Soft Highlighted Sticky Header) */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden">
        <div className="po-sheet-scrollbar max-h-[65vh] min-h-[380px] overflow-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-20 bg-[#EBF2FC] text-[#1E3A5F] text-[11px] font-semibold uppercase tracking-wider dark:bg-slate-800/95 dark:text-slate-200">
              <tr>
                <th className="border-b border-[#C7D9F2] px-4 py-3 dark:border-slate-700">Approved Composition</th>
                <th className="border-b border-[#C7D9F2] px-4 py-3 dark:border-slate-700">Segment &amp; Packing</th>
                <th className="border-b border-[#C7D9F2] px-4 py-3 dark:border-slate-700">Manufacturer Details</th>
                <th className="border-b border-[#C7D9F2] px-4 py-3 dark:border-slate-700">Approval</th>
                <th className="border-b border-[#C7D9F2] px-4 py-3 text-right dark:border-slate-700">MOQ &amp; Quoted Rate</th>
                <th className="border-b border-[#C7D9F2] px-4 py-3 text-right dark:border-slate-700">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                    Loading approved formulations...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <p className="font-semibold text-foreground">No matching approvals found</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {approvals.length === 0
                        ? 'Upload a manufacturer Excel/CSV approval list in Tab 3 or add a single approval.'
                        : 'Try clearing filters or typing shorter salt initials (e.g. "cef", "acec para").'}
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 200).map((item) => {
                  const vendor = item.manufacturer;
                  const vendorCount = vendorCountByNormComp.get(item.normalized_composition) || 1;
                  const stale = isQuoteStale(item.rate_updated_at);
                  const isStaged = stagedIds.has(item.id);
                  const deptCount = Array.isArray(vendor?.department_contacts)
                    ? vendor!.department_contacts!.length
                    : 0;
                  const preferredCall = getPreferredVendorPhone(vendor, 'Rates & Quotation', 'call');
                  const preferredWa = getPreferredVendorPhone(vendor, 'Rates & Quotation', 'whatsapp');
                  const telUrl = formatTelUrl(preferredCall.phone);
                  const waUrl = formatWhatsAppUrl(
                    preferredWa.phone,
                    `Hi ${preferredWa.name || vendor?.contact_person || 'Team'}, inquiring about ${item.raw_composition} (${item.packing || item.dosage_form || ''}) — could you confirm latest rate & MOQ?`,
                  );

                  return (
                    <tr key={item.id} className="even:bg-slate-50/50 hover:bg-blue-50/35 dark:even:bg-slate-900/30 dark:hover:bg-muted/25 transition-colors">
                      <td className="border-b border-slate-100 px-4 py-3 align-top max-w-[320px] dark:border-border">
                        <div className="font-semibold text-foreground leading-snug">
                          {item.raw_composition}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.dosage_form && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                              {item.dosage_form}
                            </span>
                          )}
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {item.regulatory_category || 'Drug / Pharma'}
                          </span>
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top dark:border-border">
                        <div className="font-medium text-foreground">{item.segment || '—'}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{item.packing || 'Packing N/A'}</div>
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top dark:border-border">
                        <div className="font-bold text-foreground">
                          {vendor?.manufacturer_name || 'Unknown Plant'}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {[vendor?.city, vendor?.state].filter(Boolean).join(', ') || 'Location N/A'}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {(vendor?.certifications || []).slice(0, 3).map((cert) => (
                            <span
                              key={cert}
                              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300"
                            >
                              {cert}
                            </span>
                          ))}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => onOpenDeptContacts(item.manufacturer_id)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                              deptCount > 0
                                ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                            title="View or add department contacts (Rates, Follow-Up, Dispatch, Accounts)"
                          >
                            <Users className="size-2.5" />
                            {deptCount > 0 ? `Contacts (${deptCount})` : '+ Add Contacts'}
                          </button>
                          {telUrl && (
                            <a
                              href={telUrl}
                              className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:bg-muted"
                              title={preferredCall.department ? `Call ${preferredCall.department} (${preferredCall.name})` : 'Call manufacturer'}
                            >
                              <Phone className="size-2.5" /> Call
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                              title={preferredWa.department ? `WhatsApp ${preferredWa.department} (${preferredWa.name})` : 'WhatsApp manufacturer'}
                            >
                              <MessageCircle className="size-2.5" /> WA
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top dark:border-border">
                        <span className="inline-flex rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-bold text-foreground">
                          {item.approval_type || 'State FDA'}
                        </span>
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top text-right whitespace-nowrap dark:border-border">
                        <div className="font-bold text-sm text-foreground tabular-nums">
                          {item.quoted_rate !== null && item.quoted_rate !== undefined
                            ? `₹${Number(item.quoted_rate).toFixed(2)}`
                            : <span className="text-xs font-medium text-muted-foreground">Pending</span>}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          MOQ: {item.moq !== null ? Number(item.moq).toLocaleString('en-IN') : '—'}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          GST {item.gst_percent ?? 12}%
                        </div>
                        {stale && (
                          <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            <Clock className="size-2.5" /> Quote &gt;90d old
                          </div>
                        )}
                      </td>

                      <td className="border-b border-slate-100 px-4 py-3 align-top text-right dark:border-border">
                        <div className="flex flex-col items-end gap-1.5">
                          {vendorCount >= 2 && (
                            <button
                              type="button"
                              onClick={() => onCompare(item.normalized_composition)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-500/20 dark:text-blue-300 cursor-pointer whitespace-nowrap"
                            >
                              <Scale className="size-3" />
                              Compare ({vendorCount})
                            </button>
                          )}
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditSingle(item)}
                              className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                              title="Edit approval"
                            >
                              <Pencil className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStage(item)}
                              disabled={isStaged}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                                isStaged
                                  ? 'bg-muted text-muted-foreground'
                                  : 'bg-primary text-primary-foreground hover:bg-primary-hover'
                              }`}
                            >
                              <Plus className="size-3" />
                              {isStaged ? 'Staged' : 'Stage for PO'}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 200 && (
          <div className="border-t border-border bg-muted/25 px-4 py-2 text-[11px] text-muted-foreground">
            Showing top 200 of {filtered.length.toLocaleString('en-IN')} results — refine your search initials or segment filter for faster lookup.
          </div>
        )}
      </div>
    </div>
  );
};
