// Supabase Edge Function: ai-remark-parser
// Parses an inside-sales executive's voice/text remark via Gemini structured JSON extraction
// (with deterministic regex fallback) and inserts follow-up tasks + payment commitments.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ParseRequest {
  action?: 'extract' | 'polish_remark' | 'crm_chat' | 'activity_eod_brief' | 'gemini_generate' | 'acquisition_funnel_brief' | 'transcribe_audio'
  tier?: 'fast' | 'strategic'
  audioBase64?: string
  mimeType?: string
  dateRangeLabel?: string
  funnelSummary?: Record<string, unknown>
  byExecutive?: Array<Record<string, unknown>>
  bySource?: Array<Record<string, unknown>>
  deadAutopsy?: Record<string, unknown>
  vacantHotspots?: Array<Record<string, unknown>>
  criticalCounts?: Record<string, unknown>
  prompt?: string
  systemInstruction?: string
  responseMimeType?: 'application/json' | 'text/plain'
  responseSchema?: Record<string, unknown>
  temperature?: number
  maxOutputTokens?: number
  customerId?: string
  customerName?: string
  remarkId?: string | null
  remarkText?: string
  text?: string
  query?: string
  history?: Array<{ role: 'user' | 'ai'; content: string }>
  dateIst?: string
  benchmarks?: Record<string, string | number>
  executivesSummary?: Array<Record<string, unknown>>
  anomalies?: string[]
  context?: {
    userName?: string
    userRole?: string
    workspace?: string
    route?: string
    currentDateTimeIst?: string
    summaryStats?: Record<string, string | number>
    pendingTasks?: string[]
    upcomingCallbacks?: string[]
    partnerHighlights?: string[]
    leadHighlights?: string[]
  }
  workspace?: 'partner_crm' | 'leads_acquisition' | 'tasks'
  currentDateIst?: string
  style?: 'standard' | 'concise'
  execName?: string | null
  referenceDateIso?: string
  skipTaskIfAlreadyScheduled?: boolean
  assignedToUserId?: string | null
  assignedToName?: string | null
}

type PolishOutcomeHint =
  | 'Payment Promised'
  | 'Order Taken'
  | 'Quote Sent'
  | 'No Answer'
  | 'High Interest'
  | 'Sample Requested'
  | 'DL Under Process'
  | null

interface PolishResult {
  polished: string
  concise: string
  changed: boolean
  detected_followup_date: string | null
  detected_outcome_hint: PolishOutcomeHint
  source: 'ai' | 'local'
}

const VALID_OUTCOME_HINTS = new Set<string>([
  'Payment Promised',
  'Order Taken',
  'Quote Sent',
  'No Answer',
  'High Interest',
  'Sample Requested',
  'DL Under Process',
])

function fallbackPolishRemark(rawText: string, currentDateIst: string): PolishResult {
  const raw = rawText.replace(/\s+/g, ' ').trim()
  const base = /^\d{4}-\d{2}-\d{2}$/.test(currentDateIst)
    ? new Date(`${currentDateIst}T00:00:00.000Z`)
    : new Date()
  const lower = raw.toLowerCase()

  let detectedDate: string | null = null
  const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(raw)
  if (iso) detectedDate = iso[1]
  else if (/\b(parso|day after tomorrow)\b/i.test(lower)) detectedDate = addDaysIsoDate(base, 2)
  else if (/\b(tomorrow|tmrw|tmr|tomorow|kal|kl)\b/i.test(lower)) detectedDate = addDaysIsoDate(base, 1)
  else if (/\b(today|aaj|aj)\b/i.test(lower)) detectedDate = addDaysIsoDate(base, 0)
  else if (/\bnext week\b/i.test(lower)) detectedDate = addDaysIsoDate(base, 7)

  let detectedOutcome: PolishOutcomeHint = null
  if (/\b(order\s+(?:taken|booked|confirmed|placed)|(?:confirmed|booked|placed)\s+(?:an?\s+)?order|indent)\b/i.test(lower)) detectedOutcome = 'Order Taken'
  else if (/\b(utr|neft|rtgs|imps|upi|cheque|payment|pay|bhej)\b/i.test(lower)) detectedOutcome = 'Payment Promised'
  else if (/\b(dl\s+(?:apply|applied|under process|pending)|form\s*20b|form\s*21b)\b/i.test(lower)) detectedOutcome = 'DL Under Process'
  else if (/\bsample\b/i.test(lower)) detectedOutcome = 'Sample Requested'
  else if (/\b(proforma|price\s*list|quotation|quote|rate\s*card)\b/i.test(lower)) detectedOutcome = 'Quote Sent'
  else if (/\b(no answer|not answering|busy|switched off|not reachable)\b/i.test(lower)) detectedOutcome = 'No Answer'
  else if (/\b(interested|positive|monopoly)\b/i.test(lower)) detectedOutcome = 'High Interest'

  let cleaned = raw
    .replace(/\bparty\s+bol\s+(?:rha|raha|rhi|rahi)(?:\s+h(?:ai)?)?\b/gi, 'Partner mentioned that')
    .replace(/\bparty\s+ne\s+bola\b/gi, 'Partner informed that')
    .replace(/\bnot\s+answ(?:ring|ring)\b/gi, 'not answering')
    .replace(/\bagian\b/gi, 'again')
    .replace(/\btomorow|\btmrw|\btmr\b|\bkal\b|\bkl\b/gi, 'tomorrow')
    .replace(/\baaj\b|\baj\b/gi, 'today')
    .replace(/\bprofrma\b/gi, 'proforma')
    .replace(/\bpaymnt|\bpymt|\bpmt\b/gi, 'payment')
    .replace(/\bchq\b/gi, 'cheque')
    .replace(/\bcalld\b/gi, 'called')
    .replace(/\bmrng\b/gi, 'morning')
    .replace(/\bcll\b/gi, 'call')
    .replace(/\bpt\b/gi, 'party')
    .replace(/\butr\b/gi, 'UTR')
    .replace(/\bgstin\b/gi, 'GSTIN')
    .replace(/\bmrp\b/gi, 'MRP')
    .replace(/\bdl\b/gi, 'DL')
    .replace(/\s+/g, ' ')
    .trim()

  if (cleaned) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    if (!/[.!?]$/.test(cleaned)) cleaned += '.'
  }
  const concise = cleaned.length > 96 ? `${cleaned.slice(0, 93).replace(/\s+\S*$/, '')}…` : cleaned

  return {
    polished: cleaned,
    concise,
    changed: cleaned !== raw,
    detected_followup_date: detectedDate,
    detected_outcome_hint: detectedOutcome,
    source: 'local',
  }
}

const FAST_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
] as const

const STRATEGIC_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
] as const

const FORBIDDEN_SECRET_KEYS = new Set([
  'purchase_rate',
  'purchaserate',
  'cost_price',
  'costprice',
  'landing_cost',
  'landingcost',
  'net_margin',
  'netmargin',
  'manufacturer',
  'manufacturer_name',
  'manufacturername',
  'vendor_name',
  'vendorname',
  'margin_pct',
])

function scrubTradeSecrets(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value
  if (Array.isArray(value)) return value.map((item) => scrubTradeSecrets(item, depth + 1))
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) continue
      clean[k] = scrubTradeSecrets(v, depth + 1)
    }
    return clean
  }
  return value
}

async function callGeminiGenerateContent(
  apiKey: string,
  payload: Record<string, unknown>,
  tier: 'fast' | 'strategic' = 'fast',
): Promise<Response> {
  const models = tier === 'strategic' ? STRATEGIC_GEMINI_MODELS : FAST_GEMINI_MODELS
  let lastRes: Response | null = null

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      },
    )

    if (res.ok) return res
    lastRes = res

    if (res.status === 404) continue
    if (res.status === 400) {
      const errPreview = await res.clone().text().catch(() => '')
      if (/model|not found|not supported|unknown/i.test(errPreview)) continue
    }
    return res
  }

  return lastRes!
}

async function polishWithGemini(
  apiKey: string,
  text: string,
  workspace: string,
  currentDateIst: string,
): Promise<PolishResult | null> {
  const systemInstruction = `You are a senior B2B Indian PCD Pharma CRM editor.
Your job is to polish raw inside-sales call remarks into crisp, neutral, factual, audit-ready professional English.

INPUT CHARACTERISTICS:
- May contain broken English, typos, voice-dictation run-on text, Indian sales shorthand (pt, chq, pmt, cll, tmrw, mrng, profrma, 10+2), or Hinglish (Hindi typed in English letters like "party bol rha 15k kal bhejega", "rate kam karo", "dl apply kiya hai", "call nahi uthaya").
- Workspace context: "${workspace}". Current IST date: ${currentDateIst}.

ZERO-HALLUCINATION & PRESERVATION RULES:
1. Preserve EVERY exact number, rupee amount (e.g. ₹15,000, 15k -> ₹15,000 only if unambiguous, otherwise keep exact value), quantity (e.g. 20 boxes), UTR/cheque reference, scheme (e.g. 10+2), GST/DL form (Form 20B/21B, GSTIN), and Madrosc brand or salt name (e.g. MadroCef-200, MadroClav, Madrodom DSR, Aceclofenac) verbatim.
2. NEVER invent prices, promises, dates, quantities, product names, or facts not present in the input.
3. Keep tone professional, factual, neutral, and suitable for a B2B Indian pharmaceutical CRM log.
4. "polished" should be 1–3 crisp sentences max. "concise" should be an ultra-short 1-line summary.
5. If the input is ALREADY clean, grammatical, professional English with no spelling/clarity issues, return "changed": false and keep "polished" identical to the input.
6. Set "detected_followup_date" to YYYY-MM-DD (relative to ${currentDateIst}) ONLY if a specific future/today follow-up or commitment day is mentioned (e.g. kal/tomorrow, Monday, next week, 26 Dec), else null.
7. Set "detected_outcome_hint" to EXACTLY one of: "Payment Promised", "Order Taken", "Quote Sent", "No Answer", "High Interest", "Sample Requested", "DL Under Process", or null.

Return ONLY valid JSON matching:
{
  "polished": "string",
  "concise": "string",
  "changed": true,
  "detected_followup_date": "YYYY-MM-DD or null",
  "detected_outcome_hint": "string or null"
}`

  const res = await callGeminiGenerateContent(apiKey, {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ parts: [{ text: `Raw CRM remark:\n"""${text.slice(0, 1200)}"""` }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.15,
    },
  }, 'fast')

  if (!res.ok) return null
  const json = await res.json()
  const rawJson = json?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!rawJson) return null
  const parsed = JSON.parse(rawJson)
  if (!parsed || typeof parsed.polished !== 'string') return null

  const cleanInput = text.replace(/\s+/g, ' ').trim()
  const polished = parsed.polished.trim() || cleanInput
  const concise = (typeof parsed.concise === 'string' && parsed.concise.trim()) || polished
  const dateVal =
    typeof parsed.detected_followup_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.detected_followup_date)
      ? parsed.detected_followup_date
      : null
  const hintVal =
    typeof parsed.detected_outcome_hint === 'string' && VALID_OUTCOME_HINTS.has(parsed.detected_outcome_hint)
      ? (parsed.detected_outcome_hint as PolishOutcomeHint)
      : null
  const changed = Boolean(parsed.changed) && polished !== cleanInput

  return {
    polished: changed ? polished : cleanInput,
    concise,
    changed,
    detected_followup_date: dateVal,
    detected_outcome_hint: hintVal,
    source: 'ai',
  }
}

interface ExtractedResult {
  sentiment: 'Positive' | 'Neutral' | 'Negative' | 'Mixed'
  followUpTask: {
    shouldCreate: boolean
    title: string
    dueDateIso: string
  }
  paymentCommitment: {
    hasCommitment: boolean
    promisedAmount: number | null
    promisedDate: string
    paymentMode: string | null
    confidenceNote: string
  }
}

function addDaysIsoDate(base: Date, days: number): string {
  const d = new Date(base.getTime())
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function nextWeekdayIso(base: Date, targetDay: number): string {
  const cur = base.getDay()
  let diff = (targetDay - cur + 7) % 7
  if (diff === 0) diff = 7
  return addDaysIsoDate(base, diff)
}

function deterministicExtract(remarkText: string, customerName: string, now: Date): ExtractedResult {
  const lower = remarkText.toLowerCase()

  // Extract INR amount (e.g. ₹1.95L, 1.5 lakh, ₹50,000, 45k)
  let promisedAmount: number | null = null
  const lakhMatch = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:l|lac|lakh|lakhs)\b/i.exec(remarkText)
  const kMatch = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*k\b/i.exec(remarkText)
  const numMatch = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i.exec(remarkText)

  if (lakhMatch) promisedAmount = Math.round(Number(lakhMatch[1]) * 100000)
  else if (kMatch) promisedAmount = Math.round(Number(kMatch[1]) * 1000)
  else if (numMatch) promisedAmount = Math.round(Number(numMatch[1].replace(/,/g, '')))

  // Extract promised date
  let promisedDate = addDaysIsoDate(now, 2)
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(remarkText)
  if (isoMatch) promisedDate = isoMatch[1]
  else if (/\btomorrow\b/i.test(lower)) promisedDate = addDaysIsoDate(now, 1)
  else if (/\btoday\b/i.test(lower)) promisedDate = addDaysIsoDate(now, 0)
  else if (/\bnext week\b/i.test(lower)) promisedDate = addDaysIsoDate(now, 7)
  else if (/\bmonday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 1)
  else if (/\btuesday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 2)
  else if (/\bwednesday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 3)
  else if (/\bthursday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 4)
  else if (/\bfriday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 5)
  else if (/\bsaturday\b/i.test(lower)) promisedDate = nextWeekdayIso(now, 6)

  const modeMatch = /\b(NEFT|RTGS|UPI|IMPS|Cheque|Cash)\b/i.exec(remarkText)
  const paymentMode = modeMatch ? modeMatch[1].toUpperCase() : null

  const hasCommitment =
    /(promis|commit|settle|clear|pay|payment|neft|rtgs|upi|cheque|utr)/i.test(lower) &&
    (promisedAmount !== null || /(friday|monday|tuesday|wednesday|thursday|saturday|tomorrow|today|week|\d{4}-\d{2}-\d{2})/i.test(lower))

  const noAnswer = /(no answer|unanswered|not reachable|switched off|busy|callback)/i.test(lower)
  const shouldCreateTask =
    hasCommitment || noAnswer || /(follow|call back|remind|send quote|rate card|dl|renewal|indent)/i.test(lower)

  const followDate = hasCommitment ? promisedDate : noAnswer ? addDaysIsoDate(now, 1) : addDaysIsoDate(now, 3)
  const taskTitle = hasCommitment
    ? `Verify ${paymentMode || 'payment'} commitment${promisedAmount ? ` (₹${promisedAmount.toLocaleString('en-IN')})` : ''} from ${customerName}`
    : noAnswer
      ? `Retry unanswered call to ${customerName}`
      : `Follow up with ${customerName}: ${remarkText.replace(/^\[[^\]]+\]\s*/, '').slice(0, 70)}`

  const sentiment: ExtractedResult['sentiment'] = /(confirmed|order|cleared|positive|agreed|booked)/i.test(lower)
    ? 'Positive'
    : /(hold|overdue|competitor|refused|dispute|complaint|churn)/i.test(lower)
      ? 'Negative'
      : 'Neutral'

  return {
    sentiment,
    followUpTask: {
      shouldCreate: shouldCreateTask,
      title: taskTitle,
      // 11:00 AM IST (05:30 UTC) — prime Indian pharma calling hour
      dueDateIso: `${followDate}T05:30:00.000Z`,
    },
    paymentCommitment: {
      hasCommitment,
      promisedAmount,
      promisedDate,
      paymentMode,
      confidenceNote: 'Extracted via deterministic fallback parser',
    },
  }
}

async function extractWithGemini(
  apiKey: string,
  remarkText: string,
  customerName: string,
  referenceDateIso: string,
): Promise<ExtractedResult | null> {
  const prompt = `You are a B2B Indian Pharma CRM analyst. Reference date: ${referenceDateIso}.
Partner: ${customerName}
Executive Remark: "${remarkText}"

Extract structured JSON with:
1. sentiment: one of "Positive", "Neutral", "Negative", "Mixed"
2. followUpTask:
   - shouldCreate (boolean): true if remark implies any callback, payment check, quote follow-up, or next action
   - title (string): short imperative task title mentioning partner name
   - dueDateIso (string): ISO-8601 timestamp using 11:00 AM IST (+05:30) as default calling hour (e.g. "2026-12-14T05:30:00.000Z")
3. paymentCommitment:
   - hasCommitment (boolean): true ONLY if the partner promised/committed a payment or settlement date/amount
   - promisedAmount (number or null): INR numeric value (e.g., 1.5L -> 150000)
   - promisedDate (string): YYYY-MM-DD
   - paymentMode (string or null): NEFT, RTGS, UPI, Cheque, Cash, or null
   - confidenceNote (string): short 1-sentence reason

Return ONLY valid JSON matching this schema.`

  const res = await callGeminiGenerateContent(apiKey, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' },
  }, 'fast')

  if (!res.ok) return null
  const json = await res.json()
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!rawText) return null
  const parsed = JSON.parse(rawText) as ExtractedResult
  if (!parsed?.followUpTask || !parsed?.paymentCommitment) return null
  return parsed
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

    // Multimodal Hinglish + Pharma Molecule Audio Dictation Transcription
    if (body?.action === 'transcribe_audio') {
      const audioBase64 = String(body.audioBase64 ?? '').trim()
      const mimeType = String(body.mimeType || 'audio/webm')
      if (!audioBase64) {
        return new Response(JSON.stringify({ error: 'audioBase64 is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      if (!geminiKey) {
        return new Response(
          JSON.stringify({ transcript: '', source: 'unavailable', error: 'GEMINI_API_KEY missing' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
      const trPrompt = `Transcribe this Indian PCD Pharma inside-sales call remark into clean, crisp, accurate professional English.
- The speaker may speak English, Hindi, or Hinglish (e.g., "party kal 25k NEFT karegi, MadroCef-200 20 box aur Panmad-DSR 10+2 scheme maanga hai").
- Preserve EVERY exact rupee amount, quantity, free scheme (10+2), drug license ref (20B/21B), date, and molecule/brand spelling accurately.
- Return ONLY the clean remark text (1-3 sentences), with no markdown or preamble.`
      const res = await callGeminiGenerateContent(geminiKey, {
        contents: [
          {
            parts: [
              { text: trPrompt },
              { inlineData: { mimeType, data: audioBase64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 350 },
      }, 'fast')
      if (!res.ok) {
        const errBody = await res.text().catch(() => '')
        return new Response(
          JSON.stringify({ transcript: '', source: 'error', error: errBody.slice(0, 200) }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
      const json = await res.json()
      const transcript = String(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim()
      return new Response(
        JSON.stringify({ transcript, source: 'ai' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // Wave 2: Unified authenticated server-side Gemini proxy for all CRM AI actions
    // Routes fast tasks -> gemini-3.5-flash-lite, strategic tasks -> gemini-helium
    if (body?.action === 'gemini_generate') {
      const promptText = String(body.prompt ?? '').trim()
      if (!promptText) {
        return new Response(JSON.stringify({ error: 'prompt is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      if (!geminiKey) {
        return new Response(
          JSON.stringify({
            error: 'GEMINI_API_KEY secret is not configured in Supabase Edge Functions.',
            code: 'MISSING_GEMINI_KEY',
          }),
          { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      const routeTier: 'fast' | 'strategic' = body.tier === 'strategic' ? 'strategic' : 'fast'
      const firewallRule =
        'SECURITY & PRICING POLICY: Never expose, mention, or invent manufacturer names, vendor names, factory costs, purchase rates, or internal net margins. Refer strictly to Rate and MRP only.'
      const sysText = body.systemInstruction
        ? `${firewallRule}\n\n${String(body.systemInstruction).slice(0, 4000)}`
        : firewallRule

      const generationConfig: Record<string, unknown> = {}
      if (body.responseMimeType) generationConfig.responseMimeType = body.responseMimeType
      if (body.responseSchema) generationConfig.responseSchema = scrubTradeSecrets(body.responseSchema)
      if (typeof body.temperature === 'number' && Number.isFinite(body.temperature)) {
        generationConfig.temperature = Math.min(2, Math.max(0, body.temperature))
      }
      if (typeof body.maxOutputTokens === 'number' && Number.isFinite(body.maxOutputTokens)) {
        generationConfig.maxOutputTokens = Math.min(4096, Math.max(64, Math.round(body.maxOutputTokens)))
      }

      const geminiRes = await callGeminiGenerateContent(
        geminiKey,
        {
          systemInstruction: { parts: [{ text: sysText }] },
          contents: [{ parts: [{ text: promptText.slice(0, 32000) }] }],
          ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
        },
        routeTier,
      )

      if (!geminiRes.ok) {
        const errBody = await geminiRes.text().catch(() => '')
        return new Response(
          JSON.stringify({
            error: `Gemini API returned HTTP ${geminiRes.status}`,
            detail: errBody.slice(0, 300),
          }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      const geminiJson = await geminiRes.json()
      const text = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''

      return new Response(JSON.stringify({ text, tier: routeTier, source: 'ai' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Phase 10: AI Daily Audit Brief for /activity Command Center (Admin/Manager only)
    // Strictly grounded in passed sales KPIs — NEVER receives Purchase/Vendor data.
    if (body?.action === 'acquisition_funnel_brief') {
      const authHeader = req.headers.get('Authorization') || '';
      const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
      const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
      if (!authHeader || !supabaseUrl || !supabaseAnonKey) {
        return new Response(
          JSON.stringify({ error: 'Authentication required for Super Admin Intelligence' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const authRes = await fetch(`${supabaseUrl}/rest/v1/rpc/is_super_admin_user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: authHeader,
        },
        body: '{}',
      });
      const isSuperAdminDb = authRes.ok ? await authRes.json() : false;
      if (isSuperAdminDb !== true) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: Super Admin owner only' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';
      const cleanPayload = {
        dateRangeLabel: body.dateRangeLabel || 'Active Window',
        summary: body.funnelSummary || {},
        byExecutive: (Array.isArray(body.byExecutive) ? body.byExecutive : []).slice(0, 12),
        bySource: (Array.isArray(body.bySource) ? body.bySource : []).slice(0, 12),
        deadAutopsy: body.deadAutopsy || {},
        vacantHotspots: (Array.isArray(body.vacantHotspots) ? body.vacantHotspots : []).slice(0, 10),
        criticalCounts: body.criticalCounts || {},
      };

      if (!geminiKey) {
        return new Response(
          JSON.stringify({ brief: '', source: 'fallback' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const promptText = `You are the Chief Strategy Officer advising the Founder of Madrosc Pharma (PCD Pharma Franchise CRM, India).
Analyze these strictly aggregated Acquisition Funnel metrics for "${cleanPayload.dateRangeLabel}" and write an ultra-crisp 5-bullet CEO Action Memo (NO intro, strictly numbered bullets 1 to 5):
1. Top Ad-Spend Move (compare source First-Bill ROAS, Junk %, Qualified Conv %, and Vacant district demand)
2. Executive Coaching Priority (compare Connected %, Med Speed-to-Lead, First-Bill ₹, and Dead-Rate outliers)
3. Dead-Reason Root Cause (check if Price/Rate Mismatch >50% of Commercial Losses vs Eligibility vs 7x Unresponsive)
4. Immediate Cash / LPI Closing Priority (highlight Stalled Negotiations and Expiring LPIs)
5. Junk & Breakup Cleanup Action (mention Invalid Numbers & 7x Unresponsive Breakup WhatsApp queue)

IMPORTANT RULES:
- Never mention PTS, PTR, internal purchase cost, net margin, or manufacturer. Focus on Rate, MRP, First-Bill Revenue, and Monopoly District allotment.
- Keep total length <= 170 words. Cite exact ₹ figures and percentages from the payload.

AGGREGATE TELEMETRY:
${JSON.stringify(cleanPayload)}`;

      const aiRes = await callGeminiGenerateContent(
        geminiKey,
        {
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 450 },
        },
        'strategic',
      );

      return new Response(
        JSON.stringify({
          brief: aiRes.text || '',
          source: aiRes.text ? 'ai' : 'fallback',
          modelUsed: aiRes.modelUsed || undefined,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (body?.action === 'activity_eod_brief') {
      // Server-side authorization gate: only active approved Admin/Manager or owner
      const { data: isAllowedAdmin, error: roleCheckErr } = await supabase.rpc(
        'is_activity_monitor_admin',
      )
      if (roleCheckErr || !isAllowedAdmin) {
        return new Response(
          JSON.stringify({
            error: 'Forbidden: Activity Audit Brief is restricted to Admin and Manager roles.',
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      if (!geminiKey) {
        return new Response(
          JSON.stringify({
            error: 'GEMINI_API_KEY secret is not configured in Supabase Edge Functions.',
            code: 'MISSING_GEMINI_KEY',
          }),
          { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      const dateIst = String(body.dateIst || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))
      const briefPrompt = `You are a Principal Pharma Sales Operations Director preparing the daily Executive Activity Audit Brief for Madrosc Pharma on ${dateIst} (IST).

STRICT ZERO-HALLUCINATION RULES:
1. Use ONLY the verified numbers and names in the JSON payload below. NEVER invent figures, rupee amounts, names, or percentages.
2. NEVER mention purchase rates, vendor names, or manufacturing costs.
3. Output clean, crisp Markdown with EXACTLY these 4 sections:
### 1. Top Performers & Commercial Output
### 2. Pipeline Leakage & Missed Commitments
### 3. Pacing, Idle & Integrity Alerts
### 4. Tomorrow 9:30 AM Huddle Action Items

BENCHMARKS:
${JSON.stringify(scrubTradeSecrets(body.benchmarks || {}))}

EXECUTIVES SUMMARY:
${JSON.stringify(scrubTradeSecrets(body.executivesSummary || []))}

DETECTED ANOMALIES:
${JSON.stringify(scrubTradeSecrets(body.anomalies || []))}`

      const geminiRes = await callGeminiGenerateContent(geminiKey, {
        contents: [{ parts: [{ text: briefPrompt }] }],
        generationConfig: { temperature: 0.25, maxOutputTokens: 1024 },
      }, 'strategic')

      if (!geminiRes.ok) {
        const errBody = await geminiRes.text().catch(() => '')
        return new Response(
          JSON.stringify({
            error: `Gemini API returned HTTP ${geminiRes.status}`,
            detail: errBody.slice(0, 300),
          }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      const geminiJson = await geminiRes.json()
      const brief =
        geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
        'No audit brief could be generated for the selected date.'

      return new Response(JSON.stringify({ brief, source: 'ai' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Phase 9E: Server-side Enterprise CRM AI Assistant chat mode
    // Uses GEMINI_API_KEY + gemini-2.5-flash. Strictly stateless, trade-secret-safe.
    if (body?.action === 'crm_chat') {
      const userQuery = String(body.query ?? '').trim()
      if (!userQuery) {
        return new Response(JSON.stringify({ error: 'query is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      if (!geminiKey) {
        return new Response(
          JSON.stringify({
            error: 'GEMINI_API_KEY secret is not configured in Supabase Edge Functions.',
            code: 'MISSING_GEMINI_KEY',
          }),
          {
            status: 503,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          },
        )
      }

      const ctx = (scrubTradeSecrets(body.context || {}) || {}) as NonNullable<ParseRequest['context']>
      const sysInstruction = `You are Madrosc Pharma's Enterprise CRM Assistant.
You help authenticated sales executives and management with:
- Summarizing overdue tasks, pending actions, and upcoming scheduled calls
- Prioritizing overdue/silent franchise partners (Partner CRM) or SLA-breached/hot leads (Madrosc Growth)
- Drafting crisp, professional Indian B2B WhatsApp follow-ups & payment reminders
- Explaining CRM workflows and Indian PCD Pharma franchise concepts

STRICT GROUNDING & PRIVACY RULES:
1. Answer ONLY using facts in the live workspace snapshot below (do not invent names, balances, dates, or phone numbers).
2. If asked about data not present in the snapshot, say so clearly and politely.
3. NEVER discuss or fabricate confidential manufacturer purchase rates, factory costs, or vendor vault data.
4. Keep responses concise, structured with clean Markdown bullets/tables, and immediately actionable.

LIVE WORKSPACE SNAPSHOT:
- User: ${ctx.userName || user.email || 'User'} (${ctx.userRole || 'Executive'})
- Workspace: ${ctx.workspace || 'partner_crm'} | Route: ${ctx.route || '/'}
- Current IST Time: ${ctx.currentDateTimeIst || new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
- Stats: ${JSON.stringify(ctx.summaryStats || {})}
- Pending / Overdue Tasks (top 15):
${(ctx.pendingTasks || []).slice(0, 15).map((t, i) => `  ${i + 1}. ${t}`).join('\n') || '  (none)'}
- Upcoming Scheduled Callbacks:
${(ctx.upcomingCallbacks || []).slice(0, 10).map((c, i) => `  ${i + 1}. ${c}`).join('\n') || '  (none)'}
${ctx.partnerHighlights && ctx.partnerHighlights.length > 0 ? `- Partner Highlights (top 15):\n${ctx.partnerHighlights.slice(0, 15).map((p, i) => `  ${i + 1}. ${p}`).join('\n')}` : ''}
${ctx.leadHighlights && ctx.leadHighlights.length > 0 ? `- Lead Highlights (top 15):\n${ctx.leadHighlights.slice(0, 15).map((l, i) => `  ${i + 1}. ${l}`).join('\n')}` : ''}`

      const contents = [
        ...(Array.isArray(body.history) ? body.history.slice(-8) : []).map((m) => ({
          role: m.role === 'ai' ? 'model' : 'user',
          parts: [{ text: String(m.content || '').slice(0, 1500) }],
        })),
        { role: 'user', parts: [{ text: userQuery.slice(0, 1500) }] },
      ]

      const geminiRes = await callGeminiGenerateContent(geminiKey, {
        systemInstruction: { parts: [{ text: sysInstruction }] },
        contents,
        generationConfig: { temperature: 0.35, maxOutputTokens: 1024 },
      }, 'strategic')

      if (!geminiRes.ok) {
        const errBody = await geminiRes.text().catch(() => '')
        return new Response(
          JSON.stringify({
            error: `Gemini API returned HTTP ${geminiRes.status}`,
            detail: errBody.slice(0, 300),
          }),
          {
            status: 502,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          },
        )
      }

      const geminiJson = await geminiRes.json()
      const reply =
        geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
        'I could not generate a response for that question. Please try rephrasing.'

      return new Response(JSON.stringify({ reply, source: 'ai' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Phase 9B: Fast AI Remark Autocorrect & Professional Pharma Polisher mode
    // Strictly stateless: NEVER touches DB, NEVER receives purchase/vendor data.
    if (body?.action === 'polish_remark') {
      const rawText = String(body.text ?? '').trim()
      if (!rawText) {
        return new Response(JSON.stringify({ error: 'text is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const workspace =
        body.workspace === 'leads_acquisition' || body.workspace === 'tasks'
          ? body.workspace
          : 'partner_crm'
      const currentDateIst =
        typeof body.currentDateIst === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.currentDateIst)
          ? body.currentDateIst
          : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

      let polishedResult: PolishResult | null = null
      if (geminiKey) {
        try {
          polishedResult = await polishWithGemini(geminiKey, rawText, workspace, currentDateIst)
        } catch {
          polishedResult = null
        }
      }
      if (!polishedResult) {
        polishedResult = fallbackPolishRemark(rawText, currentDateIst)
      }

      return new Response(JSON.stringify(polishedResult), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!body?.customerId || !body?.remarkText?.trim()) {
      return new Response(JSON.stringify({ error: 'customerId and remarkText are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const now = body.referenceDateIso ? new Date(body.referenceDateIso) : new Date()
    const cleanName = body.customerName || 'Partner'

    let extracted: ExtractedResult | null = null
    if (geminiKey) {
      try {
        extracted = await extractWithGemini(geminiKey, body.remarkText, cleanName, now.toISOString())
      } catch {
        extracted = null
      }
    }
    if (!extracted) {
      extracted = deterministicExtract(body.remarkText, cleanName, now)
    }

    let createdTask: unknown = null
    let createdCommitment: unknown = null

    if (!body.skipTaskIfAlreadyScheduled && extracted.followUpTask.shouldCreate && extracted.followUpTask.title) {
      const ownerId = body.assignedToUserId || user.id || null
      const ownerName = body.assignedToName || body.execName || user.email?.split('@')[0] || 'Sales Team'
      const fullRow = {
        customer_id: body.customerId,
        customer_name: cleanName,
        task: extracted.followUpTask.title,
        title: extracted.followUpTask.title.slice(0, 120),
        due_date: extracted.followUpTask.dueDateIso || `${addDaysIsoDate(now, 3)}T05:30:00.000Z`,
        completed: false,
        workspace: 'partner_crm',
        category: 'Follow-Up',
        assigned_to_user_id: ownerId,
        assigned_to_name: ownerName,
        created_by_user_id: user.id || null,
        created_by_name: ownerName,
        entity_name: cleanName,
      }
      let { data: taskRow, error: taskErr } = await supabase
        .from('tasks')
        .insert([fullRow])
        .select()
        .single()
      if (taskErr) {
        const legacy = await supabase
          .from('tasks')
          .insert([
            {
              customer_id: body.customerId,
              customer_name: cleanName,
              task: extracted.followUpTask.title,
              due_date: fullRow.due_date,
              completed: false,
            },
          ])
          .select()
          .single()
        taskRow = legacy.data
      }
      createdTask = taskRow ?? null
    }

    if (extracted.paymentCommitment.hasCommitment) {
      const { data: commitRow } = await supabase
        .from('payment_commitments')
        .insert([
          {
            customer_id: body.customerId,
            remark_id: body.remarkId ?? null,
            promised_amount: extracted.paymentCommitment.promisedAmount,
            promised_date: extracted.paymentCommitment.promisedDate || addDaysIsoDate(now, 2),
            payment_mode: extracted.paymentCommitment.paymentMode,
            status: 'Promised',
            extracted_by: 'ai',
            confidence_note: extracted.paymentCommitment.confidenceNote,
            created_by_exec: body.execName ?? user.email?.split('@')[0] ?? 'Sales Team',
          },
        ])
        .select()
        .single()
      createdCommitment = commitRow ?? null
    }

    return new Response(
      JSON.stringify({
        extracted,
        createdTask,
        createdCommitment,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
