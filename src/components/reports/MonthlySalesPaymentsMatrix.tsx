import React, { useMemo, useState } from 'react';
import {
  Building2,
  Download,
  FileSpreadsheet,
  Lock,
  Printer,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildStateFilterOptions,
  resolveMasterStateName,
} from '../../data/indianStatesAndDistricts';
import { formatINR } from '../../lib/currencyFormat';
import {
  computePartyMonthlyLedger,
  computeSalespersonMonthlyLedger,
  getAvailableFyStartYears,
  getCurrentIndianFyStartYear,
  type PartyMonthlyLedgerRow,
} from '../../lib/monthlyLedgerEngine';
import { getAvailableExecutives } from '../../lib/partnerMetadata';

interface MonthlySalesPaymentsMatrixProps {
  defaultTab?: 'party' | 'salesperson';
}

const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

export const MonthlySalesPaymentsMatrix: React.FC<MonthlySalesPaymentsMatrixProps> = ({
  defaultTab = 'party',
}) => {
  const {
    customers,
    sales,
    invoices,
    allPayments,
    userSettings,
    openDetailModal,
  } = useApp();
  const { addToast } = useToast();

  const availableFyYears = useMemo(
    () => getAvailableFyStartYears(sales, invoices, allPayments),
    [sales, invoices, allPayments],
  );
  const [fyStartYear, setFyStartYear] = useState<number>(() => getCurrentIndianFyStartYear());
  const [activeTab, setActiveTab] = useState<'party' | 'salesperson'>(defaultTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [execFilter, setExecFilter] = useState<string>('all');
  const [printPartnerId, setPrintPartnerId] = useState<string>('');

  const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
  const executiveOptions = useMemo(() => getAvailableExecutives(customers), [customers]);

  const scopedCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
      const partyExec =
        (c.tags || []).find((t) => t.toLowerCase().startsWith('owner:'))?.slice(6).trim() ||
        'Unassigned';
      if (execFilter !== 'all' && partyExec !== execFilter) return false;
      if (q) {
        const hit =
          (c.firmName || c.name || '').toLowerCase().includes(q) ||
          (c.state || '').toLowerCase().includes(q) ||
          (c.district || '').toLowerCase().includes(q) ||
          partyExec.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [customers, stateFilter, execFilter, searchQuery]);

  const { months, rows: partyRows } = useMemo(
    () =>
      computePartyMonthlyLedger({
        customers: scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        fyStartYear,
      }),
    [scopedCustomers, sales, invoices, allPayments, fyStartYear],
  );

  const salespersonRows = useMemo(
    () =>
      computeSalespersonMonthlyLedger({
        customers: scopedCustomers,
        partyRows,
        fyStartYear,
        monthlyTarget: userSettings?.monthlyRevenueTarget,
      }),
    [scopedCustomers, partyRows, fyStartYear, userSettings?.monthlyRevenueTarget],
  );

  // Totals for footer row
  const partyGrandTotals = useMemo(() => {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      billed: partyRows.reduce((s, r) => s + r.months[idx].billed, 0),
      collected: partyRows.reduce((s, r) => s + r.months[idx].collected, 0),
    }));
    const opening = partyRows.reduce((s, r) => s + r.openingBalance, 0);
    const billed = partyRows.reduce((s, r) => s + r.totalFyBilled, 0);
    const collected = partyRows.reduce((s, r) => s + r.totalFyCollected, 0);
    const closing = partyRows.reduce((s, r) => s + r.closingNetOutstanding, 0);
    const pool = opening + billed;
    const efficiencyPct = pool > 0 ? Math.min(100, Math.round((collected / pool) * 1000) / 10) : 0;
    return { monthly, opening, billed, collected, closing, efficiencyPct };
  }, [partyRows]);

  const repGrandTotals = useMemo(() => {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      billed: salespersonRows.reduce((s, r) => s + r.months[idx].billed, 0),
      collected: salespersonRows.reduce((s, r) => s + r.months[idx].collected, 0),
    }));
    const billed = salespersonRows.reduce((s, r) => s + r.totalFyBilled, 0);
    const collected = salespersonRows.reduce((s, r) => s + r.totalFyCollected, 0);
    const target = salespersonRows.reduce((s, r) => s + r.fyTarget, 0);
    const closing = salespersonRows.reduce((s, r) => s + r.netOutstandingManaged, 0);
    const ratioPct = billed > 0 ? Math.round((collected / billed) * 1000) / 10 : 0;
    const achPct = target > 0 ? Math.round((billed / target) * 1000) / 10 : 0;
    return { monthly, billed, collected, target, closing, ratioPct, achPct };
  }, [salespersonRows]);

  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;

  const handleExportExcelCsv = () => {
    if (activeTab === 'party') {
      const monthHeaders = months.flatMap((m) => [`${m.label} Sales (INR)`, `${m.label} Paid (INR)`]);
      const headers = [
        'Partner Name',
        'State',
        'District',
        'Territory Type',
        'Assigned Executive',
        'Opening Balance (INR)',
        ...monthHeaders,
        'Total FY Billed (INR)',
        'Total FY Collected (INR)',
        'Collection Efficiency %',
        'Closing Net Outstanding (INR)',
      ];
      const csvRows = partyRows.map((r) => [
        escapeCsv(r.partnerName),
        escapeCsv(r.state),
        escapeCsv(r.district),
        escapeCsv(r.territoryType),
        escapeCsv(r.assignedExecutive),
        r.openingBalance,
        ...r.months.flatMap((c) => [c.billed, c.collected]),
        r.totalFyBilled,
        r.totalFyCollected,
        `${r.collectionEfficiencyPct}%`,
        r.closingNetOutstanding,
      ]);
      const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `madrosc_party_monthly_ledger_${fyLabel}_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      addToast(`Exported ${partyRows.length} party FY ledger rows.`, 'success');
      return;
    }

    const monthHeaders = months.flatMap((m) => [`${m.label} Billed (INR)`, `${m.label} Collected (INR)`]);
    const headers = [
      'Inside-Sales Executive',
      'Assigned Partners',
      ...monthHeaders,
      'Total FY Billed (INR)',
      'Total FY Collected (INR)',
      'Collection Ratio %',
      'FY Target (INR)',
      'Target Achievement %',
      'Net Outstanding Managed (INR)',
    ];
    const csvRows = salespersonRows.map((r) => [
      escapeCsv(r.executiveName),
      r.partnerCount,
      ...r.months.flatMap((c) => [c.billed, c.collected]),
      r.totalFyBilled,
      r.totalFyCollected,
      `${r.collectionRatioPct}%`,
      r.fyTarget,
      `${r.targetAchievementPct}%`,
      r.netOutstandingManaged,
    ]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `madrosc_salesperson_monthly_ledger_${fyLabel}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast(`Exported ${salespersonRows.length} executive FY ledger rows.`, 'success');
  };

  const handlePrintPartyStatement = () => {
    const targetRow: PartyMonthlyLedgerRow | undefined =
      partyRows.find((r) => r.customerId === printPartnerId) || partyRows[0];

    if (!targetRow) {
      addToast('No franchise partner available to print.', 'info');
      return;
    }

    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      addToast('Allow pop-ups to open printable party statement.', 'info');
      return;
    }

    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const monthTableRows = months
      .map((m, idx) => {
        const cell = targetRow.months[idx];
        return `
          <tr>
            <td>${esc(m.label)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(cell.billed)}</td>
            <td style="text-align:right;font-family:monospace;color:#047857;">${formatINR(cell.collected)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(cell.billed - cell.collected)}</td>
          </tr>
        `;
      })
      .join('');

    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Madrosc Pharma Statement — ${esc(targetRow.partnerName)} (${fyLabel})</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; max-width: 900px; margin: 0 auto; }
            .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
            .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
            .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
            .card small { display: block; font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
            .card strong { display: block; font-size: 15px; margin-top: 3px; font-family: monospace; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { border: 1px solid #cbd5e1; padding: 7px 10px; }
            th { background: #f1f5f9; text-align: left; font-size: 11px; text-transform: uppercase; }
            tfoot td { background: #f8fafc; font-weight: 700; }
          </style>
        </head>
        <body>
          <div class="hdr">
            <div>
              <h1 style="margin:0;font-size:20px;">MADROSC PHARMA — PARTY LEDGER STATEMENT</h1>
              <p style="margin:4px 0 0;font-size:12px;color:#475569;">Financial Year: <strong>${fyLabel}</strong> (Apr – Mar)</p>
            </div>
            <div style="text-align:right;font-size:12px;">
              <strong>${esc(targetRow.partnerName)}</strong><br/>
              ${esc(targetRow.district)}, ${esc(targetRow.state)} (${targetRow.territoryType})<br/>
              Exec: ${esc(targetRow.assignedExecutive)}
            </div>
          </div>
          <div class="grid">
            <div class="card"><small>Opening Balance</small><strong>${formatINR(targetRow.openingBalance)}</strong></div>
            <div class="card"><small>Total FY Billed</small><strong>${formatINR(targetRow.totalFyBilled)}</strong></div>
            <div class="card"><small>Total FY Collected</small><strong style="color:#047857;">${formatINR(targetRow.totalFyCollected)}</strong></div>
            <div class="card"><small>Closing Net O/S</small><strong style="color:#b91c1c;">${formatINR(targetRow.closingNetOutstanding)}</strong></div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th style="text-align:right;">Billed Sales (₹)</th>
                <th style="text-align:right;">Payments Collected (₹)</th>
                <th style="text-align:right;">Net Monthly Movement (₹)</th>
              </tr>
            </thead>
            <tbody>${monthTableRows}</tbody>
            <tfoot>
              <tr>
                <td>Total ${fyLabel} (Eff: ${targetRow.collectionEfficiencyPct}%)</td>
                <td style="text-align:right;font-family:monospace;">${formatINR(targetRow.totalFyBilled)}</td>
                <td style="text-align:right;font-family:monospace;color:#047857;">${formatINR(targetRow.totalFyCollected)}</td>
                <td style="text-align:right;font-family:monospace;">${formatINR(targetRow.closingNetOutstanding)} Closing O/S</td>
              </tr>
            </tfoot>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  return (
    <section className="bg-white dark:bg-[#0e1525] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-5 w-full max-w-full min-w-0">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-800/60">
              <FileSpreadsheet className="w-4 h-4" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Monthly Sales &amp; Payment Ledger
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/50">
              Indian FY ({fyLabel}: Apr – Mar)
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Full 12-month reconciliation of billed sales vs. collections by Franchise Party and Chandigarh Inside-Sales Executive.
          </p>
        </div>

        {/* Tab Switcher + FY Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveTab('party')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'party'
                  ? 'bg-white dark:bg-[#1b2845] text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              By Franchise Party
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('salesperson')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'salesperson'
                  ? 'bg-white dark:bg-[#1b2845] text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              By Sales Person
            </button>
          </div>

          <select
            aria-label="Select Financial Year"
            value={fyStartYear}
            onChange={(e) => setFyStartYear(Number(e.target.value))}
            className="text-xs font-semibold bg-white dark:bg-[#141e33] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-3 py-2 rounded-lg cursor-pointer"
          >
            {availableFyYears.map((yr) => (
              <option key={yr} value={yr}>
                FY {yr}-{String(yr + 1).slice(-2)} (Apr {yr} – Mar {yr + 1})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Filters & Export/Print Actions */}
      <div className="bg-slate-50/80 dark:bg-[#141e33]/70 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Partner, Executive, State..."
            className="w-full pl-9 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter FY Ledger by State or UT"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg font-medium cursor-pointer max-w-[180px]"
        >
          <option value="all">All States &amp; UTs (36)</option>
          {availableStates.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter FY Ledger by Assigned Executive"
          value={execFilter}
          onChange={(e) => setExecFilter(e.target.value)}
          className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg font-medium cursor-pointer"
        >
          <option value="all">All Executives</option>
          {executiveOptions.map((exec) => (
            <option key={exec} value={exec}>
              {exec}
            </option>
          ))}
          <option value="Unassigned">Unassigned</option>
        </select>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {activeTab === 'party' && partyRows.length > 0 && (
            <select
              aria-label="Select Party for Printable Statement"
              value={printPartnerId || partyRows[0]?.customerId || ''}
              onChange={(e) => setPrintPartnerId(e.target.value)}
              className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg max-w-[180px] cursor-pointer"
            >
              {partyRows.map((r) => (
                <option key={r.customerId} value={r.customerId}>
                  {r.partnerName}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handlePrintPartyStatement}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Party Statement
          </button>
          <button
            type="button"
            onClick={handleExportExcelCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel/CSV
          </button>
        </div>
      </div>

      {/* TAB 1: BY FRANCHISE PARTY */}
      {activeTab === 'party' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar">
            <table className="w-full text-[11px] border-collapse min-w-[2050px]">
              <thead className="bg-slate-100 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300 sticky top-0 z-30">
                <tr>
                  <th className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3 text-left font-bold min-w-[210px] border-r border-slate-200 dark:border-slate-800">
                    Partner Name
                  </th>
                  <th className="sticky left-[210px] z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-2.5 text-left font-semibold min-w-[110px] border-r border-slate-200 dark:border-slate-800">
                    State
                  </th>
                  <th className="sticky left-[320px] z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-2.5 text-center font-semibold min-w-[115px] border-r border-slate-200 dark:border-slate-800">
                    Territory Type
                  </th>
                  <th className="sticky left-[435px] z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-2.5 text-left font-semibold min-w-[110px] border-r border-slate-200 dark:border-slate-800">
                    Executive
                  </th>
                  <th className="sticky left-[545px] z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-2.5 text-right font-semibold min-w-[115px] border-r-2 border-slate-300 dark:border-slate-700">
                    Opening Bal
                  </th>
                  {months.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-2.5 text-right font-semibold min-w-[105px] border-r border-slate-200/70 dark:border-slate-800/70"
                    >
                      <div>{m.label}</div>
                      <div className="text-[9px] font-normal text-slate-400">Billed / Paid</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right font-bold min-w-[115px] bg-blue-50/70 dark:bg-blue-950/30">
                    Total FY Billed
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[115px] bg-emerald-50/70 dark:bg-emerald-950/30">
                    Total FY Collected
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[95px]">
                    Coll. Eff %
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[125px] bg-rose-50/70 dark:bg-rose-950/30">
                    Closing Net O/S
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {partyRows.length === 0 ? (
                  <tr>
                    <td colSpan={21} className="py-10 text-center text-xs text-slate-400">
                      No franchise partners match the active filters.
                    </td>
                  </tr>
                ) : (
                  partyRows.map((row) => (
                    <tr
                      key={row.customerId}
                      className="group hover:bg-slate-50/90 dark:hover:bg-[#141e33]/80 transition-colors"
                    >
                      <td className="sticky left-0 z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => openDetailModal(row.customer, 'ledger')}
                          className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 truncate max-w-[190px] block cursor-pointer"
                          title={`Open ${row.partnerName} Dossier`}
                        >
                          {row.partnerName}
                        </button>
                      </td>
                      <td className="sticky left-[210px] z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-2.5 text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {row.state}
                      </td>
                      <td className="sticky left-[320px] z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-2.5 text-center border-r border-slate-200 dark:border-slate-800">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            row.territoryType === 'Monopoly'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                              : 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                          }`}
                        >
                          {row.territoryType === 'Monopoly' && <Lock className="w-2.5 h-2.5" />}
                          {row.territoryType}
                        </span>
                      </td>
                      <td className="sticky left-[435px] z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-2.5 text-slate-700 dark:text-slate-200 font-medium border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {row.assignedExecutive}
                      </td>
                      <td className="sticky left-[545px] z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-2.5 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums border-r-2 border-slate-300 dark:border-slate-700 whitespace-nowrap">
                        {formatINR(row.openingBalance)}
                      </td>

                      {row.months.map((cell, idx) => (
                        <td
                          key={months[idx].key}
                          className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-100 dark:border-slate-800/70 whitespace-nowrap"
                        >
                          <div className={cell.billed > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-300 dark:text-slate-600'}>
                            {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                          </div>
                          <div className={cell.collected > 0 ? 'text-[10px] font-semibold text-emerald-700 dark:text-emerald-400' : 'text-[10px] text-slate-300 dark:text-slate-600'}>
                            {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                          </div>
                        </td>
                      ))}

                      <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50/30 dark:bg-blue-950/15 tabular-nums whitespace-nowrap">
                        {formatINR(row.totalFyBilled)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/15 tabular-nums whitespace-nowrap">
                        {formatINR(row.totalFyCollected)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            row.collectionEfficiencyPct >= 85
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : row.collectionEfficiencyPct >= 60
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                        >
                          {row.collectionEfficiencyPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700 dark:text-rose-300 bg-rose-50/30 dark:bg-rose-950/15 tabular-nums whitespace-nowrap">
                        {formatINR(row.closingNetOutstanding)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot className="bg-slate-100 dark:bg-[#141e33] border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white sticky bottom-0 z-30">
                <tr>
                  <td
                    colSpan={4}
                    className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3 border-r border-slate-200 dark:border-slate-800"
                  >
                    Grand Total ({partyRows.length} Partners)
                  </td>
                  <td className="sticky left-[545px] z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-2.5 text-right font-mono tabular-nums border-r-2 border-slate-300 dark:border-slate-700 whitespace-nowrap">
                    {formatINR(partyGrandTotals.opening)}
                  </td>
                  {partyGrandTotals.monthly.map((m, i) => (
                    <td
                      key={months[i].key}
                      className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap"
                    >
                      <div>{formatINR(m.billed)}</div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        {formatINR(m.collected)}
                      </div>
                    </td>
                  ))}
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300 whitespace-nowrap">
                    {formatINR(partyGrandTotals.billed)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {formatINR(partyGrandTotals.collected)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                    {partyGrandTotals.efficiencyPct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-300 whitespace-nowrap">
                    {formatINR(partyGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: BY SALES PERSON */}
      {activeTab === 'salesperson' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar">
            <table className="w-full text-[11px] border-collapse min-w-[1800px]">
              <thead className="bg-slate-100 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300 sticky top-0 z-30">
                <tr>
                  <th className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3.5 text-left font-bold min-w-[200px] border-r-2 border-slate-300 dark:border-slate-700">
                    Inside-Sales Executive
                  </th>
                  {months.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-2.5 text-right font-semibold min-w-[105px] border-r border-slate-200/70 dark:border-slate-800/70"
                    >
                      <div>{m.label}</div>
                      <div className="text-[9px] font-normal text-slate-400">Billed / Coll.</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right font-bold min-w-[115px] bg-blue-50/70 dark:bg-blue-950/30">
                    Total FY Billed
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[115px] bg-emerald-50/70 dark:bg-emerald-950/30">
                    Total FY Collected
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[95px]">
                    Coll. Ratio %
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[130px]">
                    Target Ach. %
                  </th>
                  <th className="py-3 px-3 text-right font-bold min-w-[130px] bg-rose-50/70 dark:bg-rose-950/30">
                    Net O/S Managed
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {salespersonRows.map((rep) => (
                  <tr
                    key={rep.executiveName}
                    className="group hover:bg-slate-50/90 dark:hover:bg-[#141e33]/80 transition-colors"
                  >
                    <td className="sticky left-0 z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-3.5 border-r-2 border-slate-300 dark:border-slate-700">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/50 flex items-center justify-center font-bold text-[10px] shrink-0">
                          <UserCheck className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {rep.executiveName}
                          </div>
                          <div className="text-[10px] text-slate-400 tabular-nums">
                            {rep.partnerCount} franchise partner{rep.partnerCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                    </td>

                    {rep.months.map((cell, idx) => (
                      <td
                        key={months[idx].key}
                        className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-100 dark:border-slate-800/70 whitespace-nowrap"
                      >
                        <div className={cell.billed > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-300 dark:text-slate-600'}>
                          {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                        </div>
                        <div className={cell.collected > 0 ? 'text-[10px] font-semibold text-emerald-700 dark:text-emerald-400' : 'text-[10px] text-slate-300 dark:text-slate-600'}>
                          {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                        </div>
                      </td>
                    ))}

                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50/30 dark:bg-blue-950/15 tabular-nums whitespace-nowrap">
                      {formatINR(rep.totalFyBilled)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/15 tabular-nums whitespace-nowrap">
                      {formatINR(rep.totalFyCollected)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          rep.collectionRatioPct >= 85
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : rep.collectionRatioPct >= 60
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {rep.collectionRatioPct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {rep.targetAchievementPct.toFixed(1)}%
                        </span>
                        <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              rep.targetAchievementPct >= 90
                                ? 'bg-emerald-500'
                                : rep.targetAchievementPct >= 60
                                  ? 'bg-blue-500'
                                  : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, rep.targetAchievementPct)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700 dark:text-rose-300 bg-rose-50/30 dark:bg-rose-950/15 tabular-nums whitespace-nowrap">
                      {formatINR(rep.netOutstandingManaged)}
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot className="bg-slate-100 dark:bg-[#141e33] border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white sticky bottom-0 z-30">
                <tr>
                  <td className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3.5 border-r-2 border-slate-300 dark:border-slate-700">
                    Desk Total ({salespersonRows.length} Executives)
                  </td>
                  {repGrandTotals.monthly.map((m, i) => (
                    <td
                      key={months[i].key}
                      className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap"
                    >
                      <div>{formatINR(m.billed)}</div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        {formatINR(m.collected)}
                      </div>
                    </td>
                  ))}
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300 whitespace-nowrap">
                    {formatINR(repGrandTotals.billed)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {formatINR(repGrandTotals.collected)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                    {repGrandTotals.ratioPct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                    {repGrandTotals.achPct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-300 whitespace-nowrap">
                    {formatINR(repGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};

export default MonthlySalesPaymentsMatrix;
