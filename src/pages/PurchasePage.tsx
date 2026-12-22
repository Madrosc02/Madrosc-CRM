import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Download,
  Factory,
  FileSpreadsheet,
  FlaskConical,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from '../contexts/ToastContext';
import { formatINR } from '../lib/currencyFormat';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  PurchaseOrder,
  PurchaseTabId,
  StagedPoItem,
} from '../types/purchase';
import {
  getExpiryStatus,
  isPoClosed,
  isPoOverdue,
} from '../utils/purchaseNormalization';
import { downloadApprovalTemplateXlsx } from '../utils/purchaseExcelTemplate';
import { ApprovalFinderTab } from '../components/purchase/ApprovalFinderTab';
import { ManufacturersDirectoryTab } from '../components/purchase/ManufacturersDirectoryTab';
import { ExcelApprovalUploaderTab } from '../components/purchase/ExcelApprovalUploaderTab';
import { ProformaPosTab } from '../components/purchase/ProformaPosTab';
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
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [poSchemaMissing, setPoSchemaMissing] = useState(false);
  const [requestedPoSubView, setRequestedPoSubView] = useState<'builder' | 'tracker' | 'reorder' | null>(null);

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
      const [mfgRes, appRes, poRes] = await Promise.all([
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
              lead_time_new_days, lead_time_repeat_days,
              schedule_m_status, otif_score, is_active
            )
          `)
          .eq('is_active', true)
          .order('updated_at', { ascending: false })
          .limit(3000),
        supabase
          .from('purchase_orders')
          .select('*, items:purchase_order_items(*)')
          .order('po_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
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

      if (poRes.error) {
        const msg = String(poRes.error.message || poRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setPoSchemaMissing(true);
          setPurchaseOrders([]);
        } else {
          setPoSchemaMissing(false);
          setPurchaseOrders([]);
        }
      } else {
        setPoSchemaMissing(false);
        setPurchaseOrders((poRes.data || []) as PurchaseOrder[]);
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
    let schedMUnverified = 0;
    for (const m of activeMfgs) {
      const lic = getExpiryStatus(m.mfg_license_expiry, 60);
      const cert = getExpiryStatus(m.certification_expiry, 60);
      if (lic === 'expired' || lic === 'expiring_soon' || cert === 'expired' || cert === 'expiring_soon') {
        expiringCount += 1;
      }
      if (m.schedule_m_status !== 'Verified Compliant') {
        schedMUnverified += 1;
      }
    }

    const openPos = purchaseOrders.filter((po) => !po.deleted_at && !isPoClosed(po.production_stage));
    const openPoValue = openPos.reduce((sum, po) => sum + (Number(po.grand_total) || 0), 0);
    const pendingMailCount = openPos.filter((po) => !po.mail_confirmed).length;
    const overdueCount = openPos.filter((po) => isPoOverdue(po).overdue).length;

    return {
      activeManufacturers: activeMfgs.length,
      totalApprovals: approvals.length,
      segmentsCovered: segmentSet.size,
      expiringLicenses: expiringCount,
      schedMUnverified,
      openPoCount: openPos.length,
      openPoValue,
      pendingMailCount,
      overdueCount,
    };
  }, [manufacturers, approvals, purchaseOrders]);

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

  const handleClearStagedForManufacturer = (mfgId: string) => {
    setStagedItems((prev) => prev.filter((i) => i.manufacturerId !== mfgId));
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRequestedPoSubView('builder');
              setActiveTab('proforma-pos');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer shadow-sm"
          >
            <Plus className="size-3.5" />
            New Proforma PO
          </button>
          <button
            type="button"
            onClick={() => downloadApprovalTemplateXlsx()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
          >
            <Download className="size-3.5" />
            Download Excel Template
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingMfg(null);
              setMfgModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
          >
            <Building2 className="size-3.5" />
            + Add Manufacturer
          </button>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Vault
          </button>
        </div>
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

      {/* Top MNC Procurement Risk KPI Strip (4 Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Active Plants &amp; Compliance</span>
            <Building2 className="size-4 text-primary" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {kpis.activeManufacturers.toLocaleString('en-IN')}
            </span>
            {(kpis.expiringLicenses > 0 || kpis.schedMUnverified > 0) && (
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                {kpis.expiringLicenses > 0 ? `${kpis.expiringLicenses} exp <60d` : `${kpis.schedMUnverified} unverified`}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Approved Formulations</span>
            <FlaskConical className="size-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {kpis.totalApprovals.toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] font-semibold text-muted-foreground">
              {kpis.segmentsCovered} segments
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Open PO Pipeline (₹)</span>
            <ClipboardList className="size-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-foreground">
            {formatINR(kpis.openPoValue)}
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground font-semibold">
            {kpis.openPoCount} active · {kpis.pendingMailCount} pending mail confirm
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-sm ${
            kpis.overdueCount > 0
              ? 'border-rose-500/60 bg-rose-50/60 dark:bg-rose-950/30'
              : 'border-emerald-500/40 bg-emerald-50/35 dark:bg-emerald-950/15'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Production Risk Radar</span>
            <AlertTriangle
              className={`size-4 ${kpis.overdueCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}
            />
          </div>
          <div className="mt-2 text-2xl font-extrabold">
            {kpis.overdueCount > 0 ? (
              <span className="text-rose-600 dark:text-rose-400">
                {kpis.overdueCount} Overdue
              </span>
            ) : (
              <span className="text-emerald-700 dark:text-emerald-400 text-lg">
                All On Track
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground font-semibold">
            60-day artwork-to-delivery monitor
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
        <ProformaPosTab
          manufacturers={manufacturers}
          approvals={approvals}
          purchaseOrders={purchaseOrders}
          poSchemaMissing={poSchemaMissing}
          stagedItems={stagedItems}
          onClearStagedForManufacturer={handleClearStagedForManufacturer}
          onRefreshOrders={() => void fetchData()}
          requestedSubView={requestedPoSubView}
          onSubViewConsumed={() => setRequestedPoSubView(null)}
        />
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
