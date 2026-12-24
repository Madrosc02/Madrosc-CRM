import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { usePurchaseVaultData } from '../hooks/usePurchaseVaultData';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  VendorTabId,
} from '../types/purchase';
import { getExpiryStatus } from '../utils/purchaseNormalization';
import { PurchaseHeaderBar } from '../components/purchase/PurchaseHeaderBar';
import { SharedPoBuilderModal } from '../components/purchase/SharedPoBuilderModal';
import { ApprovalFinderTab } from '../components/purchase/ApprovalFinderTab';
import { ManufacturersDirectoryTab } from '../components/purchase/ManufacturersDirectoryTab';
import { ExcelApprovalUploaderTab } from '../components/purchase/ExcelApprovalUploaderTab';
import { ManufacturerModal } from '../components/purchase/ManufacturerModal';
import { SingleApprovalModal } from '../components/purchase/SingleApprovalModal';
import { VendorCompareDrawer } from '../components/purchase/VendorCompareDrawer';
import { VendorDepartmentContactsModal } from '../components/purchase/VendorDepartmentContactsModal';

export const PurchaseVendorsPage: React.FC = () => {
  const {
    manufacturers,
    approvals,
    purchaseOrders,
    loading,
    schemaMissing,
    poSchemaMissing,
    stagedItems,
    stagedIds,
    activeOrdersCount,
    activeVendorsCount,
    fetchData,
    stageItem,
    clearStagedForManufacturer,
    clearAllStaged,
  } = usePurchaseVaultData();

  const [activeTab, setActiveTab] = useState<VendorTabId>('finder');
  const [finderMfgFilter, setFinderMfgFilter] = useState<string>('');
  const [uploaderMfgId, setUploaderMfgId] = useState<string>('');

  // Modals & Drawers
  const [mfgModalOpen, setMfgModalOpen] = useState(false);
  const [editingMfg, setEditingMfg] = useState<Manufacturer | null>(null);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [editingApproval, setEditingApproval] = useState<ManufacturerApprovalWithVendor | null>(
    null,
  );
  const [compareNormComp, setCompareNormComp] = useState<string | null>(null);
  const [deptContactsMfg, setDeptContactsMfg] = useState<Manufacturer | null>(null);

  // Shared Proforma PO Builder Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poModalMfgId, setPoModalMfgId] = useState<string | null>(null);

  const summary = useMemo(() => {
    const activeMfgs = manufacturers.filter((m) => m.is_active);
    const segmentSet = new Set<string>();
    let expiringAlerts = 0;
    for (const m of activeMfgs) {
      (m.segments || []).forEach((s) => segmentSet.add(s));
      const lic = getExpiryStatus(m.mfg_license_expiry, 60);
      const cert = getExpiryStatus(m.certification_expiry, 60);
      if (
        lic === 'expired' ||
        lic === 'expiring_soon' ||
        cert === 'expired' ||
        cert === 'expiring_soon' ||
        m.schedule_m_status !== 'Verified Compliant'
      ) {
        expiringAlerts += 1;
      }
    }
    for (const a of approvals) {
      if (a.segment) segmentSet.add(a.segment);
    }
    return {
      activePlants: activeMfgs.length,
      approvedFormulations: approvals.length,
      segmentsCovered: segmentSet.size,
      expiringAlerts,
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

  const compareItems = useMemo(() => {
    if (!compareNormComp) return [];
    return approvals.filter((a) => a.normalized_composition === compareNormComp);
  }, [approvals, compareNormComp]);

  const openPoBuilderForMfg = (mfgId?: string) => {
    setPoModalMfgId(mfgId || null);
    setPoModalOpen(true);
  };

  const TABS: {
    id: VendorTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'finder', label: 'Approval Finder & Rate Compare', icon: Search, badge: approvals.length },
    { id: 'manufacturers', label: 'Manufacturers Directory', icon: Building2, badge: activeVendorsCount },
    { id: 'uploader', label: 'Excel Approval Uploader', icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-5 pb-20">
      <PurchaseHeaderBar
        mode="vendors"
        activeOrdersCount={activeOrdersCount}
        vendorsCount={activeVendorsCount}
        approvalsCount={approvals.length}
        loading={loading}
        onRefresh={() => void fetchData()}
        onGeneratePo={() => openPoBuilderForMfg()}
        onAddManufacturer={() => {
          setEditingMfg(null);
          setMfgModalOpen(true);
        }}
      />

      {schemaMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required (Phase 7A)</p>
            <p className="mt-0.5">
              Run <code className="font-mono font-semibold">supabase/migrations/migration_phase7a_purchase_foundation.sql</code> in Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {/* Compact 4-Card Sourcing Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Active Plants</span>
            <Building2 className="size-4 text-slate-700" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-foreground tabular-nums">
            {summary.activePlants.toLocaleString('en-IN')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Approved Formulations</span>
            <FlaskConical className="size-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-foreground tabular-nums">
            {summary.approvedFormulations.toLocaleString('en-IN')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Segments Covered</span>
            <Layers className="size-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-foreground tabular-nums">
            {summary.segmentsCovered}
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 shadow-sm ${
            summary.expiringAlerts > 0
              ? 'border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-950/20'
              : 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>License / Schedule M Alerts</span>
            <AlertTriangle
              className={`size-4 ${summary.expiringAlerts > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
            />
          </div>
          <div
            className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
              summary.expiringAlerts > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {summary.expiringAlerts}
          </div>
        </div>
      </div>

      {/* Crisp 3-Tab Sub-Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-border pb-2">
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
                  ? 'bg-[#0F172A] text-white shadow-sm dark:bg-primary'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-muted-foreground dark:hover:bg-muted'
              }`}
            >
              <Icon className="size-3.5" />
              {t.label}
              {t.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700 dark:bg-muted'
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
          onStage={stageItem}
          onCompare={(normComp) => setCompareNormComp(normComp)}
          onAddSingle={() => {
            setEditingApproval(null);
            setApprovalModalOpen(true);
          }}
          onEditSingle={(item) => {
            setEditingApproval(item);
            setApprovalModalOpen(true);
          }}
          onOpenDeptContacts={(mfgId) => {
            const found = manufacturers.find((m) => m.id === mfgId) || null;
            if (found) setDeptContactsMfg(found);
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
          onOpenDeptContacts={(m) => setDeptContactsMfg(m)}
          onCreatePoForManufacturer={(mfgId) => openPoBuilderForMfg(mfgId)}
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

      {/* Floating PO Staging Tray Bar */}
      {stagedItems.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-2xl border border-blue-300 bg-white/95 dark:bg-card/95 backdrop-blur px-4 py-2.5 shadow-2xl">
          <ShoppingCart className="size-4 text-blue-600 shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-foreground whitespace-nowrap">
            {stagedItems.length} item{stagedItems.length === 1 ? '' : 's'} staged for PO
          </span>
          <button
            type="button"
            onClick={() => openPoBuilderForMfg()}
            className="rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Load in PO Builder
          </button>
          <button
            type="button"
            onClick={clearAllStaged}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
            title="Clear staging tray"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}

      {/* Shared Proforma PO Builder Modal */}
      <SharedPoBuilderModal
        isOpen={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        initialSubView="builder"
        initialManufacturerId={poModalMfgId}
        manufacturers={manufacturers}
        approvals={approvals}
        purchaseOrders={purchaseOrders}
        poSchemaMissing={poSchemaMissing}
        stagedItems={stagedItems}
        onClearStagedForManufacturer={clearStagedForManufacturer}
        onRefreshOrders={() => void fetchData()}
      />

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
        onStage={stageItem}
        onClose={() => setCompareNormComp(null)}
      />

      <VendorDepartmentContactsModal
        isOpen={Boolean(deptContactsMfg)}
        manufacturer={deptContactsMfg}
        onClose={() => setDeptContactsMfg(null)}
        onSaved={(updated) => {
          setDeptContactsMfg(updated);
          void fetchData();
        }}
      />
    </div>
  );
};

export default PurchaseVendorsPage;
