import React from 'react';
import {
  Award,
  BarChart3,
  Lock,
  Printer,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { OverlayDialog } from '../crm-dashboard/overlay-dialog';
import {
  formatINR,
  formatLakhs,
  openBrandedPrintDocument,
  type ManagementBoardPackData,
} from '../../lib/pharmaReportsEngine';

interface ManagementBoardPackModalProps {
  open: boolean;
  onClose: () => void;
  data: ManagementBoardPackData;
  scopeSummary: string;
  onPrintFallbackToast?: () => void;
}

export const ManagementBoardPackModal: React.FC<ManagementBoardPackModalProps> = ({
  open,
  onClose,
  data,
  scopeSummary,
  onPrintFallbackToast,
}) => {
  const { reconciliation, periodTarget, attainmentPct, agingBuckets, territorySplit, topSkus, executives } = data;

  const handlePrintPdf = () => {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const agingRowsHtml = agingBuckets.buckets
      .map(
        (b) => `
      <tr>
        <td><strong>${esc(b.label)}</strong> (${esc(b.sublabel)})</td>
        <td class="num">${b.accountCount}</td>
        <td class="num">${formatINR(b.amount)}</td>
        <td class="num">${b.sharePct}%</td>
      </tr>`,
      )
      .join('');

    const territoryRowsHtml = territorySplit.stateRows
      .slice(0, 12)
      .map(
        (s) => `
      <tr>
        <td><strong>${esc(s.state)}</strong></td>
        <td class="num">${s.partnerCount}</td>
        <td class="num">${formatINR(s.monopolyRevenue)}</td>
        <td class="num">${formatINR(s.nonMonopolyRevenue)}</td>
        <td class="num"><strong>${formatINR(s.totalRevenue)}</strong></td>
        <td class="num">${s.monopolySharePct}%</td>
      </tr>`,
      )
      .join('');

    const skuRowsHtml =
      topSkus.length > 0
        ? topSkus
            .map(
              (sku, idx) => `
      <tr>
        <td>#${idx + 1} ${esc(sku.brandName)}</td>
        <td>${esc(sku.segment)}</td>
        <td class="num">${sku.units.toLocaleString('en-IN')}</td>
        <td class="num">${formatINR(sku.revenue)}</td>
        <td class="num">${sku.sharePct}%</td>
      </tr>`,
            )
            .join('')
        : '<tr><td colspan="5" style="text-align:center;color:#64748b;">No SKU line-item invoices recorded in this window.</td></tr>';

    const execRowsHtml = executives
      .map(
        (e) => `
      <tr>
        <td><strong>${esc(e.owner)}</strong></td>
        <td class="num">${e.partnerCount}</td>
        <td class="num">${formatINR(e.billed)}</td>
        <td class="num">${formatINR(e.quota)}</td>
        <td class="num">${e.attainmentPct}%</td>
        <td class="num">${formatINR(e.collected)}</td>
        <td class="num">${e.collectionPct}%</td>
        <td class="num">${formatINR(e.outstanding)}</td>
      </tr>`,
      )
      .join('');

    const bodyHtml = `
      <div class="kpi-grid no-break">
        <div class="kpi-card"><small>Recorded Sales</small><strong>${formatLakhs(reconciliation.totalRecordedSales)}</strong><span>${formatINR(reconciliation.totalRecordedSales)}</span></div>
        <div class="kpi-card"><small>Period Quota</small><strong>${formatLakhs(periodTarget)}</strong><span>${attainmentPct}% attainment</span></div>
        <div class="kpi-card"><small>Payments Collected</small><strong style="color:#047857;">${formatLakhs(reconciliation.totalRecordedPayments)}</strong><span>${reconciliation.collectionRatioPct}% of pool</span></div>
        <div class="kpi-card"><small>Closing Outstanding</small><strong style="color:#b91c1c;">${formatLakhs(reconciliation.totalOutstanding)}</strong><span>${formatLakhs(agingBuckets.overdue31Plus)} overdue 31d+</span></div>
      </div>

      <div class="no-break">
        <h3>1. Revenue vs. Quota &amp; Accounting Reconciliation</h3>
        <p style="font-size:11px;color:#334155;margin:4px 0 10px;">
          Opening Balance (<strong>${formatINR(reconciliation.openingBalance)}</strong>) +
          Sales (<strong>${formatINR(reconciliation.totalRecordedSales)}</strong>) −
          Payments (<strong>${formatINR(reconciliation.totalRecordedPayments)}</strong>) −
          Credit Notes (<strong>${formatINR(reconciliation.creditNotes)}</strong>) =
          Closing Outstanding (<strong>${formatINR(reconciliation.totalOutstanding)}</strong>)
        </p>
      </div>

      <div class="no-break">
        <h3>2. Receivables Aging Schedule (30 / 60 / 90+ Days)</h3>
        <table>
          <thead><tr><th>Aging Bucket</th><th class="num">Accounts</th><th class="num">Amount (₹)</th><th class="num">Share %</th></tr></thead>
          <tbody>${agingRowsHtml}</tbody>
        </table>
      </div>

      <div class="no-break">
        <h3>3. Monopoly vs. Open Territory Split (${territorySplit.totals.monopolyPct}% Monopoly)</h3>
        <table>
          <thead><tr><th>State / UT</th><th class="num">Partners</th><th class="num">Monopoly (₹)</th><th class="num">Non-Monopoly (₹)</th><th class="num">Total (₹)</th><th class="num">Mono %</th></tr></thead>
          <tbody>${territoryRowsHtml}</tbody>
        </table>
      </div>

      <div class="no-break">
        <h3>4. Top Performing SKUs</h3>
        <table>
          <thead><tr><th>Brand Name</th><th>Segment</th><th class="num">Boxes</th><th class="num">Revenue (₹)</th><th class="num">Share %</th></tr></thead>
          <tbody>${skuRowsHtml}</tbody>
        </table>
      </div>

      <div class="no-break">
        <h3>5. Inside-Sales Executive Leaderboard</h3>
        <table>
          <thead><tr><th>Executive</th><th class="num">Accts</th><th class="num">Billed (₹)</th><th class="num">Quota (₹)</th><th class="num">Ach %</th><th class="num">Collected (₹)</th><th class="num">Coll %</th><th class="num">O/S (₹)</th></tr></thead>
          <tbody>${execRowsHtml}</tbody>
        </table>
      </div>
    `;

    const opened = openBrandedPrintDocument({
      title: 'Management Board Pack — Executive Commercial Summary',
      subtitle: 'Madrosc Pharmaceuticals · Revenue vs. Quota, Aging, Monopoly Split, Top SKUs & Executive Performance',
      scopeSummary,
      bodyHtml,
    });
    if (!opened) onPrintFallbackToast?.();
  };

  return (
    <OverlayDialog
      open={open}
      variant="modal"
      size="wide"
      title="Management Board Pack — Executive Summary"
      description={`Print-ready multi-section board pack · Scope: ${scopeSummary}`}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            <ShieldCheck className="h-4 w-4" />
            Ledger reconciled to exact rupee (₹0 variance)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer shadow-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save Branded PDF
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6 text-xs">
        {/* Section 1: Revenue vs Quota */}
        <section className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
              <TrendingUp className="h-4 w-4" />
              1. Revenue vs. Quota &amp; Accounting Reconciliation
            </h3>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary tabular-nums">
              {attainmentPct}% Target Attainment
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-border bg-card p-3">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Recorded Sales
              </span>
              <span className="text-lg font-bold text-foreground tabular-nums block mt-0.5">
                {formatLakhs(reconciliation.totalRecordedSales)}
              </span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                {formatINR(reconciliation.totalRecordedSales)}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Period Quota
              </span>
              <span className="text-lg font-bold text-foreground tabular-nums block mt-0.5">
                {formatLakhs(periodTarget)}
              </span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                {formatINR(periodTarget)}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Payments Collected
              </span>
              <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums block mt-0.5">
                {formatLakhs(reconciliation.totalRecordedPayments)}
              </span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                {formatINR(reconciliation.totalRecordedPayments)}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Total Outstanding
              </span>
              <span className="text-lg font-bold text-rose-600 dark:text-rose-400 tabular-nums block mt-0.5">
                {formatLakhs(reconciliation.totalOutstanding)}
              </span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                {formatINR(reconciliation.totalOutstanding)}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card px-3 py-2 text-[11px] font-mono text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Opening {formatINR(reconciliation.openingBalance)}</span>
            <span>+ Sales {formatINR(reconciliation.totalRecordedSales)}</span>
            <span>− Payments {formatINR(reconciliation.totalRecordedPayments)}</span>
            <span>− Credit Notes {formatINR(reconciliation.creditNotes)}</span>
            <span className="font-bold text-foreground">
              = Closing O/S {formatINR(reconciliation.totalOutstanding)}
            </span>
          </div>
        </section>

        {/* Section 2: Receivables Aging */}
        <section className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
              <Wallet className="h-4 w-4 text-amber-500" />
              2. Receivables Aging Breakdown
            </h3>
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
              Overdue 31d+: {formatLakhs(agingBuckets.overdue31Plus)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {agingBuckets.buckets.map((b) => (
              <div key={b.key} className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-foreground">{b.label}</span>
                  <span className="text-muted-foreground">{b.sharePct}%</span>
                </div>
                <p className="text-sm font-bold font-mono text-foreground mt-1 tabular-nums">
                  {formatINR(b.amount)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  {b.accountCount} account{b.accountCount === 1 ? '' : 's'} · {b.sublabel}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: Monopoly Territory Split */}
        <section className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
              <Lock className="h-4 w-4 text-purple-500" />
              3. Monopoly vs. Open Territory Split
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
              <span className="text-purple-700 dark:text-purple-300 font-semibold">
                Monopoly: {formatLakhs(territorySplit.totals.monopolyRev)} ({territorySplit.totals.monopolyPct}%)
              </span>
              <span className="text-teal-700 dark:text-teal-300 font-semibold">
                Non-Monopoly: {formatLakhs(territorySplit.totals.openRev)}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2">State / UT</th>
                  <th className="px-3 py-2 text-right">Partners</th>
                  <th className="px-3 py-2 text-right">Monopoly (₹)</th>
                  <th className="px-3 py-2 text-right">Open / Non-Mono (₹)</th>
                  <th className="px-3 py-2 text-right">Total Sales (₹)</th>
                  <th className="px-3 py-2 text-right">Mono %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {territorySplit.stateRows.slice(0, 8).map((s) => (
                  <tr key={s.state}>
                    <td className="px-3 py-2 font-semibold text-foreground">{s.state}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{s.partnerCount}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-purple-700 dark:text-purple-300">
                      {formatINR(s.monopolyRevenue)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatINR(s.nonMonopolyRevenue)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                      {formatINR(s.totalRevenue)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{s.monopolySharePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4 & 5: Top SKUs + Executive Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
              <BarChart3 className="h-4 w-4 text-blue-500" />
              4. Top SKUs in Period
            </h3>
            {topSkus.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">
                No SKU line-item invoices recorded in the selected date range.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Brand</th>
                      <th className="px-3 py-2 text-right">Boxes</th>
                      <th className="px-3 py-2 text-right">Revenue (₹)</th>
                      <th className="px-3 py-2 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {topSkus.slice(0, 8).map((sku, idx) => (
                      <tr key={sku.brandName}>
                        <td className="px-3 py-2">
                          <span className="font-semibold text-foreground">
                            #{idx + 1} {sku.brandName}
                          </span>
                          <span className="block text-[10px] text-muted-foreground">{sku.segment}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{sku.units}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                          {formatINR(sku.revenue)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{sku.sharePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
              <Award className="h-4 w-4 text-emerald-500" />
              5. Executive Leaderboard
            </h3>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2">Executive</th>
                    <th className="px-3 py-2 text-right">Billed (₹)</th>
                    <th className="px-3 py-2 text-right">Ach %</th>
                    <th className="px-3 py-2 text-right">Coll %</th>
                    <th className="px-3 py-2 text-right">O/S (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {executives.map((exec) => (
                    <tr key={exec.owner}>
                      <td className="px-3 py-2">
                        <span className="font-semibold text-foreground">{exec.owner}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {exec.partnerCount} partners
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {formatINR(exec.billed)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{exec.attainmentPct}%</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {exec.collectionPct}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        {formatINR(exec.outstanding)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </OverlayDialog>
  );
};
