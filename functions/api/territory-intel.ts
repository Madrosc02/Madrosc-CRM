// Cloudflare Pages Function: /api/territory-intel
// Live India-locked Open-Meteo Weather + Multi-Source Direct Publisher RSS & GDELT News Engine
// Zero dependency on news.google.com (blocked with HTTP 503 on Cloudflare egress IPs).

interface PagesFunctionContext {
  request: Request;
  env?: Record<string, unknown>;
}

interface ForecastDay {
  date: string;
  dayLabel: string;
  condition: string;
  iconKey: WeatherIconKey;
  tempMax: number;
  tempMin: number;
  precipProb: number;
}

type WeatherIconKey =
  | 'sun'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

interface WeatherPayload {
  temperature: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  precipitation: number;
  condition: string;
  iconKey: WeatherIconKey;
  todayHigh: number;
  todayLow: number;
  rainChance: number;
  matchedCity: string;
  matchedState: string;
  resolvedPlace: string;
  isStateFallback: boolean;
  notice: string | null;
  updatedAtIst: string;
  forecast3d: ForecastDay[];
}

type NewsBadge = 'District' | 'State' | 'Pharma' | 'India' | 'World';

interface TieredNewsItem {
  id: string;
  title: string;
  source: string;
  url: string;
  pubDateIso: string;
  pubDateMs: number;
  relativeTime: string;
  scopeBadge: NewsBadge;
  scope: NewsBadge;
}

const MAX_ARTICLE_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

const REQUEST_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (compatible; MadroscCRM/1.0; +https://madrosc.com)',
  Accept: 'application/rss+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.8',
};

const STATE_ALIASES: Record<string, string[]> = {
  'jammu and kashmir': ['jammu and kashmir', 'jammu & kashmir', 'j&k', 'jk'],
  delhi: ['delhi', 'nct of delhi', 'national capital territory of delhi', 'new delhi'],
  uttarakhand: ['uttarakhand', 'uttaranchal'],
  odisha: ['odisha', 'orissa'],
  puducherry: ['puducherry', 'pondicherry'],
  telangana: ['telangana'],
  chhattisgarh: ['chhattisgarh', 'chattisgarh'],
  'andaman and nicobar islands': ['andaman and nicobar islands', 'andaman and nicobar', 'andaman & nicobar'],
  'dadra and nagar haveli and daman and diu': [
    'dadra and nagar haveli and daman and diu',
    'dadra and nagar haveli',
    'daman and diu',
  ],
  karnataka: ['karnataka', 'mysore'],
  tamilnadu: ['tamil nadu', 'tamilnadu'],
  'tamil nadu': ['tamil nadu', 'tamilnadu'],
  'west bengal': ['west bengal', 'bengal'],
  maharashtra: ['maharashtra'],
  'uttar pradesh': ['uttar pradesh', 'up'],
  'madhya pradesh': ['madhya pradesh', 'mp'],
  'himachal pradesh': ['himachal pradesh', 'hp'],
  'arunachal pradesh': ['arunachal pradesh'],
  'andhra pradesh': ['andhra pradesh', 'ap'],
};

const STATE_CAPITALS: Record<string, string> = {
  'andhra pradesh': 'Amaravati',
  'arunachal pradesh': 'Itanagar',
  assam: 'Guwahati',
  bihar: 'Patna',
  chhattisgarh: 'Raipur',
  goa: 'Panaji',
  gujarat: 'Ahmedabad',
  haryana: 'Chandigarh',
  'himachal pradesh': 'Shimla',
  jharkhand: 'Ranchi',
  karnataka: 'Bengaluru',
  kerala: 'Thiruvananthapuram',
  'madhya pradesh': 'Bhopal',
  maharashtra: 'Mumbai',
  manipur: 'Imphal',
  meghalaya: 'Shillong',
  mizoram: 'Aizawl',
  nagaland: 'Kohima',
  odisha: 'Bhubaneswar',
  punjab: 'Chandigarh',
  rajasthan: 'Jaipur',
  sikkim: 'Gangtok',
  'tamil nadu': 'Chennai',
  telangana: 'Hyderabad',
  tripura: 'Agartala',
  'uttar pradesh': 'Lucknow',
  uttarakhand: 'Dehradun',
  'west bengal': 'Kolkata',
  'andaman and nicobar islands': 'Port Blair',
  chandigarh: 'Chandigarh',
  'dadra and nagar haveli and daman and diu': 'Daman',
  delhi: 'New Delhi',
  'jammu and kashmir': 'Srinagar',
  ladakh: 'Leh',
  lakshadweep: 'Kavaratti',
  puducherry: 'Puducherry',
};

// Direct The Hindu regional RSS state slugs
const THE_HINDU_STATE_SLUGS: Record<string, string> = {
  punjab: 'punjab',
  haryana: 'haryana',
  'uttar pradesh': 'uttar-pradesh',
  'madhya pradesh': 'madhya-pradesh',
  maharashtra: 'maharashtra',
  gujarat: 'gujarat',
  rajasthan: 'rajasthan',
  karnataka: 'karnataka',
  'tamil nadu': 'tamil-nadu',
  kerala: 'kerala',
  'andhra pradesh': 'andhra-pradesh',
  telangana: 'telangana',
  bihar: 'bihar',
  'west bengal': 'west-bengal',
  'jammu and kashmir': 'jammu-and-kashmir',
  'himachal pradesh': 'himachal-pradesh',
  uttarakhand: 'uttarakhand',
  delhi: 'delhi',
  chandigarh: 'chandigarh',
  assam: 'assam',
  odisha: 'odisha',
  jharkhand: 'jharkhand',
  chhattisgarh: 'chhattisgarh',
  goa: 'goa',
  puducherry: 'puducherry',
};

function normalizeStateKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getCanonicalStateKey(state: string): string {
  const ns = normalizeStateKey(state);
  if (!ns) return '';
  if (THE_HINDU_STATE_SLUGS[ns]) return ns;
  for (const [canonical, aliases] of Object.entries(STATE_ALIASES)) {
    if (aliases.map(normalizeStateKey).includes(ns)) return canonical;
  }
  return ns;
}

function statesMatch(a: string, b: string): boolean {
  const na = normalizeStateKey(a);
  const nb = normalizeStateKey(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;

  for (const [canonical, aliases] of Object.entries(STATE_ALIASES)) {
    const set = [canonical, ...aliases].map(normalizeStateKey);
    if (set.includes(na) && set.includes(nb)) return true;
  }
  return false;
}

function getStateCapital(state: string): string {
  const ns = normalizeStateKey(state);
  if (!ns) return 'New Delhi';
  if (STATE_CAPITALS[ns]) return STATE_CAPITALS[ns];
  for (const [canonical, aliases] of Object.entries(STATE_ALIASES)) {
    if (aliases.map(normalizeStateKey).includes(ns) && STATE_CAPITALS[canonical]) {
      return STATE_CAPITALS[canonical];
    }
  }
  return state.trim();
}

function wmoCondition(code: number): { condition: string; iconKey: WeatherIconKey } {
  if (code === 0) return { condition: 'Clear Sky', iconKey: 'sun' };
  if (code === 1) return { condition: 'Mainly Clear', iconKey: 'sun' };
  if (code === 2) return { condition: 'Partly Cloudy', iconKey: 'cloud' };
  if (code === 3) return { condition: 'Overcast', iconKey: 'cloud' };
  if (code === 45 || code === 48) return { condition: 'Foggy', iconKey: 'fog' };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', iconKey: 'drizzle' };
  if (code >= 61 && code <= 67) return { condition: 'Rain', iconKey: 'rain' };
  if (code >= 71 && code <= 77) return { condition: 'Snow', iconKey: 'snow' };
  if (code >= 80 && code <= 82) return { condition: 'Rain Showers', iconKey: 'rain' };
  if (code >= 85 && code <= 86) return { condition: 'Snow Showers', iconKey: 'snow' };
  if (code >= 95 && code <= 99) return { condition: 'Thunderstorm', iconKey: 'thunder' };
  return { condition: 'Clear', iconKey: 'sun' };
}

function formatUpdatedIst(now: Date): string {
  try {
    const hm = now.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `Updated ${hm} IST`;
  } catch {
    return 'Updated just now';
  }
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;|&#8217;|&#8216;/gi, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/gi, '-')
    .replace(/&hellip;|&#8230;/gi, '...')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagText(block: string, tagPattern: string): string {
  const re = new RegExp(`<${tagPattern}\\b[^>]*>([\\s\\S]*?)<\\/${tagPattern}>`, 'i');
  return (block.match(re)?.[1] || '').trim();
}

function extractFeedLink(block: string): string {
  // Atom <link rel="alternate" href="..."/> or <link href="..."/>
  const altHref = block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i)?.[1];
  if (altHref) return decodeHtmlEntities(altHref);
  const anyHref = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i)?.[1];
  if (anyHref) return decodeHtmlEntities(anyHref);
  // RSS <link>...</link>
  const rssLink = extractTagText(block, 'link');
  return decodeHtmlEntities(rssLink);
}

function unwrapBingNewsUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('bing.com') && parsed.searchParams.get('url')) {
      const target = parsed.searchParams.get('url')!;
      if (/^https?:\/\//i.test(target)) return target;
    }
  } catch {
    // Keep original URL
  }
  return rawUrl;
}

function formatRelativeTime(pubDateMs: number, nowMs: number): string {
  const diffMs = Math.max(0, nowMs - pubDateMs);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 5) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  return `${days}d ago`;
}

function parseGdeltSeenDate(raw: string): number {
  // GDELT format: YYYYMMDDTHHMMSSZ
  const m = String(raw || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return Date.parse(raw);
  return Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
}

function cleanPublisherFromDomain(domain: string): string {
  return String(domain || '')
    .replace(/^www\./i, '')
    .replace(/\.(com|in|co\.in|org|net|news)$/i, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: REQUEST_HEADERS,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// WEATHER (INDIA-LOCKED OPEN-METEO — UNCHANGED)
// ============================================================================

async function geocodeIndia(query: string, preferredState: string): Promise<{
  latitude: number;
  longitude: number;
  name: string;
  admin1: string;
  stateMatched: boolean;
} | null> {
  const clean = query.trim();
  if (!clean || /^unknown$/i.test(clean)) return null;

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    clean,
  )}&count=10&language=en&format=json&countryCode=IN`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const json = (await res.json()) as { results?: any[] };
  const indiaResults = (json.results || []).filter(
    (r) => String(r?.country_code || '').toUpperCase() === 'IN',
  );
  if (indiaResults.length === 0) return null;

  if (preferredState) {
    const exactState = indiaResults.find((r) => statesMatch(String(r?.admin1 || ''), preferredState));
    if (exactState) {
      return {
        latitude: Number(exactState.latitude),
        longitude: Number(exactState.longitude),
        name: String(exactState.name || clean),
        admin1: String(exactState.admin1 || preferredState),
        stateMatched: true,
      };
    }
  }

  const first = indiaResults[0];
  return {
    latitude: Number(first.latitude),
    longitude: Number(first.longitude),
    name: String(first.name || clean),
    admin1: String(first.admin1 || preferredState || 'India'),
    stateMatched: !preferredState,
  };
}

async function fetchLiveWeather(district: string, state: string): Promise<WeatherPayload | null> {
  const cleanDistrict = district.trim().replace(/\([^)]*\)/g, '').trim();
  const cleanState = state.trim();
  if (!cleanDistrict && !cleanState) return null;

  let geo: {
    latitude: number;
    longitude: number;
    name: string;
    admin1: string;
    stateMatched: boolean;
  } | null = null;
  let isStateFallback = false;

  if (cleanDistrict && !/^unknown$/i.test(cleanDistrict)) {
    const candidate = await geocodeIndia(cleanDistrict, cleanState).catch(() => null);
    if (candidate && (!cleanState || candidate.stateMatched)) {
      geo = candidate;
    } else if (candidate && !cleanState) {
      geo = candidate;
    }
  }

  if (!geo && cleanState && !/^unknown$/i.test(cleanState)) {
    const capital = getStateCapital(cleanState);
    geo = await geocodeIndia(capital, cleanState).catch(() => null);
    if (!geo) {
      geo = await geocodeIndia(cleanState, cleanState).catch(() => null);
    }
    if (geo) isStateFallback = true;
  }

  if (!geo) {
    geo = await geocodeIndia('New Delhi', 'Delhi').catch(() => null);
    if (geo) isStateFallback = true;
  }

  if (!geo || !Number.isFinite(geo.latitude) || !Number.isFinite(geo.longitude)) {
    return null;
  }

  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=3`;
  const res = await fetchWithTimeout(weatherUrl);
  if (!res.ok) return null;
  const data = (await res.json()) as any;
  if (!data?.current) return null;

  const curCond = wmoCondition(Number(data.current.weather_code ?? 0));
  const daily = data.daily || {};
  const dates: string[] = Array.isArray(daily.time) ? daily.time : [];

  const forecast3d: ForecastDay[] = dates.slice(0, 3).map((iso, idx) => {
    const cond = wmoCondition(Number(daily.weather_code?.[idx] ?? 0));
    const parsed = new Date(`${iso}T00:00:00+05:30`);
    const dayLabel =
      idx === 0
        ? 'Today'
        : Number.isNaN(parsed.getTime())
          ? iso
          : parsed.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });
    return {
      date: iso,
      dayLabel,
      condition: cond.condition,
      iconKey: cond.iconKey,
      tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? data.current.temperature_2m)),
      tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? data.current.temperature_2m - 6)),
      precipProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
    };
  });

  const resolvedPlace = [geo.name, geo.admin1].filter(Boolean).join(', ');
  const notice = isStateFallback
    ? `Showing State Weather: ${resolvedPlace}`
    : null;

  return {
    temperature: Math.round(Number(data.current.temperature_2m)),
    feelsLike: Math.round(Number(data.current.apparent_temperature ?? data.current.temperature_2m)),
    humidity: Math.round(Number(data.current.relative_humidity_2m ?? 0)),
    windSpeed: Math.round(Number(data.current.wind_speed_10m ?? 0)),
    precipitation: Number(Number(data.current.precipitation ?? 0).toFixed(1)),
    condition: curCond.condition,
    iconKey: curCond.iconKey,
    todayHigh: forecast3d[0]?.tempMax ?? Math.round(Number(data.current.temperature_2m)),
    todayLow: forecast3d[0]?.tempMin ?? Math.round(Number(data.current.temperature_2m - 5)),
    rainChance: forecast3d[0]?.precipProb ?? 0,
    matchedCity: geo.name,
    matchedState: geo.admin1,
    resolvedPlace,
    isStateFallback,
    notice,
    updatedAtIst: formatUpdatedIst(new Date()),
    forecast3d,
  };
}

// ============================================================================
// BULLETPROOF RSS / ATOM + CDATA XML & GDELT PARSERS
// ============================================================================

function parseFeedXml(
  xml: string,
  defaultSource: string,
  scope: NewsBadge,
  nowMs: number,
  isBingFeed = false,
): TieredNewsItem[] {
  const items: TieredNewsItem[] = [];
  const blocks: string[] = [];

  // RSS <item> blocks
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(xml)) !== null) {
    blocks.push(m[1]);
  }
  // Atom <entry> blocks (if no RSS <item> found)
  if (blocks.length === 0) {
    const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    while ((m = entryRegex.exec(xml)) !== null) {
      blocks.push(m[1]);
    }
  }

  for (const block of blocks) {
    const rawTitle = extractTagText(block, 'title');
    const rawLink = extractFeedLink(block);
    const rawDate =
      extractTagText(block, 'pubDate') ||
      extractTagText(block, 'dc:date') ||
      extractTagText(block, 'published') ||
      extractTagText(block, 'updated');
    const rawSource =
      extractTagText(block, 'News:Source') ||
      extractTagText(block, 'source') ||
      extractTagText(block, 'dc:creator') ||
      extractTagText(block, 'author');

    if (!rawTitle || !rawLink) continue;

    let pubDateMs = rawDate ? Date.parse(decodeHtmlEntities(rawDate)) : NaN;
    if (!Number.isFinite(pubDateMs)) continue;
    if (nowMs - pubDateMs > MAX_ARTICLE_AGE_MS) continue;
    if (pubDateMs - nowMs > 24 * 60 * 60 * 1000) pubDateMs = nowMs;

    const cleanTitle = decodeHtmlEntities(rawTitle);
    const cleanSource = decodeHtmlEntities(rawSource) || defaultSource;
    const unwrappedLink = isBingFeed ? unwrapBingNewsUrl(rawLink) : rawLink;
    if (!/^https?:\/\//i.test(unwrappedLink)) continue;

    items.push({
      id: `${scope}-${pubDateMs}-${cleanTitle.slice(0, 24).replace(/\W+/g, '')}`,
      title: cleanTitle,
      source: cleanSource.slice(0, 60),
      url: unwrappedLink,
      pubDateIso: new Date(pubDateMs).toISOString(),
      pubDateMs,
      relativeTime: formatRelativeTime(pubDateMs, nowMs),
      scopeBadge: scope,
      scope,
    });
  }

  return items;
}

async function fetchDirectFeed(
  url: string,
  defaultSource: string,
  scope: NewsBadge,
  nowMs: number,
  isBingFeed = false,
): Promise<TieredNewsItem[]> {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const xml = await res.text();
    if (!xml || (!/<item\b/i.test(xml) && !/<entry\b/i.test(xml))) return [];
    return parseFeedXml(xml, defaultSource, scope, nowMs, isBingFeed);
  } catch {
    return [];
  }
}

async function fetchGdeltArticles(
  url: string,
  scope: NewsBadge,
  nowMs: number,
): Promise<TieredNewsItem[]> {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const json = (await res.json()) as { articles?: any[] };
    if (!Array.isArray(json?.articles)) return [];

    const items: TieredNewsItem[] = [];
    for (const art of json.articles) {
      const title = decodeHtmlEntities(String(art?.title || ''));
      const link = String(art?.url || '').trim();
      if (!title || !/^https?:\/\//i.test(link)) continue;

      let pubDateMs = parseGdeltSeenDate(String(art?.seendate || ''));
      if (!Number.isFinite(pubDateMs)) continue;
      if (nowMs - pubDateMs > MAX_ARTICLE_AGE_MS) continue;
      if (pubDateMs - nowMs > 24 * 60 * 60 * 1000) pubDateMs = nowMs;

      const source =
        cleanPublisherFromDomain(String(art?.domain || '')) || 'India News';

      items.push({
        id: `gdelt-${scope}-${pubDateMs}-${title.slice(0, 22).replace(/\W+/g, '')}`,
        title,
        source,
        url: link,
        pubDateIso: new Date(pubDateMs).toISOString(),
        pubDateMs,
        relativeTime: formatRelativeTime(pubDateMs, nowMs),
        scopeBadge: scope,
        scope,
      });
    }
    return items;
  } catch {
    return [];
  }
}

function dedupeAndSortNewestFirst(items: TieredNewsItem[], limit: number): TieredNewsItem[] {
  const seen = new Set<string>();
  const sorted = [...items].sort((a, b) => b.pubDateMs - a.pubDateMs);
  const out: TieredNewsItem[] = [];

  for (const item of sorted) {
    const key = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 52);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }

  return out;
}

function buildBalancedIndiaWorld(
  indiaItems: TieredNewsItem[],
  worldItems: TieredNewsItem[],
  totalLimit = 10,
): TieredNewsItem[] {
  const ind = dedupeAndSortNewestFirst(indiaItems, totalLimit);
  const wrd = dedupeAndSortNewestFirst(worldItems, totalLimit);
  const pickedInd = ind.slice(0, 5);
  const pickedWrd = wrd.slice(0, 5);
  const combined = [...pickedInd, ...pickedWrd];

  if (combined.length < totalLimit) {
    const extras = [...ind.slice(5), ...wrd.slice(5)];
    combined.push(...extras);
  }
  return dedupeAndSortNewestFirst(combined, totalLimit);
}

const PHARMA_KEYWORD_RE =
  /\b(pharma|pharmaceutical|cdsco|dcgi|nppa|drug|medicine|vaccine|hospital|health|healthcare|medical|clinic|doctor|aiims|who|icmr|antibiotic|dengue|malaria|flu|fever)\b/i;

function safeCount(settled: PromiseSettledResult<TieredNewsItem[]>): TieredNewsItem[] {
  return settled.status === 'fulfilled' ? settled.value : [];
}

export async function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  const url = new URL(context.request.url);
  const district = (url.searchParams.get('district') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();
  const nocache = url.searchParams.get('nocache') === '1';
  const nowMs = Date.now();

  const cleanDistrict = district.replace(/\([^)]*\)/g, '').trim();
  const hasDistrict = Boolean(cleanDistrict && !/^unknown$/i.test(cleanDistrict));
  const hasState = Boolean(state && !/^unknown$/i.test(state));
  const canonicalState = hasState ? getCanonicalStateKey(state) : '';
  const hinduStateSlug = canonicalState ? THE_HINDU_STATE_SLUGS[canonicalState] : undefined;

  // Build GDELT queries safely
  const gdeltLocalExpr =
    hasDistrict && hasState
      ? `("${cleanDistrict}" OR "${state}")`
      : hasDistrict
        ? `"${cleanDistrict}"`
        : hasState
          ? `"${state}"`
          : '';

  // Fetch Weather + ALL 3 Direct News Buckets in Parallel (Promise.allSettled)
  const [
    weatherSettled,
    // Bucket 3: India & World
    toiIndiaS,
    hinduNatS,
    ndtvTopS,
    bbcWorldS,
    hinduIntlS,
    guardianWorldS,
    // Bucket 2: Pharma & Health
    pharmabizS,
    expressPharmaS,
    toiHealthS,
    bbcHealthS,
    gdeltPharmaS,
    // Bucket 1: Local & State
    bingDistrictS,
    bingStateS,
    gdeltLocalS,
    hinduStateS,
  ] = await Promise.allSettled([
    fetchLiveWeather(cleanDistrict, state),
    // Bucket 3
    fetchDirectFeed(
      'https://timesofindia.indiatimes.com/rssfeeds/-2128936835.cms',
      'Times of India',
      'India',
      nowMs,
    ),
    fetchDirectFeed(
      'https://www.thehindu.com/news/national/feeder/default.rss',
      'The Hindu',
      'India',
      nowMs,
    ),
    fetchDirectFeed(
      'https://feeds.feedburner.com/ndtvnews-top-stories',
      'NDTV',
      'India',
      nowMs,
    ),
    fetchDirectFeed('https://feeds.bbci.co.uk/news/world/rss.xml', 'BBC News', 'World', nowMs),
    fetchDirectFeed(
      'https://www.thehindu.com/news/international/feeder/default.rss',
      'The Hindu',
      'World',
      nowMs,
    ),
    fetchDirectFeed('https://www.theguardian.com/world/rss', 'The Guardian', 'World', nowMs),
    // Bucket 2
    fetchDirectFeed(
      'https://www.pharmabiz.com/Includes/xmlInclude/TopNewsrss.xml',
      'PharmaBiz India',
      'Pharma',
      nowMs,
    ),
    fetchDirectFeed(
      'https://www.expresspharma.in/feed/',
      'Express Pharma',
      'Pharma',
      nowMs,
    ),
    fetchDirectFeed(
      'https://timesofindia.indiatimes.com/rssfeeds/2886714.cms',
      'Times of India',
      'Pharma',
      nowMs,
    ),
    fetchDirectFeed('https://feeds.bbci.co.uk/news/health/rss.xml', 'BBC Health', 'Pharma', nowMs),
    fetchGdeltArticles(
      'https://api.gdeltproject.org/api/v2/doc/doc?query=(pharma%20OR%20CDSCO%20OR%20DCGI%20OR%20NPPA%20OR%20healthcare%20OR%20medicine)%20sourcecountry:IN&mode=artlist&maxrecords=10&timespan=14d&sort=datedesc&format=json',
      'Pharma',
      nowMs,
    ),
    // Bucket 1
    hasDistrict
      ? fetchDirectFeed(
          `https://www.bing.com/news/search?q=${encodeURIComponent(
            `${cleanDistrict}${hasState ? ` ${state}` : ''} India`,
          )}&format=rss&mkt=en-IN`,
          'Bing News India',
          'District',
          nowMs,
          true,
        )
      : Promise.resolve([]),
    hasState
      ? fetchDirectFeed(
          `https://www.bing.com/news/search?q=${encodeURIComponent(
            `${state} India news`,
          )}&format=rss&mkt=en-IN`,
          'Bing News India',
          'State',
          nowMs,
          true,
        )
      : Promise.resolve([]),
    gdeltLocalExpr
      ? fetchGdeltArticles(
          `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(
            gdeltLocalExpr,
          )}%20sourcecountry:IN&mode=artlist&maxrecords=12&timespan=14d&sort=datedesc&format=json`,
          hasDistrict ? 'District' : 'State',
          nowMs,
        )
      : Promise.resolve([]),
    hinduStateSlug
      ? fetchDirectFeed(
          `https://www.thehindu.com/news/national/${hinduStateSlug}/feeder/default.rss`,
          'The Hindu',
          'State',
          nowMs,
        )
      : Promise.resolve([]),
  ]);

  const weather = weatherSettled.status === 'fulfilled' ? weatherSettled.value : null;

  // Bucket 3: Pan-India & World
  const toiIndia = safeCount(toiIndiaS);
  const hinduNat = safeCount(hinduNatS);
  const ndtvTop = safeCount(ndtvTopS);
  const bbcWorld = safeCount(bbcWorldS);
  const hinduIntl = safeCount(hinduIntlS);
  const guardianWorld = safeCount(guardianWorldS);

  const indiaPool = [...toiIndia, ...hinduNat, ...ndtvTop];
  const worldPool = [...bbcWorld, ...hinduIntl, ...guardianWorld];
  const indiaWorld = buildBalancedIndiaWorld(indiaPool, worldPool, 10);

  // Bucket 2: Pharma & Health
  const pharmabiz = safeCount(pharmabizS);
  const expressPharma = safeCount(expressPharmaS);
  const toiHealth = safeCount(toiHealthS);
  const bbcHealth = safeCount(bbcHealthS);
  const gdeltPharma = safeCount(gdeltPharmaS);

  let pharmaPool = [...pharmabiz, ...expressPharma, ...gdeltPharma, ...toiHealth, ...bbcHealth];
  let pharmaHealth = dedupeAndSortNewestFirst(pharmaPool, 10);
  if (pharmaHealth.length < 3) {
    const keywordMatches = [...indiaPool, ...worldPool]
      .filter((it) => PHARMA_KEYWORD_RE.test(it.title))
      .map((it) => ({ ...it, scopeBadge: 'Pharma' as NewsBadge, scope: 'Pharma' as NewsBadge }));
    pharmaHealth = dedupeAndSortNewestFirst([...pharmaHealth, ...keywordMatches], 10);
  }

  // Bucket 1: Local District & State
  const bingDistrict = safeCount(bingDistrictS);
  const bingState = safeCount(bingStateS);
  const gdeltLocalRaw = safeCount(gdeltLocalS);
  const hinduState = safeCount(hinduStateS);

  const distLower = cleanDistrict.toLowerCase();
  const stateLower = state.toLowerCase();

  // Re-tag GDELT local items accurately (District if title mentions district, else State)
  const gdeltDistrict: TieredNewsItem[] = [];
  const gdeltState: TieredNewsItem[] = [];
  for (const item of gdeltLocalRaw) {
    if (hasDistrict && item.title.toLowerCase().includes(distLower)) {
      gdeltDistrict.push({ ...item, scopeBadge: 'District', scope: 'District' });
    } else {
      gdeltState.push({ ...item, scopeBadge: 'State', scope: 'State' });
    }
  }

  // Also scan indiaWorld pool for district/state keyword hits
  const poolDistrictMatches: TieredNewsItem[] = [];
  const poolStateMatches: TieredNewsItem[] = [];
  for (const item of indiaPool) {
    const tl = item.title.toLowerCase();
    if (hasDistrict && distLower.length >= 4 && tl.includes(distLower)) {
      poolDistrictMatches.push({ ...item, scopeBadge: 'District', scope: 'District' });
    } else if (hasState && stateLower.length >= 3 && tl.includes(stateLower)) {
      poolStateMatches.push({ ...item, scopeBadge: 'State', scope: 'State' });
    }
  }

  // Rank District matches first, then State matches (each sorted newest-first)
  const rankedDistrict = dedupeAndSortNewestFirst(
    [...bingDistrict, ...gdeltDistrict, ...poolDistrictMatches],
    8,
  );
  const rankedState = dedupeAndSortNewestFirst(
    [...hinduState, ...bingState, ...gdeltState, ...poolStateMatches],
    8,
  );
  const localMatched = dedupeAndSortNewestFirst([...rankedDistrict, ...rankedState], 10);

  const localFallbackUsed = localMatched.length === 0;
  const localAreaLabel = [cleanDistrict, state].filter(Boolean).join(', ') || 'this territory';
  const localFallbackNotice = localFallbackUsed
    ? `No major headlines for ${localAreaLabel} in the last 14 days — showing latest Pan-India & World headlines.`
    : null;

  // Seamless Priority-2 fallback so Local & State tab is never an empty box
  const localState = localFallbackUsed ? indiaWorld.slice(0, 8) : localMatched;

  const totalNewsCount =
    localMatched.length + pharmaHealth.length + indiaWorld.length;

  const payload = {
    district: cleanDistrict,
    state,
    updatedAtIst: formatUpdatedIst(new Date(nowMs)),
    weather,
    newsBuckets: {
      localState,
      pharmaHealth,
      indiaWorld,
    },
    localFallbackUsed,
    localMatchedCount: localMatched.length,
    localFallbackNotice,
    meta: {
      totalNewsCount,
      sources: {
        toiIndia: toiIndia.length,
        hinduNational: hinduNat.length,
        ndtvTop: ndtvTop.length,
        bbcWorld: bbcWorld.length,
        hinduInternational: hinduIntl.length,
        guardianWorld: guardianWorld.length,
        pharmabiz: pharmabiz.length,
        expressPharma: expressPharma.length,
        toiHealth: toiHealth.length,
        bbcHealth: bbcHealth.length,
        gdeltPharma: gdeltPharma.length,
        bingDistrict: bingDistrict.length,
        bingState: bingState.length,
        gdeltLocal: gdeltLocalRaw.length,
        hinduState: hinduState.length,
      },
    },
  };

  // Anti-empty-cache protection: NEVER cache when all news buckets are empty or nocache=1
  const cacheControl =
    nocache || totalNewsCount === 0 ? 'no-store' : 'public, max-age=900';

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}
