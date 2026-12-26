import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Scale,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getPartnerMonogram } from '../../lib/partnerDisplay';
import { PharmaSearchCombobox, type PharmaSearchOption } from '../common/PharmaSearchCombobox';
import { CompanyFilterCombobox } from './CompanyFilterCombobox';
import type { Manufacturer, ManufacturerApprovalWithVendor } from '../../types/purchase';
import {
  APPROVAL_TYPES,
  CERTIFICATIONS_LIST,
  formatTelUrl,
  formatWhatsAppUrl,
  getPreferredVendorPhone,
  isQuoteStale,
  MANUFACTURING_SEGMENTS,
} from '../../utils/purchaseNormalization';

interface ApprovalFinderTabProps {
  manufacturers: Manufacturer[];
  approvalCountsByMfgId: Map<string, number>;
  vendorCountByNormComp: Map<string, number>;
  activeApprovalSegments: Set<string>;
  selectedManufacturerId: string;
  onSelectManufacturer: (manufacturerId: string) => void;
  stagedIds: Set<string>;
  onStage: (item: ManufacturerApprovalWithVendor) => void;
  onCompare: (normalizedComposition: string) => void;
  onAddSingle: () => void;
  onEditSingle: (item: ManufacturerApprovalWithVendor) => void;
  onOpenDeptContacts: (manufacturerId: string) => void;
  onUploadForManufacturer: (manufacturerId: string) => void;
  onCreatePoForManufacturer: (manufacturerId: string) => void;
  refreshToken?: number;
  loadingParent: boolean;
}

const LONG_COMPOSITION_CHARS = 95;

function sanitizeLikeToken(token: string): string {
  // Strip PostgREST filter syntax characters so `.ilike` / `.or` stays safe
  return token.replace(/[%_(),*\\]/g, '').trim();
}

/**
 * Display-only spacing cleanup for malformed vendor Excel strings like "0.025%w/wCream".
 */
function tidyCompositionDisplay(raw: string): string {
  return (raw || '')
    .replace(/(%w\/[wv])([A-Za-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ApprovalFinderTab: React.FC<ApprovalFinderTabProps> = ({
  manufacturers,
  approvalCountsByMfgId,
  vendorCountByNormComp,
  activeApprovalSegments,
  selectedManufacturerId,
  onSelectManufacturer,
  stagedIds,
  onStage,
  onCompare,
  onAddSingle,
  onEditSingle,
  onOpenDeptContacts,
  onUploadForManufacturer,
  onCreatePoForManufacturer,
  refreshToken = 0,
  loadingParent,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tableRequestIdRef = useRef(0);
  const suggestRequestIdRef = useRef(0);

  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [exactNormComp, setExactNormComp] = useState<string | null>(null);
  const [selectedSegment, setSelectedSegment] = useState<string>('All');
  const [selectedApprovalType, setSelectedApprovalType] = useState<string>('All');
  const [selectedCert, setSelectedCert] = useState<string>('All');
  const [onlyQuoted, setOnlyQuoted] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<50 | 100>(50);
  const [rows, setRows] = useState<ManufacturerApprovalWithVendor[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  const [searchOptions, setSearchOptions] = useState<PharmaSearchOption[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [expandedSaltIds, setExpandedSaltIds] = useState<Set<string>>(new Set());

  const mfgById = useMemo(() => {
    const map = new Map<string, Manufacturer>();
    manufacturers.forEach((m) => map.set(m.id, m));
    return map;
  }, [manufacturers]);

  const selectedManufacturer = useMemo(
    () => (selectedManufacturerId ? mfgById.get(selectedManufacturerId) || null : null),
    [selectedManufacturerId, mfgById],
  );

  // Debounce main query for both server table & dynamic combobox suggestions (~200ms)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(rawQuery), 200);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [
    debouncedQuery,
    exactNormComp,
    selectedManufacturerId,
    selectedSegment,
    selectedApprovalType,
    selectedCert,
    onlyQuoted,
    pageSize,
  ]);

  const availableSegments = useMemo(() => {
    const ordered = MANUFACTURING_SEGMENTS.filter((s) => activeApprovalSegments.has(s));
    return ordered.length > 0 ? ordered : MANUFACTURING_SEGMENTS.slice(0, 7);
  }, [activeApprovalSegments]);

  const certManufacturerIds = useMemo(() => {
    if (selectedCert === 'All') return null;
    return manufacturers
      .filter((m) => (m.certifications || []).includes(selectedCert))
      .map((m) => m.id);
  }, [manufacturers, selectedCert]);

  // Dynamic Supabase-backed suggestions across ENTIRE database (not capped at 1,000 rows)
  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 2) {
      setSearchOptions([]);
      setSuggestLoading(false);
      return;
    }

    const reqId = ++suggestRequestIdRef.current;
    const tokens = trimmed
      .toLowerCase()
      .split(/\s+/)
      .map(sanitizeLikeToken)
      .filter(Boolean);

    const run = async () => {
      setSuggestLoading(true);
      try {
        let q = supabase
          .from('manufacturer_approvals')
          .select('raw_composition, normalized_composition, manufacturer_id')
          .eq('is_active', true);

        for (const tok of tokens) {
          q = q.ilike('normalized_composition', `%${tok}%`);
        }
        const { data } = await q.limit(120);
        if (reqId !== suggestRequestIdRef.current) return;

        const saltMap = new Map<string, { raw: string; vendors: Set<string> }>();
        for (const row of data || []) {
          const norm = row.normalized_composition || '';
          if (!norm) continue;
          if (!saltMap.has(norm)) {
            saltMap.set(norm, { raw: row.raw_composition || norm, vendors: new Set() });
          }
          if (row.manufacturer_id) saltMap.get(norm)!.vendors.add(row.manufacturer_id);
        }

        const opts: PharmaSearchOption[] = [];
        let saltCount = 0;
        for (const [norm, info] of saltMap.entries()) {
          if (saltCount >= 12) break;
          const exactVendors = vendorCountByNormComp.get(norm) || info.vendors.size;
          opts.push({
            id: `salt-${norm}`,
            group: 'Matching Salts / Compositions',
            label: info.raw,
            sublabel: norm !== info.raw.toLowerCase() ? norm : undefined,
            badge: `${exactVendors} Plant${exactVendors === 1 ? '' : 's'}`,
            badgeTone: 'emerald',
            searchText: `${info.raw} ${norm}`,
            value: info.raw,
            payload: { kind: 'salt', raw: info.raw, norm },
          });
          saltCount += 1;
        }

        const qLower = trimmed.toLowerCase();
        const mfgHits = manufacturers
          .filter((m) =>
            `${m.manufacturer_name} ${m.city || ''} ${m.state || ''}`
              .toLowerCase()
              .includes(qLower),
          )
          .slice(0, 6);

        for (const m of mfgHits) {
          const count = approvalCountsByMfgId.get(m.id) || 0;
          opts.push({
            id: `mfg-${m.id}`,
            group: 'Matching Companies',
            label: m.manufacturer_name,
            sublabel: [m.city, m.state].filter(Boolean).join(', ') || undefined,
            badge: `${count.toLocaleString('en-IN')} Approvals`,
            badgeTone: count > 0 ? 'blue' : 'slate',
            searchText: `${m.manufacturer_name} ${m.city || ''} ${m.state || ''}`,
            value: m.manufacturer_name,
            payload: { kind: 'mfg', id: m.id },
          });
        }

        setSearchOptions(opts);
      } catch {
        if (reqId === suggestRequestIdRef.current) setSearchOptions([]);
      } finally {
        if (reqId === suggestRequestIdRef.current) setSuggestLoading(false);
      }
    };

    void run();
  }, [debouncedQuery, manufacturers, approvalCountsByMfgId, vendorCountByNormComp]);

  // Server-side filtered & paginated query across ALL rows
  const fetchPage = useCallback(async () => {
    if (certManufacturerIds && certManufacturerIds.length === 0) {
      setRows([]);
      setTotalCount(0);
      setTableError(null);
      setTableLoading(false);
      return;
    }

    const reqId = ++tableRequestIdRef.current;
    setTableLoading(true);
    setTableError(null);

    try {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let q = supabase
        .from('manufacturer_approvals')
        .select(
          `
          *,
          manufacturer:manufacturers (
            id, manufacturer_name, city, state, state_code,
            contact_person, phone, whatsapp, email,
            certifications, segments, payment_terms,
            lead_time_new_days, lead_time_repeat_days,
            schedule_m_status, otif_score, is_active
          )
        `,
          { count: 'exact' },
        )
        .eq('is_active', true);

      if (selectedManufacturerId) {
        q = q.eq('manufacturer_id', selectedManufacturerId);
      }
      if (selectedSegment !== 'All') {
        q = q.eq('segment', selectedSegment);
      }
      if (selectedApprovalType !== 'All') {
        q = q.eq('approval_type', selectedApprovalType);
      }
      if (certManufacturerIds) {
        q = q.in('manufacturer_id', certManufacturerIds);
      }
      if (onlyQuoted) {
        q = q.gt('quoted_rate', 0);
      }

      if (exactNormComp) {
        q = q.eq('normalized_composition', exactNormComp);
      } else {
        const trimmed = debouncedQuery.trim();
        if (trimmed) {
          const lower = trimmed.toLowerCase();
          const tokens = lower
            .split(/\s+/)
            .map(sanitizeLikeToken)
            .filter(Boolean);

          // Single-token search also checks matching manufacturer names via OR
          if (tokens.length === 1) {
            const tok = tokens[0];
            const mfgIds = !selectedManufacturerId
              ? manufacturers
                  .filter((m) => m.manufacturer_name.toLowerCase().includes(tok))
                  .slice(0, 25)
                  .map((m) => m.id)
              : [];
            if (mfgIds.length > 0) {
              q = q.or(
                `normalized_composition.ilike.%${tok}%,raw_composition.ilike.%${tok}%,manufacturer_id.in.(${mfgIds.join(',')})`,
              );
            } else {
              q = q.or(`normalized_composition.ilike.%${tok}%,raw_composition.ilike.%${tok}%`);
            }
          } else {
            // Multi-token: check if query matches a manufacturer name directly; else chain AND ilike
            const exactMfg = !selectedManufacturerId
              ? manufacturers.find((m) => m.manufacturer_name.toLowerCase() === lower)
              : undefined;
            if (exactMfg) {
              q = q.eq('manufacturer_id', exactMfg.id);
            } else {
              for (const tok of tokens) {
                q = q.ilike('normalized_composition', `%${tok}%`);
              }
            }
          }
        }
      }

      const { data, count, error } = await q
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);

      if (reqId !== tableRequestIdRef.current) return;
      if (error) throw error;

      const enriched = ((data || []) as ManufacturerApprovalWithVendor[]).map((a) => {
        const liveMfg = mfgById.get(a.manufacturer_id);
        if (!liveMfg || !a.manufacturer) return a;
        return {
          ...a,
          manufacturer: {
            ...a.manufacturer,
            department_contacts: liveMfg.department_contacts ?? [],
          },
        };
      });

      setRows(enriched);
      setTotalCount(typeof count === 'number' ? count : enriched.length);
    } catch (err) {
      if (reqId !== tableRequestIdRef.current) return;
      setRows([]);
      setTotalCount(0);
      setTableError(err instanceof Error ? err.message : 'Unable to load approvals.');
    } finally {
      if (reqId === tableRequestIdRef.current) setTableLoading(false);
    }
  }, [
    page,
    pageSize,
    selectedManufacturerId,
    selectedSegment,
    selectedApprovalType,
    certManufacturerIds,
    onlyQuoted,
    debouncedQuery,
    exactNormComp,
    manufacturers,
    mfgById,
  ]);

  useEffect(() => {
    void fetchPage();
  }, [fetchPage, refreshToken]);

  const toggleExpandSalt = (id: string) => {
    setExpandedSaltIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetAllFilters = () => {
    setRawQuery('');
    setDebouncedQuery('');
    setExactNormComp(null);
    onSelectManufacturer('');
    setSelectedSegment('All');
    setSelectedApprovalType('All');
    setSelectedCert('All');
    setOnlyQuoted(false);
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    rawQuery.trim() ||
      selectedManufacturerId ||
      selectedSegment !== 'All' ||
      selectedApprovalType !== 'All' ||
      selectedCert !== 'All' ||
      onlyQuoted,
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);
  const isLoading = loadingParent || tableLoading;

  return (
    <div className="space-y-3">
      {/* Unified MNC Search & Filter Command Box */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm space-y-2.5">
        {/* Row 1: Search Box + Subtle Secondary Add Approval Button */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex-1 min-w-[260px]">
            <PharmaSearchCombobox
              inputRef={searchInputRef}
              value={rawQuery}
              onChange={(val) => {
                setRawQuery(val);
                setExactNormComp(null);
              }}
              onSelect={(opt) => {
                if (opt.payload?.kind === 'mfg' && opt.payload?.id) {
                  onSelectManufacturer(opt.payload.id);
                  setRawQuery('');
                  setDebouncedQuery('');
                  setExactNormComp(null);
                } else {
                  setRawQuery(opt.value);
                  setDebouncedQuery(opt.value);
                  setExactNormComp(opt.payload?.norm || null);
                }
              }}
              options={searchOptions}
              disableLocalFilter
              loading={suggestLoading}
              placeholder="Search salt initials or molecule across all approvals (e.g. amox clav, acec para, cef)..."
            />
          </div>
          <button
            type="button"
            onClick={onAddSingle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700/70 bg-indigo-50/70 dark:bg-indigo-950/35 px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="size-3.5" />
            Add Approval
          </button>
        </div>

        {/* Row 2: Searchable Company Filter + Approval Type + Certification + Quoted Only */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <CompanyFilterCombobox
            manufacturers={manufacturers}
            approvalCounts={approvalCountsByMfgId}
            selectedManufacturerId={selectedManufacturerId}
            onChange={onSelectManufacturer}
          />

          <div className="inline-flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground">Approval:</span>
            <select
              value={selectedApprovalType}
              onChange={(e) => setSelectedApprovalType(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-input bg-white dark:bg-background px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
            >
              <option value="All">All Types</option>
              {APPROVAL_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground">Cert:</span>
            <select
              value={selectedCert}
              onChange={(e) => setSelectedCert(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-input bg-white dark:bg-background px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
            >
              <option value="All">All Certs</option>
              {CERTIFICATIONS_LIST.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-border bg-slate-50/80 dark:bg-muted/30 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyQuoted}
              onChange={(e) => setOnlyQuoted(e.target.checked)}
              className="size-3.5 rounded border-slate-300 text-primary focus:ring-primary"
            />
            Quoted Rates Only
          </label>

          <span className="ml-auto text-[11px] font-semibold text-slate-500 dark:text-muted-foreground tabular-nums">
            {totalCount.toLocaleString('en-IN')} matching approval{totalCount === 1 ? '' : 's'}
          </span>
        </div>

        {/* Row 3: Single-Row Scrollable Segment Pills (Reclaims Vertical Viewport) */}
        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-border/70 overflow-x-auto flex-nowrap pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedSegment('All')}
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              selectedSegment === 'All'
                ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-600 dark:bg-blue-600'
                : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-background text-slate-600 dark:text-muted-foreground hover:bg-slate-100'
            }`}
          >
            All Segments
          </button>
          {availableSegments.map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSelectedSegment(selectedSegment === seg ? 'All' : seg)}
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                selectedSegment === seg
                  ? 'border-blue-300 bg-blue-50 text-blue-700 font-semibold dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                  : 'border-slate-200 dark:border-border bg-white dark:bg-background text-slate-600 dark:text-muted-foreground hover:bg-slate-50'
              }`}
            >
              {seg}
            </button>
          ))}
        </div>

        {/* Removable Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            <span className="text-slate-400 font-semibold mr-0.5">Active:</span>
            {rawQuery.trim() && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-border bg-slate-100 dark:bg-muted px-2 py-0.5 font-medium text-slate-700 dark:text-foreground">
                Search: &ldquo;{rawQuery.trim()}&rdquo;
                <button
                  type="button"
                  onClick={() => {
                    setRawQuery('');
                    setDebouncedQuery('');
                    setExactNormComp(null);
                  }}
                  className="hover:text-slate-900 cursor-pointer"
                  aria-label="Remove search filter"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {selectedManufacturer && (
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 font-semibold text-blue-800 dark:text-blue-200">
                Company: {selectedManufacturer.manufacturer_name}
                <button
                  type="button"
                  onClick={() => onSelectManufacturer('')}
                  className="hover:text-blue-950 cursor-pointer"
                  aria-label="Remove company filter"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {selectedSegment !== 'All' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-border bg-slate-100 dark:bg-muted px-2 py-0.5 font-medium text-slate-700 dark:text-foreground">
                Segment: {selectedSegment}
                <button
                  type="button"
                  onClick={() => setSelectedSegment('All')}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {selectedApprovalType !== 'All' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-border bg-slate-100 dark:bg-muted px-2 py-0.5 font-medium text-slate-700 dark:text-foreground">
                Approval: {selectedApprovalType}
                <button
                  type="button"
                  onClick={() => setSelectedApprovalType('All')}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {selectedCert !== 'All' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-border bg-slate-100 dark:bg-muted px-2 py-0.5 font-medium text-slate-700 dark:text-foreground">
                Cert: {selectedCert}
                <button
                  type="button"
                  onClick={() => setSelectedCert('All')}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {onlyQuoted && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 font-medium text-emerald-800 dark:text-emerald-300">
                Quoted Only
                <button
                  type="button"
                  onClick={() => setOnlyQuoted(false)}
                  className="hover:text-emerald-950 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={resetAllFilters}
              className="ml-1 font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset All
            </button>
          </div>
        )}
      </div>

      {/* Selected-Company Context Micro-Bar */}
      {selectedManufacturer && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-gradient-to-r from-[#EEF4FF] to-[#F5F9FF] dark:from-slate-900 dark:to-slate-800/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs shadow-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-bold text-slate-900 dark:text-foreground truncate">
              {selectedManufacturer.manufacturer_name}
            </span>
            {(selectedManufacturer.city || selectedManufacturer.state) && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-muted-foreground">
                <MapPin className="size-3 text-slate-400" />
                {[selectedManufacturer.city, selectedManufacturer.state].filter(Boolean).join(', ')}
              </span>
            )}
            {selectedManufacturer.gstin && (
              <span className="rounded border border-slate-200 dark:border-border bg-white dark:bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:text-muted-foreground">
                GSTIN: {selectedManufacturer.gstin}
              </span>
            )}
            {selectedManufacturer.schedule_m_status && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  selectedManufacturer.schedule_m_status === 'Verified Compliant'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : selectedManufacturer.schedule_m_status === 'High Risk - PO Blocked'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                }`}
              >
                {selectedManufacturer.schedule_m_status}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenDeptContacts(selectedManufacturer.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-700 bg-white dark:bg-card px-2.5 py-1 text-[11px] font-semibold text-blue-800 dark:text-blue-200 hover:bg-blue-50 cursor-pointer"
            >
              <Users className="size-3" />
              Dept Contacts
            </button>
            <button
              type="button"
              onClick={() => onUploadForManufacturer(selectedManufacturer.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="size-3 text-emerald-600" />
              Upload Excel for this Plant
            </button>
            <button
              type="button"
              onClick={() => onCreatePoForManufacturer(selectedManufacturer.id)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-primary px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
            >
              <ClipboardList className="size-3" />
              + Create PO
            </button>
            <button
              type="button"
              onClick={() => onSelectManufacturer('')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-border bg-white/80 dark:bg-background px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-muted-foreground hover:text-slate-900 cursor-pointer"
            >
              <X className="size-3" />
              Clear Company
            </button>
          </div>
        </div>
      )}

      {/* Results Table (Boxed Scrollable With Soft Steel-Blue Sticky Header + Sticky Pagination Footer) */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden flex flex-col">
        <div className="relative po-sheet-scrollbar max-h-[60vh] min-h-[380px] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-20 bg-[#EBF2FC] text-[#1E3A5F] text-[10.5px] font-semibold uppercase tracking-wider dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="border-b border-[#C7D9F2] px-2.5 py-2.5 dark:border-slate-700 w-[30%]">Approved Composition</th>
                <th className="border-b border-[#C7D9F2] px-2.5 py-2.5 dark:border-slate-700 w-[14%]">Segment &amp; Pack</th>
                <th className="border-b border-[#C7D9F2] px-2.5 py-2.5 dark:border-slate-700 w-[22%]">Manufacturer</th>
                <th className="border-b border-[#C7D9F2] px-2 py-2.5 dark:border-slate-700 w-[10%]">Approval</th>
                <th className="border-b border-[#C7D9F2] px-2.5 py-2.5 text-right dark:border-slate-700 w-[11%]">MOQ &amp; Rate</th>
                <th className="border-b border-[#C7D9F2] px-2.5 py-2.5 text-right dark:border-slate-700 w-[13%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {tableError ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-rose-600 font-medium">
                    {tableError}
                  </td>
                </tr>
              ) : isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500 dark:text-muted-foreground">
                    Loading approved formulations...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <p className="font-semibold text-foreground">No matching approvals found</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {hasActiveFilters
                        ? 'Try clearing filters or typing shorter salt initials (e.g. "cef", "amox clav").'
                        : 'Upload a manufacturer Excel/CSV approval list in Tab 3 or add a single approval.'}
                    </p>
                  </td>
                </tr>
              ) : (
                rows.map((item) => {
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
                  const compText = tidyCompositionDisplay(item.raw_composition || '');
                  const isLongComp = compText.length > LONG_COMPOSITION_CHARS;
                  const isExpanded = expandedSaltIds.has(item.id);
                  const locationText = [vendor?.city, vendor?.state].filter(Boolean).join(', ');
                  const hasPacking = Boolean(item.packing && item.packing.trim() && item.packing.trim().toLowerCase() !== 'n/a');

                  return (
                    <tr
                      key={item.id}
                      className="even:bg-slate-50/50 hover:bg-blue-50/35 dark:even:bg-slate-900/30 dark:hover:bg-muted/25 transition-colors"
                    >
                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top max-w-[340px] dark:border-border">
                        <div
                          className={`font-semibold text-slate-900 dark:text-foreground leading-snug ${
                            isLongComp && !isExpanded ? 'line-clamp-2' : ''
                          }`}
                        >
                          {compText}
                        </div>
                        {isLongComp && (
                          <button
                            type="button"
                            onClick={() => toggleExpandSalt(item.id)}
                            className="mt-0.5 text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {isExpanded ? 'Hide' : '+ View full salt'}
                          </button>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.dosage_form && (
                            <span className="rounded bg-slate-100 dark:bg-muted px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-700 dark:text-slate-300">
                              {item.dosage_form}
                            </span>
                          )}
                          {item.regulatory_category && item.regulatory_category !== 'Drug / Pharma' && (
                            <span className="rounded bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                              {item.regulatory_category}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top dark:border-border">
                        <div className="font-medium text-slate-800 dark:text-foreground">
                          {item.segment || '—'}
                        </div>
                        {hasPacking && (
                          <div className="text-[11px] text-slate-500 dark:text-muted-foreground mt-0.5">
                            {item.packing}
                          </div>
                        )}
                      </td>

                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top dark:border-border">
                        <div className="flex items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-[9.5px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {getPartnerMonogram(vendor?.manufacturer_name)}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onSelectManufacturer(item.manufacturer_id)}
                              className="font-bold text-slate-900 dark:text-foreground hover:text-blue-700 dark:hover:text-blue-400 text-left cursor-pointer leading-tight"
                              title="Filter by this company"
                            >
                              {vendor?.manufacturer_name || 'Unknown Plant'}
                            </button>
                            {locationText && (
                              <div className="text-[11px] text-slate-500 dark:text-muted-foreground">
                                {locationText}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {(vendor?.certifications || []).slice(0, 3).map((cert) => (
                            <span
                              key={cert}
                              className="rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0 text-[9px] font-bold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              {cert}
                            </span>
                          ))}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenDeptContacts(item.manufacturer_id)}
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                              deptCount > 0
                                ? 'border-teal-200 bg-teal-50/80 text-teal-800 hover:bg-teal-100 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                            title="View or add department contacts (Rates, Follow-Up, Dispatch, Accounts)"
                          >
                            <Users className="size-2.5" />
                            {deptCount > 0 ? `Contacts (${deptCount})` : '+ Contacts'}
                          </button>
                          {telUrl && (
                            <a
                              href={telUrl}
                              className="inline-flex items-center justify-center rounded border border-slate-200 dark:border-border bg-white dark:bg-background p-1 text-slate-600 dark:text-foreground hover:bg-slate-50"
                              title={preferredCall.department ? `Call ${preferredCall.department} (${preferredCall.name})` : 'Call manufacturer'}
                            >
                              <Phone className="size-2.5" />
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center rounded border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300"
                              title={preferredWa.department ? `WhatsApp ${preferredWa.department} (${preferredWa.name})` : 'WhatsApp manufacturer'}
                            >
                              <MessageCircle className="size-2.5" />
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top dark:border-border">
                        <span className="inline-flex rounded-md border border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-foreground whitespace-nowrap">
                          {item.approval_type || 'State FDA'}
                        </span>
                      </td>

                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top text-right whitespace-nowrap dark:border-border">
                        <div className="font-bold text-[13px] text-slate-900 dark:text-foreground tabular-nums">
                          {item.quoted_rate !== null && item.quoted_rate !== undefined && Number(item.quoted_rate) > 0
                            ? `₹${Number(item.quoted_rate).toFixed(2)}`
                            : (
                              <button
                                type="button"
                                onClick={() => onEditSingle(item)}
                                title="Click to record vendor quote & MOQ"
                                className="text-[11px] font-medium italic text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                              >
                                Quote pending
                              </button>
                            )}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-muted-foreground tabular-nums">
                          MOQ: {item.moq !== null ? Number(item.moq).toLocaleString('en-IN') : '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          GST {item.gst_percent ?? 12}%
                        </div>
                        {stale && (
                          <div className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-amber-50 border border-amber-200 px-1 py-0 text-[9px] font-bold text-amber-800 dark:bg-amber-900/40 dark:border-amber-800 dark:text-amber-300">
                            <Clock className="size-2.5" /> &gt;90d
                          </div>
                        )}
                      </td>

                      <td className="border-b border-slate-100 px-3.5 py-2.5 align-top text-right dark:border-border">
                        <div className="flex flex-col items-end gap-1.5">
                          {vendorCount >= 2 && (
                            <button
                              type="button"
                              onClick={() => onCompare(item.normalized_composition)}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer whitespace-nowrap"
                            >
                              <Scale className="size-3" />
                              Compare ({vendorCount})
                            </button>
                          )}
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditSingle(item)}
                              className="rounded-md border border-slate-200 dark:border-border bg-white dark:bg-background p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:hover:text-foreground cursor-pointer"
                              title="Edit approval"
                            >
                              <Pencil className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStage(item)}
                              disabled={isStaged}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-bold transition-colors whitespace-nowrap ${
                                isStaged
                                  ? 'border-emerald-600 bg-emerald-600 text-white cursor-default'
                                  : 'border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-600 hover:text-white hover:border-blue-600 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300 cursor-pointer'
                              }`}
                            >
                              {isStaged ? (
                                <>
                                  <Check className="size-3" /> Staged
                                </>
                              ) : (
                                <>
                                  <Plus className="size-3" /> Stage for PO
                                </>
                              )}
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

        {/* Sticky Pagination Footer Bar Inside the Box */}
        <div className="shrink-0 border-t border-slate-200 dark:border-border bg-[#F8FAFC] dark:bg-muted/30 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-3 text-slate-600 dark:text-muted-foreground tabular-nums">
            <span>
              Showing <strong className="text-slate-900 dark:text-foreground">{startRow.toLocaleString('en-IN')}–{endRow.toLocaleString('en-IN')}</strong> of{' '}
              <strong className="text-slate-900 dark:text-foreground">{totalCount.toLocaleString('en-IN')}</strong> matching approvals
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span>Rows:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value) as 50 | 100)}
                className="rounded border border-slate-300 dark:border-input bg-white dark:bg-background px-1.5 py-0.5 text-[11px] font-semibold text-foreground"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="size-3.5" /> Prev
            </button>
            <span className="px-2 font-semibold text-slate-700 dark:text-foreground tabular-nums">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Next <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
