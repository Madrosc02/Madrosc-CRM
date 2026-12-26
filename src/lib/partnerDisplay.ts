/**
 * Pure UI display helpers for B2B PCD Pharma franchise partners.
 * - Eliminates random human stock portraits (monograms instead).
 * - Deduplicates & normalizes Indian city/district/state strings ("KOLKATA, KOLKATA" -> "Kolkata, WB").
 * - Shortens email-prefix owners ("mirmehrajahmad31" -> "Mehraj").
 */

const INDIAN_STATE_ABBR: Record<string, string> = {
  'andhra pradesh': 'AP',
  'arunachal pradesh': 'AR',
  assam: 'AS',
  bihar: 'BR',
  chhattisgarh: 'CG',
  goa: 'GA',
  gujarat: 'GJ',
  haryana: 'HR',
  'himachal pradesh': 'HP',
  jharkhand: 'JH',
  karnataka: 'KA',
  kerala: 'KL',
  'madhya pradesh': 'MP',
  maharashtra: 'MH',
  manipur: 'MN',
  meghalaya: 'ML',
  mizoram: 'MZ',
  nagaland: 'NL',
  odisha: 'OD',
  orissa: 'OD',
  punjab: 'PB',
  rajasthan: 'RJ',
  sikkim: 'SK',
  'tamil nadu': 'TN',
  telangana: 'TS',
  tripura: 'TR',
  'uttar pradesh': 'UP',
  uttarakhand: 'UK',
  'west bengal': 'WB',
  delhi: 'DL',
  'nct of delhi': 'DL',
  chandigarh: 'CH',
  'jammu and kashmir': 'JK',
  'jammu & kashmir': 'JK',
  ladakh: 'LA',
  puducherry: 'PY',
  pondicherry: 'PY',
  'andaman and nicobar islands': 'AN',
  'dadra and nagar haveli and daman and diu': 'DN',
  lakshadweep: 'LD',
};

const LOCATION_SPELLING_FIXES: Record<string, string> = {
  'west godavri': 'West Godavari',
  'east godavri': 'East Godavari',
  vijaywada: 'Vijayawada',
  kolkatta: 'Kolkata',
  banglore: 'Bengaluru',
  bangalore: 'Bengaluru',
  hydrabad: 'Hyderabad',
  ahemdabad: 'Ahmedabad',
  gujrat: 'Gujarat',
  luckhnow: 'Lucknow',
  jalandhar: 'Jalandhar',
  gaziabad: 'Ghaziabad',
  gurugram: 'Gurugram',
  gurgaon: 'Gurugram',
};

const IGNORE_NAME_PREFIXES = new Set(['m/s', 'm/s.', 'ms', 'ms.', 'shri', 'shree', 'sri', 'mr', 'mr.', 'dr', 'dr.']);
const KEEP_UPPER_WORDS = new Set(['srr', 'sk', 'rk', 'jk', 'pk', 'mk', 'ak', 'ss', 'llp', 'pvt', 'ltd', 'opc', 'pharma', 'hr', 'uk', 'up', 'mp', 'ap', 'dl', 'wb', 'ts', 'jk']);

function toCleanTitleWord(word: string): string {
  const lower = word.toLowerCase();
  if (lower === 'm/s' || lower === 'm/s.') return 'M/s';
  if (lower === '&' || lower === 'and' || lower === 'of') return lower === '&' ? '&' : lower;
  if (/^[a-z](?:\.[a-z])+\.?$/.test(lower)) return word.toUpperCase();
  if (KEEP_UPPER_WORDS.has(lower) && word.length <= 3) return word.toUpperCase();
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Normalizes messy mixed/all-lowercase firm names without breaking acronyms like "SRR" or "M/s".
 */
export function formatPartnerDisplayName(raw?: string | null): string {
  const clean = (raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Unnamed Partner';
  const letters = clean.replace(/[^A-Za-z]/g, '');
  const isAllLower = letters.length > 0 && letters === letters.toLowerCase();
  const isAllUpper = letters.length > 5 && letters === letters.toUpperCase();
  if (!isAllLower && !isAllUpper) return clean;
  return clean.split(' ').map(toCleanTitleWord).join(' ');
}

/**
 * Builds crisp 2-letter uppercase monogram initials for B2B partner cards/rows.
 */
export function getPartnerMonogram(name?: string | null): string {
  const cleaned = (name || '')
    .replace(/[^A-Za-z0-9/\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'MP';
  const parts = cleaned
    .split(' ')
    .filter((w) => w.length > 0 && !IGNORE_NAME_PREFIXES.has(w.toLowerCase()));
  const pool = parts.length > 0 ? parts : cleaned.split(' ');
  if (pool.length === 1) {
    return pool[0].slice(0, 2).toUpperCase();
  }
  return `${pool[0][0]}${pool[1][0]}`.toUpperCase();
}

/**
 * Deduplicates & normalizes Indian city/district/state strings.
 * Examples:
 *   ("KOLKATA", "KOLKATA", "West Bengal") => "Kolkata, WB"
 *   ("", "west godavri", "Andhra Pradesh") => "West Godavari, AP"
 *   ("Mau", "Mau", "") => "Mau"
 */
export function formatCleanLocation(
  city?: string | null,
  district?: string | null,
  state?: string | null,
): string {
  const normalizePart = (raw?: string | null): string => {
    const stripped = (raw || '').replace(/[.,;:\s]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!stripped || /^unknown$/i.test(stripped)) return '';
    const fix = LOCATION_SPELLING_FIXES[stripped.toLowerCase()];
    if (fix) return fix;
    return stripped
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  };

  const c = normalizePart(city);
  const d = normalizePart(district);
  const s = normalizePart(state);

  const primary = d || c;
  const secondaryRaw = s;
  if (!primary && !secondaryRaw) return 'Location unset';

  if (!secondaryRaw) return primary;
  if (!primary) return secondaryRaw;

  const pLow = primary.toLowerCase();
  const sLow = secondaryRaw.toLowerCase();
  if (pLow === sLow) {
    return primary;
  }

  const stateAbbr = INDIAN_STATE_ABBR[sLow];
  return `${primary}, ${stateAbbr || secondaryRaw}`;
}

/**
 * Converts raw email-prefix owners ("mirmehrajahmad31") into calm display labels ("Mehraj").
 */
export function formatOwnerShortName(owner?: string | null): string {
  const clean = (owner || '').trim();
  if (!clean) return 'Unassigned';
  const low = clean.toLowerCase();
  if (low.startsWith('mirmehrajahmad') || low.includes('mirmehrajahmad31')) {
    return 'Mehraj';
  }
  const isEmail = clean.includes('@');
  const local = isEmail ? clean.split('@')[0] : clean;
  const stripped = (isEmail
    ? local.replace(/\d+$/g, '').replace(/[._-]+/g, ' ')
    : local.replace(/\s+/g, ' ')
  ).trim();
  if (!stripped) return local.slice(0, 12);
  const words = stripped.split(/\s+/);
  if (words.length >= 2 && stripped.length <= 14) {
    return words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return words[0].charAt(0).toUpperCase() + words[0].slice(1);
}

/**
 * Returns true if a stored avatar URL is a fake random pravatar stock face.
 */
export function isPravatarUrl(url?: string | null): boolean {
  return Boolean(url && /pravatar\.cc/i.test(url));
}

const MONOGRAM_PALETTES: Record<string, string> = {
  Platinum: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800/60',
  Gold: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/60',
  Silver: 'bg-slate-200/80 text-slate-700 border-slate-300/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  Bronze: 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-slate-800/90 dark:text-slate-300 dark:border-slate-700',
  Dead: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50',
};

export function getMonogramClasses(tier?: string | null): string {
  return MONOGRAM_PALETTES[tier || 'Bronze'] || MONOGRAM_PALETTES.Bronze;
}
