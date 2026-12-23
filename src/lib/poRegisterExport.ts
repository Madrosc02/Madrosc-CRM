import * as XLSX from 'xlsx';
import type { PurchaseOrder } from '../types/purchase';
import { daysSinceDate } from '../utils/purchaseNormalization';

export function exportFilteredPosToXlsx(orders: PurchaseOrder[], fileNamePrefix = 'Madrosc_PO_Register'): void {
  const rows: Record<string, string | number>[] = [];

  for (const po of orders) {
    const items = po.items && po.items.length > 0 ? po.items : [null];
    const mfg = po.manufacturer_snapshot?.manufacturer_name || '';
    const daysSincePo = daysSinceDate(po.po_date) ?? 0;
    const daysSinceArtwork = po.artwork_approved_at ? (daysSinceDate(po.artwork_approved_at) ?? '') : '';
    const adv = Number(po.advance_paid) || 0;
    const creditAdj = Number(po.credit_adjustment_amount) || 0;
    const grand = Number(po.grand_total) || 0;
    const balanceDue = Math.max(0, grand - adv - creditAdj);
    const batchExp = [po.batch_number, po.expiry_date].filter(Boolean).join(' / ');

    items.forEach((it, idx) => {
      rows.push({
        'PO #': po.po_number,
        'PO Date': po.po_date || '',
        'Entry Source': po.entry_source || 'CRM Builder',
        'Manufacturer': mfg,
        'Order Type': po.order_type || '',
        'Brand Name': it?.brand_name || '',
        'Composition / Salt': it?.composition || '',
        'Dosage Form': it?.dosage_form || '',
        'Packing': it?.packing || '',
        'Ordered Qty': it ? Number(it.batch_qty) || 0 : 0,
        'Received Qty': it && it.received_qty != null ? Number(it.received_qty) : '',
        'Purchase Rate (₹)': it ? Number(it.unit_rate) || 0 : 0,
        'MRP (₹)': it && it.mrp_printed != null ? Number(it.mrp_printed) : '',
        'Base Value (₹)': it ? Number(it.taxable_amount) || 0 : Number(po.subtotal) || 0,
        'GST %': it ? Number(it.gst_percent) || 0 : '',
        'Total Incl. GST (₹)': idx === 0 ? grand : '',
        'Advance Paid (₹)': idx === 0 ? adv : '',
        'Credit Adjustment (₹)': idx === 0 ? creditAdj : '',
        'Credit Adj Note': idx === 0 ? (po.credit_adjustment_note || '') : '',
        'Balance Due (₹)': idx === 0 ? balanceDue : '',
        'Cylinder / Inv': idx === 0 ? (po.cylinder_inventory_note || '') : '',
        'Payment Status': po.payment_status || 'Unpaid',
        'Production Stage': po.production_stage || '',
        'Days Since PO': daysSincePo,
        'Days Since Artwork': daysSinceArtwork,
        'Next Follow-Up': po.next_follow_up_date || '',
        'E-Way Bill No.': po.eway_bill_no || '',
        'Bilty / LR No.': po.bilty_number || '',
        'Batch / Expiry': batchExp,
        'Remarks / Notes': po.special_instructions || '',
      });
    });
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PO_Register_Export');
  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${fileNamePrefix}_${today}.xlsx`);
}
