export type RemarkWorkspace = 'partner_crm' | 'leads_acquisition' | 'tasks';

export type PolishOutcomeHint =
  | 'Payment Promised'
  | 'Order Taken'
  | 'Quote Sent'
  | 'No Answer'
  | 'High Interest'
  | 'Sample Requested'
  | 'DL Under Process'
  | null;

export interface RemarkPolishResult {
  polished: string;
  concise: string;
  changed: boolean;
  detected_followup_date: string | null;
  detected_outcome_hint: PolishOutcomeHint;
  source: 'ai' | 'local';
}

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bparty\s+bol\s+(?:rha|raha|rhi|rahi)(?:\s+h(?:ai)?)?\b/gi, 'Partner mentioned that'],
  [/\bparty\s+ne\s+bola(?:\s+h(?:ai)?)?\b/gi, 'Partner informed that'],
  [/\b(?:sir|client|customer|lead)\s+bol\s+(?:rha|raha|rhi|rahi)(?:\s+h(?:ai)?)?\b/gi, 'Contact mentioned that'],
  [/\b(?:call|phone|phn)\s+(?:nahi|nhi)\s+uthaya\b/gi, 'did not answer the call'],
  [/\bnot\s+answ(?:ring|erng|ring)\b/gi, 'not answering'],
  [/\bnot\s+answering\s+call\s+agian\s+to\s+him\b/gi, 'Did not answer the call; will follow up again'],
  [/\bcall\s+agian\b/gi, 'call again'],
  [/\brate\s+kam\s+(?:karo|kro|krdo|kardo|chahiye)\b/gi, '; requested better pricing'],
  [/\bprice\s+kam\s+(?:karo|kro|krdo|kardo)\b/gi, '; requested lower pricing'],
  [/\bdl\s+apply\s+(?:kiya|kia|krwaya|karwaya)\s*(?:h(?:ai)?)?\b/gi, 'DL has been applied for and is under process'],
  [/\bgst\s+apply\s+(?:kiya|kia|krwaya|karwaya)\s*(?:h(?:ai)?)?\b/gi, 'GSTIN registration has been applied for'],
  [/\b(\d+(?:\.\d+)?k|\d[\d,]*(?:\.\d+)?\s*(?:l|lac|lakh|lakhs)?|payment|amt|amount|cheque|chq|utr|order|proforma|list)\s+(?:kal|kl)\s+(?:bhejega|bhejegi|bhejenge|bhej\s+dega|bhej\s+denge|karega|karenge|krega)\b/gi, 'will send $1 tomorrow'],
  [/\b(\d+(?:\.\d+)?k|\d[\d,]*(?:\.\d+)?\s*(?:l|lac|lakh|lakhs)?|payment|amt|amount|cheque|chq|utr|order|proforma|list)\s+(?:aaj|aj)\s+(?:bhejega|bhejegi|bhejenge|bhej\s+dega|bhej\s+denge)\b/gi, 'will send $1 today'],
  [/\b(?:kal|kl)\s+(\S+(?:\s+\S+)?)\s+(?:bhejega|bhejegi|bhejenge|bhej\s+dega|bhej\s+denge|karega|karenge|krega)\b/gi, 'will send $1 tomorrow'],
  [/\b(?:aaj|aj)\s+(\S+(?:\s+\S+)?)\s+(?:bhejega|bhejegi|bhejenge|bhej\s+dega|bhej\s+denge)\b/gi, 'will send $1 today'],
  [/\b(?:bhejega|bhejegi|bhejenge|bhej\s+dega|bhej\s+denge)\b/gi, 'will send'],
  [/\b(?:dega|degi|denge|de\s+dega|de\s+denge)\b/gi, 'will provide'],
  [/\b(?:karega|karenge|krega|kr\s+dega|kar\s+dega)\b/gi, 'will do'],
  [/\b(?:chahiye|chahie)\b/gi, 'required'],
  [/\border\s+(?:bhejega|dega|denge|krega|karega)\b/gi, 'will place an order'],
  [/\b(?:baad\s+me(?:in)?|bad\s+me(?:in)?)\s+(?:call|cll)\s+(?:karne|krne)\s+(?:bola|kaha)\b/gi, 'asked to call back later'],
  [/\bnot\s+rcv(?:d)?\b/gi, 'not received'],
  [/\bpayment\s+hold\b/gi, 'payment on hold'],
  [/\bcall\s+me\s+later\b/gi, 'asked to call back later'],
];

const WORD_REPLACEMENTS: Record<string, string> = {
  agian: 'again',
  agin: 'again',
  tomorow: 'tomorrow',
  tomrw: 'tomorrow',
  tommorow: 'tomorrow',
  tmrw: 'tomorrow',
  tmr: 'tomorrow',
  kal: 'tomorrow',
  kl: 'tomorrow',
  aaj: 'today',
  aj: 'today',
  parso: 'in 2 days',
  mrng: 'morning',
  morn: 'morning',
  evng: 'evening',
  aftn: 'afternoon',
  paymnt: 'payment',
  pymnt: 'payment',
  pymt: 'payment',
  pmt: 'payment',
  profrma: 'proforma',
  prfma: 'proforma',
  proferma: 'proforma',
  chq: 'cheque',
  cheq: 'cheque',
  calld: 'called',
  cll: 'call',
  clld: 'called',
  phn: 'phone',
  pt: 'party',
  recvd: 'received',
  rcvd: 'received',
  rcv: 'receive',
  snd: 'send',
  snt: 'sent',
  msg: 'message',
  wa: 'WhatsApp',
  whtsap: 'WhatsApp',
  whtsp: 'WhatsApp',
  whatsap: 'WhatsApp',
  num: 'number',
  no: 'number',
  addr: 'address',
  disptch: 'dispatch',
  dspch: 'dispatch',
  confrm: 'confirm',
  cfm: 'confirm',
  cnf: 'confirm',
  plz: 'please',
  pls: 'please',
  bcoz: 'because',
  bcz: 'because',
  wont: "won't",
  didnt: "didn't",
  dont: "don't",
  cant: "can't",
  inv: 'invoice',
  bal: 'balance',
  adv: 'advance',
  amt: 'amount',
  qty: 'quantity',
  req: 'request',
  reqd: 'required',
  disc: 'discount',
  schm: 'scheme',
  dist: 'district',
  samp: 'sample',
  smpl: 'sample',
  pricelist: 'price list',
  ratecard: 'rate card',
  followup: 'follow-up',
  follwup: 'follow-up',
  callback: 'callback',
  nahi: 'not',
  nhi: 'not',
  ha: 'yes',
  haan: 'yes',
  // Pharma & B2B acronyms
  utr: 'UTR',
  gstin: 'GSTIN',
  gst: 'GST',
  mrp: 'MRP',
  ptr: 'PTR',
  pts: 'PTS',
  dl: 'DL',
  neft: 'NEFT',
  rtgs: 'RTGS',
  imps: 'IMPS',
  upi: 'UPI',
  kyc: 'KYC',
  po: 'PO',
  lr: 'LR',
  coa: 'COA',
  pi: 'PI',
  pcd: 'PCD',
  moq: 'MOQ',
  cod: 'COD',
  tds: 'TDS',
  fy: 'FY',
};

const BRAND_CASING: Record<string, string> = {
  madrocef: 'MadroCef',
  madroclav: 'MadroClav',
  madrodom: 'Madrodom',
  madrosc: 'Madrosc',
  madflame: 'MadFlame',
  madrocal: 'MadroCal',
  glucomide: 'Glucomide',
  daplimide: 'Daplimide',
  dsr: 'DSR',
};

const OUTCOME_PRIORITY: Array<{ regex: RegExp; hint: Exclude<PolishOutcomeHint, null> }> = [
  { regex: /\b(order\s+(?:taken|booked|confirmed|placed|given)|(?:confirmed|booked|placed)\s+(?:an?\s+)?order|indent|po\s+received)\b/i, hint: 'Order Taken' },
  { regex: /\b(utr|neft|rtgs|imps|upi|cheque|payment\s+(?:promis|tomorrow|today|by|on|will|sent|transfer)|pay\s+tomorrow|paid|\d+\s*(?:k|l|lac|lakh)\b.*(?:tomorrow|today|kal|kl|aaj|aj|parso|send|pay|bhej|bhejega|bhejegi|bhejenge))\b/i, hint: 'Payment Promised' },
  { regex: /\b(dl\s+(?:under\s+process|applied|pending|apply)|form\s*20b|form\s*21b|license\s+(?:applied|pending|under\s+process))\b/i, hint: 'DL Under Process' },
  { regex: /\b(sample\s+(?:kit|request|send|sent|dispatch|needed|required))\b/i, hint: 'Sample Requested' },
  { regex: /\b(price\s*list|rate\s*card|proforma|quotation|quote\s+(?:sent|shared|send)|ptr\s+list)\b/i, hint: 'Quote Sent' },
  { regex: /\b(no\s+answer|not\s+answering|unanswered|ringing|not\s+reachable|switched\s+off|busy)\b/i, hint: 'No Answer' },
  { regex: /\b(interested|high\s+interest|positive|ready\s+to\s+start|confirmed\s+meeting|wants\s+monopoly)\b/i, hint: 'High Interest' },
];

function getIstTodayDate(currentDateIst?: string): Date {
  if (currentDateIst && /^\d{4}-\d{2}-\d{2}$/.test(currentDateIst)) {
    const [y, m, d] = currentDateIst.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const istStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [y, m, d] = istStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysUtc(base: Date, days: number): string {
  const dt = new Date(base.getTime());
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function nextWeekdayUtc(base: Date, targetDay: number): string {
  const cur = base.getUTCDay();
  let diff = (targetDay - cur + 7) % 7;
  if (diff === 0) diff = 7;
  return addDaysUtc(base, diff);
}

export function detectFollowUpDate(text: string, currentDateIst?: string): string | null {
  const lower = text.toLowerCase();
  const base = getIstTodayDate(currentDateIst);

  const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
  if (iso) return iso[1];

  const inDays = /\bin\s+(\d{1,2})\s+days?\b/i.exec(lower);
  if (inDays) return addDaysUtc(base, Number(inDays[1]));

  const afterDays = /\bafter\s+(\d{1,2})\s+days?\b/i.exec(lower);
  if (afterDays) return addDaysUtc(base, Number(afterDays[1]));

  if (/\b(parso|day after tomorrow)\b/i.test(lower)) return addDaysUtc(base, 2);
  if (/\b(tomorrow|tmrw|tmr|tomorow|kal|kl)\b/i.test(lower)) return addDaysUtc(base, 1);
  if (/\b(today|aaj|aj|tonight|evening)\b/i.test(lower) && /\b(call|send|pay|utr|order|follow|check|bhej)\b/i.test(lower)) {
    return addDaysUtc(base, 0);
  }
  if (/\bnext\s+week\b/i.test(lower)) return addDaysUtc(base, 7);

  const days: Array<[string, number]> = [
    ['monday', 1],
    ['tuesday', 2],
    ['wednesday', 3],
    ['thursday', 4],
    ['friday', 5],
    ['saturday', 6],
    ['sunday', 0],
  ];
  for (const [name, idx] of days) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(lower)) {
      return nextWeekdayUtc(base, idx);
    }
  }
  return null;
}

export function detectOutcomeHint(text: string): PolishOutcomeHint {
  for (const rule of OUTCOME_PRIORITY) {
    if (rule.regex.test(text)) return rule.hint;
  }
  return null;
}

function replaceWordPreservingPunctuation(token: string): string {
  // Never alter tokens containing digits (e.g., 15k, 10+2, 20B/21B, UTR codes)
  if (/\d/.test(token)) return token;
  const match = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/.exec(token);
  if (!match) return token;
  const [, pre, core, post] = match;
  const lower = core.toLowerCase();
  if (BRAND_CASING[lower]) return `${pre}${BRAND_CASING[lower]}${post}`;
  if (WORD_REPLACEMENTS[lower]) return `${pre}${WORD_REPLACEMENTS[lower]}${post}`;
  return token;
}

function capitalizeSentences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  let out = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  out = out.replace(/([.!?]\s+)([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  out = out.replace(/;\s+([A-Z])/g, (m) => m);
  return out;
}

function ensureEndingPeriod(text: string): string {
  if (!text) return '';
  if (/[.!?]$/.test(text)) return text;
  return `${text}.`;
}

function makeConciseLine(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 92) return cleaned;
  const firstSentence = cleaned.split(/(?<=[.!?])\s+/)[0];
  if (firstSentence.length <= 105 && firstSentence.length >= 20) return firstSentence;
  return `${cleaned.slice(0, 89).replace(/\s+\S*$/, '')}…`;
}

function looksAlreadyClean(raw: string): boolean {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length < 6) return true;
  const startsCap = /^[A-Z0-9₹"']/.test(normalized);
  const endsPunct = /[.!?]$/.test(normalized);
  const hasDoubleSpace = /\s{2,}/.test(raw);
  const hasKnownDirty =
    /\b(agian|agin|tomorow|tmrw|tmr|kal|kl|aaj|parso|mrng|evng|paymnt|pymt|pmt|profrma|chq|calld|cll|phn|pt|recvd|rcvd|snd|plz|pls|bcoz|bcz|bol\s+rha|bol\s+raha|bhejega|bhejenge|karega|karenge|nahi|nhi|uthaya|kam\s+karo|kam\s+kro|utr|gstin|mrp|dl|neft|rtgs)\b/i.test(
      raw,
    );
  // If `utr` etc. are already uppercase, don't flag them
  const lowercaseAcronym = /\b(utr|gstin|gst|mrp|ptr|pts|dl|neft|rtgs|imps|upi|po|lr|coa)\b/.test(raw);
  return startsCap && endsPunct && !hasDoubleSpace && (!hasKnownDirty || (!lowercaseAcronym && !/\b(agian|agin|tomorow|tmrw|tmr|kal|kl|aaj|parso|mrng|evng|paymnt|pymt|pmt|profrma|chq|calld|cll|phn|pt|recvd|rcvd|snd|plz|pls|bcoz|bcz|bol\s+rha|bol\s+raha|bhejega|bhejenge|karega|karenge|nahi|nhi|uthaya|kam\s+karo|kam\s+kro)\b/i.test(raw)));
}

export function cleanRemarkLocally(
  rawText: string,
  options?: { currentDateIst?: string },
): RemarkPolishResult {
  const raw = String(rawText || '').trim();
  if (!raw) {
    return {
      polished: '',
      concise: '',
      changed: false,
      detected_followup_date: null,
      detected_outcome_hint: null,
      source: 'local',
    };
  }

  const detected_followup_date = detectFollowUpDate(raw, options?.currentDateIst);
  const detected_outcome_hint = detectOutcomeHint(raw);

  // If the text already looks like clean, properly formatted English, keep it unchanged.
  if (looksAlreadyClean(raw)) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    return {
      polished: clean,
      concise: makeConciseLine(clean),
      changed: false,
      detected_followup_date,
      detected_outcome_hint,
      source: 'local',
    };
  }

  let working = raw.replace(/\s+/g, ' ').trim();

  // Apply multi-word Hinglish / typo phrase rules first
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    working = working.replace(pattern, replacement);
  }

  // Apply token-level typo, shorthand, acronym, and brand casing fixes
  working = working
    .split(' ')
    .map((tok) => replaceWordPreservingPunctuation(tok))
    .join(' ');

  // Preserve exact INR shorthand spacing cleanly (`15k` stays `15k`, `10 + 2` -> `10+2`)
  working = working.replace(/\b(\d+)\s*\+\s*(\d+)\b/g, '$1+$2');
  working = working.replace(/\s+([,.;!?])/g, '$1');
  working = working.replace(/^;\s*/, '');
  working = working.replace(/\s+/g, ' ').trim();

  // Fix awkward double punctuation or leftover "tomorrow will send" order phrasing
  working = working.replace(/\btomorrow\s+will\s+send\b/gi, 'will send tomorrow');
  working = working.replace(/\btoday\s+will\s+send\b/gi, 'will send today');
  working = working.replace(/\bthat\s+that\b/gi, 'that');
  working = working.replace(/\bthat\s+will\s+send\b/gi, 'they will send');
  working = working.replace(/\bwill\s+will\b/gi, 'will');

  // If input is purely lowercase Hinglish like "15k tomorrow will send MadroCef 20 box" -> smooth nicely
  if (/^Partner mentioned that\b/i.test(working)) {
    working = working.replace(/,\s*$/, '');
  }

  let polished = ensureEndingPeriod(capitalizeSentences(working));

  // Normalize subtle whitespace comparison: if only whitespace differed and no real fix occurred, mark unchanged
  const rawNorm = raw.replace(/\s+/g, ' ').trim();
  const changed = polished !== rawNorm;

  return {
    polished,
    concise: makeConciseLine(polished),
    changed,
    detected_followup_date,
    detected_outcome_hint,
    source: 'local',
  };
}
