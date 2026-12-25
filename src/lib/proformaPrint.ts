import type { LeadProforma } from '../types';
import type { EnterpriseSettings } from './workspace';
import { formatINR } from './currencyFormat';
import { numberToIndianWords } from './leadsEngine';
import { sanitizePharmaText } from './textSanitizer';
import { logExportAudit } from './exportAudit';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
  const printWin = window.open('', '_blank', 'width=1020,height=840');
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
    ? 'DRAFT — PENDING APPROVAL'
    : showApprovedWatermark
      ? 'APPROVED PROFORMA'
      : 'PROFORMA QUOTATION';
  const watermarkColor = showPendingWatermark
    ? 'rgba(217, 119, 6, 0.14)'
    : showApprovedWatermark
      ? 'rgba(5, 150, 105, 0.10)'
      : 'rgba(100, 116, 139, 0.08)';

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

  const rowsHtml = proforma.items
    .map((item, idx) => {
      const rateChanged = Math.abs(item.appliedRate - item.standardRate) > 0.01;
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td>
            <div class="brand">${esc(sanitizePharmaText(item.brandName))}</div>
            <div class="salt">${esc(sanitizePharmaText(item.composition))}</div>
            ${
              item.requiresApproval
                ? `<div class="flag-amber">Custom / Unapproved Term</div>`
                : rateChanged
                  ? `<div class="flag-green">Approved Special Rate</div>`
                  : ''
            }
          </td>
          <td>${esc(item.hsnCode || '30049099')}</td>
          <td>${esc(sanitizePharmaText(item.packing))}</td>
          <td class="num">${item.qty}</td>
          <td class="num">${item.freeQty > 0 ? `+${item.freeQty}` : '—'}</td>
          <td class="num">${item.mrp && item.mrp > 0 ? formatINR(item.mrp) : '—'}</td>
          <td class="num">
            ${formatINR(item.appliedRate)}
            ${rateChanged ? `<div class="strike">${formatINR(item.standardRate)}</div>` : ''}
          </td>
          <td class="num">${item.discountPct > 0 ? `${item.discountPct}%` : '—'}</td>
          <td class="num">${item.gstPct}%</td>
          <td class="num">${formatINR(item.taxableAmount)}</td>
          <td class="num bold">${formatINR(item.lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  const freightAmount = Number(proforma.freightAmount) || 0;
  const freightGstPct = Number(proforma.freightGstPct) || 0;
  const freightRowHtml =
    freightAmount > 0
      ? `<tr><td>Freight / Forwarding${
          proforma.freightNote ? ` (${esc(proforma.freightNote)})` : ''
        }${freightGstPct > 0 ? ` · GST ${freightGstPct}%` : ''}</td><td class="num">${formatINR(
          freightAmount,
        )}</td></tr>`
      : '';

  const taxRowsHtml =
    proforma.taxType === 'CGST_SGST'
      ? `
        ${freightRowHtml}
        <tr><td>CGST Total</td><td class="num">${formatINR(proforma.cgstAmount)}</td></tr>
        <tr><td>SGST Total</td><td class="num">${formatINR(proforma.sgstAmount)}</td></tr>
      `
      : `${freightRowHtml}<tr><td>IGST Total (Inter-State)</td><td class="num">${formatINR(proforma.igstAmount)}</td></tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(proforma.proformaNumber)} — ${esc(proforma.billToFirm)}</title>
  <style>
    @page { size: A4; margin: 11mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: 'Segoe UI', Inter, Arial, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      position: relative;
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 24px 26px;
      overflow: hidden;
    }
    .watermark {
      position: fixed;
      top: 46%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-30deg);
      font-size: 46px;
      font-weight: 900;
      letter-spacing: 0.08em;
      color: ${watermarkColor};
      pointer-events: none;
      white-space: nowrap;
      z-index: 1;
      text-transform: uppercase;
    }
    .content { position: relative; z-index: 2; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 14px;
    }
    .logo-row { display: flex; align-items: center; gap: 12px; }
    .logo-badge {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      background: #0f172a;
      color: #fff;
      font-weight: 900;
      font-size: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .logo-img { width: 44px; height: 44px; object-fit: contain; border-radius: 8px; }
    .co-name { font-size: 19px; font-weight: 800; color: #0f172a; margin: 0; }
    .co-sub { font-size: 11px; color: #475569; margin-top: 3px; line-height: 1.45; max-width: 430px; }
    .doc-meta { text-align: right; }
    .doc-title {
      display: inline-block;
      background: #0f172a;
      color: #fff;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.08em;
      padding: 5px 12px;
      border-radius: 6px;
      text-transform: uppercase;
    }
    .meta-grid { margin-top: 8px; font-size: 11.5px; line-height: 1.55; color: #334155; }
    .meta-grid strong { color: #0f172a; }
    .two-col {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 14px;
      margin-top: 14px;
    }
    .box {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 12px;
      background: #f8fafc;
      font-size: 11.5px;
      line-height: 1.5;
    }
    .box h4 {
      margin: 0 0 5px;
      font-size: 10px;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: #64748b;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-top: 14px;
      font-size: 11px;
    }
    table.items th {
      background: #0f172a;
      color: #ffffff;
      font-weight: 700;
      text-align: left;
      padding: 7px 6px;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    table.items th.num, table.items td.num { text-align: right; font-variant-numeric: tabular-nums; }
    table.items td {
      border-bottom: 1px solid #e2e8f0;
      padding: 7px 6px;
      vertical-align: top;
    }
    .brand { font-weight: 700; color: #0f172a; }
    .salt { font-size: 10px; color: #475569; margin-top: 1px; }
    .strike { font-size: 9.5px; color: #94a3b8; text-decoration: line-through; }
    .flag-amber { font-size: 9.5px; color: #b45309; font-weight: 700; margin-top: 2px; }
    .flag-green { font-size: 9.5px; color: #047857; font-weight: 700; margin-top: 2px; }
    .bold { font-weight: 700; }
    .bottom-grid {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 16px;
      margin-top: 14px;
      align-items: start;
    }
    .words {
      border: 1px dashed #cbd5e1;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 11px;
      background: #f8fafc;
      margin-bottom: 10px;
    }
    table.totals { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    table.totals td { padding: 4px 6px; border-bottom: 1px solid #f1f5f9; }
    table.totals td.num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    table.totals tr.grand td {
      border-top: 2px solid #0f172a;
      border-bottom: 2px solid #0f172a;
      font-size: 14px;
      font-weight: 800;
      padding: 7px 6px;
      color: #0f172a;
      background: #f1f5f9;
    }
    .footer-sign {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 18px;
      padding-top: 12px;
      border-top: 1px solid #e2e8f0;
      font-size: 10.5px;
      color: #475569;
    }
    .sign-box { text-align: right; }
    .sign-line {
      width: 190px;
      border-top: 1px solid #334155;
      margin-top: 34px;
      padding-top: 4px;
      font-weight: 700;
      color: #0f172a;
    }
    .no-print {
      max-width: 820px;
      margin: 0 auto 12px;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .btn {
      border: 1px solid #cbd5e1;
      background: #fff;
      color: #0f172a;
      padding: 7px 14px;
      border-radius: 7px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-primary { background: #0f172a; color: #fff; border-color: #0f172a; }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: none; border-radius: 0; padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <button class="btn btn-primary" onclick="window.print()">Print / Save as PDF</button>
    <button class="btn" onclick="window.close()">Close</button>
  </div>
  <div class="sheet">
    <div class="watermark">${esc(watermarkText)}</div>
    <div class="content">
      <div class="header">
        <div class="logo-row">
          ${
            company.logoDataUrl
              ? `<img src="${esc(company.logoDataUrl)}" class="logo-img" alt="Logo" />`
              : `<div class="logo-badge">M</div>`
          }
          <div>
            <h1 class="co-name">${esc(company.legalCompanyName)}</h1>
            <div class="co-sub">
              ${esc(company.officeAddress)}<br/>
              <strong>GSTIN:</strong> ${esc(company.gstin)} · <strong>DL 20B:</strong> ${esc(company.dl20bNumber)} · <strong>DL 21B:</strong> ${esc(company.dl21bNumber)}<br/>
              <strong>Tel:</strong> ${esc(company.officialPhone)} · <strong>Email:</strong> ${esc(company.officialEmail)}
            </div>
          </div>
        </div>
        <div class="doc-meta">
          <div class="doc-title">Proforma Invoice</div>
          <div class="meta-grid">
            <div><strong>PI No:</strong> ${esc(proforma.proformaNumber)}</div>
            <div><strong>Date:</strong> ${esc(issueDate)}</div>
            <div><strong>Valid Until:</strong> ${esc(validUntilDate)} (${proforma.validityDays}d)</div>
            <div><strong>Billing:</strong> Franchise Rate</div>
            <div><strong>Status:</strong> ${esc(proforma.status)}</div>
          </div>
        </div>
      </div>

      <div class="two-col">
        <div class="box">
          <h4>Bill To / Franchise Partner</h4>
          <div style="font-size:13px;font-weight:800;color:#0f172a;">${esc(proforma.billToFirm)}</div>
          <div>Attn: <strong>${esc(proforma.billToContact)}</strong> · ${esc(proforma.billToPhone)}</div>
          <div>${esc(proforma.billToAddress || `${proforma.billToDistrict}, ${proforma.billToState}`)}</div>
          <div><strong>Place of Supply:</strong> ${esc(proforma.billToDistrict)}, ${esc(proforma.billToState)}</div>
          <div>
            <strong>GSTIN:</strong> ${esc(proforma.billToGstin || 'Applied / Pending')} ·
            <strong>DL:</strong> ${esc([proforma.billToDl20b, proforma.billToDl21b].filter(Boolean).join(' / ') || 'Pending Verification')}
          </div>
        </div>
        <div class="box">
          <h4>Commercial Terms &amp; Remittance Bank</h4>
          <div><strong>Payment Terms:</strong> ${esc(proforma.paymentTerms)}</div>
          <div><strong>Bank:</strong> ${esc(company.bankName)}</div>
          <div><strong>A/C No:</strong> ${esc(company.bankAccountNumber)} · <strong>IFSC:</strong> ${esc(company.bankIfsc)}</div>
          <div><strong>UPI ID:</strong> ${esc(company.upiId)}</div>
          <div><strong>Prepared By:</strong> ${esc(proforma.createdBy)}</div>
        </div>
      </div>

      <table class="items">
        <thead>
          <tr>
            <th class="num">#</th>
            <th>Product &amp; Salt Composition</th>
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
      </table>

      <div class="bottom-grid">
        <div>
          <div class="words">
            <strong>Amount Chargeable (in Words):</strong><br/>
            <span style="color:#0f172a;font-weight:700;">${esc(numberToIndianWords(proforma.grandTotal))}</span>
          </div>
          <div class="box">
            <h4>Notes &amp; Franchise Terms</h4>
            <div>${esc(proforma.notes || '1. Goods once sold against confirmed monopoly territory invoice are dispatched same day from Chandigarh Hub upon RTGS/NEFT realization.')}</div>
          </div>
        </div>

        <div class="box">
          <table class="totals">
            <tr><td>Gross Subtotal</td><td class="num">${formatINR(proforma.subtotalAmount)}</td></tr>
            <tr><td>Est. Free-Goods Scheme Value</td><td class="num" style="color:#047857;">${formatINR(proforma.freeGoodsValue)}</td></tr>
            <tr><td>Taxable Value</td><td class="num">${formatINR(proforma.taxableAmount)}</td></tr>
            ${taxRowsHtml}
            <tr><td>Round Off</td><td class="num">${proforma.roundOff >= 0 ? '+' : ''}${proforma.roundOff.toFixed(2)}</td></tr>
            <tr class="grand"><td>Grand Total</td><td class="num">${formatINR(proforma.grandTotal)}</td></tr>
          </table>
        </div>
      </div>

      <div class="footer-sign">
        <div>
          Subject to Chandigarh Jurisdiction. This is a computer-generated Proforma Quotation and not a final GST Tax Invoice.
          <div style="margin-top:6px;font-size:10px;color:#64748b;font-family:monospace;">
            Generated by ${esc(footerActor)} &middot; ${esc(footerStamp)} &middot; Confidential Madrosc Pharma
          </div>
        </div>
        <div class="sign-box">
          <div>For <strong>${esc(company.legalCompanyName)}</strong></div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 250);
  </script>
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}
