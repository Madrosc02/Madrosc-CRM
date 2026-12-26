// Supabase Edge Function: crm-doc-parser
// Extracts structured JSON from Indian PCD Pharma financial documents & messages:
//   mode: 'gst_invoice'   -> GST Invoice PDF/image header + batch-wise line items
//   mode: 'payment_proof' -> Payment screenshot OR pasted WhatsApp/SMS UTR message
//   mode: 'bilty'         -> Transport Receipt / LR (Bilty) PDF/image
// Uses Gemini 2.5 Flash multimodal extraction when GEMINI_API_KEY is configured,
// with a deterministic Indian Pharma regex fallback.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type ParseMode = 'gst_invoice' | 'payment_proof' | 'bilty'

interface ParseRequest {
  mode: ParseMode
  text?: string
  fileBase64?: string
  mimeType?: string
  fileName?: string
}

function normalizeDateToIso(raw?: string | null): string | null {
  if (!raw) return null
  const cleaned = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(cleaned)
  if (dmy) {
    const day = dmy[1].padStart(2, '0')
    const month = dmy[2].padStart(2, '0')
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]
    return `${year}-${month}-${day}`
  }
  const monthNames: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  }
  const named = /^(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(\d{4})$/.exec(cleaned)
  if (named) {
    const mm = monthNames[named[2].slice(0, 3).toLowerCase()]
    if (mm) return `${named[3]}-${mm}-${named[1].padStart(2, '0')}`
  }
  return null
}

function parseInrAmount(raw?: string | null): number | null {
  if (!raw) return null
  const lakh = /(\d+(?:\.\d+)?)\s*(?:l|lac|lakh|lakhs)\b/i.exec(raw)
  if (lakh) return Math.round(Number(lakh[1]) * 100000)
  const k = /(\d+(?:\.\d+)?)\s*k\b/i.exec(raw)
  if (k) return Math.round(Number(k[1]) * 1000)
  const num = raw.replace(/[₹,\s]/g, '').match(/\d+(?:\.\d+)?/)
  if (!num) return null
  const val = Number(num[0])
  return Number.isFinite(val) && val > 0 ? val : null
}

function fallbackGstInvoice(text: string, fileName?: string) {
  const src = `${fileName || ''}\n${text || ''}`
  const invMatch = /(?:invoice\s*(?:no|#|number)?|bill\s*(?:no|#)?)[\s:.\-]*([A-Z0-9\/\-]{4,24})/i.exec(src)
  const dateMatch = /(?:invoice\s*date|bill\s*date|date)[\s:.\-]*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(src)
  const gstinMatch = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i.exec(src)
  const partyMatch = /(?:billed\s*to|buyer|party\s*name|customer|m\/s\.?)[\s:.\-]*([A-Za-z0-9 &.,()\-]{3,60})/i.exec(src)
  const totalMatch = /(?:grand\s*total|net\s*(?:payable|amount)|invoice\s*total|total\s*amount)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src)
  const taxMatch = /(?:taxable\s*(?:value|amount)|sub\s*total)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src)
  const gstAmtMatch = /(?:total\s*gst|gst\s*amount|cgst\s*\+\s*sgst|igst)[\s:.\-₹Rs]*([\d,]+(?:\.\d{1,2})?)/i.exec(src)

  const grandTotal = parseInrAmount(totalMatch?.[1]) ?? 0
  const taxableAmount = parseInrAmount(taxMatch?.[1]) ?? (grandTotal > 0 ? Math.round((grandTotal / 1.12) * 100) / 100 : 0)
  const gstAmount = parseInrAmount(gstAmtMatch?.[1]) ?? (grandTotal > 0 ? Math.round((grandTotal - taxableAmount) * 100) / 100 : 0)

  const todayIso = new Date().toISOString().slice(0, 10)
  return {
    invoice_number: invMatch?.[1]?.trim() || '',
    invoice_date: normalizeDateToIso(dateMatch?.[1]) || todayIso,
    party_name: partyMatch?.[1]?.trim() || '',
    gstin: gstinMatch?.[1]?.toUpperCase() || '',
    taxable_amount: taxableAmount,
    gst_amount: gstAmount,
    grand_total: grandTotal,
    line_items: [] as Array<{
      brand_name: string
      batch_no: string
      expiry_date: string
      qty: number
      free_qty: number
      rate: number
      discount_pct: number
      gst_pct: number
      line_total: number
    }>,
    confidence: grandTotal > 0 || Boolean(invMatch) ? 'medium' : 'low',
    parser_source: 'deterministic_fallback',
  }
}

function fallbackPaymentProof(text: string) {
  const lower = text.toLowerCase()
  const todayIso = new Date().toISOString().slice(0, 10)

  let amount: number | null = null
  const amountPatterns = [
    /(?:transferred|paid|sent|received|amount|amt|rs\.?|inr|₹)[\s:.\-]*([₹]?\s*\d+(?:\.\d+)?\s*(?:l|lac|lakh|lakhs|k)\b)/i,
    /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:transferred|paid|sent|received|amount|amt|debited|credited)\s+(?:of\s+)?(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\b(\d{1,2},\d{2},\d{3}(?:\.\d{1,2})?|\d{1,3},\d{3}(?:\.\d{1,2})?)\b/,
  ]
  for (const pat of amountPatterns) {
    const m = pat.exec(text)
    if (m?.[1]) {
      amount = parseInrAmount(m[1])
      if (amount) break
    }
  }

  let paymentMode = 'NEFT'
  if (/\brtgs\b/i.test(lower)) paymentMode = 'RTGS'
  else if (/\bimps\b/i.test(lower)) paymentMode = 'IMPS'
  else if (/\bupi\b|gpay|phonepe|paytm|bhim/i.test(lower)) paymentMode = 'UPI'
  else if (/\bcheque\b|\bchq\b|\bpdc\b/i.test(lower)) paymentMode = 'Cheque'
  else if (/\bneft\b/i.test(lower)) paymentMode = 'NEFT'

  const utrMatch =
    /(?:utr|rrn|ref(?:erence)?(?:\s*no\.?|\s*#)?|txn(?:\s*id)?|transaction\s*id|chq\s*no\.?)[\s:.\-#]*([A-Z0-9]{6,26})/i.exec(text) ||
    /\b((?:HDFC|ICIC|SBIN|AXIS|KKBK|PUNB|UTIB|BARB|CNRB|YESB|IDFB|UPI)[A-Z0-9]{4,18})\b/i.exec(text)

  const bankMatch =
    /\b(HDFC|ICICI|SBI|State Bank|Axis|Kotak|PNB|Bank of Baroda|BOB|Canara|Yes Bank|IDFC|IndusInd|Union Bank)\b/i.exec(text)

  const dateMatch = /(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}[,\s]+\d{4})/.exec(text)
  let paymentDate = normalizeDateToIso(dateMatch?.[1]) || todayIso
  if (!dateMatch) {
    if (/\byesterday\b/i.test(lower)) {
      const d = new Date()
      d.setDate(d.getDate() - 1)
      paymentDate = d.toISOString().slice(0, 10)
    } else if (/\btoday\b/i.test(lower)) {
      paymentDate = todayIso
    }
  }

  return {
    amount: amount ?? 0,
    payment_date: paymentDate,
    payment_mode: paymentMode,
    utr_reference: utrMatch?.[1]?.toUpperCase() || '',
    bank_name: bankMatch?.[1] ? `${bankMatch[1]}${/bank/i.test(bankMatch[1]) ? '' : ' Bank'}` : '',
    confidence: amount && utrMatch ? 'high' : amount ? 'medium' : 'low',
    parser_source: 'deterministic_fallback',
  }
}

function fallbackBilty(text: string, fileName?: string) {
  const src = `${fileName || ''}\n${text || ''}`
  const lrMatch = /(?:lr|l\.r\.?|gr|g\.r\.?|bilty|builty|cn|docket)[\s#:.\-no]*([A-Z0-9\/\-]{4,24})/i.exec(src)
  const transporterMatch =
    /\b(VRL\s*Logistics|TCI\s*Express|TCI\s*Freight|Safexpress|Gati|Blue\s*Dart|DTDC|Delhivery|Agarwal\s*Packers|Rivigo|Om\s*Logistics|ARC|Associated\s*Road\s*Carriers|KPN|Patel\s*Integrated|Jaipur\s*Golden)\b/i.exec(src)
  const casesMatch = /(?:cases|boxes|cartons|pkgs|packages|no\.?\s*of\s*pkgs?)[\s:.\-]*(\d{1,4})/i.exec(src)
  const dateMatch = /(?:dispatch\s*date|booking\s*date|lr\s*date|date)[\s:.\-]*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i.exec(src)
  const destMatch = /(?:to|destination|station|city|consignee\s*city)[\s:.\-]*([A-Za-z ]{3,32})/i.exec(src)

  return {
    lr_number: lrMatch?.[1]?.trim() || '',
    transporter_name: transporterMatch?.[1]?.trim() || '',
    dispatch_date: normalizeDateToIso(dateMatch?.[1]) || new Date().toISOString().slice(0, 10),
    cases_count: casesMatch?.[1] ? Number(casesMatch[1]) : 0,
    destination_city: destMatch?.[1]?.trim() || '',
    confidence: lrMatch ? 'medium' : 'low',
    parser_source: 'deterministic_fallback',
  }
}

function buildPromptForMode(mode: ParseMode, text?: string): string {
  if (mode === 'gst_invoice') {
    return `You are an expert Indian PCD Pharma GST Invoice OCR parser.
Extract structured JSON with these exact keys:
{
  "invoice_number": string,
  "invoice_date": "YYYY-MM-DD",
  "party_name": string,
  "gstin": string,
  "taxable_amount": number,
  "gst_amount": number,
  "grand_total": number,
  "line_items": [
    {
      "brand_name": string,
      "batch_no": string,
      "expiry_date": string,
      "qty": number,
      "free_qty": number,
      "rate": number,
      "discount_pct": number,
      "gst_pct": number,
      "line_total": number
    }
  ],
  "confidence": "high" | "medium" | "low"
}
Rules: Convert DD/MM/YYYY or DD-MM-YYYY to YYYY-MM-DD. Extract batch numbers (e.g. MCF2604A) and free scheme qty if shown (e.g. 10+1 -> free_qty=1 per 10). Return ONLY valid JSON.${text ? `\n\nDocument text:\n${text.slice(0, 14000)}` : ''}`
  }

  if (mode === 'payment_proof') {
    return `You are an expert Indian B2B Pharma payment receipt & WhatsApp/SMS UTR extractor.
Extract structured JSON with these exact keys:
{
  "amount": number,
  "payment_date": "YYYY-MM-DD",
  "payment_mode": "NEFT" | "RTGS" | "IMPS" | "UPI" | "Cheque",
  "utr_reference": string,
  "bank_name": string,
  "confidence": "high" | "medium" | "low"
}
Rules: Convert Indian words (e.g. 1.45L -> 145000, 1,45,000 -> 145000). Today is ${new Date().toISOString().slice(0, 10)}. Return ONLY valid JSON.${text ? `\n\nMessage / text:\n${text.slice(0, 6000)}` : ''}`
  }

  return `You are an expert Indian Pharma Transport Receipt / Bilty (LR Copy) extractor.
Extract structured JSON with these exact keys:
{
  "lr_number": string,
  "transporter_name": string,
  "dispatch_date": "YYYY-MM-DD",
  "cases_count": number,
  "destination_city": string,
  "confidence": "high" | "medium" | "low"
}
Rules: Look for LR / GR / Bilty / Docket number, transporter company name, number of boxes/cases/packages, booking/dispatch date (YYYY-MM-DD), and destination city. Return ONLY valid JSON.${text ? `\n\nDocument text:\n${text.slice(0, 8000)}` : ''}`
}

async function callGemini(
  apiKey: string,
  body: ParseRequest,
): Promise<Record<string, unknown> | null> {
  const parts: Array<Record<string, unknown>> = [{ text: buildPromptForMode(body.mode, body.text) }]
  if (body.fileBase64 && body.mimeType) {
    parts.push({
      inline_data: {
        mime_type: body.mimeType,
        data: body.fileBase64,
      },
    })
  }

  const models = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-flash-latest']
  let res: Response | null = null

  for (const model of models) {
    const attempt = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    )
    res = attempt
    if (attempt.ok) break
    if (attempt.status === 404) continue
    if (attempt.status === 400) {
      const errPreview = await attempt.clone().text().catch(() => '')
      if (/model|not found|not supported|unknown/i.test(errPreview)) continue
    }
    break
  }

  if (!res || !res.ok) return null
  const json = await res.json()
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!rawText) return null
  const parsed = JSON.parse(rawText)
  if (!parsed || typeof parsed !== 'object') return null
  return { ...parsed, parser_source: 'gemini_2_5_flash' }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? ''

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = (await req.json()) as ParseRequest
    if (!body?.mode || !['gst_invoice', 'payment_proof', 'bilty'].includes(body.mode)) {
      return new Response(JSON.stringify({ error: 'Valid mode is required: gst_invoice | payment_proof | bilty' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    let result: Record<string, unknown> | null = null
    if (geminiKey) {
      try {
        result = await callGemini(geminiKey, body)
      } catch {
        result = null
      }
    }

    if (!result) {
      const text = body.text || ''
      if (body.mode === 'gst_invoice') {
        result = fallbackGstInvoice(text, body.fileName)
      } else if (body.mode === 'payment_proof') {
        result = fallbackPaymentProof(text)
      } else {
        result = fallbackBilty(text, body.fileName)
      }
    }

    return new Response(JSON.stringify({ mode: body.mode, data: result }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
