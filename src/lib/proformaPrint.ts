import type { LeadProforma } from '../types';
import type { EnterpriseSettings } from './workspace';
import { formatINR } from './currencyFormat';
import { numberToIndianWords } from './leadsEngine';
import { sanitizePharmaText } from './textSanitizer';
import { logExportAudit } from './exportAudit';
import { resolveProformaWorkspace } from './partnerProforma';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

interface PdfTaxSlab {
  gstPct: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

function buildPdfTaxSlabs(proforma: LeadProforma): PdfTaxSlab[] {
  const map = new Map<number, number>();
  let itemsTaxableSum = 0;
  for (const it of proforma.items || []) {
    const pct = Math.max(0, Number(it.gstPct) || 0);
    const taxable = Math.max(0, Number(it.taxableAmount) || 0);
    if (taxable > 0) {
      itemsTaxableSum = round2(itemsTaxableSum + taxable);
      map.set(pct, round2((map.get(pct) || 0) + taxable));
    }
  }
  const billDiscRatio =
    itemsTaxableSum > 0 && Number(proforma.taxableAmount) >= 0 && proforma.taxableAmount < itemsTaxableSum
      ? proforma.taxableAmount / itemsTaxableSum
      : 1;
  if (billDiscRatio !== 1) {
    for (const [pct, val] of Array.from(map.entries())) {
      map.set(pct, round2(val * billDiscRatio));
    }
  }
  const freight = Number(proforma.freightAmount) || 0;
  const freightPct = Number(proforma.freightGstPct) || 0;
  if (freight > 0 && freightPct > 0) {
    map.set(freightPct, round2((map.get(freightPct) || 0) + freight));
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([gstPct, taxable]) => {
      const totalTax = round2((taxable * gstPct) / 100);
      if (proforma.taxType === 'CGST_SGST') {
        const half = round2(totalTax / 2);
        return { gstPct, taxable, cgst: half, sgst: round2(totalTax - half), igst: 0, totalTax };
      }
      return { gstPct, taxable, cgst: 0, sgst: 0, igst: totalTax, totalTax };
    });
}

function getStatusPillStyle(status: LeadProforma['status']): { bg: string; color: string; border: string } {
  switch (status) {
    case 'Approved':
    case 'Accepted':
      return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
    case 'Pending Approval':
      return { bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
    case 'Shared':
    case 'Sent':
      return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
    case 'Converted':
      return { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' };
    case 'Cancelled':
      return { bg: '#fff1f2', color: '#be123c', border: '#fecdd3' };
    default:
      return { bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' };
  }
}

/**
 * MNC-Grade A4 Proforma Invoice PDF Print Window.
 * Strict Trade-Secret & Pricing Rule:
 *   - Displays ONLY Rate & MRP (ZERO PTS, PTR, Purchase Rate, Cost, Margin, or Manufacturer).
 *   - Never prints internal Loss/Low-Margin/Cost-Increased warnings on client-facing PDFs.
 */
export function openProformaPrintWindow(params: {
  proforma: LeadProforma;
  company: EnterpriseSettings['company'];
  isPendingApprovalWatermark?: boolean;
  generatedBy?: string;
  generatedByEmail?: string;
  generatedByRole?: string;
}): boolean {
  const {
    proforma,
    company,
    isPendingApprovalWatermark,
    generatedBy,
    generatedByEmail,
    generatedByRole,
  } = params;

  const printWin = window.open('', '_blank', 'width=1080,height=860');
  if (!printWin) return false;

  const footerActor = generatedBy || proforma.createdBy || 'Madrosc Team';
  const footerStamp = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  void logExportAudit({
    userEmail: generatedByEmail || proforma.createdBy || 'user@madroscpharma.in',
    userRole: generatedByRole || 'user',
    exportType: 'PROFORMA_PDF',
    entityRef: proforma.proformaNumber,
    recordCount: proforma.items.length,
  });

  const showPendingWatermark =
    Boolean(isPendingApprovalWatermark) || proforma.status === 'Pending Approval';
  const showApprovedWatermark = proforma.status === 'Approved';
  const watermarkText = showPendingWatermark
    ? 'DRAFT · PENDING APPROVAL'
    : showApprovedWatermark
      ? 'APPROVED PROFORMA'
      : '';
  const watermarkColor = showPendingWatermark
    ? 'rgba(180, 83, 9, 0.08)'
    : 'rgba(4, 120, 87, 0.06)';

  const issueDate = new Date(proforma.createdAt || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const validUntilDate = new Date(
    new Date(proforma.createdAt || Date.now()).getTime() +
      (proforma.validityDays || 7) * 86_400_000,
  ).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const cleanNotesForDisplay = String(proforma.notes || '')
    .replace(/\s*\[BillCashDisc:(pct|flat):[0-9]+(?:\.[0-9]+)?\]\s*$/i, '')
    .trim();
  const statusStyle = getStatusPillStyle(proforma.status);
  const taxSlabs = buildPdfTaxSlabs(proforma);
  const totalQty = proforma.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const totalFree = proforma.items.reduce((s, it) => s + (Number(it.freeQty) || 0), 0);
  const discountTotal = round2(Math.max(0, (proforma.subtotalAmount || 0) - (proforma.taxableAmount || 0)));
  const freightAmount = Number(proforma.freightAmount) || 0;
  const freightGstPct = Number(proforma.freightGstPct) || 0;
  const freightGstAmount = Number(proforma.freightGstAmount) || (freightAmount > 0 && freightGstPct > 0 ? round2((freightAmount * freightGstPct) / 100) : 0);

  const rowsHtml = proforma.items
    .map((item, idx) => {
      const rateChanged = item.standardRate > 0 && item.appliedRate < item.standardRate - 0.01;
      return `
        <tr>
          <td class="num muted">${idx + 1}</td>
          <td class="prod-cell">
            <div class="brand">${esc(sanitizePharmaText(item.brandName))}</div>
            <div class="salt">${esc(sanitizePharmaText(item.composition))}</div>
            ${
              rateChanged && proforma.status === 'Approved'
                ? `<div class="special-tag">Special Rate</div>`
                : ''
            }
          </td>
          <td class="mono muted">${esc(item.hsnCode || '30049099')}</td>
          <td>${esc(sanitizePharmaText(item.packing))}</td>
          <td class="num strong">${item.qty}</td>
          <td class="num ${item.freeQty > 0 ? 'free-val' : 'muted'}">${item.freeQty > 0 ? `+${item.freeQty}` : '—'}</td>
          <td class="num muted">${item.mrp && item.mrp > 0 ? formatINR(item.mrp) : '—'}</td>
          <td class="num strong">${formatINR(item.appliedRate)}</td>
          <td class="num muted">${item.discountPct > 0 ? `${item.discountPct}%` : '—'}</td>
          <td class="num muted">${item.gstPct}%</td>
          <td class="num">${formatINR(item.taxableAmount)}</td>
          <td class="num strong">${formatINR(item.lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  const taxSlabRowsHtml =
    taxSlabs.length > 0
      ? taxSlabs
          .map((s) =>
            proforma.taxType === 'CGST_SGST'
              ? `
                <tr>
                  <td>GST ${s.gstPct}%</td>
                  <td class="num">${formatINR(s.taxable)}</td>
                  <td class="num">${(s.gstPct / 2).toFixed(1)}% · ${formatINR(s.cgst)}</td>
                  <td class="num">${(s.gstPct / 2).toFixed(1)}% · ${formatINR(s.sgst)}</td>
                  <td class="num strong">${formatINR(s.totalTax)}</td>
                </tr>`
              : `
                <tr>
                  <td>IGST ${s.gstPct}%</td>
                  <td class="num">${formatINR(s.taxable)}</td>
                  <td class="num">${s.gstPct}% · ${formatINR(s.igst)}</td>
                  <td class="num strong">${formatINR(s.totalTax)}</td>
                </tr>`,
          )
          .join('')
      : '';

  const sellerCode = String(company.gstin || '').trim().slice(0, 2) || '04';
  const buyerCode = String(proforma.billToGstin || '').trim().slice(0, 2) || '—';
  const taxModeLabel =
    proforma.taxType === 'CGST_SGST' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)';

  const freightTotalsHtml =
    freightAmount > 0
      ? `<tr>
           <td>Freight &amp; Forwarding${proforma.freightNote ? ` <span class="muted">(${esc(proforma.freightNote)})</span>` : ''}${freightGstPct > 0 ? ` <span class="muted">· +${freightGstPct}% GST</span>` : ''}</td>
           <td class="num">${formatINR(freightAmount)}</td>
         </tr>`
      : '';

  const taxTotalsHtml =
    proforma.taxType === 'CGST_SGST'
      ? `
        <tr><td>CGST Output Tax</td><td class="num">${formatINR(proforma.cgstAmount)}</td></tr>
        <tr><td>SGST Output Tax</td><td class="num">${formatINR(proforma.sgstAmount)}</td></tr>
      `
      : `<tr><td>IGST Output Tax</td><td class="num">${formatINR(proforma.igstAmount)}</td></tr>`;

  const isAcquisition = resolveProformaWorkspace(proforma) === 'acquisition';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(proforma.proformaNumber)} — ${esc(proforma.billToFirm)}</title>
  <style>
    @page { size: A4 portrait; margin: 9mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: 'Segoe UI', Inter, -apple-system, BlinkMacSystemFont, Arial, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      max-width: 840px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      padding: 10px 16px;
      border-radius: 10px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06);
    }
    .toolbar-info { font-size: 12px; font-weight: 700; color: #1e293b; }
    .toolbar-actions { display: flex; gap: 8px; }
    .btn {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      padding: 7px 14px;
      border-radius: 7px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .btn:hover { background: #f8fafc; }
    .btn-primary { background: #0f172a; border-color: #0f172a; color: #ffffff; }
    .btn-primary:hover { background: #1e293b; }

    .sheet {
      position: relative;
      max-width: 840px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.07);
    }
    .accent-bar {
      height: 3px;
      background: #0f172a;
    }
    .masthead {
      background: #ffffff;
      color: #0f172a;
      padding: 20px 26px 15px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      border-bottom: 1.5px solid #0f172a;
    }
    .brand-block { display: flex; gap: 14px; align-items: flex-start; }
    .logo-badge {
      width: 48px;
      height: 48px;
      border-radius: 10px;
      background: #0f172a;
      color: #ffffff;
      font-weight: 900;
      font-size: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .logo-img {
      width: 52px;
      height: 52px;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      background: #fff;
      padding: 3px;
      flex-shrink: 0;
    }
    .co-name { font-size: 21px; font-weight: 800; letter-spacing: -0.025em; margin: 0; line-height: 1.15; color: #0f172a; }
    .co-sub { font-size: 10.5px; color: #475569; margin-top: 3px; line-height: 1.48; max-width: 430px; }
    .co-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .co-chip {
      font-size: 9.2px;
      font-weight: 700;
      padding: 1.5px 6px;
      border-radius: 4px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      color: #1e293b;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    .doc-plaque {
      text-align: right;
      min-width: 220px;
      flex-shrink: 0;
    }
    .doc-badge {
      display: inline-block;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: #475569;
      margin-bottom: 2px;
    }
    .doc-no {
      font-size: 20px;
      font-weight: 900;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
      margin: 0;
      color: #0f172a;
    }
    .doc-meta-rows {
      margin-top: 6px;
      font-size: 10.2px;
      line-height: 1.52;
      color: #475569;
    }
    .doc-meta-rows strong { color: #0f172a; font-weight: 700; }
    .status-pill {
      display: inline-block;
      margin-top: 6px;
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      background: ${statusStyle.bg};
      color: ${statusStyle.color};
      border: 1px solid ${statusStyle.border};
    }

    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-30deg);
      font-size: 46px;
      font-weight: 900;
      letter-spacing: 0.1em;
      color: ${watermarkColor};
      pointer-events: none;
      white-space: nowrap;
      z-index: 1;
      text-transform: uppercase;
    }

    .body-pad { padding: 14px 26px 20px; position: relative; z-index: 2; }

    .info-grid {
      display: grid;
      grid-template-columns: 1.25fr 1fr 1.05fr;
      gap: 10px;
    }
    .info-card {
      border: 1px solid #d5dce6;
      border-radius: 6px;
      padding: 9px 11px;
      background: #ffffff;
      font-size: 10.2px;
      line-height: 1.48;
    }
    .info-card h4 {
      margin: 0 0 5px;
      font-size: 8.6px;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #475569;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 3px;
    }
    .firm-title { font-size: 12.5px; font-weight: 800; color: #0f172a; margin-bottom: 2px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .muted { color: #64748b; }
    .strong { font-weight: 700; color: #0f172a; }
    .free-val { color: #047857; font-weight: 700; }
    .special-tag {
      display: inline-block;
      margin-top: 2px;
      font-size: 8.5px;
      font-weight: 700;
      color: #047857;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      border-radius: 3px;
      padding: 0 4px;
    }

    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-top: 14px;
      font-size: 10px;
      border: 1px solid #cbd5e1;
    }
    table.items thead { display: table-header-group; }
    table.items tr { page-break-inside: avoid; }
    table.items th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 800;
      text-align: left;
      padding: 7px 6px;
      font-size: 8.8px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      border-bottom: 1.5px solid #0f172a;
      border-right: 1px solid #e2e8f0;
    }
    table.items th:last-child, table.items td:last-child { border-right: none; }
    table.items th.num, table.items td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    table.items tbody tr:nth-child(even) td { background: #fafafa; }
    table.items td {
      padding: 6px 6px;
      border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #edf2f7;
      vertical-align: top;
    }
    .prod-cell { min-width: 185px; }
    .brand { font-weight: 700; color: #0f172a; font-size: 10.5px; }
    .salt { font-size: 8.9px; color: #475569; margin-top: 1px; line-height: 1.32; }
    table.items tfoot td {
      background: #f8fafc;
      font-weight: 800;
      font-size: 10px;
      border-top: 1.5px solid #0f172a;
      padding: 6px;
    }

    .bottom-grid {
      display: grid;
      grid-template-columns: 1.28fr 1fr;
      gap: 14px;
      margin-top: 14px;
      align-items: start;
      page-break-inside: avoid;
    }
    .words-box {
      border: 1px solid #d5dce6;
      border-left: 3px solid #0f172a;
      border-radius: 5px;
      padding: 8px 11px;
      background: #f8fafc;
      font-size: 10.3px;
      margin-bottom: 10px;
    }
    .words-label {
      font-size: 8.2px;
      text-transform: uppercase;
      letter-spacing: 0.09em;
      font-weight: 800;
      color: #475569;
    }
    .words-val { font-weight: 800; color: #0f172a; margin-top: 2px; }

    table.slab {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
      border: 1px solid #cbd5e1;
      margin-bottom: 10px;
    }
    table.slab th {
      background: #f1f5f9;
      color: #334155;
      padding: 5px 6px;
      font-size: 8.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-align: left;
      border-bottom: 1px solid #cbd5e1;
    }
    table.slab th.num, table.slab td.num { text-align: right; font-variant-numeric: tabular-nums; }
    table.slab td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; }

    .totals-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
      background: #ffffff;
    }
    table.totals { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    table.totals td { padding: 5.5px 10px; border-bottom: 1px solid #f1f5f9; }
    table.totals td.num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
    table.totals tr.grand td {
      background: #f1f5f9;
      color: #0f172a;
      font-size: 13.5px;
      font-weight: 900;
      padding: 9px 10px;
      border-top: 2px solid #0f172a;
      border-bottom: 2px solid #0f172a;
    }

    .terms-box {
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 8px 10px;
      font-size: 9.3px;
      line-height: 1.48;
      color: #334155;
      background: #ffffff;
    }
    .terms-box h4 {
      margin: 0 0 3px;
      font-size: 8.3px;
      text-transform: uppercase;
      letter-spacing: 0.09em;
      color: #475569;
    }

    .footer-sign {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 20px;
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px solid #cbd5e1;
      font-size: 9.2px;
      color: #475569;
      page-break-inside: avoid;
    }
    .sign-box { text-align: right; min-width: 210px; }
    .sign-for { font-size: 10px; color: #0f172a; }
    .sign-line {
      margin-top: 34px;
      padding-top: 4px;
      border-top: 1.25px solid #0f172a;
      font-weight: 800;
      color: #0f172a;
      font-size: 10px;
    }
    .audit-stamp {
      margin-top: 6px;
      font-size: 8.5px;
      color: #64748b;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { border: none; border-radius: 0; box-shadow: none; max-width: 100%; }
      .toolbar { display: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-info">Proforma Preview · ${esc(proforma.proformaNumber)} · ${esc(proforma.billToFirm)}</div>
    <div class="toolbar-actions">
      <button class="btn btn-primary" onclick="window.print()">Download PDF / Print</button>
      <button class="btn" onclick="window.close()">Close</button>
    </div>
  </div>

  <div class="sheet">
    ${watermarkText ? `<div class="watermark">${esc(watermarkText)}</div>` : ''}
    <div class="accent-bar"></div>
    <div class="masthead">
      <div class="brand-block">
        ${
          company.logoDataUrl
            ? `<img src="${esc(company.logoDataUrl)}" class="logo-img" alt="Logo" />`
            : `<div class="logo-badge">M</div>`
        }
        <div>
          <h1 class="co-name">${esc(company.legalCompanyName || 'Madrosc Pharma')}</h1>
          <div class="co-sub">
            ${esc(company.officeAddress || '')}<br/>
            Tel: ${esc(company.officialPhone || '—')} &nbsp;·&nbsp; Email: ${esc(company.officialEmail || '—')}
          </div>
          <div class="co-chips">
            ${company.gstin ? `<span class="co-chip">GSTIN ${esc(company.gstin)}</span>` : ''}
            ${company.dl20bNumber ? `<span class="co-chip">DL 20B: ${esc(company.dl20bNumber)}</span>` : ''}
            ${company.dl21bNumber ? `<span class="co-chip">DL 21B: ${esc(company.dl21bNumber)}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="doc-plaque">
        <div class="doc-badge">Proforma Invoice</div>
        <h2 class="doc-no">${esc(proforma.proformaNumber)}</h2>
        <div class="doc-meta-rows">
          <div>Date: <strong>${esc(issueDate)}</strong></div>
          <div>Valid Until: <strong>${esc(validUntilDate)}</strong> (${proforma.validityDays}d)</div>
          <div>Billing: <strong>Franchise Rate</strong>${proforma.revisionNo && proforma.revisionNo > 1 ? ` · Rev ${proforma.revisionNo}` : ''}</div>
        </div>
        <div class="status-pill">${esc(proforma.status)}</div>
      </div>
    </div>

    <div class="body-pad">
      <div class="info-grid">
        <div class="info-card">
          <h4>Bill To · ${isAcquisition ? 'Prospective Partner' : 'Franchise Partner'}</h4>
          <div class="firm-title">${esc(proforma.billToFirm)}</div>
          <div>Attn: <strong>${esc(proforma.billToContact || 'Proprietor')}</strong>${proforma.billToPhone ? ` · <span class="mono">${esc(proforma.billToPhone)}</span>` : ''}</div>
          <div>${esc(proforma.billToAddress || [proforma.billToDistrict, proforma.billToState].filter(Boolean).join(', '))}</div>
          <div><strong>GSTIN:</strong> <span class="mono">${esc(proforma.billToGstin || 'Applied / Pending')}</span></div>
          <div><strong>DL 20B/21B:</strong> ${esc([proforma.billToDl20b, proforma.billToDl21b].filter(Boolean).join(' / ') || 'Pending Verification')}</div>
        </div>

        <div class="info-card">
          <h4>Supply &amp; Tax Details</h4>
          <div><strong>Place of Supply:</strong> ${esc([proforma.billToDistrict, proforma.billToState].filter(Boolean).join(', ') || '—')}</div>
          <div><strong>State Codes:</strong> Seller <span class="mono">${esc(sellerCode)}</span> → Buyer <span class="mono">${esc(buyerCode)}</span></div>
          <div><strong>Tax Regime:</strong> ${esc(taxModeLabel)}</div>
          <div><strong>Payment Terms:</strong> ${esc(proforma.paymentTerms || 'Advance via RTGS/NEFT')}</div>
          <div><strong>Prepared By:</strong> ${esc(proforma.createdBy || 'Team')}</div>
        </div>

        <div class="info-card">
          <h4>Bank &amp; Remittance (NEFT / UPI)</h4>
          <div><strong>Bank:</strong> ${esc(company.bankName || '—')}</div>
          <div><strong>A/C No:</strong> <span class="mono strong">${esc(company.bankAccountNumber || '—')}</span></div>
          <div><strong>IFSC:</strong> <span class="mono strong">${esc(company.bankIfsc || '—')}</span></div>
          <div><strong>UPI ID:</strong> <span class="mono">${esc(company.upiId || '—')}</span></div>
          <div class="muted" style="margin-top:2px;font-size:9px;">Share UTR / receipt copy for priority dispatch.</div>
        </div>
      </div>

      <table class="items">
        <thead>
          <tr>
            <th class="num" style="width:26px">#</th>
            <th>Product &amp; Composition</th>
            <th>HSN</th>
            <th>Pack</th>
            <th class="num">Qty</th>
            <th class="num">Free</th>
            <th class="num">MRP</th>
            <th class="num">Rate</th>
            <th class="num">Disc</th>
            <th class="num">GST</th>
            <th class="num">Taxable</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="4">Summary (${proforma.items.length} SKU${proforma.items.length === 1 ? '' : 's'})</td>
            <td class="num">${totalQty}</td>
            <td class="num free-val">${totalFree > 0 ? `+${totalFree}` : '—'}</td>
            <td colspan="4"></td>
            <td class="num">${formatINR(proforma.taxableAmount)}</td>
            <td class="num">${formatINR(round2((proforma.taxableAmount || 0) + proforma.items.reduce((s, it) => s + (Number(it.gstAmount) || 0), 0)))}</td>
          </tr>
        </tfoot>
      </table>

      <div class="bottom-grid">
        <div>
          <div class="words-box">
            <div class="words-label">Amount Chargeable (in Words)</div>
            <div class="words-val">${esc(numberToIndianWords(proforma.grandTotal))}</div>
          </div>

          ${
            taxSlabs.length > 0
              ? `<table class="slab">
                   <thead>
                     <tr>
                       <th>GST Slab</th>
                       <th class="num">Taxable Value</th>
                       ${
                         proforma.taxType === 'CGST_SGST'
                           ? `<th class="num">CGST</th><th class="num">SGST</th>`
                           : `<th class="num">IGST</th>`
                       }
                       <th class="num">Total Tax</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${taxSlabRowsHtml}
                   </tbody>
                 </table>`
              : ''
          }

          <div class="terms-box">
            <h4>Dispatch Notes &amp; Franchise Terms</h4>
            <div>${esc(cleanNotesForDisplay || '1. Goods are dispatched from Chandigarh Hub upon payment realization. 2. Rates are valid for the stated validity window. 3. Subject to valid Drug License & GST verification.')}</div>
          </div>
        </div>

        <div class="totals-card">
          <table class="totals">
            <tr><td>Gross Subtotal</td><td class="num">${formatINR(proforma.subtotalAmount)}</td></tr>
            ${
              discountTotal > 0
                ? `<tr><td>Trade Discount</td><td class="num" style="color:#b45309;">− ${formatINR(discountTotal)}</td></tr>`
                : ''
            }
            <tr><td>Taxable Goods Value</td><td class="num">${formatINR(proforma.taxableAmount)}</td></tr>
            ${
              (proforma.freeGoodsValue || 0) > 0
                ? `<tr><td>Free-Goods Scheme Value <span class="muted">(Info)</span></td><td class="num free-val">${formatINR(proforma.freeGoodsValue)}</td></tr>`
                : ''
            }
            ${freightTotalsHtml}
            ${freightAmount > 0 && freightGstAmount > 0 ? `<tr><td class="muted">Freight GST (${freightGstPct}%)</td><td class="num muted">${formatINR(freightGstAmount)}</td></tr>` : ''}
            ${taxTotalsHtml}
            <tr><td>Round Off</td><td class="num">${proforma.roundOff >= 0 ? '+' : ''}${proforma.roundOff.toFixed(2)}</td></tr>
            <tr class="grand"><td>GRAND TOTAL</td><td class="num">${formatINR(proforma.grandTotal)}</td></tr>
          </table>
        </div>
      </div>

      <div class="footer-sign">
        <div>
          <strong>Declaration:</strong> This is a computer-generated Proforma Quotation and not a final GST Tax Invoice.
          Goods once sold against confirmed territory invoice are subject to Chandigarh Jurisdiction only.
          <div class="audit-stamp">
            Generated by ${esc(footerActor)} · ${esc(footerStamp)} · Confidential — ${esc(company.legalCompanyName || 'Madrosc Pharma')}
          </div>
        </div>
        <div class="sign-box">
          <div class="sign-for">For <strong>${esc(company.legalCompanyName || 'Madrosc Pharma')}</strong></div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    setTimeout(function () { try { window.focus(); } catch (e) {} }, 180);
  </script>
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}
