import { supabase } from './supabase';
import {
  extractPdfRawText,
  FINANCIAL_DOCS_BUCKET,
  normalizeDateToIso,
  resolveFinancialDocumentUrl,
} from './docParser';
import type { ProductsSyncSummary, PurchaseOrder, PurchaseOrderItem } from '../types/purchase';
import { normalizeComposition } from '../utils/purchaseNormalization';

export interface GrnSyncRow {
  rowId: string;
  source: 'po' | 'pdf_extra';
  includeInSync: boolean;
  poItemId?: string | null;
  matchedProductId: string | null;
  matchedProductName: string | null;
  brandName: string;
  composition: string;
  dosageForm: string;
  segment: string;
  packing: string;
  hsnCode: string;
  gstPercentage: number;
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  mrp: number;
  receivedQty: number;
  /** Confidential factory purchase rate (reference ONLY — NEVER auto-written to selling rate!) */
  poUnitRate: number;
  /** Madrosc Selling / Franchise Rate (written to public.products.purchase_rate ONLY if user enters/edits it) */
  sellingRate: string;
  existingSellingRate: number | null;
  updateStockQty: boolean;
}

export interface ParsedPurchaseInvoiceResult {
  vendorInvoiceNo: string;
  vendorInvoiceDate: string;
  grandTotal: number;
  isScanned: boolean;
  extractedTextLength: number;
  rows: GrnSyncRow[];
}

export interface LiveProductRecord {
  id: string;
  brand_name: string;
  composition: string | null;
  packing: string | null;
  segment: string | null;
  hsn_code: string | null;
  gst_percentage: number | null;
  mrp: number | null;
  purchase_rate: number | null;
  manufacturer: string | null;
  status: string | null;
  stock_qty?: number | null;
}

function normKey(val: string | null | undefined): string {
  return String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function guessSegmentFromDosage(dosageForm?: string | null): string {
  const d = String(dosageForm || '').toLowerCase();
  if (d.includes('inj')) return 'Injectables';
  if (d.includes('syrup') || d.includes('liquid')) return 'Syrups & Liquids';
  if (d.includes('oint') || d.includes('cream') || d.includes('gel')) return 'Ointments & Derma';
  if (d.includes('cap') || d.includes('softgel')) return 'Capsules';
  if (d.includes('drop') || d.includes('ophth')) return 'Drops';
  if (d.includes('nutra') || d.includes('sachet') || d.includes('powder')) return 'Nutraceutical';
  return 'General';
}

export function matchGrnItemToProduct(
  brandName: string,
  composition: string,
  packing: string,
  products: LiveProductRecord[],
): LiveProductRecord | undefined {
  const bKey = normKey(brandName);
  if (bKey.length >= 2) {
    const exactBrand = products.find((p) => normKey(p.brand_name) === bKey);
    if (exactBrand) return exactBrand;
  }

  const cKey = normalizeComposition(composition);
  const pKey = normKey(packing);
  if (cKey.length >= 5) {
    const compAndPack = products.find(
      (p) =>
        normalizeComposition(p.composition) === cKey &&
        (!pKey || normKey(p.packing) === pKey),
    );
    if (compAndPack) return compAndPack;
  }

  return undefined;
}

export function buildInitialRowsFromPo(
  po: PurchaseOrder,
  existingProducts: LiveProductRecord[],
): GrnSyncRow[] {
  const items: PurchaseOrderItem[] = po.items || [];
  return items.map((it, idx) => {
    const matched = matchGrnItemToProduct(
      it.brand_name,
      it.composition,
      it.packing,
      existingProducts,
    );
    const isExisting = Boolean(matched);
    return {
      rowId: it.id || `po-${idx}`,
      source: 'po',
      includeInSync: true,
      poItemId: it.id || null,
      matchedProductId: matched?.id || null,
      matchedProductName: matched?.brand_name || null,
      brandName: it.brand_name || matched?.brand_name || '',
      composition: it.composition || matched?.composition || '',
      dosageForm: it.dosage_form || '',
      segment: matched?.segment || guessSegmentFromDosage(it.dosage_form),
      packing: it.packing || matched?.packing || '',
      hsnCode: it.hsn_code || matched?.hsn_code || '3004',
      gstPercentage: Number(it.gst_percent ?? matched?.gst_percentage ?? 5),
      batchNo: po.batch_number || '',
      mfgDate: po.mfg_date || '',
      expiryDate: po.expiry_date || '',
      mrp: Number(it.mrp_printed ?? matched?.mrp ?? 0),
      receivedQty: Number(it.batch_qty) || 0,
      poUnitRate: Number(it.unit_rate) || 0,
      // CRITICAL TRADE-SECRET RULE: NEVER pre-fill Madrosc Selling Rate with raw factory poUnitRate!
      sellingRate:
        isExisting && matched?.purchase_rate && Number(matched.purchase_rate) > 0
          ? String(matched.purchase_rate)
          : '',
      existingSellingRate:
        isExisting && matched?.purchase_rate != null ? Number(matched.purchase_rate) : null,
      // Default ON for brand-new products; default OFF for existing products (Marg Daily Sync manages existing stock)
      updateStockQty: !isExisting,
    };
  });
}

function normalizeExpiryToIso(raw: string): string {
  const cleaned = raw.trim();
  const iso = normalizeDateToIso(cleaned);
  if (iso) return iso;
  // Handle MM/YYYY or MM/YY or MM-YYYY
  const mmyy = /^(\d{1,2})[\/\-](\d{2,4})$/.exec(cleaned);
  if (mmyy) {
    const mm = mmyy[1].padStart(2, '0');
    const yyyy = mmyy[2].length === 2 ? `20${mmyy[2]}` : mmyy[2];
    const lastDay = new Date(Number(yyyy), Number(mm), 0).getDate();
    return `${yyyy}-${mm}-${String(lastDay).padStart(2, '0')}`;
  }
  return '';
}

export async function uploadPurchaseInvoicePdf(file: File, poId: string): Promise<string> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('PDF file exceeds the 15 MB limit.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `purchase-invoices/${poId}/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage
    .from(FINANCIAL_DOCS_BUCKET)
    .upload(storagePath, file, {
      upsert: false,
      contentType: file.type || 'application/pdf',
    });
  if (error) {
    throw new Error(error.message || 'Failed to upload Purchase Invoice PDF to storage.');
  }
  return storagePath;
}

export { resolveFinancialDocumentUrl };

export async function parsePurchaseInvoiceForPo(
  file: File,
  po: PurchaseOrder,
  existingProducts: LiveProductRecord[],
): Promise<ParsedPurchaseInvoiceResult> {
  const rawText = await extractPdfRawText(file);
  const compactText = rawText.replace(/\s+/g, ' ').trim();
  const isScanned = compactText.length < 30;

  const baseRows = buildInitialRowsFromPo(po, existingProducts);

  if (isScanned) {
    return {
      vendorInvoiceNo: po.vendor_invoice_no || '',
      vendorInvoiceDate: po.vendor_invoice_date || new Date().toISOString().slice(0, 10),
      grandTotal: Number(po.grand_total) || 0,
      isScanned: true,
      extractedTextLength: compactText.length,
      rows: baseRows,
    };
  }

  // Extract Vendor Invoice No.
  const invMatch =
    /(?:tax\s*invoice\s*(?:no|#|number)|invoice\s*(?:no|#|number)|bill\s*(?:no|#|number))[\s:.\-]*([A-Z0-9][A-Z0-9\/\-]{2,26})/i.exec(
      compactText,
    );
  const vendorInvoiceNo = invMatch?.[1]?.trim() || po.vendor_invoice_no || '';

  // Extract Invoice Date
  const dateMatch =
    /(?:invoice\s*date|bill\s*date|dated|date)[\s:.\-]*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(
      compactText,
    );
  const vendorInvoiceDate =
    normalizeDateToIso(dateMatch?.[1]) ||
    po.vendor_invoice_date ||
    new Date().toISOString().slice(0, 10);

  // Extract Grand Total
  const totalMatch =
    /(?:grand\s*total|net\s*payable|invoice\s*total|bill\s*amount)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(
      compactText,
    );
  const parsedTotal = totalMatch?.[1]
    ? Number(totalMatch[1].replace(/,/g, ''))
    : Number(po.grand_total) || 0;

  // PO-anchored extraction: scan around each PO item's Brand Name or HSN for batch/mfg/exp/mrp/qty
  const enrichedRows = baseRows.map((row) => {
    const tokens = [row.brandName, row.composition.split('+')[0]?.trim()]
      .filter((t): t is string => Boolean(t && t.trim().length >= 3))
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

    let snippet = '';
    for (const tk of tokens) {
      const idx = compactText.search(new RegExp(tk, 'i'));
      if (idx >= 0) {
        snippet = compactText.slice(Math.max(0, idx - 20), idx + 220);
        break;
      }
    }

    if (!snippet) return row;

    const batchMatch =
      /(?:batch|b\.?\s*no\.?)[\s:.\-]*([A-Z0-9][A-Z0-9\-\/]{2,16})/i.exec(snippet) ||
      /\b([A-Z]{2,5}\d{3,6}[A-Z0-9]?)\b/.exec(snippet);
    const expMatch =
      /(?:exp(?:iry)?\.?|valid\s*upto)[\s:.\-]*(\d{1,2}[\/\-]\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(
        snippet,
      );
    const mfgMatch =
      /(?:mfg\.?|mfd\.?)[\s:.\-]*(\d{1,2}[\/\-]\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(snippet);
    const mrpMatch = /(?:mrp|m\.r\.p\.?)[\s:.\-₹Rs]*(\d{1,5}(?:\.\d{1,2})?)/i.exec(snippet);

    return {
      ...row,
      batchNo: batchMatch?.[1]?.toUpperCase() || row.batchNo,
      mfgDate: mfgMatch?.[1] ? normalizeExpiryToIso(mfgMatch[1]) || row.mfgDate : row.mfgDate,
      expiryDate: expMatch?.[1]
        ? normalizeExpiryToIso(expMatch[1]) || row.expiryDate
        : row.expiryDate,
      mrp: mrpMatch?.[1] && Number(mrpMatch[1]) > 0 ? Number(mrpMatch[1]) : row.mrp,
    };
  });

  // Also detect obvious HSN-led extra rows not already matched to the PO
  const extraRows: GrnSyncRow[] = [];
  const rowRegex =
    /(?:^|\s)(\d{1,3})\s+(300[234]\d{2,4}|2106\d{2,4})\s+([A-Za-z][A-Za-z0-9\- ]{2,28}?)\s+([\dxX\*]+(?:\s*[A-Za-z]+)?)\s+(\d+(?:\.\d+)?)\s+([A-Z0-9\-]{3,14})\s+(\d{1,2}[\/\-]\d{2,4})/g;
  let m: RegExpExecArray | null;
  let extraIdx = 0;
  while ((m = rowRegex.exec(compactText)) !== null && extraIdx < 10) {
    const candidateBrand = m[3].trim();
    const candidateKey = normKey(candidateBrand);
    const alreadyOnPo = enrichedRows.some(
      (r) =>
        normKey(r.brandName) === candidateKey ||
        (candidateKey.length >= 4 && normKey(r.brandName).includes(candidateKey)),
    );
    if (alreadyOnPo || candidateKey.length < 3) continue;

    const matched = matchGrnItemToProduct(candidateBrand, '', m[4].trim(), existingProducts);
    extraIdx += 1;
    extraRows.push({
      rowId: `pdf-extra-${extraIdx}`,
      source: 'pdf_extra',
      includeInSync: false, // Extra detected items unchecked by default for human review
      poItemId: null,
      matchedProductId: matched?.id || null,
      matchedProductName: matched?.brand_name || null,
      brandName: matched?.brand_name || candidateBrand,
      composition: matched?.composition || '',
      dosageForm: '',
      segment: matched?.segment || 'General',
      packing: m[4].trim() || matched?.packing || '',
      hsnCode: m[2].trim(),
      gstPercentage: Number(matched?.gst_percentage ?? 5),
      batchNo: m[6].trim().toUpperCase(),
      mfgDate: '',
      expiryDate: normalizeExpiryToIso(m[7]),
      mrp: Number(matched?.mrp ?? 0),
      receivedQty: Number(m[5]) || 0,
      poUnitRate: 0,
      sellingRate:
        matched?.purchase_rate && Number(matched.purchase_rate) > 0
          ? String(matched.purchase_rate)
          : '',
      existingSellingRate: matched?.purchase_rate != null ? Number(matched.purchase_rate) : null,
      updateStockQty: !matched,
    });
  }

  return {
    vendorInvoiceNo,
    vendorInvoiceDate,
    grandTotal: Number.isFinite(parsedTotal) ? parsedTotal : Number(po.grand_total) || 0,
    isScanned: false,
    extractedTextLength: compactText.length,
    rows: [...enrichedRows, ...extraRows],
  };
}

export async function fetchLiveProductsForSync(): Promise<LiveProductRecord[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('brand_name', { ascending: true })
    .limit(5000);
  if (error) throw error;
  return (data || []) as LiveProductRecord[];
}

export interface ExecuteGrnSyncParams {
  po: PurchaseOrder;
  rows: GrnSyncRow[];
  vendorInvoiceNo: string;
  vendorInvoiceDate: string;
  pdfStoragePath: string | null;
  coaReceived: boolean;
  biltyNumber: string;
  transporterName: string;
  userId: string | null;
  userEmail: string;
  existingProducts: LiveProductRecord[];
}

export async function executeGrnReceiveAndProductSync(
  params: ExecuteGrnSyncParams,
): Promise<ProductsSyncSummary> {
  const {
    po,
    rows,
    vendorInvoiceNo,
    vendorInvoiceDate,
    pdfStoragePath,
    coaReceived,
    biltyNumber,
    transporterName,
    userId,
    userEmail,
    existingProducts,
  } = params;

  const mfgName = po.manufacturer_snapshot?.manufacturer_name || '';
  const createdBrands: string[] = [];
  const updatedBrands: string[] = [];
  let skippedCount = 0;
  let anyStockUpdated = false;

  const selectedRows = rows.filter((r) => r.includeInSync);
  skippedCount = rows.length - selectedRows.length;

  for (const row of selectedRows) {
    const cleanBrand = row.brandName.trim();
    const cleanComp = row.composition.trim();
    if (!cleanBrand) {
      skippedCount += 1;
      continue;
    }

    const parsedSellingRate =
      row.sellingRate.trim() !== '' && Number.isFinite(Number(row.sellingRate))
        ? Number(row.sellingRate)
        : null;

    if (row.matchedProductId) {
      // EXISTING PRODUCT: preserve existing selling rate unless user explicitly edited it
      const existing = existingProducts.find((p) => p.id === row.matchedProductId);
      const updates: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (row.mrp > 0) updates.mrp = row.mrp;
      if (row.packing.trim()) updates.packing = row.packing.trim();
      if (row.hsnCode.trim()) updates.hsn_code = row.hsnCode.trim();
      if (Number.isFinite(row.gstPercentage) && row.gstPercentage >= 0) {
        updates.gst_percentage = row.gstPercentage;
      }
      if (mfgName) updates.manufacturer = mfgName;
      if (
        parsedSellingRate !== null &&
        parsedSellingRate > 0 &&
        parsedSellingRate !== row.existingSellingRate
      ) {
        updates.purchase_rate = parsedSellingRate;
      }

      const { error: updErr } = await supabase
        .from('products')
        .update(updates)
        .eq('id', row.matchedProductId);

      if (updErr && /column .* does not exist/i.test(updErr.message || '')) {
        // Fallback minimal update
        const safeUpdates: Record<string, any> = { mrp: row.mrp || existing?.mrp || 0 };
        if (row.packing.trim()) safeUpdates.packing = row.packing.trim();
        const { error: safeErr } = await supabase.from('products').update(safeUpdates).eq('id', row.matchedProductId);
        if (safeErr) throw safeErr;
      } else if (updErr) {
        throw updErr;
      }

      // Optional stock quantity bump (only if user explicitly toggled ON)
      if (row.updateStockQty && row.receivedQty > 0) {
        const currentQty = Number(existing?.stock_qty ?? 0);
        const { error: stockErr } = await supabase
          .from('products')
          .update({ stock_qty: currentQty + row.receivedQty })
          .eq('id', row.matchedProductId);
        if (!stockErr) anyStockUpdated = true;
      }

      // Optional nearest_expiry_date update & product_batches upsert
      if (row.batchNo.trim() && row.expiryDate) {
        const { error: batchErr } = await supabase
          .from('product_batches')
          .upsert(
            {
              product_id: row.matchedProductId,
              batch_no: row.batchNo.trim().toUpperCase(),
              expiry_date: row.expiryDate,
              qty_available: row.updateStockQty ? Math.max(0, row.receivedQty) : 0,
              mrp: row.mrp > 0 ? row.mrp : null,
              last_synced_at: new Date().toISOString(),
            },
            { onConflict: 'product_id,batch_no' },
          );
        if (batchErr) {
          console.warn('product_batches upsert failed:', batchErr.message);
        }
        const { error: expErr } = await supabase
          .from('products')
          .update({ nearest_expiry_date: row.expiryDate })
          .eq('id', row.matchedProductId);
        if (expErr) {
          console.warn('products nearest_expiry_date update failed:', expErr.message);
        }
      }

      updatedBrands.push(cleanBrand);
    } else {
      // BRAND-NEW PRODUCT: NEVER copy confidential factory purchase rate into purchase_rate (Madrosc selling rate)!
      const newPayload: Record<string, any> = {
        brand_name: cleanBrand,
        composition: cleanComp || cleanBrand,
        mrp: row.mrp > 0 ? row.mrp : 0,
        purchase_rate: parsedSellingRate !== null && parsedSellingRate >= 0 ? parsedSellingRate : 0,
        packing: row.packing.trim() || '10x10',
        segment: row.segment.trim() || 'General',
        hsn_code: row.hsnCode.trim() || '3004',
        gst_percentage: Number.isFinite(row.gstPercentage) ? row.gstPercentage : 5,
        manufacturer: mfgName || null,
        status: 'Active',
      };

      const { data: inserted, error: insErr } = await supabase
        .from('products')
        .insert([newPayload])
        .select('id')
        .single();

      if (insErr) throw insErr;

      if (inserted?.id) {
        if (row.updateStockQty && row.receivedQty > 0) {
          const { error: stockErr } = await supabase
            .from('products')
            .update({ stock_qty: row.receivedQty })
            .eq('id', inserted.id);
          if (!stockErr) anyStockUpdated = true;
        }
        if (row.batchNo.trim() && row.expiryDate) {
          const { error: batchErr } = await supabase
            .from('product_batches')
            .upsert(
              {
                product_id: inserted.id,
                batch_no: row.batchNo.trim().toUpperCase(),
                expiry_date: row.expiryDate,
                qty_available: row.updateStockQty ? Math.max(0, row.receivedQty) : 0,
                mrp: row.mrp > 0 ? row.mrp : null,
                last_synced_at: new Date().toISOString(),
              },
              { onConflict: 'product_id,batch_no' },
            );
          if (batchErr) {
            console.warn('product_batches upsert failed:', batchErr.message);
          }
          const { error: expErr } = await supabase
            .from('products')
            .update({ nearest_expiry_date: row.expiryDate })
            .eq('id', inserted.id);
          if (expErr) {
            console.warn('products nearest_expiry_date update failed:', expErr.message);
          }
        }
      }

      createdBrands.push(cleanBrand);
    }

    // Phase 7F: Persist actual received_qty on purchase_order_items for yield variance reconciliation
    if (row.poItemId && Number.isFinite(row.receivedQty)) {
      const { error: poItemErr } = await supabase
        .from('purchase_order_items')
        .update({ received_qty: Math.max(0, row.receivedQty) })
        .eq('id', row.poItemId);
      if (poItemErr) {
        console.warn('purchase_order_items received_qty update failed:', poItemErr.message);
      }
    }
  }

  const firstBatch = selectedRows.find((r) => r.batchNo.trim())?.batchNo.trim() || null;
  const firstMfg = selectedRows.find((r) => r.mfgDate)?.mfgDate || null;
  const firstExp = selectedRows.find((r) => r.expiryDate)?.expiryDate || null;
  const syncedAt = new Date().toISOString();

  const summary: ProductsSyncSummary = {
    created_count: createdBrands.length,
    updated_count: updatedBrands.length,
    skipped_count: skippedCount,
    synced_by_email: userEmail,
    synced_at: syncedAt,
    stock_updated: anyStockUpdated,
    pdf_attached: Boolean(pdfStoragePath || po.purchase_invoice_pdf_url),
    created_brands: createdBrands,
    updated_brands: updatedBrands,
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const poUpdatePayload: Record<string, any> = {
    production_stage: 'GRN Received in Marg',
    delivered_at: po.delivered_at || todayIso,
    coa_received: coaReceived,
    bilty_number: biltyNumber.trim() || po.bilty_number || null,
    transporter_name: transporterName.trim() || po.transporter_name || null,
    vendor_invoice_no: vendorInvoiceNo.trim() || null,
    vendor_invoice_date: vendorInvoiceDate || null,
    purchase_invoice_pdf_url: pdfStoragePath || po.purchase_invoice_pdf_url || null,
    batch_number: firstBatch || po.batch_number || null,
    mfg_date: firstMfg || po.mfg_date || null,
    expiry_date: firstExp || po.expiry_date || null,
    products_synced_at: syncedAt,
    products_sync_summary: summary,
    updated_at: syncedAt,
  };

  const { error: poErr } = await supabase
    .from('purchase_orders')
    .update(poUpdatePayload)
    .eq('id', po.id);

  if (poErr && /column .* does not exist/i.test(poErr.message || '')) {
    // Graceful fallback if Phase 7D SQL migration hasn't been executed yet
    const { error: fallbackErr } = await supabase
      .from('purchase_orders')
      .update({
        production_stage: 'GRN Received in Marg',
        delivered_at: po.delivered_at || todayIso,
        coa_received: coaReceived,
        bilty_number: biltyNumber.trim() || po.bilty_number || null,
        transporter_name: transporterName.trim() || po.transporter_name || null,
        updated_at: syncedAt,
      })
      .eq('id', po.id);
    if (fallbackErr) throw fallbackErr;
  } else if (poErr) {
    throw poErr;
  }

  // ALCOA+ Audit Trail entry
  const pdfNote = pdfStoragePath || po.purchase_invoice_pdf_url ? 'Purchase PDF attached' : 'Manual GRN entry';
  await supabase.from('purchase_order_stage_logs').insert({
    purchase_order_id: po.id,
    from_stage: po.production_stage,
    to_stage: 'GRN Received in Marg',
    note: `Marked GRN Received · ${pdfNote} · ${createdBrands.length} new & ${updatedBrands.length} existing product(s) synced to Products${vendorInvoiceNo.trim() ? ` · Inv #${vendorInvoiceNo.trim()}` : ''}`,
    changed_by: userId,
    changed_by_email: userEmail,
  });

  return summary;
}
