import type { Customer, Invoice, MessageTemplate, Quote } from '../types'
import { extractOwnerTag } from './pacingAndRouting'

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: 'tpl-overdue-reminder',
    slug: 'overdue-reminder',
    name: 'Overdue Payment Reminder',
    channel: 'Both',
    category: 'Overdue Reminder',
    subjectTemplate: 'Payment Reminder: {{partner_name}} ({{invoice_no}})',
    bodyTemplate:
      'Namaste {{contact_person}}, this is {{owner_name}} from Madrosc Pharma. A gentle reminder that {{overdue_amount}} against {{invoice_no}} for {{partner_name}} is past due. Please share NEFT/RTGS UTR details today so we can keep your priority dispatches active.',
    outcomeTag: 'Sent',
    isActive: true,
  },
  {
    id: 'tpl-scheme-offer',
    slug: 'scheme-offer',
    name: 'Q4 Monopoly Scheme Offer',
    channel: 'Both',
    category: 'Scheme Offer',
    subjectTemplate: 'Exclusive Q4 Scheme Slab for {{partner_name}}',
    bodyTemplate:
      'Namaste {{contact_person}}, our Q4 {{scheme_offer}} scheme slab is now live for {{territory}} partners! Confirm your monthly indent for {{partner_name}} today to lock extra free-goods margin on MADRO-CEF 200, CARDIOMAD-AM, and PANMAD-DSR.',
    outcomeTag: 'QuoteSent',
    isActive: true,
  },
  {
    id: 'tpl-rate-card',
    slug: 'rate-card',
    name: 'Updated PCD Rate Card',
    channel: 'Both',
    category: 'Rate Card',
    subjectTemplate: 'Updated Madrosc Pharma Rate Card — {{partner_name}}',
    bodyTemplate:
      'Hi {{contact_person}}, sharing the updated Madrosc Pharma PTR & MRP Rate Card for {{partner_name}} ({{territory}}). Reply with SKU quantities and we will dispatch same-day from our central depot.',
    outcomeTag: 'QuoteSent',
    isActive: true,
  },
  {
    id: 'tpl-dl-renewal',
    slug: 'dl-renewal',
    name: 'DL 20B/21B Compliance Renewal',
    channel: 'Both',
    category: 'DL Renewal',
    subjectTemplate: 'Action Needed: DL 20B/21B Renewal for {{partner_name}}',
    bodyTemplate:
      'Namaste {{contact_person}}, for uninterrupted GST & regulatory billing of {{partner_name}}, please share a clear copy of your renewed Drug License (Form 20B/21B) here. Thank you — {{owner_name}}, Madrosc Pharma.',
    outcomeTag: 'Sent',
    isActive: true,
  },
  {
    id: 'tpl-dispatch-lr-alert',
    slug: 'dispatch-lr-alert',
    name: 'Dispatch & LR Alert',
    channel: 'Both',
    category: 'General',
    subjectTemplate: 'Dispatched: Invoice {{invoice_no}} · LR {{LR_Number}} — {{Partner_Name}}',
    bodyTemplate:
      'Namaste {{contact_person}}, your order {{invoice_no}} for {{Partner_Name}} has been dispatched! Transport LR / GR #: {{LR_Number}}. Kindly confirm receipt upon delivery. — {{owner_name}}, Madrosc Pharma.',
    outcomeTag: 'Sent',
    isActive: true,
  },
  {
    id: 'tpl-live-call-quote',
    slug: 'live-call-quote',
    name: 'Live Call Quote',
    channel: 'Both',
    category: 'Scheme Offer',
    subjectTemplate: 'Madrosc Pharma Quotation & Scheme Offer — {{Partner_Name}}',
    bodyTemplate:
      'Namaste {{contact_person}}, sharing your special in-call quotation for {{Partner_Name}} ({{territory}}) under {{Scheme_Offer}}. Reply OK to confirm same-day dispatch from our Chandigarh depot. — {{owner_name}}',
    outcomeTag: 'QuoteSent',
    isActive: true,
  },
  {
    id: 'tpl-price-list-share',
    slug: 'price-list-share',
    name: 'Price List Sharing',
    channel: 'Both',
    category: 'Rate Card',
    subjectTemplate: 'Updated Madrosc Pharma PTR/MRP Price List — {{Partner_Name}}',
    bodyTemplate:
      'Hi {{contact_person}}, attached/shared is the updated Madrosc Pharma PTR & MRP Price List for {{Partner_Name}} ({{territory}}) with active {{Scheme_Offer}} slabs. Let us know your priority SKUs for dispatch!',
    outcomeTag: 'QuoteSent',
    isActive: true,
  },
]

export interface TemplateMergeContext {
  partnerName: string
  contactPerson: string
  overdueAmount: string
  invoiceNo: string
  lrNumber: string
  territory: string
  ownerName: string
  schemeOffer: string
}

export function buildTemplateContext(customer: Customer, invoices: Invoice[]): TemplateMergeContext {
  const sortedInv = [...invoices].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  )
  const oldestInvNo = sortedInv[0]?.invoiceNo || 'Open Ledger'
  const latestLr =
    [...invoices].reverse().find((i) => i.transportLr?.trim())?.transportLr?.trim() || 'LR-PENDING'
  const overdueVal = Number(customer.outstandingBalance) || 0

  return {
    partnerName: customer.firmName || customer.name,
    contactPerson: customer.personName || customer.firmName || customer.name,
    overdueAmount: `₹${overdueVal.toLocaleString('en-IN')}`,
    invoiceNo: oldestInvNo,
    lrNumber: latestLr,
    territory: customer.district ? `${customer.district}, ${customer.state}` : customer.state || 'India',
    ownerName: extractOwnerTag(customer.tags) || 'Madrosc Team',
    schemeOffer: '10+1 Free Goods',
  }
}

export function renderMergeString(raw: string, ctx: TemplateMergeContext): string {
  return raw
    .replace(/\{\{\s*partner_name\s*\}\}/gi, ctx.partnerName)
    .replace(/\{\{\s*contact_person\s*\}\}/gi, ctx.contactPerson)
    .replace(/\{\{\s*overdue_amount\s*\}\}/gi, ctx.overdueAmount)
    .replace(/\{\{\s*invoice_no\s*\}\}/gi, ctx.invoiceNo)
    .replace(/\{\{\s*lr_number\s*\}\}/gi, ctx.lrNumber)
    .replace(/\{\{\s*territory\s*\}\}/gi, ctx.territory)
    .replace(/\{\{\s*owner_name\s*\}\}/gi, ctx.ownerName)
    .replace(/\{\{\s*scheme_offer\s*\}\}/gi, ctx.schemeOffer)
}

export function exportQuoteForMargErpCsv(quote: Quote, customer?: Customer) {
  const esc = (val: string | number) => {
    const s = String(val ?? '')
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }

  const header = [
    'QuoteNo',
    'QuoteDate',
    'Status',
    'PartyName',
    'State',
    'District',
    'BrandName',
    'Packing',
    'PaidQty',
    'FreeSchemeUnits',
    'PTR_Rate',
    'GST_Pct',
    'GST_Amount',
    'LineTotal',
  ]

  const rows = quote.items.map((item) => [
    quote.quoteNo,
    quote.createdAt.slice(0, 10),
    quote.status,
    customer?.firmName || customer?.name || quote.customerId,
    customer?.state || '',
    customer?.district || '',
    item.brandName,
    item.packing || '',
    item.quantity,
    item.freeSchemeUnits,
    item.ptrRate,
    item.gstPercentage,
    item.gstAmount,
    item.lineTotal,
  ])

  const csv = [header, ...rows].map((row) => row.map(esc).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${quote.quoteNo}-marg-erp.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export interface LocalRemarkExtraction {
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

export function extractRemarkIntentLocally(
  remarkText: string,
  customerName: string,
  now: Date = new Date(),
): LocalRemarkExtraction {
  const lower = remarkText.toLowerCase()
  const addDays = (days: number) => {
    const d = new Date(now.getTime())
    d.setDate(d.getDate() + days)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  let promisedAmount: number | null = null
  const lakhMatch = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:l|lac|lakh|lakhs)\b/i.exec(remarkText)
  const kMatch = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*k\b/i.exec(remarkText)
  const numMatch = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i.exec(remarkText)
  if (lakhMatch) promisedAmount = Math.round(Number(lakhMatch[1]) * 100000)
  else if (kMatch) promisedAmount = Math.round(Number(kMatch[1]) * 1000)
  else if (numMatch) promisedAmount = Math.round(Number(numMatch[1].replace(/,/g, '')))

  let promisedDate = addDays(2)
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(remarkText)
  if (isoMatch) promisedDate = isoMatch[1]
  else if (/\btomorrow\b/i.test(lower)) promisedDate = addDays(1)
  else if (/\btoday\b/i.test(lower)) promisedDate = addDays(0)
  else if (/\bnext week\b/i.test(lower)) promisedDate = addDays(7)
  else {
    const dayMap: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    }
    for (const [name, targetDay] of Object.entries(dayMap)) {
      if (new RegExp(`\\b${name}\\b`, 'i').test(lower)) {
        const diff = ((targetDay - now.getDay() + 7) % 7) || 7
        promisedDate = addDays(diff)
        break
      }
    }
  }

  const modeMatch = /\b(NEFT|RTGS|UPI|IMPS|Cheque|Cash)\b/i.exec(remarkText)
  const paymentMode = modeMatch ? modeMatch[1].toUpperCase() : null
  const hasCommitment =
    /(promis|commit|settle|clear|pay|payment|neft|rtgs|upi|cheque|utr)/i.test(lower) &&
    (promisedAmount !== null ||
      /(friday|monday|tuesday|wednesday|thursday|saturday|tomorrow|today|week|\d{4}-\d{2}-\d{2})/i.test(lower))

  const noAnswer = /(no answer|unanswered|not reachable|switched off|busy|callback)/i.test(lower)
  const shouldCreate =
    hasCommitment || noAnswer || /(follow|call back|remind|send quote|rate card|dl|renewal|indent)/i.test(lower)

  const followDate = hasCommitment ? promisedDate : noAnswer ? addDays(1) : addDays(3)
  const title = hasCommitment
    ? `Verify ${paymentMode || 'payment'} commitment${promisedAmount ? ` (₹${promisedAmount.toLocaleString('en-IN')})` : ''} from ${customerName}`
    : noAnswer
      ? `Retry unanswered call to ${customerName}`
      : `Follow up with ${customerName}: ${remarkText.replace(/^\[[^\]]+\]\s*/, '').slice(0, 70)}`

  const sentiment: LocalRemarkExtraction['sentiment'] = /(confirmed|order|cleared|positive|agreed|booked)/i.test(lower)
    ? 'Positive'
    : /(hold|overdue|competitor|refused|dispute|complaint|churn)/i.test(lower)
      ? 'Negative'
      : 'Neutral'

  return {
    sentiment,
    followUpTask: {
      shouldCreate,
      title,
      dueDateIso: `${followDate}T10:00:00`,
    },
    paymentCommitment: {
      hasCommitment,
      promisedAmount,
      promisedDate,
      paymentMode,
      confidenceNote: 'Extracted locally (Edge Function fallback)',
    },
  }
}
