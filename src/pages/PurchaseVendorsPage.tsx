import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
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
import {
  ManufacturersDirectoryTab,
  type DirectoryComplianceFilter,
} from '../components/purchase/ManufacturersDirectoryTab';
import { ExcelApprovalUploaderTab } from '../components/purchase/ExcelApprovalUploaderTab';
import { ManufacturerModal } from '../components/purchase/ManufacturerModal';
import { SingleApprovalModal } from '../components/purchase/SingleApprovalModal';
import { VendorCompareDrawer } from '../components/purchase/VendorCompareDrawer';
import { VendorDepartmentContactsModal } from '../components/purchase/VendorDepartmentContactsModal';

export const PurchaseVendorsPage: React.FC = () => {
  const {
    manufacturers,
    approvals,
    exactApprovalsCount,
    approvalCountsByMfgId,
    vendorCountByNormComp,
    activeApprovalSegments,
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
  const [directoryComplianceFilter, setDirectoryComplianceFilter] =
    useState<DirectoryComplianceFilter>('all');
  const [refreshToken, setRefreshToken] = useState(0);

  // Modals & Drawers
  const [mfgModalOpen, setMfgModalOpen] = useState(false);
  const [editingMfg, setEditingMfg] = useState<Manufacturer | null>(null);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [editingApproval, setEditingApproval] = useState<ManufacturerApprovalWithVendor | null>(
    null,
  );
  const [compareNormComp, setCompareNormComp] = useState<string | null>(null);
  const [compareRemoteItems, setCompareRemoteItems] = useState<ManufacturerApprovalWithVendor[] | null>(null);
  const [deptContactsMfg, setDeptContactsMfg] = useState<Manufacturer | null>(null);

  // Shared Proforma PO Builder Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poModalMfgId, setPoModalMfgId] = useState<string | null>(null);

  const summary = useMemo(() => {
    const activeMfgs = manufacturers.filter((m) => m.is_active);
    const segmentSet = new Set<string>();
    let expiredLicenses = 0;
    let scheduleMPending = 0;
    for (const m of activeMfgs) {
      (m.segments || []).forEach((s) => segmentSet.add(s));
      const lic = getExpiryStatus(m.mfg_license_expiry, 60);
      const cert = getExpiryStatus(m.certification_expiry, 60);
      if (lic === 'expired' || cert === 'expired') {
        expiredLicenses += 1;
      }
      if (m.schedule_m_status !== 'Verified Compliant') {
        scheduleMPending += 1;
      }
    }
    activeApprovalSegments.forEach((s) => segmentSet.add(s));
    return {
      activePlants: activeMfgs.length,
      approvedFormulations: exactApprovalsCount,
      segmentsCovered: segmentSet.size,
      expiredLicenses,
      scheduleMPending,
    };
  }, [manufacturers, activeApprovalSegments, exactApprovalsCount]);

  // Fetch full vendor compare set directly from Supabase so comparison is never truncated
  useEffect(() => {
    if (!compareNormComp) {
      setCompareRemoteItems(null);
      return;
    }
    let cancelled = false;
    const loadCompare = async () => {
      try {
        const { data, error } = await supabase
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
          .eq('normalized_composition', compareNormComp)
          .limit(200);
        if (cancelled || error || !data) return;
        const mfgById = new Map(manufacturers.map((m) => [m.id, m]));
        setCompareRemoteItems(
          (data as ManufacturerApprovalWithVendor[]).map((a) => {
            const liveMfg = mfgById.get(a.manufacturer_id);
            if (!liveMfg || !a.manufacturer) return a;
            return {
              ...a,
              manufacturer: {
                ...a.manufacturer,
                department_contacts: liveMfg.department_contacts ?? [],
              },
            };
          }),
        );
      } catch {
        // Fallback to local approvals below
      }
    };
    void loadCompare();
    return () => {
      cancelled = true;
    };
  }, [compareNormComp, manufacturers]);

  const compareItems = useMemo(() => {
    if (!compareNormComp) return [];
    if (compareRemoteItems && compareRemoteItems.length > 0) return compareRemoteItems;
    return approvals.filter((a) => a.normalized_composition === compareNormComp);
  }, [approvals, compareNormComp, compareRemoteItems]);

  const handleRefreshAll = () => {
    void fetchData();
    setRefreshToken((t) => t + 1);
  };

  const openPoBuilderForMfg = (mfgId?: string) => {
    setPoModalMfgId(mfgId || null);
    setPoModalOpen(true);
  };

  const jumpToDirectoryCompliance = (filter: DirectoryComplianceFilter) => {
    setDirectoryComplianceFilter(filter);
    setActiveTab('manufacturers');
  };

  const TABS: {
    id: VendorTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }[] = [
    {
      id: 'finder',
      label: 'Approval Finder & Rate Compare',
      icon: Search,
      badge: exactApprovalsCount.toLocaleString('en-IN'),
    },
    {
      id: 'manufacturers',
      label: 'Manufacturers Directory',
      icon: Building2,
      badge: activeVendorsCount.toLocaleString('en-IN'),
    },
    { id: 'uploader', label: 'Excel Approval Uploader', icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-3.5 pb-20">
      <PurchaseHeaderBar
        mode="vendors"
        activeOrdersCount={activeOrdersCount}
        vendorsCount={activeVendorsCount}
        approvalsCount={exactApprovalsCount}
        loading={loading}
        onRefresh={handleRefreshAll}
        onGeneratePo={() => openPoBuilderForMfg()}
        onAddManufacturer={() => {
          setEditingMfg(null);
          setMfgModalOpen(true);
        }}
      />

      {schemaMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required (Phase 7A)</p>
            <p className="mt-0.5">
              Run <code className="font-mono font-semibold">supabase/migrations/migration_phase7a_purchase_foundation.sql</code> in Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {/* Calm Executive 4-Card KPI Strip (Neutral Hairlines + 2px Top Accents) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setDirectoryComplianceFilter('all');
            setActiveTab('manufacturers');
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Active Plants</span>
            <Building2 className="size-3.5 text-slate-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
              {summary.activePlants.toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">approved</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('finder')}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Formulations</span>
            <FlaskConical className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
              {summary.approvedFormulations.toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">live DB</span>
          </div>
        </button>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-400" />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Segments Covered</span>
            <Layers className="size-3.5 text-[#1D4ED8] dark:text-blue-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
              {summary.segmentsCovered}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">categories</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            jumpToDirectoryCompliance(
              summary.expiredLicenses > 0 ? 'expired' : summary.scheduleMPending > 0 ? 'schedule_m_pending' : 'all',
            )
          }
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left shadow-xs hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer"
        >
          <div
            className={`absolute inset-x-0 top-0 h-[2px] ${
              summary.expiredLicenses > 0
                ? 'bg-[#BE123C]'
                : summary.scheduleMPending > 0
                  ? 'bg-amber-500'
                  : 'bg-emerald-600'
            }`}
          />
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Compliance Health</span>
            {summary.expiredLicenses > 0 ? (
              <AlertTriangle className="size-3.5 text-rose-600" />
            ) : (
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span
              className={`text-xl font-bold leading-tight ${
                summary.expiredLicenses > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.expiredLicenses > 0 ? `${summary.expiredLicenses} Expired` : '0 Expired'}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-400 tabular-nums">
            {summary.scheduleMPending > 0
              ? `${summary.scheduleMPending} Schedule M pending →`
              : 'All plants Schedule M verified'}
          </p>
        </button>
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
              onClick={() => {
                setActiveTab(t.id);
                if (t.id === 'manufacturers') {
                  setDirectoryComplianceFilter('all');
                }
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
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
          manufacturers={manufacturers}
          approvalCountsByMfgId={approvalCountsByMfgId}
          vendorCountByNormComp={vendorCountByNormComp}
          activeApprovalSegments={activeApprovalSegments}
          selectedManufacturerId={finderMfgFilter}
          onSelectManufacturer={setFinderMfgFilter}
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
          onUploadForManufacturer={(mfgId) => {
            setUploaderMfgId(mfgId);
            setActiveTab('uploader');
          }}
          onCreatePoForManufacturer={(mfgId) => openPoBuilderForMfg(mfgId)}
          refreshToken={refreshToken}
          loadingParent={loading}
        />
      )}

      {activeTab === 'manufacturers' && (
        <ManufacturersDirectoryTab
          manufacturers={manufacturers}
          approvalCounts={approvalCountsByMfgId}
          initialComplianceFilter={directoryComplianceFilter}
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
          onUploadComplete={() => handleRefreshAll()}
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
        onRefreshOrders={() => handleRefreshAll()}
      />

      {/* Modals & Drawers */}
      <ManufacturerModal
        isOpen={mfgModalOpen}
        editing={editingMfg}
        onClose={() => setMfgModalOpen(false)}
        onSaved={(saved) => {
          setUploaderMfgId((prev) => prev || saved.id);
          handleRefreshAll();
        }}
      />

      <SingleApprovalModal
        isOpen={approvalModalOpen}
        manufacturers={manufacturers}
        editing={editingApproval}
        defaultManufacturerId={finderMfgFilter}
        onClose={() => setApprovalModalOpen(false)}
        onSaved={() => handleRefreshAll()}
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
          handleRefreshAll();
        }}
      />
    </div>
  );
};

export default PurchaseVendorsPage;
