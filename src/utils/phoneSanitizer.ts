export interface SanitizedIndianPhone {
  primaryPhone: string | null;
  alternatePhone: string | null;
  wasAutoCleaned: boolean;
  cleanNote: string | null;
  rawValue: string;
  isValid: boolean;
  errorReason?: string;
}

const SCIENTIFIC_NOTATION_RE = /^\s*'?(?:(?:p|phone|ph|mob|mobile|tel|callto|whatsapp|wa)\s*:\s*)?[+-]?\d+(?:\.\d+)?[eE][+-]?\d+\s*$/;
const INVISIBLE_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const UNICODE_SPACES_RE = /[\u00A0\u2007\u2009\u202F]/g;

const WA_ME_RE = /(?:https?:\/\/)?(?:www\.)?wa\.me\/(\+?[\d\s\-]+)(?:[/?#][^\s,;|]*)?/gi;
const WA_SEND_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)?whatsapp\.com\/send\?[^\s,;|]*/gi;
const WA_PHONE_PARAM_RE = /(?:^|[?&])phone=([^&#]+)/i;
const GENERIC_URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const BARE_WA_URL_RE = /\b(?:wa\.me|(?:api\.|web\.)?whatsapp\.com)\/\S*/gi;

const META_OR_TEL_PREFIX_RE =
  /(?:^|[\s,;|\/])(tel|callto|p|phone|ph|mob|mobile|whatsapp|wa):\s*(\+?[\d\s\-().]+)/gi;

const SPLIT_SEPARATORS_RE = /(?:\/|,|;|\||\r?\n|\band\b|\bor\b|&)+/i;

const DUMMY_PHONES = new Set(['0000000000', '9999999999', '1234567890']);

interface CandidateResult {
  phone: string | null;
  removedPrefix?: '0091' | '+91' | '91' | '0' | null;
  removedSymbols?: boolean;
  rejectedReason?: string;
}

function normalizeCandidate(rawToken: string): CandidateResult {
  const token = rawToken.trim();
  if (!token) return { phone: null };

  const hasPlus = token.includes('+');
  const hasSpacesOrSymbols = /[\s\-().'+]/.test(token);
  const digits = token.replace(/\D/g, '');
  if (!digits) return { phone: null };

  let normalized = digits;
  let removedPrefix: CandidateResult['removedPrefix'] = null;

  if (digits.length === 14 && digits.startsWith('0091') && /^[6-9]/.test(digits.slice(4))) {
    normalized = digits.slice(4);
    removedPrefix = '0091';
  } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    normalized = digits.slice(2);
    removedPrefix = hasPlus ? '+91' : '91';
  } else if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    normalized = digits.slice(1);
    removedPrefix = '0';
  }

  if (normalized.length !== 10) {
    return {
      phone: null,
      rejectedReason:
        digits.length < 10
          ? `Only ${digits.length} digits found — expected 10-digit Indian mobile`
          : `Invalid ${digits.length}-digit number — expected 10-digit Indian mobile`,
    };
  }

  if (DUMMY_PHONES.has(normalized)) {
    return {
      phone: null,
      rejectedReason: `Dummy phone sequence rejected (${normalized})`,
    };
  }

  if (!/^[6-9]\d{9}$/.test(normalized)) {
    return {
      phone: null,
      rejectedReason: 'Invalid Indian mobile (must start with 6–9)',
    };
  }

  return {
    phone: normalized,
    removedPrefix,
    removedSymbols: hasSpacesOrSymbols,
  };
}

function safeDecodeQueryValue(val: string): string {
  try {
    return decodeURIComponent(val.replace(/\+/g, ' '));
  } catch {
    return val.replace(/%2B/gi, '+').replace(/%20/gi, ' ').replace(/\+/g, ' ');
  }
}

function buildCleanNote(flags: {
  splitCount: number;
  removedLink: boolean;
  removedMetaP: boolean;
  removedTelPrefix: boolean;
  removedCountryCode: '+91' | '91' | '0091' | null;
  removedLeadingZero: boolean;
  removedSpaces: boolean;
  wasAutoCleaned: boolean;
}): string | null {
  if (!flags.wasAutoCleaned) return null;

  const parts: string[] = [];

  if (flags.splitCount >= 2) {
    parts.push(`Split ${flags.splitCount} numbers`);
  }
  if (flags.removedLink) {
    parts.push('link');
  }
  if (flags.removedMetaP) {
    parts.push('Meta p: prefix');
  } else if (flags.removedTelPrefix) {
    parts.push('tel/prefix');
  }
  if (flags.removedCountryCode) {
    parts.push(flags.removedCountryCode);
  } else if (flags.removedLeadingZero) {
    parts.push('leading 0');
  }
  if (flags.removedSpaces) {
    parts.push('spaces');
  }

  const removeItems = parts.filter((p) => !p.startsWith('Split '));
  const splitItems = parts.filter((p) => p.startsWith('Split '));

  let note = '';
  if (removeItems.length === 1) {
    note = `Removed ${removeItems[0]}`;
  } else if (removeItems.length === 2) {
    note = `Removed ${removeItems[0]} & ${removeItems[1]}`;
  } else if (removeItems.length > 2) {
    note = `Removed ${removeItems.slice(0, -1).join(', ')} & ${removeItems[removeItems.length - 1]}`;
  }

  if (splitItems.length > 0 && note) {
    return `${splitItems[0]} · ${note}`;
  }
  if (splitItems.length > 0) {
    return splitItems[0];
  }
  return note || 'Normalized format';
}

export function cleanIndianLeadPhone(rawInput: unknown): SanitizedIndianPhone {
  if (rawInput === null || rawInput === undefined) {
    return {
      primaryPhone: null,
      alternatePhone: null,
      wasAutoCleaned: false,
      cleanNote: null,
      rawValue: '',
      isValid: false,
      errorReason: 'Missing phone number',
    };
  }

  const originalRaw = String(rawInput);

  // Step 2 (early): strip invisible unicode & normalize non-breaking spaces
  let text = originalRaw
    .replace(INVISIBLE_UNICODE_RE, '')
    .replace(UNICODE_SPACES_RE, ' ');

  const trimmed = text.trim();
  if (!trimmed) {
    return {
      primaryPhone: null,
      alternatePhone: null,
      wasAutoCleaned: false,
      cleanNote: null,
      rawValue: originalRaw,
      isValid: false,
      errorReason: 'Missing phone number',
    };
  }

  // Step 1: Detect Excel scientific notation damage FIRST
  if (SCIENTIFIC_NOTATION_RE.test(trimmed)) {
    return {
      primaryPhone: null,
      alternatePhone: null,
      wasAutoCleaned: false,
      cleanNote: null,
      rawValue: originalRaw,
      isValid: false,
      errorReason:
        'Excel scientific notation damaged digits — upload the raw Meta CSV without re-saving in Excel',
    };
  }

  // Strip leading Excel text-escape apostrophe if present
  let removedSpaces = false;
  if (text.trimStart().startsWith("'")) {
    text = text.replace(/^\s*'/, '');
    removedSpaces = true;
  }

  let removedLink = false;
  let removedMetaP = false;
  let removedTelPrefix = false;
  let removedCountryCode: '+91' | '91' | '0091' | null = null;
  let removedLeadingZero = false;

  const candidateTokens: string[] = [];

  // Step 3a: Extract WhatsApp links BEFORE generic URL stripping or digit stripping
  text = text.replace(WA_SEND_RE, (fullUrl) => {
    removedLink = true;
    const queryPart = fullUrl.split('?')[1] || '';
    const phoneMatch = WA_PHONE_PARAM_RE.exec(queryPart);
    if (phoneMatch?.[1]) {
      const decoded = safeDecodeQueryValue(phoneMatch[1]);
      if (decoded.trim()) {
        candidateTokens.push(decoded);
      }
    }
    return ' | ';
  });

  text = text.replace(WA_ME_RE, (_fullUrl, capturedPhone: string) => {
    removedLink = true;
    if (capturedPhone && capturedPhone.trim()) {
      candidateTokens.push(capturedPhone);
    }
    return ' | ';
  });

  // Step 3c (before prefix regex so trailing URLs never pollute prefix captures):
  // Strip any remaining http(s), www, or bare WhatsApp URL tokens cleanly
  text = text.replace(GENERIC_URL_RE, () => {
    removedLink = true;
    return ' | ';
  });
  text = text.replace(BARE_WA_URL_RE, () => {
    removedLink = true;
    return ' | ';
  });

  // Step 3b: Extract Tel / Meta prefixes (e.g. p:+91 98765 43210, tel:..., whatsapp:...)
  text = text.replace(META_OR_TEL_PREFIX_RE, (fullMatch, label: string, captured: string) => {
    const lowerLabel = label.toLowerCase();
    if (lowerLabel === 'p') {
      removedMetaP = true;
    } else {
      removedTelPrefix = true;
    }
    if (captured && captured.trim()) {
      candidateTokens.push(captured.trim());
    }
    return fullMatch.startsWith(' ') ||
      fullMatch.startsWith(',') ||
      fullMatch.startsWith(';') ||
      fullMatch.startsWith('|') ||
      fullMatch.startsWith('/')
      ? ' | '
      : ' | ';
  });

  // Step 4: Split remaining text on multi-number separators
  const remainingTokens = text.split(SPLIT_SEPARATORS_RE);
  for (const tok of remainingTokens) {
    if (tok && tok.trim()) {
      candidateTokens.push(tok.trim());
    }
  }

  // Step 5: Normalize each candidate to exact 10-digit Indian mobile
  const validPhones: string[] = [];
  let firstRejectedReason: string | undefined;

  for (const tok of candidateTokens) {
    const res = normalizeCandidate(tok);
    if (res.phone) {
      if (!validPhones.includes(res.phone)) {
        validPhones.push(res.phone);
      }
      if (res.removedPrefix === '0091' && !removedCountryCode) removedCountryCode = '0091';
      else if (res.removedPrefix === '+91' && !removedCountryCode) removedCountryCode = '+91';
      else if (res.removedPrefix === '91' && !removedCountryCode) removedCountryCode = '91';
      else if (res.removedPrefix === '0') removedLeadingZero = true;
      if (res.removedSymbols) removedSpaces = true;
    } else if (!firstRejectedReason && res.rejectedReason) {
      firstRejectedReason = res.rejectedReason;
    }
  }

  if (validPhones.length === 0) {
    return {
      primaryPhone: null,
      alternatePhone: null,
      wasAutoCleaned: false,
      cleanNote: null,
      rawValue: originalRaw,
      isValid: false,
      errorReason: firstRejectedReason || 'No valid 10-digit Indian mobile found',
    };
  }

  const primaryPhone = validPhones[0];
  const alternatePhone = validPhones.length > 1 ? validPhones[1] : null;
  const wasAutoCleaned = originalRaw !== primaryPhone;

  // Detect whitespace-only/invisible-unicode differences if no other flag fired
  if (
    wasAutoCleaned &&
    !removedLink &&
    !removedMetaP &&
    !removedTelPrefix &&
    !removedCountryCode &&
    !removedLeadingZero &&
    validPhones.length < 2
  ) {
    removedSpaces = true;
  }

  const cleanNote = buildCleanNote({
    splitCount: validPhones.length,
    removedLink,
    removedMetaP,
    removedTelPrefix,
    removedCountryCode,
    removedLeadingZero,
    removedSpaces,
    wasAutoCleaned,
  });

  return {
    primaryPhone,
    alternatePhone,
    wasAutoCleaned,
    cleanNote,
    rawValue: originalRaw,
    isValid: true,
  };
}

/**
 * Helper for in-memory database phone normalization during duplicate comparison.
 * Strips legacy +91 / 0091 / 0 prefixes, Meta prefixes, links, spaces, and punctuation.
 * Falls back to last-10-digits only when no Indian mobile prefix match is found.
 */
export function normalizePhoneForComparison(raw?: unknown): string {
  const cleaned = cleanIndianLeadPhone(raw);
  if (cleaned.primaryPhone) return cleaned.primaryPhone;
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}
