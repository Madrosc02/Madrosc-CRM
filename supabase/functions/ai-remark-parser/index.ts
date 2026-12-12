// Supabase Edge Function: ai-remark-parser
// Parses an inside-sales executive's voice/text remark via Gemini structured JSON extraction
// (with deterministic regex fallback) and inserts follow-up tasks + payment commitments.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ParseRequest {
  customerId: string
  customerName: string
  remarkId?: string | null
  remarkText: string
  execName?: string | null
  referenceDateIso?: string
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
      dueDateIso: `${followDate}T10:00:00.000Z`,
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
   - dueDateIso (string): ISO-8601 timestamp (e.g. "2026-12-14T10:00:00.000Z")
3. paymentCommitment:
   - hasCommitment (boolean): true ONLY if the partner promised/committed a payment or settlement date/amount
   - promisedAmount (number or null): INR numeric value (e.g., 1.5L -> 150000)
   - promisedDate (string): YYYY-MM-DD
   - paymentMode (string or null): NEFT, RTGS, UPI, Cheque, Cash, or null
   - confidenceNote (string): short 1-sentence reason

Return ONLY valid JSON matching this schema.`

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    },
  )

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

    if (extracted.followUpTask.shouldCreate && extracted.followUpTask.title) {
      const { data: taskRow } = await supabase
        .from('tasks')
        .insert([
          {
            customer_id: body.customerId,
            customer_name: cleanName,
            task: extracted.followUpTask.title,
            due_date: extracted.followUpTask.dueDateIso || `${addDaysIsoDate(now, 3)}T10:00:00.000Z`,
            completed: false,
          },
        ])
        .select()
        .single()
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
