import React, { useMemo } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Printer,
} from 'lucide-react';
import { OverlayDialog } from '../crm-dashboard/overlay-dialog';
import { useToast } from '../../contexts/ToastContext';
import { buildWhatsAppUrl } from '../../utils';
import type { Customer, Invoice, Payment, Product, Sale } from '../../types';
import {
  buildAgingReportData,
  buildComplianceAuditData,
  buildGstr1ReportData,
  buildPartyStatementData,
  buildTerritoryMarginReportData,
  downloadExcelCsv,
  formatINR,
  formatLakhs,
  formatReportDate,
  openBrandedPrintDocument,
} from '../../lib/pharmaReportsEngine';

export type StudioReportId =
  | 'party-statement'
  | 'gstr1'
  | 'aging'
  | 'compliance'
  | 'territory-margin'
  | 'clients-master'
  | 'products-master';

interface ReportPreviewDrawerProps {
  reportId: StudioReportId | null;
  onClose: () => void;
  scopedCustomers: Customer[];
  allCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  startDate: Date;
  endDate: Date;
  scopeSummary: string;
  selectedPartyId: string;
  onSelectPartyId: (id: string) => void;
}

const REPORT_TITLES: Record<StudioReportId, { title: string; subtitle: string }> = {
  'party-statement': {
    title: 'Branded Party Statement of Account',
    subtitle: 'Official Madrosc Pharma ledger with GSTIN, Drug License 20B/21B, Opening, Invoices, UTRs & Closing Balance',
  },
  gstr1: {
    title: 'GSTR-1 B2B, Table 12 HSN & Table 13 Document Summary',
    subtitle: 'Partner GSTIN, State Place of Supply, HSN 3004/2106 Taxable & CGST/SGST/IGST Split',
  },
  aging: {
    title: 'Outstanding Receivables & 30/60/90-Day Aging',
    subtitle: 'Sorted highest overdue first with credit limit utilization & 1-click WhatsApp payment reminders',
  },
  compliance: {
    title: 'Drug License (20B/21B) & e-Way Bill (>₹50k) Audit',
    subtitle: 'Statutory drug license expiry audit and high-value consignment (>₹50,000) transport LR verification',
  },
  'territory-margin': {
    title: 'Monopoly vs. Non-Monopoly Territory & Margin Leakage',
    subtitle: 'State-wise Monopoly vs. Open split and SKU-level net margin after free-goods scheme dilution',
  },
  'clients-master': {
    title: 'Franchise Client Directory Master',
    subtitle: 'Scoped franchise partners across States & UTs with tiers, owners, credit & sales figures',
  },
  'products-master': {
    title: 'Pharma Product Catalog & Pricing Master',
    subtitle: 'Active & archived SKUs with composition, packing, MRP, Rate, HSN codes & GST slabs',
  },
};

export const ReportPreviewDrawer: React.FC<ReportPreviewDrawerProps> = ({
  reportId,
  onClose,
  scopedCustomers,
  allCustomers,
  sales,
  invoices,
  payments,
  products,
  startDate,
  endDate,
  scopeSummary,
  selectedPartyId,
  onSelectPartyId,
}) => {
  const { addToast } = useToast();
  const [copiedRowId, setCopiedRowId] = React.useState<string | null>(null);

  const activePartner = useMemo(() => {
    return (
      scopedCustomers.find((c) => c.id === selectedPartyId) ||
      allCustomers.find((c) => c.id === selectedPartyId) ||
      scopedCustomers[0] ||
      allCustomers[0] ||
      null
    );
  }, [scopedCustomers, allCustomers, selectedPartyId]);

  const partyStatement = useMemo(() => {
    if (reportId !== 'party-statement' || !activePartner) return null;
    return buildPartyStatementData({
      customer: activePartner,
      sales,
      invoices,
      payments,
      startDate,
      endDate,
    });
  }, [reportId, activePartner, sales, invoices, payments, startDate, endDate]);

  const gstr1Data = useMemo(() => {
    if (reportId !== 'gstr1') return null;
    return buildGstr1ReportData({ scopedCustomers, invoices, products, startDate, endDate });
  }, [reportId, scopedCustomers, invoices, products, startDate, endDate]);

  const agingData = useMemo(() => {
    if (reportId !== 'aging') return null;
    return buildAgingReportData({ scopedCustomers, sales, invoices, payments, cutoffEnd: endDate });
  }, [reportId, scopedCustomers, sales, invoices, payments, endDate]);

  const complianceData = useMemo(() => {
    if (reportId !== 'compliance') return null;
    return buildComplianceAuditData({ scopedCustomers, invoices, startDate, endDate });
  }, [reportId, scopedCustomers, invoices, startDate, endDate]);

  const territoryMarginData = useMemo(() => {
    if (reportId !== 'territory-margin') return null;
    return buildTerritoryMarginReportData({
      scopedCustomers,
      sales,
      invoices,
      products,
      startDate,
      endDate,
    });
  }, [reportId, scopedCustomers, sales, invoices, products, startDate, endDate]);

  if (!reportId) return null;

  const metaInfo = REPORT_TITLES[reportId];

  const handleExportCsv = () => {
    if (reportId === 'party-statement' && partyStatement) {
      downloadExcelCsv(
        `party_statement_${partyStatement.firmName.replace(/[^a-z0-9]/gi, '_')}`,
        ['Date', 'Ref / Invoice / UTR #', 'Type', 'Narration', 'Debit Sales (INR)', 'Credit Paid (INR)', 'Running Balance (INR)'],
        [
          ['Opening', '—', 'Opening Bal', `GSTIN: ${partyStatement.gstin} | DL 20B/21B: ${partyStatement.dl20bExpiry || 'On File'}`, 0, 0, partyStatement.openingBalance],
          ...partyStatement.lines.map((l) => [l.date, l.refNo, l.type, l.narration, l.debit, l.credit, l.runningBalance]),
          ['Closing', '—', 'Closing Bal', 'Reconciled Balance', partyStatement.totalBilled, partyStatement.totalPaid + partyStatement.totalCreditNotes, partyStatement.closingBalance],
        ],
      );
    } else if (reportId === 'gstr1' && gstr1Data) {
      downloadExcelCsv(
        'gstr1_b2b_hsn_summary',
        ['Section', 'Partner / HSN', 'GSTIN / Description', 'State / GST %', 'Supply / Qty', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total Value (INR)'],
        [
          ...gstr1Data.b2bRows.map((r) => ['B2B', r.partnerName, r.gstin, `${r.state} (${r.stateCode})`, `${r.supplyType} (${r.invoiceCount} inv)`, r.taxableValue, r.cgst, r.sgst, r.igst, r.invoiceTotal]),
          ...gstr1Data.hsnRows.map((h) => ['Table 12 HSN', h.hsnCode, h.description, `${h.gstRatePct}%`, h.totalQty, h.taxableValue, h.cgst, h.sgst, h.igst, h.totalValue]),
          ...gstr1Data.docSeriesRows.map((d) => ['Table 13 Docs', d.documentType, `From ${d.firstDocNo} to ${d.lastDocNo}`, '—', d.totalIssued, 0, 0, 0, d.cancelledOrCreditNotes, d.netIssued]),
        ],
      );
    } else if (reportId === 'aging' && agingData) {
      downloadExcelCsv(
        'receivables_aging_30_60_90',
        ['Partner Name', 'State', 'Executive', 'Credit Limit (INR)', 'Total O/S (INR)', 'Utilization %', '0-30d (INR)', '31-60d (INR)', '61-90d (INR)', '90d+ (INR)', 'Oldest Bill', 'Oldest Age (Days)'],
        agingData.rows.map((r) => [
          r.partnerName,
          r.state,
          r.executive,
          r.creditLimit,
          r.outstanding,
          `${r.utilizationPct}%`,
          r.bucket0_30,
          r.bucket31_60,
          r.bucket61_90,
          r.bucket90Plus,
          r.oldestInvoiceNo,
          r.oldestAgeDays,
        ]),
      );
    } else if (reportId === 'compliance' && complianceData) {
      downloadExcelCsv(
        'dl_20b_21b_eway_compliance_audit',
        ['Audit Type', 'Partner / Invoice', 'State / Date', 'GSTIN / Amount', 'DL 20B / Transport LR', 'DL 21B / Status', 'Severity / Findings'],
        [
          ...complianceData.dlRows.map((d) => ['DL 20B/21B Audit', d.partnerName, d.state, d.gstin, d.dl20bExpiry || 'Missing', d.dl21bExpiry || 'Missing', `${d.severity}: ${d.issues.join('; ')}`]),
          ...complianceData.ewayRows.map((e) => ['e-Way Bill (>50k)', `${e.invoiceNo} · ${e.partnerName}`, e.date, e.amount, e.transportLr, e.status, e.state]),
        ],
      );
    } else if (reportId === 'territory-margin' && territoryMarginData) {
      downloadExcelCsv(
        'monopoly_territory_margin_leakage',
        ['Section', 'State / Brand', 'Partners / Segment', 'Monopoly Rev / Rate', 'Open Rev / Net Rate', 'Total Rev / Scheme', 'Mono % / Net Margin %', 'O/S / Free-Goods Leakage (INR)'],
        [
          ...territoryMarginData.stateRows.map((s) => ['Territory Split', s.state, s.partnerCount, s.monopolyRevenue, s.nonMonopolyRevenue, s.totalRevenue, `${s.monopolySharePct}%`, s.overdueReceivables]),
          ...territoryMarginData.skuRows.map((k) => ['SKU Margin', k.brandName, k.segment, k.ptr, k.netRate, k.schemeLabel, `${k.netMarginPct}% (${k.riskTag})`, k.estimatedFreeGoodsValue]),
        ],
      );
    } else if (reportId === 'clients-master') {
      downloadExcelCsv(
        'clients_directory_master',
        ['Firm Name', 'Proprietor', 'Contact', 'State', 'District', 'Tier', 'Monopoly Status', 'Sales MTD (INR)', 'Outstanding (INR)'],
        scopedCustomers.map((c) => [c.firmName || c.name, c.personName, c.contact, c.state, c.district, c.tier, c.monopolyStatus, c.salesThisMonth || 0, c.outstandingBalance || 0]),
      );
    } else if (reportId === 'products-master') {
      downloadExcelCsv(
        'products_catalog_master',
        ['Brand Name', 'Composition', 'Segment', 'Packing', 'MRP (INR)', 'Rate (INR)', 'HSN Code', 'GST %', 'Status'],
        products.map((p) => [p.brandName, p.composition, p.segment || '', p.packing, p.mrp, p.purchaseRate, p.hsnCode || '', p.gstPercentage ?? '', p.status]),
      );
    }
    addToast('Excel/CSV report downloaded', 'success');
  };

  const handlePrintPdf = () => {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let bodyHtml = '';

    if (reportId === 'party-statement' && partyStatement) {
      bodyHtml = `
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin-bottom:14px;background:#f8fafc;">
          <div style="display:flex;justify-content:space-between;gap:12px;">
            <div>
              <strong style="font-size:15px;">${esc(partyStatement.firmName)}</strong><br/>
              <span>${esc(partyStatement.district)}, ${esc(partyStatement.state)} · Exec: ${esc(partyStatement.executive)}</span>
            </div>
            <div style="text-align:right;">
              <div><strong>GSTIN:</strong> ${esc(partyStatement.gstin)}</div>
              <div><strong>DL 20B / 21B:</strong> ${esc(partyStatement.dl20bNo)} (${esc(formatReportDate(partyStatement.dl20bExpiry))}) / ${esc(partyStatement.dl21bNo)} (${esc(formatReportDate(partyStatement.dl21bExpiry))})</div>
            </div>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-card"><small>Opening Balance</small><strong>${formatINR(partyStatement.openingBalance)}</strong></div>
          <div class="kpi-card"><small>Total Billed</small><strong>${formatINR(partyStatement.totalBilled)}</strong></div>
          <div class="kpi-card"><small>Total Paid &amp; CN</small><strong style="color:#047857;">${formatINR(partyStatement.totalPaid + partyStatement.totalCreditNotes)}</strong></div>
          <div class="kpi-card"><small>Closing Balance</small><strong style="color:#b91c1c;">${formatINR(partyStatement.closingBalance)}</strong></div>
        </div>
        <table>
          <thead><tr><th>Date</th><th>Ref / Invoice / UTR #</th><th>Type</th><th>Narration</th><th class="num">Debit (₹)</th><th class="num">Credit (₹)</th><th class="num">Balance (₹)</th></tr></thead>
          <tbody>
            <tr><td>Opening</td><td>—</td><td>Opening</td><td>Brought forward balance</td><td class="num">—</td><td class="num">—</td><td class="num"><strong>${formatINR(partyStatement.openingBalance)}</strong></td></tr>
            ${partyStatement.lines
              .map(
                (l) => `<tr><td>${esc(formatReportDate(l.date))}</td><td style="font-family:monospace;">${esc(l.refNo)}</td><td>${esc(l.type)}</td><td>${esc(l.narration)}</td><td class="num">${l.debit > 0 ? formatINR(l.debit) : '—'}</td><td class="num" style="color:#047857;">${l.credit > 0 ? formatINR(l.credit) : '—'}</td><td class="num"><strong>${formatINR(l.runningBalance)}</strong></td></tr>`,
              )
              .join('')}
          </tbody>
        </table>`;
    } else if (reportId === 'gstr1' && gstr1Data) {
      bodyHtml = `
        <div class="kpi-grid">
          <div class="kpi-card"><small>B2B Invoices</small><strong>${gstr1Data.totals.invoiceCount}</strong></div>
          <div class="kpi-card"><small>Taxable Value</small><strong>${formatINR(gstr1Data.totals.taxableValue)}</strong></div>
          <div class="kpi-card"><small>Total GST (CGST+SGST+IGST)</small><strong>${formatINR(gstr1Data.totals.totalTax)}</strong></div>
          <div class="kpi-card"><small>Invoice Gross Value</small><strong>${formatINR(gstr1Data.totals.invoiceTotal)}</strong></div>
        </div>
        <h3>B2B Supplies by Partner GSTIN &amp; Place of Supply</h3>
        <table>
          <thead><tr><th>Partner Name</th><th>GSTIN</th><th>State</th><th>Supply</th><th class="num">Inv #</th><th class="num">Taxable (₹)</th><th class="num">CGST (₹)</th><th class="num">SGST (₹)</th><th class="num">IGST (₹)</th><th class="num">Total (₹)</th></tr></thead>
          <tbody>${gstr1Data.b2bRows.map((r) => `<tr><td>${esc(r.partnerName)}</td><td style="font-family:monospace;">${esc(r.gstin)}</td><td>${esc(r.state)} (${esc(r.stateCode)})</td><td>${esc(r.supplyType)}</td><td class="num">${r.invoiceCount}</td><td class="num">${formatINR(r.taxableValue)}</td><td class="num">${formatINR(r.cgst)}</td><td class="num">${formatINR(r.sgst)}</td><td class="num">${formatINR(r.igst)}</td><td class="num"><strong>${formatINR(r.invoiceTotal)}</strong></td></tr>`).join('')}</tbody>
        </table>
        <h3>Table 12 — HSN Summary</h3>
        <table>
          <thead><tr><th>HSN</th><th>Description</th><th class="num">GST %</th><th class="num">Qty</th><th class="num">Taxable (₹)</th><th class="num">CGST (₹)</th><th class="num">SGST (₹)</th><th class="num">IGST (₹)</th><th class="num">Total (₹)</th></tr></thead>
          <tbody>${gstr1Data.hsnRows.map((h) => `<tr><td style="font-family:monospace;"><strong>${esc(h.hsnCode)}</strong></td><td>${esc(h.description)}</td><td class="num">${h.gstRatePct}%</td><td class="num">${h.totalQty}</td><td class="num">${formatINR(h.taxableValue)}</td><td class="num">${formatINR(h.cgst)}</td><td class="num">${formatINR(h.sgst)}</td><td class="num">${formatINR(h.igst)}</td><td class="num"><strong>${formatINR(h.totalValue)}</strong></td></tr>`).join('')}</tbody>
        </table>
        <h3>Table 13 — Document Series Summary</h3>
        <table>
          <thead><tr><th>Document Nature</th><th>First No.</th><th>Last No.</th><th class="num">Total Issued</th><th class="num">Credit Notes / Canc.</th><th class="num">Net Issued</th></tr></thead>
          <tbody>${gstr1Data.docSeriesRows.map((d) => `<tr><td>${esc(d.documentType)}</td><td style="font-family:monospace;">${esc(d.firstDocNo)}</td><td style="font-family:monospace;">${esc(d.lastDocNo)}</td><td class="num">${d.totalIssued}</td><td class="num">${d.cancelledOrCreditNotes}</td><td class="num"><strong>${d.netIssued}</strong></td></tr>`).join('')}</tbody>
        </table>`;
    } else if (reportId === 'aging' && agingData) {
      bodyHtml = `
        <div class="kpi-grid">
          <div class="kpi-card"><small>Total Receivables</small><strong>${formatINR(agingData.bucketTotals.total)}</strong></div>
          <div class="kpi-card"><small>0–30 Days</small><strong>${formatINR(agingData.bucketTotals.d0_30)}</strong></div>
          <div class="kpi-card"><small>31–60 / 61–90 Days</small><strong>${formatINR(agingData.bucketTotals.d31_60 + agingData.bucketTotals.d61_90)}</strong></div>
          <div class="kpi-card"><small>90+ Days Critical</small><strong style="color:#b91c1c;">${formatINR(agingData.bucketTotals.d90Plus)}</strong></div>
        </div>
        <table>
          <thead><tr><th>Partner Name</th><th>Exec</th><th class="num">Credit Limit</th><th class="num">Total O/S</th><th class="num">Util %</th><th class="num">0–30d</th><th class="num">31–60d</th><th class="num">61–90d</th><th class="num">90d+</th><th>Oldest Bill</th></tr></thead>
          <tbody>${agingData.rows.map((r) => `<tr><td><strong>${esc(r.partnerName)}</strong><br/><small>${esc(r.state)}</small></td><td>${esc(r.executive)}</td><td class="num">${formatINR(r.creditLimit)}</td><td class="num"><strong>${formatINR(r.outstanding)}</strong></td><td class="num">${r.utilizationPct}%</td><td class="num">${formatINR(r.bucket0_30)}</td><td class="num">${formatINR(r.bucket31_60)}</td><td class="num">${formatINR(r.bucket61_90)}</td><td class="num" style="color:#b91c1c;">${formatINR(r.bucket90Plus)}</td><td>${esc(r.oldestInvoiceNo)} (${r.oldestAgeDays}d)</td></tr>`).join('')}</tbody>
        </table>`;
    } else if (reportId === 'compliance' && complianceData) {
      bodyHtml = `
        <div class="kpi-grid">
          <div class="kpi-card"><small>Critical DL Expired</small><strong style="color:#b91c1c;">${complianceData.summary.criticalDl}</strong></div>
          <div class="kpi-card"><small>Warning / Missing Docs</small><strong style="color:#92400e;">${complianceData.summary.warningDl}</strong></div>
          <div class="kpi-card"><small>Consignments &gt;₹50,000</small><strong>${complianceData.summary.ewayTotal}</strong></div>
          <div class="kpi-card"><small>Pending LR / e-Way</small><strong style="color:#b91c1c;">${complianceData.summary.ewayPendingLr}</strong></div>
        </div>
        <h3>Drug License (20B / 21B) &amp; Statutory Gate Audit</h3>
        <table>
          <thead><tr><th>Partner Name</th><th>State</th><th>GSTIN</th><th>Form 20B</th><th>Form 21B</th><th>Severity</th><th>Findings</th></tr></thead>
          <tbody>${complianceData.dlRows.map((d) => `<tr><td><strong>${esc(d.partnerName)}</strong></td><td>${esc(d.state)}</td><td style="font-family:monospace;">${esc(d.gstin)}</td><td>${esc(formatReportDate(d.dl20bExpiry))}</td><td>${esc(formatReportDate(d.dl21bExpiry))}</td><td><span class="badge ${d.severity === 'Critical' ? 'badge-red' : d.severity === 'Warning' ? 'badge-amber' : 'badge-green'}">${esc(d.severity)}</span></td><td>${esc(d.issues.join(' · '))}</td></tr>`).join('')}</tbody>
        </table>
        <h3>e-Way Bill (&gt;₹50,000) &amp; Transport LR Tracking</h3>
        <table>
          <thead><tr><th>Invoice #</th><th>Date</th><th>Partner Name</th><th>State</th><th class="num">Value (₹)</th><th>Transport / LR #</th><th>Status</th></tr></thead>
          <tbody>${complianceData.ewayRows.map((e) => `<tr><td style="font-family:monospace;"><strong>${esc(e.invoiceNo)}</strong></td><td>${esc(formatReportDate(e.date))}</td><td>${esc(e.partnerName)}</td><td>${esc(e.state)}</td><td class="num"><strong>${formatINR(e.amount)}</strong></td><td style="font-family:monospace;">${esc(e.transportLr)}</td><td>${esc(e.status)}</td></tr>`).join('')}</tbody>
        </table>`;
    } else if (reportId === 'territory-margin' && territoryMarginData) {
      bodyHtml = `
        <div class="kpi-grid">
          <div class="kpi-card"><small>Monopoly Revenue</small><strong>${formatLakhs(territoryMarginData.totals.monopolyRev)}</strong></div>
          <div class="kpi-card"><small>Non-Monopoly Revenue</small><strong>${formatLakhs(territoryMarginData.totals.openRev)}</strong></div>
          <div class="kpi-card"><small>Monopoly Mix %</small><strong>${territoryMarginData.totals.monopolyPct}%</strong></div>
          <div class="kpi-card"><small>Scheme Free-Goods Value</small><strong style="color:#92400e;">${formatINR(territoryMarginData.totals.freeGoodsLeakage)}</strong></div>
        </div>
        <h3>State-Wise Monopoly vs. Open Territory Split</h3>
        <table>
          <thead><tr><th>State</th><th class="num">Partners</th><th class="num">Monopoly (₹)</th><th class="num">Open (₹)</th><th class="num">Total (₹)</th><th class="num">Mono %</th><th class="num">O/S (₹)</th></tr></thead>
          <tbody>${territoryMarginData.stateRows.map((s) => `<tr><td><strong>${esc(s.state)}</strong></td><td class="num">${s.partnerCount}</td><td class="num">${formatINR(s.monopolyRevenue)}</td><td class="num">${formatINR(s.nonMonopolyRevenue)}</td><td class="num"><strong>${formatINR(s.totalRevenue)}</strong></td><td class="num">${s.monopolySharePct}%</td><td class="num">${formatINR(s.overdueReceivables)}</td></tr>`).join('')}</tbody>
        </table>
        <h3>SKU-Level Net Margin &amp; Scheme Leakage</h3>
        <table>
          <thead><tr><th>Brand Name</th><th>Segment</th><th class="num">Rate</th><th class="num">Net Rate</th><th>Scheme</th><th class="num">Net Margin %</th><th class="num">Billed Rev (₹)</th><th class="num">Free Goods (₹)</th><th>Risk</th></tr></thead>
          <tbody>${territoryMarginData.skuRows.map((k) => `<tr><td><strong>${esc(k.brandName)}</strong></td><td>${esc(k.segment)}</td><td class="num">${formatINR(k.ptr)}</td><td class="num">${formatINR(k.netRate)}</td><td>${esc(k.schemeLabel)}</td><td class="num"><strong>${k.netMarginPct}%</strong></td><td class="num">${formatINR(k.billedRevenue)}</td><td class="num">${formatINR(k.estimatedFreeGoodsValue)}</td><td>${esc(k.riskTag)}</td></tr>`).join('')}</tbody>
        </table>`;
    } else if (reportId === 'clients-master') {
      bodyHtml = `<table><thead><tr><th>Firm Name</th><th>Proprietor</th><th>State</th><th>Tier</th><th>Monopoly</th><th class="num">Sales MTD</th><th class="num">Outstanding</th></tr></thead><tbody>${scopedCustomers.map((c) => `<tr><td><strong>${esc(c.firmName || c.name)}</strong></td><td>${esc(c.personName)}</td><td>${esc(c.state)}</td><td>${esc(c.tier)}</td><td>${esc(c.monopolyStatus)}</td><td class="num">${formatINR(c.salesThisMonth || 0)}</td><td class="num">${formatINR(c.outstandingBalance || 0)}</td></tr>`).join('')}</tbody></table>`;
    } else if (reportId === 'products-master') {
      bodyHtml = `<table><thead><tr><th>Brand</th><th>Composition</th><th>Segment</th><th>Packing</th><th class="num">MRP</th><th class="num">Rate</th><th>HSN</th><th class="num">GST %</th></tr></thead><tbody>${products.map((p) => `<tr><td><strong>${esc(p.brandName)}</strong></td><td>${esc(p.composition)}</td><td>${esc(p.segment || 'General')}</td><td>${esc(p.packing)}</td><td class="num">${formatINR(p.mrp)}</td><td class="num">${formatINR(p.purchaseRate)}</td><td>${esc(p.hsnCode || '30049099')}</td><td class="num">${p.gstPercentage ?? 5}%</td></tr>`).join('')}</tbody></table>`;
    }

    const ok = openBrandedPrintDocument({
      title: metaInfo.title,
      subtitle: metaInfo.subtitle,
      scopeSummary,
      bodyHtml,
    });
    if (!ok) addToast('Allow pop-ups to print or save Branded PDF.', 'info');
  };

  const handleWhatsAppSummary = async () => {
    let text = '';
    let phone = '';

    if (reportId === 'party-statement' && partyStatement) {
      phone = partyStatement.customer.contact || partyStatement.customer.phone || '';
      text = `*MADROSC PHARMA — STATEMENT OF ACCOUNT*\nParty: ${partyStatement.firmName}\nGSTIN: ${partyStatement.gstin}\nOpening Bal: ${formatINR(partyStatement.openingBalance)}\nTotal Billed: ${formatINR(partyStatement.totalBilled)}\nTotal Paid: ${formatINR(partyStatement.totalPaid)}\n*Closing Balance: ${formatINR(partyStatement.closingBalance)}*\nKindly reconcile and share UTR for pending bills.`;
    } else if (reportId === 'gstr1' && gstr1Data) {
      text = `*MADROSC PHARMA — GSTR-1 SUMMARY (${scopeSummary})*\nB2B Invoices: ${gstr1Data.totals.invoiceCount}\nTaxable Value: ${formatINR(gstr1Data.totals.taxableValue)}\nCGST: ${formatINR(gstr1Data.totals.cgst)} | SGST: ${formatINR(gstr1Data.totals.sgst)} | IGST: ${formatINR(gstr1Data.totals.igst)}\nTotal Gross Value: ${formatINR(gstr1Data.totals.invoiceTotal)}`;
    } else if (reportId === 'aging' && agingData) {
      const top3 = agingData.rows.slice(0, 3).map((r) => `• ${r.partnerName}: ${formatINR(r.outstanding)} (${r.oldestAgeDays}d)`).join('\n');
      text = `*MADROSC PHARMA — RECEIVABLES AGING (${scopeSummary})*\nTotal O/S: ${formatINR(agingData.bucketTotals.total)}\n31d+ Overdue: ${formatINR(agingData.bucketTotals.overdue31Plus)}\nTop Debtors:\n${top3}`;
    } else if (reportId === 'compliance' && complianceData) {
      text = `*MADROSC PHARMA — COMPLIANCE AUDIT (${scopeSummary})*\nCritical Expired DL: ${complianceData.summary.criticalDl}\nWarning / Missing DL or GSTIN: ${complianceData.summary.warningDl}\ne-Way Consignments (>₹50k): ${complianceData.summary.ewayTotal} (${complianceData.summary.ewayPendingLr} LR pending)`;
    } else if (reportId === 'territory-margin' && territoryMarginData) {
      text = `*MADROSC PHARMA — TERRITORY & MARGIN REPORT*\nMonopoly Rev: ${formatLakhs(territoryMarginData.totals.monopolyRev)} (${territoryMarginData.totals.monopolyPct}%)\nOpen Rev: ${formatLakhs(territoryMarginData.totals.openRev)}\nEst. Scheme Free-Goods Leakage: ${formatINR(territoryMarginData.totals.freeGoodsLeakage)}`;
    } else {
      text = `*MADROSC PHARMA — ${metaInfo.title}*\nScope: ${scopeSummary}\nScoped Partners: ${scopedCustomers.length} | Active SKUs: ${products.filter((p) => p.status !== 'Inactive').length}`;
    }

    try {
      await navigator.clipboard.writeText(text);
      const waUrl = phone ? buildWhatsAppUrl(phone, text) : null;
      if (waUrl) window.open(waUrl, '_blank', 'noopener,noreferrer');
      addToast(waUrl ? 'WhatsApp summary copied & opened' : 'WhatsApp summary copied to clipboard', 'success');
    } catch {
      addToast('Failed to copy WhatsApp summary', 'error');
    }
  };

  const handleRowWhatsAppReminder = async (rowId: string, phone: string, message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      setCopiedRowId(rowId);
      setTimeout(() => setCopiedRowId((c) => (c === rowId ? null : c)), 1800);
      const waUrl = phone ? buildWhatsAppUrl(phone, message) : null;
      if (waUrl) window.open(waUrl, '_blank', 'noopener,noreferrer');
      addToast(waUrl ? 'Payment reminder copied & WhatsApp opened' : 'Payment reminder text copied', 'success');
    } catch {
      addToast('Could not copy reminder text', 'error');
    }
  };

  return (
    <OverlayDialog
      open={Boolean(reportId)}
      variant="drawer"
      size="wide"
      title={metaInfo.title}
      description={`${metaInfo.subtitle} · Scope: ${scopeSummary}`}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Live ERP Preview · Ready for export</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleWhatsAppSummary()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp Summary
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              Excel / CSV
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Branded PDF
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* 1. BRANDED PARTY STATEMENT OF ACCOUNT */}
        {reportId === 'party-statement' && partyStatement && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Select Franchise Partner Ledger
                </span>
                <select
                  aria-label="Select partner for Branded Party Statement"
                  value={partyStatement.customer.id}
                  onChange={(e) => onSelectPartyId(e.target.value)}
                  className="mt-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground cursor-pointer min-w-[240px]"
                >
                  {(scopedCustomers.length > 0 ? scopedCustomers : allCustomers).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firmName || c.name} ({c.state})
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-right text-[11px] space-y-0.5">
                <div>
                  <span className="text-muted-foreground">GSTIN: </span>
                  <strong className="font-mono text-foreground">{partyStatement.gstin}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">DL 20B / 21B: </span>
                  <strong className="text-foreground">
                    {partyStatement.dl20bNo} ({formatReportDate(partyStatement.dl20bExpiry)}) ·{' '}
                    {partyStatement.dl21bNo} ({formatReportDate(partyStatement.dl21bExpiry)})
                  </strong>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SummaryMiniCard label="Opening Balance" value={formatINR(partyStatement.openingBalance)} />
              <SummaryMiniCard label="Total Billed" value={formatINR(partyStatement.totalBilled)} tone="blue" />
              <SummaryMiniCard label="Total Paid & CN" value={formatINR(partyStatement.totalPaid + partyStatement.totalCreditNotes)} tone="emerald" />
              <SummaryMiniCard label="Closing Balance" value={formatINR(partyStatement.closingBalance)} tone="rose" />
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Ref / Invoice / UTR #</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Narration</th>
                    <th className="px-3 py-2.5 text-right">Debit (₹)</th>
                    <th className="px-3 py-2.5 text-right">Credit (₹)</th>
                    <th className="px-3 py-2.5 text-right">Running Bal (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr className="bg-muted/20 font-medium">
                    <td className="px-3 py-2">Opening</td>
                    <td className="px-3 py-2">—</td>
                    <td className="px-3 py-2">Opening Bal</td>
                    <td className="px-3 py-2 text-muted-foreground">Brought forward balance</td>
                    <td className="px-3 py-2 text-right font-mono">—</td>
                    <td className="px-3 py-2 text-right font-mono">—</td>
                    <td className="px-3 py-2 text-right font-mono font-bold">
                      {formatINR(partyStatement.openingBalance)}
                    </td>
                  </tr>
                  {partyStatement.lines.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        No invoices or payment UTRs recorded in this date window.
                      </td>
                    </tr>
                  ) : (
                    partyStatement.lines.map((line) => (
                      <tr key={line.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2 whitespace-nowrap">{formatReportDate(line.date)}</td>
                        <td className="px-3 py-2 font-mono font-semibold text-foreground">{line.refNo}</td>
                        <td className="px-3 py-2">{line.type}</td>
                        <td className="px-3 py-2 text-muted-foreground">{line.narration}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.debit > 0 ? formatINR(line.debit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {line.credit > 0 ? formatINR(line.credit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                          {formatINR(line.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. GSTR-1 B2B & TABLE 12 HSN SUMMARY */}
        {reportId === 'gstr1' && gstr1Data && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SummaryMiniCard label="B2B Invoices" value={String(gstr1Data.totals.invoiceCount)} />
              <SummaryMiniCard label="Taxable Value" value={formatINR(gstr1Data.totals.taxableValue)} tone="blue" />
              <SummaryMiniCard label="Total Tax (CGST/SGST/IGST)" value={formatINR(gstr1Data.totals.totalTax)} tone="emerald" />
              <SummaryMiniCard label="Gross B2B Total" value={formatINR(gstr1Data.totals.invoiceTotal)} />
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                B2B Partner Summary (By GSTIN &amp; Place of Supply)
              </h4>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Partner</th>
                      <th className="px-3 py-2">GSTIN</th>
                      <th className="px-3 py-2">State</th>
                      <th className="px-3 py-2 text-right">Inv</th>
                      <th className="px-3 py-2 text-right">Taxable (₹)</th>
                      <th className="px-3 py-2 text-right">CGST</th>
                      <th className="px-3 py-2 text-right">SGST</th>
                      <th className="px-3 py-2 text-right">IGST</th>
                      <th className="px-3 py-2 text-right">Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {gstr1Data.b2bRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-muted-foreground">
                          No invoices recorded in the active date range.
                        </td>
                      </tr>
                    ) : (
                      gstr1Data.b2bRows.map((r) => (
                        <tr key={r.customerId} className="hover:bg-muted/30">
                          <td className="px-3 py-2 font-semibold text-foreground">{r.partnerName}</td>
                          <td className="px-3 py-2 font-mono">{r.gstin}</td>
                          <td className="px-3 py-2">{r.state} ({r.stateCode})</td>
                          <td className="px-3 py-2 text-right font-mono">{r.invoiceCount}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(r.taxableValue)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(r.cgst)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(r.sgst)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(r.igst)}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold">{formatINR(r.invoiceTotal)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Table 12 — HSN Summary (3004 / 2106)
                </h4>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-3 py-2">HSN</th>
                        <th className="px-3 py-2 text-right">GST %</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Taxable (₹)</th>
                        <th className="px-3 py-2 text-right">Total Tax (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {gstr1Data.hsnRows.map((h) => (
                        <tr key={`${h.hsnCode}-${h.gstRatePct}`}>
                          <td className="px-3 py-2">
                            <strong className="font-mono">{h.hsnCode}</strong>
                            <span className="block text-[10px] text-muted-foreground">{h.description}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{h.gstRatePct}%</td>
                          <td className="px-3 py-2 text-right font-mono">{h.totalQty}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(h.taxableValue)}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold">{formatINR(h.totalTax)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Table 13 — Document Series Summary
                </h4>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-3 py-2">Document Type</th>
                        <th className="px-3 py-2">Series Range</th>
                        <th className="px-3 py-2 text-right">Issued</th>
                        <th className="px-3 py-2 text-right">CN / Canc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {gstr1Data.docSeriesRows.map((d) => (
                        <tr key={d.documentType}>
                          <td className="px-3 py-2 font-medium">{d.documentType}</td>
                          <td className="px-3 py-2 font-mono text-[10px]">
                            {d.firstDocNo} → {d.lastDocNo}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold">{d.totalIssued}</td>
                          <td className="px-3 py-2 text-right font-mono">{d.cancelledOrCreditNotes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. OUTSTANDING RECEIVABLES & 30/60/90-DAY AGING */}
        {reportId === 'aging' && agingData && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SummaryMiniCard label="Total Receivables" value={formatINR(agingData.bucketTotals.total)} />
              <SummaryMiniCard label="0–30 Days Current" value={formatINR(agingData.bucketTotals.d0_30)} tone="blue" />
              <SummaryMiniCard label="31–90 Days Overdue" value={formatINR(agingData.bucketTotals.d31_60 + agingData.bucketTotals.d61_90)} tone="amber" />
              <SummaryMiniCard label="90+ Days Critical" value={formatINR(agingData.bucketTotals.d90Plus)} tone="rose" />
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2">Partner</th>
                    <th className="px-3 py-2 text-right">O/S (₹)</th>
                    <th className="px-3 py-2 text-right">Limit Util</th>
                    <th className="px-3 py-2 text-right">0–30d</th>
                    <th className="px-3 py-2 text-right">31–60d</th>
                    <th className="px-3 py-2 text-right">61–90d</th>
                    <th className="px-3 py-2 text-right">90d+</th>
                    <th className="px-3 py-2 text-right">WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {agingData.rows.map((r) => (
                    <tr key={r.customer.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <span className="font-semibold text-foreground block">{r.partnerName}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {r.state} · {r.executive} · Oldest: {r.oldestInvoiceNo} ({r.oldestAgeDays}d)
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                        {formatINR(r.outstanding)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        <span className={r.utilizationPct >= 85 ? 'text-rose-600 font-bold' : ''}>
                          {r.utilizationPct}%
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(r.bucket0_30)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                        {formatINR(r.bucket31_60)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-orange-700 dark:text-orange-300">
                        {formatINR(r.bucket61_90)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400">
                        {formatINR(r.bucket90Plus)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleRowWhatsAppReminder(r.customer.id, r.contact, r.whatsappReminderText)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          {copiedRowId === r.customer.id ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <MessageCircle className="h-3 w-3" />
                          )}
                          Remind
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. DL 20B/21B & e-WAY BILL (>50K) COMPLIANCE AUDIT */}
        {reportId === 'compliance' && complianceData && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SummaryMiniCard label="Critical Expired DL" value={String(complianceData.summary.criticalDl)} tone="rose" />
              <SummaryMiniCard label="Expiring / Missing Docs" value={String(complianceData.summary.warningDl)} tone="amber" />
              <SummaryMiniCard label="e-Way Bills (>₹50k)" value={String(complianceData.summary.ewayTotal)} tone="blue" />
              <SummaryMiniCard label="Pending LR Tracking" value={String(complianceData.summary.ewayPendingLr)} tone="rose" />
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Drug License (20B / 21B) &amp; Statutory Gate Audit
              </h4>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Partner</th>
                      <th className="px-3 py-2">GSTIN</th>
                      <th className="px-3 py-2">Form 20B Exp</th>
                      <th className="px-3 py-2">Form 21B Exp</th>
                      <th className="px-3 py-2">Severity</th>
                      <th className="px-3 py-2">Audit Findings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {complianceData.dlRows.map((d) => (
                      <tr key={d.customerId} className="hover:bg-muted/30">
                        <td className="px-3 py-2">
                          <span className="font-semibold text-foreground block">{d.partnerName}</span>
                          <span className="text-[10px] text-muted-foreground">{d.state} · {d.executive}</span>
                        </td>
                        <td className="px-3 py-2 font-mono">{d.gstin}</td>
                        <td className="px-3 py-2">{formatReportDate(d.dl20bExpiry)}</td>
                        <td className="px-3 py-2">{formatReportDate(d.dl21bExpiry)}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              d.severity === 'Critical'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : d.severity === 'Warning'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {d.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{d.issues.join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                e-Way Bill Consignments (&gt;₹50,000) &amp; Transport LR Tracking
              </h4>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Invoice #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Partner</th>
                      <th className="px-3 py-2 text-right">Value (₹)</th>
                      <th className="px-3 py-2">Transport / LR #</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {complianceData.ewayRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-muted-foreground">
                          No consignments above ₹50,000 in this period.
                        </td>
                      </tr>
                    ) : (
                      complianceData.ewayRows.map((e) => (
                        <tr key={e.invoiceId}>
                          <td className="px-3 py-2 font-mono font-semibold">{e.invoiceNo}</td>
                          <td className="px-3 py-2">{formatReportDate(e.date)}</td>
                          <td className="px-3 py-2">{e.partnerName}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold">{formatINR(e.amount)}</td>
                          <td className="px-3 py-2 font-mono">{e.transportLr}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                e.status === 'LR Recorded'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {e.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 5. MONOPOLY VS NON-MONOPOLY TERRITORY & MARGIN LEAKAGE */}
        {reportId === 'territory-margin' && territoryMarginData && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SummaryMiniCard label="Monopoly Sales" value={formatLakhs(territoryMarginData.totals.monopolyRev)} tone="blue" />
              <SummaryMiniCard label="Open / Non-Mono Sales" value={formatLakhs(territoryMarginData.totals.openRev)} />
              <SummaryMiniCard label="Monopoly Share" value={`${territoryMarginData.totals.monopolyPct}%`} tone="emerald" />
              <SummaryMiniCard label="Scheme Free-Goods Value" value={formatINR(territoryMarginData.totals.freeGoodsLeakage)} tone="amber" />
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                State-Wise Monopoly vs. Open Territory Split
              </h4>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">State</th>
                      <th className="px-3 py-2 text-right">Partners</th>
                      <th className="px-3 py-2 text-right">Monopoly (₹)</th>
                      <th className="px-3 py-2 text-right">Open (₹)</th>
                      <th className="px-3 py-2 text-right">Total (₹)</th>
                      <th className="px-3 py-2 text-right">Mono %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {territoryMarginData.stateRows.map((s) => (
                      <tr key={s.state}>
                        <td className="px-3 py-2 font-semibold">{s.state}</td>
                        <td className="px-3 py-2 text-right font-mono">{s.partnerCount}</td>
                        <td className="px-3 py-2 text-right font-mono text-purple-700 dark:text-purple-300">
                          {formatINR(s.monopolyRevenue)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(s.nonMonopolyRevenue)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold">{formatINR(s.totalRevenue)}</td>
                        <td className="px-3 py-2 text-right font-mono">{s.monopolySharePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                SKU-Level Net Margin After Free-Goods Schemes
              </h4>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Brand</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">Net Rate</th>
                      <th className="px-3 py-2">Scheme</th>
                      <th className="px-3 py-2 text-right">Net Margin %</th>
                      <th className="px-3 py-2 text-right">Free Goods (₹)</th>
                      <th className="px-3 py-2">Guardrail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {territoryMarginData.skuRows.map((k) => (
                      <tr key={k.productId}>
                        <td className="px-3 py-2">
                          <span className="font-semibold block">{k.brandName}</span>
                          <span className="text-[10px] text-muted-foreground">{k.segment}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(k.ptr)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(k.netRate)}</td>
                        <td className="px-3 py-2">{k.schemeLabel}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold">{k.netMarginPct}%</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(k.estimatedFreeGoodsValue)}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              k.riskTag === 'Healthy'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : k.riskTag === 'Tight (<25%)'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {k.riskTag}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 6 & 7. CLIENT DIRECTORY & PRODUCT CATALOG */}
        {reportId === 'clients-master' && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2">Firm Name</th>
                  <th className="px-3 py-2">Proprietor</th>
                  <th className="px-3 py-2">State / District</th>
                  <th className="px-3 py-2">Tier</th>
                  <th className="px-3 py-2 text-right">Sales MTD (₹)</th>
                  <th className="px-3 py-2 text-right">Outstanding (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {scopedCustomers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-semibold">{c.firmName || c.name}</td>
                    <td className="px-3 py-2">{c.personName}</td>
                    <td className="px-3 py-2">{c.district ? `${c.district}, ` : ''}{c.state}</td>
                    <td className="px-3 py-2">{c.tier}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatINR(c.salesThisMonth || 0)}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-rose-600 dark:text-rose-400">
                      {formatINR(c.outstandingBalance || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportId === 'products-master' && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2">Brand Name</th>
                  <th className="px-3 py-2">Composition</th>
                  <th className="px-3 py-2">Segment</th>
                  <th className="px-3 py-2">Packing</th>
                  <th className="px-3 py-2 text-right">MRP (₹)</th>
                  <th className="px-3 py-2 text-right">Rate (₹)</th>
                  <th className="px-3 py-2">HSN</th>
                  <th className="px-3 py-2 text-right">GST %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-semibold">{p.brandName}</td>
                    <td className="px-3 py-2 text-muted-foreground">{p.composition}</td>
                    <td className="px-3 py-2">{p.segment || 'General'}</td>
                    <td className="px-3 py-2 font-mono">{p.packing}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatINR(p.mrp)}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(p.purchaseRate)}</td>
                    <td className="px-3 py-2 font-mono">{p.hsnCode || '30049099'}</td>
                    <td className="px-3 py-2 text-right font-mono">{p.gstPercentage ?? 5}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </OverlayDialog>
  );
};

function SummaryMiniCard({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'blue' | 'emerald' | 'amber' | 'rose';
}) {
  const valueColor =
    tone === 'blue'
      ? 'text-blue-700 dark:text-blue-300'
      : tone === 'emerald'
        ? 'text-emerald-700 dark:text-emerald-400'
        : tone === 'amber'
          ? 'text-amber-700 dark:text-amber-300'
          : tone === 'rose'
            ? 'text-rose-700 dark:text-rose-400'
            : 'text-foreground';

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
        {label}
      </span>
      <span className={`mt-0.5 block text-sm font-bold font-mono tabular-nums ${valueColor}`}>
        {value}
      </span>
    </div>
  );
}
