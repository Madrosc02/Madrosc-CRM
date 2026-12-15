import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FlaskConical,
  MessageSquareText,
  Save,
  ShieldAlert,
  Target,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { getAvailableExecutives } from '../lib/partnerMetadata';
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
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'company',
    label: 'Company & Compliance',
    subtitle: 'Legal entity, GSTIN, DL 20B/21B & Bank',
    icon: Building2,
  },
  {
    id: 'targets',
    label: 'Targets & Seasonal Pace',
    subtitle: 'FY quotas, seasonal weights & team goals',
    icon: Target,
  },
  {
    id: 'guardrails',
    label: 'Commercial Guardrails',
    subtitle: 'Margin floors, credit gate & churn tiers',
    icon: ShieldAlert,
  },
  {
    id: 'marg-sync',
    label: 'Marg ERP & Data Sync',
    subtitle: 'CSV mapping presets & deduplication',
    icon: FileSpreadsheet,
  },
  {
    id: 'templates',
    label: 'Communication Templates',
    subtitle: 'WhatsApp & Email merge-tag studio',
    icon: MessageSquareText,
  },
  {
    id: 'sandbox',
    label: 'Workspace & Sandbox',
    subtitle: 'Demo toggle & production readiness',
    icon: FlaskConical,
  },
];

const SettingsPage: React.FC = () => {
  const {
    customers,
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

  const updateSettingsSection = <K extends keyof EnterpriseSettings>(
    key: K,
    value: EnterpriseSettings[K],
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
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
    <div className="min-h-full w-full max-w-[1600px] mx-auto px-4 sm:px-6 pb-10">
      {/* Sticky Top Control Center Header */}
      <div className="sticky top-14 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-4 mb-6 border-b border-border bg-background/95 backdrop-blur flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Enterprise Control Center
            </h1>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
              {settings.company.legalCompanyName} · {settings.company.editionLabel}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Centralized statutory compliance, FY targets, pricing guardrails, Marg ERP presets &amp; communication templates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasUnsavedChanges ? (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              Unsaved changes
            </span>
          ) : lastSavedAt ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Saved at {lastSavedAt}
            </span>
          ) : null}

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-4 py-2.5 text-xs font-bold text-primary-foreground shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {isSaving ? 'Saving All Changes…' : 'Save All Changes'}
          </button>
        </div>
      </div>

      {/* Full-Width Two-Column Layout: Sticky Left Rail + Spacious Configuration Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-6 items-start">
        {/* Sticky Left Settings Navigation Rail */}
        <aside aria-label="Settings navigation" className="lg:sticky lg:top-36">
          <nav className="rounded-xl border border-border bg-card p-2 shadow-2xs space-y-1">
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full flex items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-foreground hover:bg-muted/70'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      isActive ? 'text-primary-foreground' : 'text-muted-foreground'
                    }`}
                  />
                  <div className="min-w-0">
                    <span className="text-xs font-bold block leading-tight">{tab.label}</span>
                    <span
                      className={`text-[11px] block mt-0.5 leading-snug ${
                        isActive ? 'text-primary-foreground/85' : 'text-muted-foreground'
                      }`}
                    >
                      {tab.subtitle}
                    </span>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Spacious Configuration Panel */}
        <main className="min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h2 className="text-lg font-bold text-foreground">{activeNavMeta.label}</h2>
              <p className="text-xs text-muted-foreground">{activeNavMeta.subtitle}</p>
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
              products={products}
              invoices={invoices}
              payments={allPayments}
              onToggleDemoMode={toggleDemoMode}
              onResetDemoData={resetDemoData}
              onJumpToTab={(tab) => setActiveTab(tab)}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default SettingsPage;
