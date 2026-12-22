import type { ManufacturerApprovalWithVendor, PurchaseOrder } from '../types/purchase';
import { formatINR } from './currencyFormat';
import { numberToIndianWords } from './leadsEngine';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPoWhatsAppSummary(po: PurchaseOrder): string {
  const mfgName = po.manufacturer_snapshot?.manufacturer_name || 'Manufacturer';
  const itemsList = (po.items || [])
    .slice(0, 12)
    .map(
      (it, idx) =>
        `${idx + 1}. ${it.brand_name} (${it.composition}) — ${it.packing} × ${Number(it.batch_qty).toLocaleString('en-IN')} @ ₹${Number(it.unit_rate).toFixed(2)}`,
    )
    .join('\n');
  const more = (po.items || []).length > 12 ? `\n... +${(po.items || []).length - 12} more item(s)` : '';

  return [
    `*MADROSC PHARMA — PROFORMA PURCHASE ORDER*`,
    `PO No.: *${po.po_number}* | Date: ${po.po_date}`,
    `Order Type: ${po.order_type} | Scope: ${po.regulatory_scope}`,
    `To: ${mfgName}`,
    '',
    `*Order Items (${(po.items || []).length}):*`,
    itemsList + more,
    '',
    `*Grand Total:* ${formatINR(po.grand_total)} (${po.gst_mode === 'CGST_SGST' ? 'CGST+SGST' : 'IGST'})`,
    `Expected Delivery: ${po.expected_delivery_date || 'As per agreed lead time'}`,
    po.payment_terms ? `Payment Terms: ${po.payment_terms}` : '',
    '',
    `Please confirm receipt and share batch schedule + COA requirement acknowledgment via email/WhatsApp.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function openPurchaseOrderPrintWindow(params: {
  po: PurchaseOrder;
  autoPrint?: boolean;
}): boolean {
  const { po, autoPrint = false } = params;
  const printWin = window.open('', '_blank', 'width=1020,height=860');
  if (!printWin) return false;

  const co = po.company_snapshot || ({} as PurchaseOrder['company_snapshot']);
  const mfg = po.manufacturer_snapshot || ({} as PurchaseOrder['manufacturer_snapshot']);
  const items = po.items || [];
  const showFssai = po.regulatory_scope === 'Nutraceutical / FSSAI' || Boolean(co.fssaiNumber);

  const poDateLabel = po.po_date
    ? new Date(po.po_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';
  const expectedDateLabel = po.expected_delivery_date
    ? new Date(po.expected_delivery_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';

  const rowsHtml = items
    .map(
      (it, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>
          <div class="brand">${esc(it.brand_name)}</div>
          <div class="salt">${esc(it.composition)}</div>
          ${it.packaging_notes ? `<div class="note-tag">${esc(it.packaging_notes)}</div>` : ''}
        </td>
        <td>
          <div>${esc(it.dosage_form || '—')}</div>
          <div class="sub">${esc(it.packing)}</div>
        </td>
        <td class="mono">${esc(it.hsn_code || '3004')}</td>
        <td class="num">${Number(it.batch_qty).toLocaleString('en-IN')}</td>
        <td class="num">${formatINR(it.unit_rate)}</td>
        <td class="num">${Number(it.gst_percent)}%</td>
        <td class="num">${formatINR(it.taxable_amount)}</td>
        <td class="num bold">${formatINR(it.line_total)}</td>
        <td class="num">${it.mrp_printed ? formatINR(it.mrp_printed) : '—'}</td>
      </tr>
    `,
    )
    .join('');

  const freightGst = (Number(po.freight_charges) || 0) * ((Number(po.freight_gst_percent) || 0) / 100);
  const taxRowsHtml =
    po.gst_mode === 'CGST_SGST'
      ? `
        <tr><td>CGST</td><td class="num">${formatINR(po.cgst_total)}</td></tr>
        <tr><td>SGST</td><td class="num">${formatINR(po.sgst_total)}</td></tr>
      `
      : `<tr><td>IGST</td><td class="num">${formatINR(po.igst_total)}</td></tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Proforma PO — ${esc(po.po_number)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    color: #0f172a;
    background: #f1f5f9;
    font-size: 11px;
    line-height: 1.4;
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 20;
    background: #0f172a;
    color: #fff;
    padding: 10px 18px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .toolbar button {
    border: none;
    border-radius: 6px;
    padding: 7px 14px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-print { background: #0d9488; color: #fff; }
  .btn-close { background: #334155; color: #e2e8f0; }
  .sheet {
    width: 210mm;
    min-height: 297mm;
    margin: 12px auto;
    background: #fff;
    padding: 12mm;
    box-shadow: 0 8px 30px rgba(15, 23, 42, 0.14);
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    border-bottom: 2.5px solid #0f766e;
    padding-bottom: 10px;
  }
  .co-block { display: flex; gap: 12px; align-items: flex-start; max-width: 62%; }
  .co-logo { width: 52px; height: 52px; object-fit: contain; border-radius: 6px; border: 1px solid #e2e8f0; }
  .co-name { font-size: 18px; font-weight: 800; color: #0f172a; letter-spacing: 0.3px; }
  .co-meta { font-size: 10px; color: #475569; margin-top: 2px; }
  .po-badge-box { text-align: right; }
  .po-title { font-size: 15px; font-weight: 800; color: #0f766e; letter-spacing: 0.6px; }
  .po-num { font-size: 13px; font-weight: 800; font-family: monospace; color: #0f172a; margin-top: 3px; }
  .order-pill {
    display: inline-block;
    margin-top: 4px;
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    background: ${po.order_type === 'New Order' ? '#fef3c7' : '#dcfce7'};
    color: ${po.order_type === 'New Order' ? '#92400e' : '#166534'};
    border: 1px solid ${po.order_type === 'New Order' ? '#f59e0b' : '#22c55e'};
  }
  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 10px;
  }
  .box {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 8px 10px;
    background: #f8fafc;
  }
  .box-title {
    font-size: 9px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: #0f766e;
    margin-bottom: 4px;
  }
  .box .strong { font-weight: 700; font-size: 11.5px; color: #0f172a; }
  .box .line { font-size: 10px; color: #334155; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  thead th {
    background: #0f172a;
    color: #fff;
    padding: 6px 5px;
    font-size: 9.2px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    border: 1px solid #0f172a;
    text-align: left;
  }
  tbody td {
    padding: 6px 5px;
    border: 1px solid #cbd5e1;
    vertical-align: top;
    font-size: 10px;
  }
  tbody tr:nth-child(even) { background: #f8fafc; }
  .num { text-align: right; white-space: nowrap; }
  .mono { font-family: monospace; font-size: 9.5px; }
  .bold { font-weight: 700; }
  .brand { font-weight: 700; color: #0f172a; }
  .salt { font-size: 9px; color: #475569; margin-top: 1px; }
  .sub { font-size: 9px; color: #64748b; }
  .note-tag {
    display: inline-block;
    margin-top: 2px;
    padding: 1px 5px;
    border-radius: 3px;
    background: #eff6ff;
    color: #1d4ed8;
    font-size: 8.5px;
    font-weight: 600;
  }
  .summary-row {
    display: grid;
    grid-template-columns: 1.25fr 1fr;
    gap: 12px;
    margin-top: 10px;
  }
  .totals-table { width: 100%; border-collapse: collapse; margin-top: 0; }
  .totals-table td { border: 1px solid #cbd5e1; padding: 4px 8px; font-size: 10px; }
  .totals-table .grand td {
    background: #0f766e;
    color: #fff;
    font-weight: 800;
    font-size: 12px;
    border-color: #0f766e;
  }
  .words-box {
    margin-top: 6px;
    padding: 6px 8px;
    background: #f0fdfa;
    border: 1px solid #99f6e4;
    border-radius: 4px;
    font-size: 9.5px;
  }
  .terms {
    margin-top: 10px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 9.5px;
  }
  .terms ol { margin: 4px 0 0 16px; padding: 0; }
  .terms li { margin-bottom: 2px; color: #334155; }
  .sign-row {
    display: flex;
    justify-content: space-between;
    margin-top: 22px;
    padding-top: 8px;
  }
  .sign-box { width: 42%; text-align: center; }
  .sign-line { border-top: 1px solid #334155; margin-top: 32px; padding-top: 4px; font-size: 9.5px; font-weight: 700; }
  @media print {
    body { background: #fff; }
    .toolbar { display: none !important; }
    .sheet { margin: 0; box-shadow: none; width: auto; min-height: auto; padding: 0; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>Proforma Purchase Order</strong> · ${esc(po.po_number)} (${esc(mfg.manufacturer_name || '')})</div>
    <div style="display:flex;gap:8px;">
      <button class="btn-print" onclick="window.print()">Print / Save as A4 PDF</button>
      <button class="btn-close" onclick="window.close()">Close</button>
    </div>
  </div>

  <div class="sheet">
    <div class="header">
      <div class="co-block">
        ${co.logoDataUrl ? `<img class="co-logo" src="${esc(co.logoDataUrl)}" alt="Logo" />` : ''}
        <div>
          <div class="co-name">${esc(co.legalCompanyName || 'MADROSC PHARMA')}</div>
          <div class="co-meta">${esc(co.officeAddress || 'Chandigarh, India')}</div>
          <div class="co-meta">
            <strong>GSTIN:</strong> ${esc(co.gstin || '—')} &nbsp;|&nbsp;
            <strong>DL (20B):</strong> ${esc(co.dl20bNumber || '—')} &nbsp;|&nbsp;
            <strong>DL (21B):</strong> ${esc(co.dl21bNumber || '—')}
            ${showFssai && co.fssaiNumber ? ` &nbsp;|&nbsp; <strong>FSSAI:</strong> ${esc(co.fssaiNumber)}` : ''}
          </div>
          <div class="co-meta">
            <strong>Email:</strong> ${esc(co.officialEmail || 'info@madrosc.com')} &nbsp;|&nbsp;
            <strong>Phone:</strong> ${esc(co.officialPhone || '—')}
          </div>
        </div>
      </div>

      <div class="po-badge-box">
        <div class="po-title">PROFORMA PURCHASE ORDER</div>
        <div class="po-num">${esc(po.po_number)}</div>
        <div class="co-meta"><strong>PO Date:</strong> ${esc(poDateLabel)}</div>
        <div class="co-meta"><strong>Expected Delivery:</strong> ${esc(expectedDateLabel)}</div>
        <div class="order-pill">${esc(po.order_type)} · ${esc(po.regulatory_scope)}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="box">
        <div class="box-title">Vendor / Manufacturer Details</div>
        <div class="strong">${esc(mfg.manufacturer_name || '—')}</div>
        <div class="line">${esc(mfg.plant_address || mfg.office_address || [mfg.city, mfg.state].filter(Boolean).join(', ') || '—')}</div>
        <div class="line">
          <strong>State:</strong> ${esc(mfg.state || '—')}${mfg.state_code ? ` (Code: ${esc(mfg.state_code)})` : ''}
        </div>
        <div class="line">
          <strong>GSTIN:</strong> ${esc(mfg.gstin || '—')} &nbsp;|&nbsp;
          <strong>Mfg. Lic.:</strong> ${esc(mfg.mfg_license_no || '—')}
        </div>
        ${mfg.fssai_license_no ? `<div class="line"><strong>FSSAI Lic.:</strong> ${esc(mfg.fssai_license_no)}</div>` : ''}
        <div class="line">
          <strong>Contact:</strong> ${esc(mfg.contact_person || '—')}
          ${mfg.phone ? ` · ${esc(mfg.phone)}` : ''}
          ${mfg.email ? ` · ${esc(mfg.email)}` : ''}
        </div>
      </div>

      <div class="box">
        <div class="box-title">Ship To / Billing Details</div>
        <div class="strong">${esc(co.legalCompanyName || 'MADROSC PHARMA')}</div>
        <div class="line">${esc(co.officeAddress || 'Chandigarh, India')}</div>
        <div class="line"><strong>GSTIN:</strong> ${esc(co.gstin || '—')} &nbsp;|&nbsp; <strong>Place of Supply:</strong> Chandigarh (04)</div>
        <div class="line"><strong>DL Forms:</strong> 20B: ${esc(co.dl20bNumber || '—')} / 21B: ${esc(co.dl21bNumber || '—')}</div>
        <div class="line"><strong>Tax Mode:</strong> ${po.gst_mode === 'CGST_SGST' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}</div>
        ${po.mail_confirmed ? `<div class="line" style="color:#166534;font-weight:700;">Confirmed on Mail</div>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:26px;" class="num">#</th>
          <th>Brand Name &amp; Approved Composition</th>
          <th style="width:92px;">Dosage / Packing</th>
          <th style="width:52px;">HSN</th>
          <th style="width:56px;" class="num">Batch Qty</th>
          <th style="width:62px;" class="num">Rate (₹)</th>
          <th style="width:40px;" class="num">GST %</th>
          <th style="width:72px;" class="num">Taxable (₹)</th>
          <th style="width:76px;" class="num">Total (₹)</th>
          <th style="width:56px;" class="num">MRP (₹)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-row">
      <div class="box">
        <div class="box-title">Artwork, Cylinder &amp; Instructions</div>
        <div class="line"><strong>Artwork / Cylinder Notes:</strong> ${esc(po.artwork_cylinder_notes || 'Standard approved Madrosc Pharma artwork & cylinder.')}</div>
        ${po.special_instructions ? `<div class="line" style="margin-top:4px;"><strong>Special Instructions:</strong> ${esc(po.special_instructions)}</div>` : ''}
        <div class="words-box">
          <strong>Amount in Words:</strong> ${esc(numberToIndianWords(Math.round(Number(po.grand_total) || 0)))}
        </div>
      </div>

      <div>
        <table class="totals-table">
          <tbody>
            <tr><td>Subtotal (Taxable)</td><td class="num">${formatINR(po.subtotal)}</td></tr>
            ${Number(po.freight_charges) > 0 ? `<tr><td>Freight Charges (GST ${Number(po.freight_gst_percent)}%: ${formatINR(freightGst)})</td><td class="num">${formatINR(po.freight_charges)}</td></tr>` : ''}
            ${taxRowsHtml}
            ${Math.abs(Number(po.round_off) || 0) >= 0.01 ? `<tr><td>Round Off</td><td class="num">${Number(po.round_off) >= 0 ? '+' : ''}${Number(po.round_off).toFixed(2)}</td></tr>` : ''}
            <tr class="grand"><td>GRAND TOTAL</td><td class="num">${formatINR(po.grand_total)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="terms">
      <div class="box-title">Terms &amp; Conditions (MNC Procurement Compliance)</div>
      <ol>
        <li><strong>Payment Terms:</strong> ${esc(po.payment_terms || '30% Advance, 70% Against Dispatch / Bilty')}</li>
        <li><strong>Delivery Terms:</strong> ${esc(po.delivery_terms || 'Ex-Factory / Dispatch via approved transporter with LR/Bilty copy')}</li>
        <li><strong>COA Mandatory with Dispatch:</strong> Batch-wise Certificate of Analysis (COA) signed by QC Head MUST accompany every consignment and invoice.</li>
        <li><strong>Minimum Shelf Life:</strong> All supplied batches must carry a minimum of <strong>90% remaining shelf life</strong> on the date of delivery at Madrosc Pharma Chandigarh.</li>
        <li><strong>Cylinder / Stereo &amp; Artwork Ownership:</strong> All printing cylinders, stereos, dies, and approved artwork developed for Madrosc Pharma brands remain the exclusive intellectual property of Madrosc Pharma and may not be used for any third party.</li>
        <li><strong>Regulatory Compliance:</strong> Supplies must strictly conform to approved Drug/FSSAI composition, Schedule M cGMP standards, and exact MRP/label specifications stated above.</li>
      </ol>
    </div>

    <div class="sign-row">
      <div class="sign-box">
        <div class="sign-line">Receiver / Manufacturer Acceptance</div>
        <div class="sub">${esc(mfg.manufacturer_name || '')}</div>
      </div>
      <div class="sign-box">
        <div class="sign-line">For ${esc(co.legalCompanyName || 'MADROSC PHARMA')} — Authorized Signatory</div>
        <div class="sub">Purchase &amp; Procurement Control Tower</div>
      </div>
    </div>
  </div>

  ${autoPrint ? `<script>window.addEventListener('load', () => setTimeout(() => window.print(), 250));</script>` : ''}
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}

export function openVendorComparisonPrintWindow(params: {
  normalizedComposition: string;
  items: ManufacturerApprovalWithVendor[];
}): boolean {
  const { normalizedComposition, items } = params;
  const printWin = window.open('', '_blank', 'width=1100,height=800');
  if (!printWin) return false;

  const stamp = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const rowsHtml = items
    .map((item, idx) => {
      const rate = Number(item.quoted_rate ?? 0);
      const gst = Number(item.gst_percent ?? 5);
      const landed = rate > 0 ? rate * (1 + gst / 100) : 0;
      const v = item.manufacturer;
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td><strong>${esc(v?.manufacturer_name || 'Unknown')}</strong><br/><span class="sub">${esc([v?.city, v?.state].filter(Boolean).join(', '))}</span></td>
          <td>${esc(item.packing || '—')}</td>
          <td class="num">${rate > 0 ? formatINR(rate) : 'Pending'}</td>
          <td class="num">${gst}%</td>
          <td class="num bold">${landed > 0 ? formatINR(landed) : '—'}</td>
          <td class="num">${item.moq !== null ? Number(item.moq).toLocaleString('en-IN') : '—'}</td>
          <td class="num">${v?.lead_time_new_days ?? 45}d / ${v?.lead_time_repeat_days ?? 25}d</td>
          <td>${esc(v?.schedule_m_status || 'Audit Pending')}</td>
        </tr>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Vendor Comparison — ${esc(normalizedComposition)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 16px; font-size: 11px; }
  .header { border-bottom: 2px solid #0f766e; padding-bottom: 8px; margin-bottom: 12px; display:flex; justify-content:space-between; align-items:flex-end; }
  h1 { margin: 0; font-size: 16px; color: #0f172a; }
  .sub { font-size: 10px; color: #475569; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #0f172a; color: #fff; padding: 6px; font-size: 10px; text-align: left; border: 1px solid #0f172a; }
  td { padding: 6px; border: 1px solid #cbd5e1; vertical-align: top; }
  tr:nth-child(even) { background: #f8fafc; }
  .num { text-align: right; white-space: nowrap; }
  .bold { font-weight: 700; }
  .print-btn { margin-bottom: 10px; background: #0f766e; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 700; cursor: pointer; }
  @media print { .print-btn { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
  <div class="header">
    <div>
      <h1>MADROSC PHARMA — MULTI-VENDOR RATE COMPARISON SHEET</h1>
      <div class="sub"><strong>Composition:</strong> ${esc(normalizedComposition)} (${items.length} Manufacturers)</div>
    </div>
    <div class="sub">Generated: ${esc(stamp)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Manufacturer &amp; Location</th>
        <th>Packing</th>
        <th class="num">Quoted Rate</th>
        <th class="num">GST %</th>
        <th class="num">Est. Landed</th>
        <th class="num">MOQ</th>
        <th class="num">Lead (New/Rep)</th>
        <th>Schedule M Status</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}
