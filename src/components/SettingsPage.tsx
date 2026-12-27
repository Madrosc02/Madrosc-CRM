import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FlaskConical,
  MessageSquareText,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Target,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { getAvailableExecutives, isValidGstin } from '../lib/partnerMetadata';
import {
  getEnterpriseSettings,
  mergeEnterpriseSettings,
  type EnterpriseSettings,
} from '../lib/workspace';
import type { MessageTemplate } from '../types';
import { CommercialGuardrailsTab } from './settings/CommercialGuardrailsTab';
import { CommunicationTemplatesTab } from './settings/CommunicationTemplatesTab';
import { CompanyComplianceTab } from './settings/CompanyComplianceTab';
import { MargErpSyncTab } from './settings/MargErpSyncTab';
import { TargetsSeasonalTab } from './settings/TargetsSeasonalTab';
import { WorkspaceSandboxTab } from './settings/WorkspaceSandboxTab';

type SettingsTabId =
  | 'company'
  | 'targets'
  | 'guardrails'
  | 'marg-sync'
  | 'templates'
  | 'sandbox';

const NAV_TABS: {
  id: SettingsTabId;
  label: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'company',
    label: 'Company & Compliance',
    subtitle: 'Legal entity, GSTIN, DL 20B/21B & Bank',
    keywords: 'company address phone email gstin fssai license 20b 21b bank ifsc upi logo stamp',
    icon: Building2,
  },
  {
    id: 'targets',
    label: 'Targets & Seasonal Pace',
    subtitle: 'FY quotas, seasonal weights & team goals',
    keywords: 'target quota revenue fy seasonal weights executive team goal',
    icon: Target,
  },
  {
    id: 'guardrails',
    label: 'Commercial Guardrails',
    subtitle: 'Margin floors, credit gate & churn tiers',
    keywords: 'margin floor credit limit days overdue hold dl dispatch churn',
    icon: ShieldAlert,
  },
  {
    id: 'marg-sync',
    label: 'Marg ERP & Data Sync',
    subtitle: 'CSV mapping presets & deduplication',
    keywords: 'marg erp csv import mapping sync deduplication',
    icon: FileSpreadsheet,
  },
  {
    id: 'templates',
    label: 'Communication Templates',
    subtitle: 'WhatsApp & Email merge-tag studio',
    keywords: 'whatsapp email template message merge tag reminder',
    icon: MessageSquareText,
  },
  {
    id: 'sandbox',
    label: 'Workspace & Sandbox',
    subtitle: 'Demo toggle & production readiness',
    keywords: 'demo sandbox reset workspace production readiness',
    icon: FlaskConical,
  },
];

const SettingsPage: React.FC = () => {
  const {
    customers,
    sales,
    products,
    invoices,
    allPayments,
    lastSyncedAt,
    userSettings,
    messageTemplates,
    updateSettings,
    saveMessageTemplates,
    isDemoMode,
    toggleDemoMode,
    resetDemoData,
  } = useApp();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTabId>('company');
  const [navSearch, setNavSearch] = useState('');
  const [settings, setSettings] = useState<EnterpriseSettings>(() => getEnterpriseSettings());
  const [editableTemplates, setEditableTemplates] = useState<MessageTemplate[]>(
    () => messageTemplates,
  );
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);

  useEffect(() => {
    if (!userSettings || hasUnsavedChanges) return;
    setSettings((prev) => {
      const merged = mergeEnterpriseSettings(userSettings.enterpriseSettings || prev);
      if (Number.isFinite(userSettings.monthlyRevenueTarget) && userSettings.monthlyRevenueTarget > 0) {
        merged.targets.monthlyRevenueTarget = userSettings.monthlyRevenueTarget;
      }
      return merged;
    });
  }, [userSettings, hasUnsavedChanges]);

  useEffect(() => {
    if (!hasUnsavedChanges && messageTemplates.length > 0) {
      setEditableTemplates(messageTemplates);
    }
  }, [messageTemplates, hasUnsavedChanges]);

  // Live Enterprise Setup Readiness Checklist
  const readiness = useMemo(() => {
    const c = settings.company;
    const checks = [
      {
        id: 'identity',
        label: 'HQ Profile',
        ok: Boolean(c.legalCompanyName.trim() && c.officeAddress.trim() && c.officialPhone.trim()),
        tab: 'company' as SettingsTabId,
      },
      {
        id: 'gstin',
        label: 'GSTIN',
        ok: isValidGstin(c.gstin),
        tab: 'company' as SettingsTabId,
      },
      {
        id: 'dl',
        label: 'DL 20B/21B',
        ok: Boolean(c.dl20bNumber.trim() && c.dl21bNumber.trim()),
        tab: 'company' as SettingsTabId,
      },
      {
        id: 'bank',
        label: 'Bank / UPI',
        ok: Boolean(c.bankName.trim() && (c.bankAccountNumber.trim() || c.upiId.trim())),
        tab: 'company' as SettingsTabId,
      },
      {
        id: 'logo',
        label: 'Logo / Stamp',
        ok: Boolean(c.logoDataUrl),
        tab: 'company' as SettingsTabId,
      },
      {
        id: 'target',
        label: 'FY Target',
        ok: Number(settings.targets.monthlyRevenueTarget) > 0,
        tab: 'targets' as SettingsTabId,
      },
    ];
    const doneCount = checks.filter((x) => x.ok).length;
    const pct = Math.round((doneCount / checks.length) * 100);
    const missing = checks.filter((x) => !x.ok);
    const companyReady = checks
      .filter((x) => x.tab === 'company' && x.id !== 'logo')
      .every((x) => x.ok);
    return { checks, doneCount, total: checks.length, pct, missing, companyReady };
  }, [settings]);

  const tabStatusDot = (id: SettingsTabId): 'ok' | 'warn' | 'neutral' => {
    if (id === 'company') return readiness.companyReady ? 'ok' : 'warn';
    if (id === 'targets') return settings.targets.monthlyRevenueTarget > 0 ? 'ok' : 'warn';
    if (id === 'templates') return editableTemplates.length > 0 ? 'ok' : 'neutral';
    return 'neutral';
  };

  const filteredNavTabs = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return NAV_TABS;
    return NAV_TABS.filter((t) =>
      `${t.label} ${t.subtitle} ${t.keywords}`.toLowerCase().includes(q),
    );
  }, [navSearch]);

  const updateSettingsSection = <K extends keyof EnterpriseSettings>(
    key: K,
    value: EnterpriseSettings[K],
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
  };

  const handleDiscard = () => {
    if (userSettings) {
      const merged = mergeEnterpriseSettings(userSettings.enterpriseSettings || getEnterpriseSettings());
      if (Number.isFinite(userSettings.monthlyRevenueTarget) && userSettings.monthlyRevenueTarget > 0) {
        merged.targets.monthlyRevenueTarget = userSettings.monthlyRevenueTarget;
      }
      setSettings(merged);
    } else {
      setSettings(getEnterpriseSettings());
    }
    setEditableTemplates(messageTemplates);
    setHasUnsavedChanges(false);
    addToast('Reverted unsaved changes.', 'info');
  };

  const handleSaveAll = async () => {
    const seasonalSum =
      settings.targets.seasonalWeights.days1to10Pct +
      settings.targets.seasonalWeights.days11to20Pct +
      settings.targets.seasonalWeights.days21toEndPct;

    if (seasonalSum !== 100) {
      setActiveTab('targets');
      addToast(
        `Seasonal pacing weights must sum to 100% (currently ${seasonalSum}%).`,
        'error',
      );
      return;
    }

    if (
      !Number.isFinite(settings.targets.monthlyRevenueTarget) ||
      settings.targets.monthlyRevenueTarget < 0
    ) {
      setActiveTab('targets');
      addToast('Please enter a valid non-negative Monthly Revenue Target.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      await updateSettings(settings.targets.monthlyRevenueTarget, settings);
      await saveMessageTemplates(editableTemplates);
      setHasUnsavedChanges(false);
      setLastSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      addToast('All enterprise settings & templates saved to workspace.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to save settings. Please try again.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const activeNavMeta = NAV_TABS.find((t) => t.id === activeTab) || NAV_TABS[0];

  return (
    <div className="min-h-full w-full max-w-[1600px] mx-auto pb-20">
      {/* Solid Opaque Sticky Top Control Bar (top-0 inside unified <main> — zero float/overlap!) */}
      <header className="sticky top-0 z-20 -mx-4 md:-mx-6 px-4 md:px-6 py-3 mb-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-[0_1px_4px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                Enterprise Control Center
              </h1>
              <span className="rounded-full border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/50 px-2.5 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                {settings.company.legalCompanyName || 'Company Name'} · {settings.company.editionLabel || 'Enterprise'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums border ${
                  readiness.pct === 100
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {readiness.pct === 100 ? (
                  <CheckCircle2 className="size-3" />
                ) : (
                  <AlertTriangle className="size-3" />
                )}
                {readiness.doneCount}/{readiness.total} Profile Ready ({readiness.pct}%)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Statutory compliance, FY targets, commercial guardrails, Marg ERP presets &amp; message templates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasUnsavedChanges ? (
              <>
                <span className="rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Unsaved changes
                </span>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleDiscard}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                  Discard
                </button>
              </>
            ) : lastSavedAt ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved {lastSavedAt}
              </span>
            ) : null}

            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveAll()}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-60 cursor-pointer ${
                hasUnsavedChanges
                  ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                  : 'bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>

        {/* Compact Readiness Progress Strip when items are missing */}
        {readiness.missing.length > 0 && (
          <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px]">
            <div className="h-1.5 w-28 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
              <div
                className="h-full rounded-full bg-amber-500 transition-all"
                style={{ width: `${readiness.pct}%` }}
              />
            </div>
            <span className="text-slate-500 dark:text-slate-400 font-medium">Missing before live Proformas:</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {readiness.missing.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveTab(m.tab)}
                  className="rounded-md border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/35 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                >
                  + {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Two-Column Enterprise Layout: Clean Sticky Rail + Spacious Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Navigation Rail (Pinned neatly below the top-0 header!) */}
        <aside aria-label="Settings navigation" className="lg:sticky lg:top-[116px] space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Jump to setting..."
              className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] pl-8 pr-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <nav className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-1.5 shadow-xs space-y-0.5">
            {filteredNavTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const status = tabStatusDot(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs'
                      : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      isActive ? 'text-blue-200' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold leading-tight truncate">{tab.label}</span>
                      {status !== 'neutral' && (
                        <span
                          title={status === 'ok' ? 'Configured' : 'Action recommended'}
                          className={`size-1.5 rounded-full shrink-0 ${
                            status === 'ok'
                              ? isActive ? 'bg-emerald-300' : 'bg-emerald-500'
                              : isActive ? 'bg-amber-300' : 'bg-amber-500'
                          }`}
                        />
                      )}
                    </div>
                    <span
                      className={`text-[10.5px] block mt-0.5 leading-snug ${
                        isActive ? 'text-slate-300 dark:text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tab.subtitle}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredNavTabs.length === 0 && (
              <p className="px-3 py-4 text-center text-[11px] text-slate-400">
                No matching sections.
              </p>
            )}
          </nav>
        </aside>

        {/* Right Spacious Configuration Panel */}
        <section className="min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                {activeNavMeta.label}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{activeNavMeta.subtitle}</p>
            </div>
          </div>

          {activeTab === 'company' && (
            <CompanyComplianceTab
              company={settings.company}
              onChange={(next) => updateSettingsSection('company', next)}
            />
          )}

          {activeTab === 'targets' && (
            <TargetsSeasonalTab
              targets={settings.targets}
              availableOwners={availableOwners}
              onChange={(next) => updateSettingsSection('targets', next)}
            />
          )}

          {activeTab === 'guardrails' && (
            <CommercialGuardrailsTab
              guardrails={settings.guardrails}
              onChange={(next) => updateSettingsSection('guardrails', next)}
            />
          )}

          {activeTab === 'marg-sync' && (
            <MargErpSyncTab
              margSync={settings.margSync}
              auditCounts={{
                customers: customers.length,
                sales: sales.length,
                invoices: invoices.length,
                products: products.length,
                payments: allPayments.length,
                lastSyncedAt,
              }}
              onChange={(next) => updateSettingsSection('margSync', next)}
            />
          )}

          {activeTab === 'templates' && (
            <CommunicationTemplatesTab
              templates={editableTemplates}
              customers={customers}
              sampleCustomer={customers[0]}
              sampleInvoices={invoices}
              onChange={(next) => {
                setEditableTemplates(next);
                setHasUnsavedChanges(true);
              }}
            />
          )}

          {activeTab === 'sandbox' && (
            <WorkspaceSandboxTab
              settings={settings}
              isDemoMode={isDemoMode}
              customers={customers}
              salesCount={sales.length}
              products={products}
              invoices={invoices}
              payments={allPayments}
              onToggleDemoMode={toggleDemoMode}
              onResetDemoData={resetDemoData}
              onJumpToTab={(tab) => setActiveTab(tab)}
            />
          )}
        </section>
      </div>
    </div>
  );
};

export default SettingsPage;
