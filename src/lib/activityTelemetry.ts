import type { Remark } from '../types'

export type ActivityChannel = 'Call' | 'WhatsApp' | 'Email'
export type ActivityOutcome =
  | 'Connected'
  | 'PaymentPromised'
  | 'OrderTaken'
  | 'NoAnswer'
  | 'QuoteSent'
  | 'Sent'

export interface ParsedActivityLog {
  channel: ActivityChannel | 'Note'
  outcome: ActivityOutcome | null
  execName: string | null
  isQuote: boolean
  isConnectedCall: boolean
}

const TAG_REGEX =
  /^\[Channel:(Call|WhatsApp|Email)(?:\s*\|\s*Outcome:(Connected|PaymentPromised|OrderTaken|NoAnswer|QuoteSent|Sent))?(?:\s*\|\s*Exec:([^\]]+))?\]\s*/i

/**
 * Formats an interaction remark with a structured metadata prefix so it works
 * seamlessly with the existing `public.remarks` table in both Demo and Live Supabase modes.
 */
export function formatActivityRemark(params: {
  channel: ActivityChannel
  outcome: ActivityOutcome
  execName?: string | null
  body: string
}): string {
  const execPart = params.execName?.trim() ? ` | Exec:${params.execName.trim()}` : ''
  return `[Channel:${params.channel} | Outcome:${params.outcome}${execPart}] ${params.body.trim()}`
}

/**
 * Strips structured telemetry tags for clean human-readable display if needed.
 */
export function stripActivityPrefix(remarkText: string): string {
  return remarkText.replace(TAG_REGEX, '').trim()
}

export function parseActivityRemark(remark: Remark): ParsedActivityLog {
  const text = remark.remark || ''
  const match = TAG_REGEX.exec(text)

  if (match) {
    const channelRaw = match[1]
    const channel: ActivityChannel =
      channelRaw.toLowerCase() === 'whatsapp'
        ? 'WhatsApp'
        : channelRaw.toLowerCase() === 'email'
          ? 'Email'
          : 'Call'
    const outcome = (match[2] as ActivityOutcome | undefined) ?? null
    const execName = match[3]?.trim() || null
    const isQuote = outcome === 'QuoteSent' || /(quote|rate card|slab|proforma)/i.test(text)
    const isConnectedCall =
      channel === 'Call' &&
      (outcome === 'Connected' ||
        outcome === 'PaymentPromised' ||
        outcome === 'OrderTaken' ||
        outcome === 'QuoteSent' ||
        /\[Call Duration:\s*(?!00:00)\d{2}:\d{2}\]/i.test(text))

    return { channel, outcome, execName, isQuote, isConnectedCall }
  }

  // Fallback heuristics for legacy remarks (e.g. CallMode `[Call Duration: ...]` or WhatsApp notes)
  const lower = text.toLowerCase()
  const hasCallDuration = /\[call duration:\s*(\d{2}):(\d{2})\]/i.exec(text)
  const isQuote = /(quote|rate card|scheme slab|proforma)/i.test(lower)

  if (lower.includes('whatsapp')) {
    return {
      channel: 'WhatsApp',
      outcome: isQuote ? 'QuoteSent' : 'Sent',
      execName: null,
      isQuote,
      isConnectedCall: false,
    }
  }

  if (lower.includes('email')) {
    return {
      channel: 'Email',
      outcome: isQuote ? 'QuoteSent' : 'Sent',
      execName: null,
      isQuote,
      isConnectedCall: false,
    }
  }

  if (hasCallDuration || /(call|called|spoken|spoke|dialed|rtgs promised)/i.test(lower)) {
    const mins = hasCallDuration ? Number(hasCallDuration[1]) : 0
    const secs = hasCallDuration ? Number(hasCallDuration[2]) : 0
    const disconnected = /(no answer|not reachable|switched off|busy|unanswered|missed)/i.test(lower)
    const connected = !disconnected && (mins > 0 || secs > 0 || /(confirmed|promised|agreed|spoke)/i.test(lower))
    return {
      channel: 'Call',
      outcome: disconnected ? 'NoAnswer' : connected ? 'Connected' : 'Sent',
      execName: null,
      isQuote,
      isConnectedCall: connected,
    }
  }

  return {
    channel: 'Note',
    outcome: isQuote ? 'QuoteSent' : null,
    execName: null,
    isQuote,
    isConnectedCall: false,
  }
}
