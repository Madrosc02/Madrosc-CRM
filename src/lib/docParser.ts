import * as pdfjsLib from 'pdfjs-dist';
import { supabase } from './supabase';
import type { Product } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url,
).toString();

export const FINANCIAL_DOCS_BUCKET = 'crm-financial-docs';

export interface ExtractedGstLineItem {
  brand_name: string;
  batch_no: string;
  expiry_date: string;
  qty: number;
  free_qty: number;
  rate: number;
  discount_pct: number;
  gst_pct: number;
  line_total: number;
  product_id?: string | null;
  unit_landing_cost_snapshot?: number | null;
}

export interface ExtractedGstInvoice {
  invoice_number: string;
  invoice_date: string;
  party_name: string;
  gstin: string;
  taxable_amount: number;
  gst_amount: number;
  grand_total: number;
  line_items: ExtractedGstLineItem[];
  confidence: 'high' | 'medium' | 'low';
  parser_source: string;
}

export interface ExtractedPaymentProof {
  amount: number;
  payment_date: string;
  payment_mode: 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'Cheque';
  utr_reference: string;
  bank_name: string;
  confidence: 'high' | 'medium' | 'low';
  parser_source: string;
}

export interface ExtractedBilty {
  lr_number: string;
  transporter_name: string;
  dispatch_date: string;
  cases_count: number;
  destination_city: string;
  confidence: 'high' | 'medium' | 'low';
  parser_source: string;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeDateToIso(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(cleaned);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  const monthNames: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const named = /^(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(\d{4})$/.exec(cleaned);
  if (named) {
    const mm = monthNames[named[2].slice(0, 3).toLowerCase()];
    if (mm) return `${named[3]}-${mm}-${named[1].padStart(2, '0')}`;
  }
  return null;
}

function parseInrAmount(raw?: string | null): number | null {
  if (!raw) return null;
  const lakh = /(\d+(?:\.\d+)?)\s*(?:l|lac|lakh|lakhs)\b/i.exec(raw);
  if (lakh) return Math.round(Number(lakh[1]) * 100000);
  const k = /(\d+(?:\.\d+)?)\s*k\b/i.exec(raw);
  if (k) return Math.round(Number(k[1]) * 1000);
  const cleaned = raw.replace(/[₹,\s]/g, '').match(/\d+(?:\.\d+)?/);
  if (!cleaned) return null;
  const val = Number(cleaned[0]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function extractPdfRawText(file: File): Promise<string> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) return '';
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = '';
    for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map((item: any) => item.str || '').join(' ');
      fullText += `${pageText}\n`;
    }
    return fullText;
  } catch {
    return '';
  }
}

export function matchBrandToProduct(brandName: string, products: Product[]): Product | undefined {
  const norm = (brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return undefined;
  return (
    products.find((p) => (p.brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '') === norm) ||
    products.find((p) => {
      const pNorm = (p.brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      return pNorm.length >= 4 && (norm.includes(pNorm) || pNorm.includes(norm));
    })
  );
}

export function computeLineTotal(item: {
  qty: number;
  rate: number;
  discount_pct: number;
  gst_pct: number;
}): number {
  const base = (Number(item.qty) || 0) * (Number(item.rate) || 0);
  const discounted = base * (1 - (Number(item.discount_pct) || 0) / 100);
  const withGst = discounted * (1 + (Number(item.gst_pct) || 0) / 100);
  return Math.round(withGst * 100) / 100;
}

export function deterministicParsePaymentText(text: string): ExtractedPaymentProof {
  const lower = (text || '').toLowerCase();
  const today = todayIso();

  let amount: number | null = null;
  const amountPatterns = [
    /(?:transferred|paid|sent|received|amount|amt|rs\.?|inr|₹)[\s:.\-]*([₹]?\s*\d+(?:\.\d+)?\s*(?:l|lac|lakh|lakhs|k)\b)/i,
    /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:transferred|paid|sent|received|amount|amt|debited|credited|neft|rtgs|upi|imps)\s+(?:of\s+)?(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\b(\d{1,2},\d{2},\d{3}(?:\.\d{1,2})?|\d{1,3},\d{3}(?:\.\d{1,2})?)\b/,
    /\b(\d{4,7}(?:\.\d{1,2})?)\b/,
  ];
  for (const pat of amountPatterns) {
    const m = pat.exec(text || '');
    if (m?.[1]) {
      const candidate = parseInrAmount(m[1]);
      if (candidate && candidate >= 100) {
        amount = candidate;
        break;
      }
    }
  }

  let paymentMode: ExtractedPaymentProof['payment_mode'] = 'NEFT';
  if (/\brtgs\b/i.test(lower)) paymentMode = 'RTGS';
  else if (/\bimps\b/i.test(lower)) paymentMode = 'IMPS';
  else if (/\bupi\b|gpay|phonepe|paytm|bhim/i.test(lower)) paymentMode = 'UPI';
  else if (/\bcheque\b|\bchq\b|\bpdc\b/i.test(lower)) paymentMode = 'Cheque';

  const utrMatch =
    /(?:utr|rrn|ref(?:erence)?(?:\s*no\.?|\s*#)?|txn(?:\s*id)?|transaction\s*id|chq\s*no\.?)[\s:.\-#]*([A-Z0-9]{6,26})/i.exec(text || '') ||
    /\b((?:HDFC|ICIC|SBIN|AXIS|KKBK|PUNB|UTIB|BARB|CNRB|YESB|IDFB|UPI)[A-Z0-9]{4,18})\b/i.exec(text || '');

  const bankMatch =
    /\b(HDFC|ICICI|SBI|State Bank|Axis|Kotak|PNB|Bank of Baroda|BOB|Canara|Yes Bank|IDFC|IndusInd|Union Bank)\b/i.exec(text || '');

  const dateMatch = /(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}[,\s]+\d{4})/.exec(text || '');
  let paymentDate = normalizeDateToIso(dateMatch?.[1]) || today;
  if (!dateMatch) {
    if (/\byesterday\b/i.test(lower)) {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      paymentDate = d.toISOString().slice(0, 10);
    } else if (/\bkal\b/i.test(lower)) {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      paymentDate = d.toISOString().slice(0, 10);
    }
  }

  return {
    amount: amount ?? 0,
    payment_date: paymentDate,
    payment_mode: paymentMode,
    utr_reference: utrMatch?.[1]?.toUpperCase() || '',
    bank_name: bankMatch?.[1]
      ? `${bankMatch[1]}${/bank/i.test(bankMatch[1]) ? '' : ' Bank'}`
      : '',
    confidence: amount && utrMatch ? 'high' : amount ? 'medium' : 'low',
    parser_source: 'client_regex_fallback',
  };
}

export function deterministicParseGstInvoice(
  text: string,
  fileName: string,
  products: Product[],
  isDemoMode: boolean,
): ExtractedGstInvoice {
  const src = `${fileName}\n${text}`;
  const invMatch = /(?:invoice\s*(?:no|#|number)?|bill\s*(?:no|#)?)[\s:.\-]*([A-Z0-9\/\-]{4,24})/i.exec(src);
  const dateMatch = /(?:invoice\s*date|bill\s*date|date)[\s:.\-]*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(src);
  const gstinMatch = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i.exec(src);
  const totalMatch = /(?:grand\s*total|net\s*(?:payable|amount)|invoice\s*total|total)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src);
  const taxMatch = /(?:taxable\s*(?:value|amount)|sub\s*total)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src);
  const gstAmtMatch = /(?:total\s*gst|gst\s*amount|igst|cgst)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src);

  const lineItems: ExtractedGstLineItem[] = [];
  const rowRegex = /(?:^|\s)(\d{1,3})\s+(\d{6,8})\s+([A-Za-z0-9\- ]+?)\s+([\d\*]+(?:\s*[A-Za-z]+)?)\s+(\d+(?:\.\d+)?)\s+([\w\-]+)\s+([\d\/]+)\s+\d+(?:\.\d+)?\s+(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+(\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = rowRegex.exec(text)) !== null) {
    const brandName = match[3].trim();
    const qty = Number(match[5]) || 0;
    const rate = Number(match[8]) || 0;
    const matchedProd = matchBrandToProduct(brandName, products);
    const gstPct = matchedProd?.gstPercentage ?? 12;
    const lineTotal = computeLineTotal({ qty, rate, discount_pct: 0, gst_pct: gstPct });
    lineItems.push({
      brand_name: matchedProd?.brandName || brandName,
      batch_no: match[6].trim(),
      expiry_date: match[7].trim(),
      qty,
      free_qty: 0,
      rate,
      discount_pct: 0,
      gst_pct: gstPct,
      line_total: lineTotal,
      product_id: matchedProd?.id ?? null,
      unit_landing_cost_snapshot: matchedProd ? Math.round((matchedProd.purchaseRate || 0) * 0.58 * 100) / 100 : null,
    });
  }

  // Provide realistic sample extracted bill in Demo Sandbox when uploading a non-text image or blank sample
  if (lineItems.length === 0 && isDemoMode && products.length > 0) {
    const p1 = products[0];
    const p2 = products[1] || products[0];
    const today = todayIso();
    const ym = today.slice(2, 4) + today.slice(5, 7);
    const li1: ExtractedGstLineItem = {
      brand_name: p1.brandName,
      batch_no: `MCF${ym}A`,
      expiry_date: `10/${Number(today.slice(0, 4)) + 2}`,
      qty: 500,
      free_qty: 50,
      rate: p1.purchaseRate || 92,
      discount_pct: 0,
      gst_pct: p1.gstPercentage ?? 12,
      line_total: computeLineTotal({ qty: 500, rate: p1.purchaseRate || 92, discount_pct: 0, gst_pct: p1.gstPercentage ?? 12 }),
      product_id: p1.id,
      unit_landing_cost_snapshot: Math.round((p1.purchaseRate || 92) * 0.58 * 100) / 100,
    };
    const li2: ExtractedGstLineItem = {
      brand_name: p2.brandName,
      batch_no: `CAM${ym}B`,
      expiry_date: `08/${Number(today.slice(0, 4)) + 2}`,
      qty: 400,
      free_qty: 40,
      rate: p2.purchaseRate || 76,
      discount_pct: 0,
      gst_pct: p2.gstPercentage ?? 12,
      line_total: computeLineTotal({ qty: 400, rate: p2.purchaseRate || 76, discount_pct: 0, gst_pct: p2.gstPercentage ?? 12 }),
      product_id: p2.id,
      unit_landing_cost_snapshot: Math.round((p2.purchaseRate || 76) * 0.56 * 100) / 100,
    };
    const taxable = Math.round((li1.qty * li1.rate + li2.qty * li2.rate) * 100) / 100;
    const grand = Math.round((li1.line_total + li2.line_total) * 100) / 100;
    return {
      invoice_number: invMatch?.[1]?.trim() || `GST-${today.slice(0, 4)}-${Math.floor(1000 + Math.random() * 8999)}`,
      invoice_date: normalizeDateToIso(dateMatch?.[1]) || today,
      party_name: '',
      gstin: gstinMatch?.[1]?.toUpperCase() || '',
      taxable_amount: taxable,
      gst_amount: Math.round((grand - taxable) * 100) / 100,
      grand_total: grand,
      line_items: [li1, li2],
      confidence: 'medium',
      parser_source: 'demo_sandbox_parser',
    };
  }

  const grandFromLines = lineItems.reduce((s, li) => s + li.line_total, 0);
  const grandTotal = parseInrAmount(totalMatch?.[1]) ?? Math.round(grandFromLines * 100) / 100;
  const taxableAmount =
    parseInrAmount(taxMatch?.[1]) ?? (grandTotal > 0 ? Math.round((grandTotal / 1.12) * 100) / 100 : 0);
  const gstAmount =
    parseInrAmount(gstAmtMatch?.[1]) ?? (grandTotal > 0 ? Math.round((grandTotal - taxableAmount) * 100) / 100 : 0);

  return {
    invoice_number: invMatch?.[1]?.trim() || '',
    invoice_date: normalizeDateToIso(dateMatch?.[1]) || todayIso(),
    party_name: '',
    gstin: gstinMatch?.[1]?.toUpperCase() || '',
    taxable_amount: taxableAmount,
    gst_amount: gstAmount,
    grand_total: grandTotal,
    line_items: lineItems,
    confidence: lineItems.length > 0 || grandTotal > 0 ? 'medium' : 'low',
    parser_source: 'client_regex_fallback',
  };
}

export function deterministicParseBilty(
  text: string,
  fileName: string,
  isDemoMode: boolean,
): ExtractedBilty {
  const src = `${fileName}\n${text}`;
  const lrMatch = /(?:lr|l\.r\.?|gr|g\.r\.?|bilty|builty|cn|docket)[\s#:.\-no]*([A-Z0-9\/\-]{4,24})/i.exec(src);
  const transporterMatch =
    /\b(VRL\s*Logistics|TCI\s*Express|TCI\s*Freight|Safexpress|Gati|Blue\s*Dart|DTDC|Delhivery|Om\s*Logistics|ARC|Jaipur\s*Golden)\b/i.exec(src);
  const casesMatch = /(?:cases|boxes|cartons|pkgs|packages)[\s:.\-]*(\d{1,4})/i.exec(src);
  const dateMatch = /(?:dispatch\s*date|booking\s*date|lr\s*date|date)[\s:.\-]*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i.exec(src);
  const destMatch = /(?:to|destination|station|city)[\s:.\-]*([A-Za-z ]{3,28})/i.exec(src);

  const today = todayIso();
  if (!lrMatch && isDemoMode) {
    return {
      lr_number: `VRL-${today.slice(2, 4)}${today.slice(5, 7)}${Math.floor(100 + Math.random() * 899)}`,
      transporter_name: transporterMatch?.[1]?.trim() || 'VRL Logistics',
      dispatch_date: today,
      cases_count: casesMatch?.[1] ? Number(casesMatch[1]) : 8,
      destination_city: destMatch?.[1]?.trim() || 'Chandigarh',
      confidence: 'medium',
      parser_source: 'demo_sandbox_parser',
    };
  }

  return {
    lr_number: lrMatch?.[1]?.trim() || '',
    transporter_name: transporterMatch?.[1]?.trim() || '',
    dispatch_date: normalizeDateToIso(dateMatch?.[1]) || today,
    cases_count: casesMatch?.[1] ? Number(casesMatch[1]) : 0,
    destination_city: destMatch?.[1]?.trim() || '',
    confidence: lrMatch ? 'medium' : 'low',
    parser_source: 'client_regex_fallback',
  };
}

export async function parseGstInvoiceDocument(params: {
  file: File;
  products: Product[];
  isDemoMode: boolean;
}): Promise<ExtractedGstInvoice> {
  const { file, products, isDemoMode } = params;
  const pdfText = await extractPdfRawText(file);

  if (!isDemoMode) {
    try {
      const canSendBase64 = file.size <= 4 * 1024 * 1024;
      const fileBase64 = canSendBase64 ? await fileToBase64(file) : undefined;
      const { data, error } = await supabase.functions.invoke('crm-doc-parser', {
        body: {
          mode: 'gst_invoice',
          text: pdfText || undefined,
          fileBase64,
          mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png'),
          fileName: file.name,
        },
      });
      if (!error && data?.data) {
        const raw = data.data as Partial<ExtractedGstInvoice>;
        const lineItems = (Array.isArray(raw.line_items) ? raw.line_items : []).map((li) => {
          const matched = matchBrandToProduct(li.brand_name || '', products);
          const qty = Number(li.qty) || 0;
          const rate = Number(li.rate) || 0;
          const discount_pct = Number(li.discount_pct) || 0;
          const gst_pct = Number(li.gst_pct ?? matched?.gstPercentage ?? 12);
          const line_total = Number(li.line_total) || computeLineTotal({ qty, rate, discount_pct, gst_pct });
          return {
            brand_name: matched?.brandName || li.brand_name || '',
            batch_no: li.batch_no || '',
            expiry_date: li.expiry_date || '',
            qty,
            free_qty: Number(li.free_qty) || 0,
            rate,
            discount_pct,
            gst_pct,
            line_total,
            product_id: matched?.id ?? null,
            unit_landing_cost_snapshot: matched
              ? Math.round((matched.purchaseRate || 0) * 0.58 * 100) / 100
              : null,
          };
        });
        if (raw.invoice_number || Number(raw.grand_total) > 0 || lineItems.length > 0) {
          return {
            invoice_number: raw.invoice_number || '',
            invoice_date: normalizeDateToIso(raw.invoice_date) || todayIso(),
            party_name: raw.party_name || '',
            gstin: raw.gstin || '',
            taxable_amount: Number(raw.taxable_amount) || 0,
            gst_amount: Number(raw.gst_amount) || 0,
            grand_total: Number(raw.grand_total) || 0,
            line_items: lineItems,
            confidence: raw.confidence || 'medium',
            parser_source: raw.parser_source || 'edge_function',
          };
        }
      }
    } catch {
      // Fall back to deterministic client parser
    }
  }

  return deterministicParseGstInvoice(pdfText, file.name, products, isDemoMode);
}

export async function parsePaymentProofInput(params: {
  file?: File | null;
  text?: string;
  isDemoMode: boolean;
}): Promise<ExtractedPaymentProof> {
  const { file, text = '', isDemoMode } = params;
  const pdfText = file ? await extractPdfRawText(file) : '';
  const combinedText = `${text}\n${pdfText}`.trim();

  if (!isDemoMode) {
    try {
      const fileBase64 = file && file.size <= 4 * 1024 * 1024 ? await fileToBase64(file) : undefined;
      const { data, error } = await supabase.functions.invoke('crm-doc-parser', {
        body: {
          mode: 'payment_proof',
          text: combinedText || undefined,
          fileBase64,
          mimeType: file?.type || undefined,
          fileName: file?.name || undefined,
        },
      });
      if (!error && data?.data) {
        const raw = data.data as Partial<ExtractedPaymentProof>;
        if (Number(raw.amount) > 0 || raw.utr_reference) {
          return {
            amount: Number(raw.amount) || 0,
            payment_date: normalizeDateToIso(raw.payment_date) || todayIso(),
            payment_mode: (['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque'].includes(String(raw.payment_mode))
              ? raw.payment_mode
              : 'NEFT') as ExtractedPaymentProof['payment_mode'],
            utr_reference: String(raw.utr_reference || '').toUpperCase(),
            bank_name: String(raw.bank_name || ''),
            confidence: raw.confidence || 'medium',
            parser_source: raw.parser_source || 'edge_function',
          };
        }
      }
    } catch {
      // Fall back to client parser
    }
  }

  if (file && !combinedText && isDemoMode) {
    const today = todayIso();
    return {
      amount: 145000,
      payment_date: today,
      payment_mode: 'NEFT',
      utr_reference: `HDFC${today.slice(2, 4)}${Math.floor(100000 + Math.random() * 899999)}`,
      bank_name: 'HDFC Bank',
      confidence: 'medium',
      parser_source: 'demo_sandbox_parser',
    };
  }

  return deterministicParsePaymentText(combinedText);
}

export async function parseBiltyDocument(params: {
  file: File;
  isDemoMode: boolean;
}): Promise<ExtractedBilty> {
  const { file, isDemoMode } = params;
  const pdfText = await extractPdfRawText(file);

  if (!isDemoMode) {
    try {
      const fileBase64 = file.size <= 4 * 1024 * 1024 ? await fileToBase64(file) : undefined;
      const { data, error } = await supabase.functions.invoke('crm-doc-parser', {
        body: {
          mode: 'bilty',
          text: pdfText || undefined,
          fileBase64,
          mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png'),
          fileName: file.name,
        },
      });
      if (!error && data?.data) {
        const raw = data.data as Partial<ExtractedBilty>;
        if (raw.lr_number || raw.transporter_name) {
          return {
            lr_number: String(raw.lr_number || ''),
            transporter_name: String(raw.transporter_name || ''),
            dispatch_date: normalizeDateToIso(raw.dispatch_date) || todayIso(),
            cases_count: Number(raw.cases_count) || 0,
            destination_city: String(raw.destination_city || ''),
            confidence: raw.confidence || 'medium',
            parser_source: raw.parser_source || 'edge_function',
          };
        }
      }
    } catch {
      // Fall back to deterministic parser
    }
  }

  return deterministicParseBilty(pdfText, file.name, isDemoMode);
}

export async function uploadFinancialDocument(params: {
  file: File;
  folder: 'gst-invoices' | 'payment-proofs' | 'bilty' | 'marg-ledgers';
  customerId: string;
  isDemoMode: boolean;
}): Promise<string> {
  const { file, folder, customerId, isDemoMode } = params;

  if (isDemoMode) {
    if (file.size <= 2 * 1024 * 1024) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || `demo://${folder}/${file.name}`));
        reader.onerror = () => resolve(URL.createObjectURL(file));
        reader.readAsDataURL(file);
      });
    }
    return URL.createObjectURL(file);
  }

  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
  const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const filePath = `${folder}/${customerId}/${safeName}`;

  const { error } = await supabase.storage
    .from(FINANCIAL_DOCS_BUCKET)
    .upload(filePath, file, { upsert: false, contentType: file.type || undefined });

  if (!error) return filePath;

  // Backward-compatible fallback to existing `invoice_pdfs` bucket if Phase 3A migration hasn't run yet
  if (folder === 'gst-invoices' || folder === 'bilty') {
    const { error: legacyErr } = await supabase.storage
      .from('invoice_pdfs')
      .upload(`invoices/${safeName}`, file);
    if (!legacyErr) return `legacy:invoice_pdfs/invoices/${safeName}`;
  }

  throw error;
}

export async function resolveFinancialDocumentUrl(pathOrUrl: string): Promise<string> {
  if (!pathOrUrl) throw new Error('No document URL available');
  if (
    pathOrUrl.startsWith('http://') ||
    pathOrUrl.startsWith('https://') ||
    pathOrUrl.startsWith('data:') ||
    pathOrUrl.startsWith('blob:')
  ) {
    return pathOrUrl;
  }

  if (pathOrUrl.startsWith('legacy:invoice_pdfs/')) {
    const inner = pathOrUrl.replace('legacy:invoice_pdfs/', '');
    const { data, error } = await supabase.storage.from('invoice_pdfs').createSignedUrl(inner, 3600);
    if (error || !data?.signedUrl) throw error || new Error('Failed to sign legacy document URL');
    return data.signedUrl;
  }

  const { data, error } = await supabase.storage
    .from(FINANCIAL_DOCS_BUCKET)
    .createSignedUrl(pathOrUrl, 3600);
  if (error || !data?.signedUrl) throw error || new Error('Failed to sign financial document URL');
  return data.signedUrl;
}
