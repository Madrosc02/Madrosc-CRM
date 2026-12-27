import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Database, ExternalLink, FileSpreadsheet, GitMerge, RotateCcw, ShieldCheck } from 'lucide-react';
import { DEFAULT_ENTERPRISE_SETTINGS, type EnterpriseSettings } from '../../lib/workspace';

interface MargErpSyncTabProps {
  margSync: EnterpriseSettings['margSync'];
  auditCounts: {
    customers: number;
    sales?: number;
    invoices: number;
    products: number;
    payments: number;
    lastSyncedAt: string | null;
  };
  onChange: (next: EnterpriseSettings['margSync']) => void;
}

export const MargErpSyncTab: React.FC<MargErpSyncTabProps> = ({
  margSync,
  auditCounts,
  onChange,
}) => {
  const navigate = useNavigate();
  const updateSalesCol = (
    field: keyof EnterpriseSettings['margSync']['salesRegisterPreset'],
    val: string,
  ) => {
    onChange({
      ...margSync,
      salesRegisterPreset: { ...margSync.salesRegisterPreset, [field]: val },
    });
  };

  const updatePartyCol = (
    field: keyof EnterpriseSettings['margSync']['partyLedgerPreset'],
    val: string,
  ) => {
    onChange({
      ...margSync,
      partyLedgerPreset: { ...margSync.partyLedgerPreset, [field]: val },
    });
  };

  const updateStockCol = (
    field: keyof EnterpriseSettings['margSync']['stockBatchPreset'],
    val: string,
  ) => {
    onChange({
      ...margSync,
      stockBatchPreset: { ...margSync.stockBatchPreset, [field]: val },
    });
  };

  return (
    <div className="space-y-6">
      {/* Live Import Audit Summary */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-primary" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Marg ERP Import Audit Summary</h3>
              <p className="text-xs text-muted-foreground">
                Live synchronized record counts backed by Supabase and Marg ERP CSV pipelines.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Last Sync: {auditCounts.lastSyncedAt ? new Date(auditCounts.lastSyncedAt).toLocaleString('en-IN') : 'Active'}
          </span>
        </div>

        <div className="p-5 grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
              Franchise Partners
            </span>
            <span className="text-lg font-bold text-foreground tabular-nums mt-0.5 block">
              {auditCounts.customers}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
              Sales Synced
            </span>
            <span className="text-lg font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums mt-0.5 block">
              {auditCounts.sales ?? 0}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
              GST Invoices
            </span>
            <span className="text-lg font-bold text-foreground tabular-nums mt-0.5 block">
              {auditCounts.invoices}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
              Catalog SKUs
            </span>
            <span className="text-lg font-bold text-foreground tabular-nums mt-0.5 block">
              {auditCounts.products}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
              Payment Receipts
            </span>
            <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5 block">
              {auditCounts.payments}
            </span>
          </div>
        </div>
        <div className="px-5 pb-4 flex justify-end">
          <button
            type="button"
            onClick={() => navigate('/marg-sync')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:bg-slate-50 cursor-pointer"
          >
            <ExternalLink className="size-3.5" />
            Open Marg Daily Sync
          </button>
        </div>
      </section>

      {/* Deduplication Toggles */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
          <GitMerge className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Deduplication &amp; Reconciliation Rules</h3>
            <p className="text-xs text-muted-foreground">
              Prevents duplicate invoices or duplicate franchise party creation during bulk Marg ERP CSV uploads.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-3">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/20 p-4 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-foreground block">
                Match by Invoice # + FY
              </span>
              <span className="text-xs text-muted-foreground">
                Skips or updates existing tax invoices matching normalized Invoice Number within the same Indian Financial Year.
              </span>
            </div>
            <input
              type="checkbox"
              checked={margSync.matchByInvoiceAndFy}
              onChange={(e) => onChange({ ...margSync, matchByInvoiceAndFy: e.target.checked })}
              className="h-5 w-5 rounded border-input accent-primary cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/20 p-4 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-foreground block">
                Match Partners by GSTIN / Mobile
              </span>
              <span className="text-xs text-muted-foreground">
                Links imported ledger rows to existing franchise partners by 15-digit GSTIN or 10-digit WhatsApp/Mobile number before name matching.
              </span>
            </div>
            <input
              type="checkbox"
              checked={margSync.matchPartnersByGstinOrMobile}
              onChange={(e) =>
                onChange({ ...margSync, matchPartnersByGstinOrMobile: e.target.checked })
              }
              className="h-5 w-5 rounded border-input accent-primary cursor-pointer shrink-0"
            />
          </label>
        </div>
      </section>

      {/* Configurable Field-Mapping Presets */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Marg ERP CSV Column Mapping Presets
              </h3>
              <p className="text-xs text-muted-foreground">
                Configure expected CSV header names exported from Marg ERP 9+.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...margSync,
                  salesRegisterPreset: { ...DEFAULT_ENTERPRISE_SETTINGS.margSync.salesRegisterPreset },
                  partyLedgerPreset: { ...DEFAULT_ENTERPRISE_SETTINGS.margSync.partyLedgerPreset },
                  stockBatchPreset: { ...DEFAULT_ENTERPRISE_SETTINGS.margSync.stockBatchPreset },
                })
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Defaults
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              3 Presets
            </span>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Sales Register */}
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
              1. Sales Register CSV
            </h4>
            {(
              [
                ['invoiceCol', 'Invoice # Column'],
                ['dateCol', 'Invoice Date Column'],
                ['partyCol', 'Party Name Column'],
                ['gstinCol', 'Party GSTIN Column'],
                ['taxableCol', 'Taxable Value Column'],
                ['gstCol', 'GST Amount Column'],
                ['netAmountCol', 'Bill Total Column'],
                ['lrCol', 'Transport LR # Column'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                  {label}
                </label>
                <input
                  type="text"
                  value={margSync.salesRegisterPreset[key]}
                  onChange={(e) => updateSalesCol(key, e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono text-foreground"
                />
              </div>
            ))}
          </div>

          {/* Party Ledger */}
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              2. Party Ledger CSV
            </h4>
            {(
              [
                ['partyCol', 'Account Name Column'],
                ['gstinCol', 'GSTIN Column'],
                ['dl20bCol', 'DL Form 20B Column'],
                ['dl21bCol', 'DL Form 21B Column'],
                ['mobileCol', 'Mobile / Phone Column'],
                ['stateCol', 'State Column'],
                ['openingBalCol', 'Opening Balance Column'],
                ['closingBalCol', 'Closing Balance Column'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                  {label}
                </label>
                <input
                  type="text"
                  value={margSync.partyLedgerPreset[key]}
                  onChange={(e) => updatePartyCol(key, e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono text-foreground"
                />
              </div>
            ))}
          </div>

          {/* Stock & Batch Expiry */}
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              3. Stock &amp; Batch Expiry CSV
            </h4>
            {(
              [
                ['brandCol', 'Brand / Item Name Column'],
                ['batchCol', 'Batch No Column'],
                ['expiryCol', 'Expiry Date Column'],
                ['mrpCol', 'MRP Column'],
                ['ptrCol', 'Rate Column'],
                ['stockBoxesCol', 'Closing Stock Boxes Column'],
                ['hsnCol', 'HSN Code Column'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                  {label}
                </label>
                <input
                  type="text"
                  value={margSync.stockBatchPreset[key]}
                  onChange={(e) => updateStockCol(key, e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono text-foreground"
                />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
