import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Lock,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from '../contexts/ToastContext';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  PurchaseTabId,
  StagedPoItem,
} from '../types/purchase';
import { getExpiryStatus } from '../utils/purchaseNormalization';
import { ApprovalFinderTab } from '../components/purchase/ApprovalFinderTab';
import { ManufacturersDirectoryTab } from '../components/purchase/ManufacturersDirectoryTab';
import { ExcelApprovalUploaderTab } from '../components/purchase/ExcelApprovalUploaderTab';
import { ManufacturerModal } from '../components/purchase/ManufacturerModal';
import { SingleApprovalModal } from '../components/purchase/SingleApprovalModal';
import { VendorCompareDrawer } from '../components/purchase/VendorCompareDrawer';

const STAGING_STORAGE_KEY = 'madrosc_purchase_po_staging_v1';

function loadStagedItems(): StagedPoItem[] {
  try {
    const raw = sessionStorage.getItem(STAGING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const PurchasePage: React.FC = () => {
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<PurchaseTabId>('finder');
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [approvals, setApprovals] = useState<ManufacturerApprovalWithVendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  // Filters / deep-link state between tabs
  const [finderMfgFilter, setFinderMfgFilter] = useState<string>('');
  const [uploaderMfgId, setUploaderMfgId] = useState<string>('');

  // Modals / Drawers
  const [mfgModalOpen, setMfgModalOpen] = useState(false);
  const [editingMfg, setEditingMfg] = useState<Manufacturer | null>(null);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [editingApproval, setEditingApproval] = useState<ManufacturerApprovalWithVendor | null>(null);
  const [compareNormComp, setCompareNormComp] = useState<string | null>(null);

  // Client-side PO Staging Tray (ready for Phase 7B)
  const [stagedItems, setStagedItems] = useState<StagedPoItem[]>(() => loadStagedItems());

  useEffect(() => {
    try {
      sessionStorage.setItem(STAGING_STORAGE_KEY, JSON.stringify(stagedItems));
    } catch {
      // Ignore storage errors
    }
  }, [stagedItems]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [mfgRes, appRes] = await Promise.all([
        supabase
          .from('manufacturers')
          .select('*')
          .order('manufacturer_name', { ascending: true }),
        supabase
          .from('manufacturer_approvals')
          .select(`
            *,
            manufacturer:manufacturers (
              id, manufacturer_name, city, state, state_code,
              contact_person, phone, whatsapp, email,
              certifications, segments, payment_terms,
              lead_time_new_days, lead_time_repeat_days, is_active
            )
          `)
          .eq('is_active', true)
          .order('updated_at', { ascending: false })
          .limit(3000),
      ]);

      if (mfgRes.error) {
        const msg = String(mfgRes.error.message || mfgRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setSchemaMissing(true);
          setManufacturers([]);
          setApprovals([]);
          return;
        }
        throw mfgRes.error;
      }

      if (appRes.error) {
        const msg = String(appRes.error.message || appRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setSchemaMissing(true);
          return;
        }
        throw appRes.error;
      }

      setSchemaMissing(false);
      setManufacturers((mfgRes.data || []) as Manufacturer[]);
      setApprovals((appRes.data || []) as ManufacturerApprovalWithVendor[]);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to load Purchase & Manufacturing Vault data.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Derived KPI metrics & lookup maps
  const kpis = useMemo(() => {
    const activeMfgs = manufacturers.filter((m) => m.is_active);
    const segmentSet = new Set<string>();
    for (const m of activeMfgs) {
      (m.segments || []).forEach((s) => segmentSet.add(s));
    }
    for (const a of approvals) {
      if (a.segment) segmentSet.add(a.segment);
    }
    let expiringCount = 0;
    for (const m of activeMfgs) {
      const lic = getExpiryStatus(m.mfg_license_expiry, 60);
      const cert = getExpiryStatus(m.certification_expiry, 60);
      if (lic === 'expired' || lic === 'expiring_soon' || cert === 'expired' || cert === 'expiring_soon') {
        expiringCount += 1;
      }
    }
    return {
      activeManufacturers: activeMfgs.length,
      totalApprovals: approvals.length,
      segmentsCovered: segmentSet.size,
      expiringLicenses: expiringCount,
    };
  }, [manufacturers, approvals]);

  const approvalCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of approvals) {
      map.set(a.manufacturer_id, (map.get(a.manufacturer_id) || 0) + 1);
    }
    return map;
  }, [approvals]);

  const vendorCountByNormComp = useMemo(() => {
    const vendorSets = new Map<string, Set<string>>();
    for (const a of approvals) {
      const key = a.normalized_composition;
      if (!key) continue;
      if (!vendorSets.has(key)) vendorSets.set(key, new Set());
      vendorSets.get(key)!.add(a.manufacturer_id);
    }
    const counts = new Map<string, number>();
    vendorSets.forEach((set, key) => counts.set(key, set.size));
    return counts;
  }, [approvals]);

  const stagedIds = useMemo(() => new Set(stagedItems.map((i) => i.approvalId)), [stagedItems]);

  const compareItems = useMemo(() => {
    if (!compareNormComp) return [];
    return approvals.filter((a) => a.normalized_composition === compareNormComp);
  }, [approvals, compareNormComp]);

  const handleStageItem = (item: ManufacturerApprovalWithVendor) => {
    if (stagedIds.has(item.id)) return;
    const next: StagedPoItem = {
      approvalId: item.id,
      manufacturerId: item.manufacturer_id,
      manufacturerName: item.manufacturer?.manufacturer_name || 'Unknown Plant',
      city: item.manufacturer?.city || null,
      state: item.manufacturer?.state || null,
      rawComposition: item.raw_composition,
      normalizedComposition: item.normalized_composition,
      dosageForm: item.dosage_form,
      segment: item.segment,
      packing: item.packing,
      quotedRate: item.quoted_rate,
      rateUnit: item.rate_unit,
      moq: item.moq,
      gstPercent: item.gst_percent,
      stagedAt: new Date().toISOString(),
    };
    setStagedItems((prev) => [...prev, next]);
    addToast(`Staged ${item.raw_composition} for PO.`, 'success');
  };

  const handleRemoveStaged = (approvalId: string) => {
    setStagedItems((prev) => prev.filter((i) => i.approvalId !== approvalId));
  };

  const TABS: { id: PurchaseTabId; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'finder', label: 'Approval Finder & Rate Compare', icon: Search },
    { id: 'manufacturers', label: 'Manufacturers Directory', icon: Building2, badge: kpis.activeManufacturers },
    { id: 'uploader', label: 'Excel Approval Uploader', icon: FileSpreadsheet },
    { id: 'proforma-pos', label: 'Proforma POs', icon: ClipboardList, badge: stagedItems.length || undefined },
  ];

  return (
    <div className="space-y-5 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Factory className="size-5 text-primary" />
            <h1 className="text-xl font-extrabold tracking-tight text-foreground">
              Purchase &amp; Manufacturing Vault
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
              <Lock className="size-2.5" /> Trade-Secret Restricted
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Third-party manufacturing directory, instant salt-initials approval finder, multi-vendor rate comparison &amp; bulk Excel ingestion.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Vault
        </button>
      </div>

      {/* Schema migration notice */}
      {schemaMissing && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-50/80 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required (Phase 7A)</p>
            <p className="mt-0.5">
              Run <code className="rounded bg-amber-200/60 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/50">supabase/migrations/migration_phase7a_purchase_foundation.sql</code> in the Supabase SQL Editor to activate the vault tables and strict RLS policies.
            </p>
          </div>
        </div>
      )}

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Active Manufacturers</span>
            <Building2 className="size-4 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-foreground">
            {kpis.activeManufacturers.toLocaleString('en-IN')}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Approved Formulations</span>
            <FlaskConical className="size-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-foreground">
            {kpis.totalApprovals.toLocaleString('en-IN')}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Segments Covered</span>
            <Layers className="size-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-foreground">
            {kpis.segmentsCovered.toLocaleString('en-IN')}
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-sm ${
            kpis.expiringLicenses > 0
              ? 'border-amber-500/50 bg-amber-50/40 dark:bg-amber-950/20'
              : 'border-border bg-card'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Expiring Licenses (&lt;60d)</span>
            <AlertTriangle
              className={`size-4 ${kpis.expiringLicenses > 0 ? 'text-amber-600' : 'text-muted-foreground'}`}
            />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-foreground">
            {kpis.expiringLicenses.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="size-3.5" />
              {t.label}
              {t.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-muted text-foreground'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'finder' && (
        <ApprovalFinderTab
          approvals={approvals}
          manufacturers={manufacturers}
          vendorCountByNormComp={vendorCountByNormComp}
          initialManufacturerFilter={finderMfgFilter}
          onClearManufacturerFilter={() => setFinderMfgFilter('')}
          stagedIds={stagedIds}
          onStage={handleStageItem}
          onCompare={(normComp) => setCompareNormComp(normComp)}
          onAddSingle={() => {
            setEditingApproval(null);
            setApprovalModalOpen(true);
          }}
          onEditSingle={(item) => {
            setEditingApproval(item);
            setApprovalModalOpen(true);
          }}
          loading={loading}
        />
      )}

      {activeTab === 'manufacturers' && (
        <ManufacturersDirectoryTab
          manufacturers={manufacturers}
          approvalCounts={approvalCounts}
          onAddManufacturer={() => {
            setEditingMfg(null);
            setMfgModalOpen(true);
          }}
          onEditManufacturer={(m) => {
            setEditingMfg(m);
            setMfgModalOpen(true);
          }}
          onUploadForManufacturer={(mfgId) => {
            setUploaderMfgId(mfgId);
            setActiveTab('uploader');
          }}
          onViewApprovals={(mfgId) => {
            setFinderMfgFilter(mfgId);
            setActiveTab('finder');
          }}
          loading={loading}
        />
      )}

      {activeTab === 'uploader' && (
        <ExcelApprovalUploaderTab
          manufacturers={manufacturers}
          existingApprovals={approvals}
          preselectedManufacturerId={uploaderMfgId}
          onQuickAddManufacturer={() => {
            setEditingMfg(null);
            setMfgModalOpen(true);
          }}
          onUploadComplete={() => void fetchData()}
          onJumpToSearch={(mfgId) => {
            setFinderMfgFilter(mfgId);
            setActiveTab('finder');
          }}
        />
      )}

      {activeTab === 'proforma-pos' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-6 space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
              Phase 7B Preview
            </div>
            <h3 className="text-base font-bold text-foreground">
              Proforma PO Builder &amp; Production Tracker
            </h3>
            <p className="text-xs text-muted-foreground max-w-2xl">
              Coming next in Phase 7B: convert staged approvals into printable GST-aware Purchase Orders, track artwork approvals, batch production milestones, advance payments, and GRN receipts directly inside this vault.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Staged Items Ready for PO ({stagedItems.length})
              </h4>
              {stagedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStagedItems([])}
                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>
            {stagedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No items staged yet. Use <span className="font-semibold text-foreground">+ Stage for PO</span> from the Approval Finder tab to queue formulations.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Composition</th>
                      <th className="px-4 py-2.5">Manufacturer</th>
                      <th className="px-4 py-2.5">Packing</th>
                      <th className="px-4 py-2.5 text-right">Quoted Rate</th>
                      <th className="px-4 py-2.5 text-right">MOQ</th>
                      <th className="px-4 py-2.5 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {stagedItems.map((item) => (
                      <tr key={item.approvalId}>
                        <td className="px-4 py-2.5 font-semibold text-foreground">
                          {item.rawComposition}
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {item.manufacturerName}
                          {item.city ? ` (${item.city})` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {item.packing || item.dosageForm || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {item.quotedRate !== null ? `₹${Number(item.quotedRate).toFixed(2)}` : 'Pending'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {item.moq !== null ? Number(item.moq).toLocaleString('en-IN') : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveStaged(item.approvalId)}
                            className="rounded p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Persistent Client-Side PO Staging Tray Bar */}
      {stagedItems.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-2xl border border-primary/40 bg-card/95 backdrop-blur px-4 py-2.5 shadow-2xl">
          <ShoppingCart className="size-4 text-primary shrink-0" />
          <span className="text-xs font-bold text-foreground whitespace-nowrap">
            {stagedItems.length} item{stagedItems.length === 1 ? '' : 's'} staged for PO
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('proforma-pos')}
            className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer whitespace-nowrap"
          >
            View Staging Tray
          </button>
          <button
            type="button"
            onClick={() => setStagedItems([])}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
            title="Clear staging tray"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}

      {/* Modals & Drawers */}
      <ManufacturerModal
        isOpen={mfgModalOpen}
        editing={editingMfg}
        onClose={() => setMfgModalOpen(false)}
        onSaved={(saved) => {
          setUploaderMfgId((prev) => prev || saved.id);
          void fetchData();
        }}
      />

      <SingleApprovalModal
        isOpen={approvalModalOpen}
        manufacturers={manufacturers}
        editing={editingApproval}
        defaultManufacturerId={finderMfgFilter}
        onClose={() => setApprovalModalOpen(false)}
        onSaved={() => void fetchData()}
      />

      <VendorCompareDrawer
        isOpen={Boolean(compareNormComp)}
        normalizedComposition={compareNormComp || ''}
        items={compareItems}
        stagedIds={stagedIds}
        onStage={handleStageItem}
        onClose={() => setCompareNormComp(null)}
      />
    </div>
  );
};

export default PurchasePage;
