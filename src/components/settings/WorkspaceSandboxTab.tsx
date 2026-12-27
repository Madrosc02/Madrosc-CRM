import React from 'react';
import { AlertTriangle, CheckCircle2, Database, FlaskConical, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { isValidGstin } from '../../lib/partnerMetadata';
import { loadPcdProductOverrides } from '../../lib/pcdUnitEconomics';
import type { EnterpriseSettings } from '../../lib/workspace';
import type { Customer, Invoice, Payment, Product } from '../../types';

interface WorkspaceSandboxTabProps {
  settings: EnterpriseSettings;
  isDemoMode: boolean;
  customers: Customer[];
  salesCount?: number;
  products: Product[];
  invoices: Invoice[];
  payments: Payment[];
  onToggleDemoMode: () => void;
  onResetDemoData: () => void;
  onJumpToTab: (tab: 'company' | 'targets') => void;
}

export const WorkspaceSandboxTab: React.FC<WorkspaceSandboxTabProps> = ({
  settings,
  isDemoMode,
  customers,
  salesCount = 0,
  products,
  invoices,
  payments,
  onToggleDemoMode,
  onResetDemoData,
  onJumpToTab,
}) => {
  const { user } = useAuth();
  const isOwnerSuperAdmin = user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com';
  const overrides = loadPcdProductOverrides();

  const companyStatutoryReady =
    Boolean(settings.company.legalCompanyName.trim()) &&
    isValidGstin(settings.company.gstin) &&
    Boolean(settings.company.dl20bNumber.trim()) &&
    Boolean(settings.company.dl21bNumber.trim()) &&
    Boolean(settings.company.bankAccountNumber.trim());

  const execQuotasReady =
    settings.targets.executiveMatrix.length > 0 &&
    settings.targets.executiveMatrix.every((e) => e.monthlyTarget > 0);

  const activeProducts = products.filter((p) => p.status !== 'Inactive');
  const skusWithValidCosts = activeProducts.filter((p) => {
    const ov = overrides[p.id];
    const ptr = ov?.ptr ?? p.purchaseRate ?? 0;
    const landing = ov?.landingCost ?? ptr * 0.68;
    return ptr > 0 && landing > 0;
  }).length;
  const skuCostsReady = activeProducts.length > 0 && skusWithValidCosts === activeProducts.length;

  const liveDataReady = !isDemoMode && customers.length > 0;

  const checks = [
    {
      id: 'statutory',
      title: 'Company Statutory Details',
      ready: companyStatutoryReady,
      detail: companyStatutoryReady
        ? `GSTIN ${settings.company.gstin} · DL 20B/21B & Bank verified`
        : 'Complete 15-digit GSTIN, Form 20B/21B numbers, and Bank A/C in Tab 1',
      actionLabel: companyStatutoryReady ? 'Review Company' : 'Configure Company',
      onAction: () => onJumpToTab('company'),
    },
    {
      id: 'quotas',
      title: 'Executive Quotas',
      ready: execQuotasReady,
      detail: execQuotasReady
        ? `${settings.targets.executiveMatrix.length} executive(s) configured`
        : 'Assign monthly quotas > ₹0 for all active executives in Targets & Seasonal Pace',
      actionLabel: 'Edit Quotas',
      onAction: () => onJumpToTab('targets'),
    },
    {
      id: 'sku-costs',
      title: 'SKU Rate & Cost Baselines',
      ready: skuCostsReady,
      detail: `${skusWithValidCosts} of ${activeProducts.length} active SKUs have Rate & internal cost floors configured`,
      actionLabel: undefined,
      onAction: undefined,
    },
    {
      id: 'live-data',
      title: 'Live Supabase Data Status',
      ready: liveDataReady,
      detail: isDemoMode
        ? 'Currently previewing Demo Sandbox dataset — switch back to Live Data for production'
        : `Connected to live Supabase · ${customers.length} partners, ${salesCount} sales, ${invoices.length} invoices, ${payments.length} receipts`,
      actionLabel: isDemoMode && isOwnerSuperAdmin ? 'Switch to Live' : undefined,
      onAction: isDemoMode && isOwnerSuperAdmin ? onToggleDemoMode : undefined,
    },
  ];

  const readyCount = checks.filter((c) => c.ready).length;

  return (
    <div className="space-y-6">
      {/* Preserved Demo Showcase Workspace Card — Super Admin Owner Only */}
      {isOwnerSuperAdmin && (
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4 flex items-center gap-2.5">
          <FlaskConical className="h-5 w-5 text-amber-500" />
          <div>
            <h3 className="text-base font-bold text-foreground">Demo Showcase Workspace</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Safely preview every CRM module using sample pharma data without touching your live Supabase records.
            </p>
          </div>
        </div>

        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-foreground">
              Status:{' '}
              <span
                className={
                  isDemoMode
                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                    : 'text-emerald-600 dark:text-emerald-400 font-bold'
                }
              >
                {isDemoMode ? 'Demo Mode Active' : 'Live Database Mode'}
              </span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Includes 12 sample clients, 8 pharma SKUs, 32 sales transactions, invoices, payments, remarks, and tasks.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {isDemoMode && (
              <button
                type="button"
                onClick={onResetDemoData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reset Sample Data
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDemoMode}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer transition-colors ${
                isDemoMode
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-[#0F4C81] hover:bg-[#0A3761]'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {isDemoMode ? 'Switch Back to Live Data' : 'Enable Demo Data'}
            </button>
          </div>
        </div>
      </section>
      )}

      {/* Live Production Readiness Checklist */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-base font-bold text-foreground">
                Operational Data Readiness
              </h3>
              <p className="text-xs text-muted-foreground">
                Checks operational prerequisites (SKU costs, team quotas &amp; live DB) beyond company profile setup.
              </p>
            </div>
          </div>

          <span
            className={`rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
              readyCount === checks.length
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {readyCount} / {checks.length} Ready
          </span>
        </div>

        <div className="divide-y divide-border">
          {checks.map((chk) => (
            <div
              key={chk.id}
              className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/20"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                {chk.ready ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{chk.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{chk.detail}</p>
                </div>
              </div>

              {chk.actionLabel && chk.onAction && (
                <button
                  type="button"
                  onClick={chk.onAction}
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-primary hover:bg-muted cursor-pointer shrink-0"
                >
                  {chk.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
