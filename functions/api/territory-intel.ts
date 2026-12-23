// Cloudflare Pages Function: /api/territory-intel
// Live India-locked Open-Meteo Weather + Fresh Tiered Google News RSS (no API keys required).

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

type NewsBadge = 'District' | 'State' | 'Pharma & Health' | 'India' | 'World';

interface TieredNewsItem {
  id: string;
  title: string;
  source: string;
  url: string;
  pubDateIso: string;
  pubDateMs: number;
  relativeTime: string;
  scopeBadge: NewsBadge;
}

const MAX_ARTICLE_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5500;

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

function normalizeStateKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

function decodeXmlEntities(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MadroscCRM/1.0; +https://main.madrosc-crm.pages.dev)',
        Accept: 'application/rss+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.8',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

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

function parseRssXml(xml: string, scopeBadge: NewsBadge, nowMs: number): TieredNewsItem[] {
  const items: TieredNewsItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const rawTitle = (block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
    const rawLink = (block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
    const rawPubDate = (block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
    const rawSource = (block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '').trim();

    if (!rawTitle || !rawLink || !rawPubDate) continue;

    const pubDateMs = Date.parse(decodeXmlEntities(rawPubDate));
    if (!Number.isFinite(pubDateMs)) continue;
    // Strictly reject any article older than 14 days
    if (nowMs - pubDateMs > MAX_ARTICLE_AGE_MS) continue;
    // Reject bogus far-future timestamps (> 1 day ahead)
    if (pubDateMs - nowMs > 24 * 60 * 60 * 1000) continue;

    const decodedSource = decodeXmlEntities(rawSource);
    let cleanTitle = decodeXmlEntities(rawTitle);
    if (decodedSource && cleanTitle.endsWith(` - ${decodedSource}`)) {
      cleanTitle = cleanTitle.slice(0, -(decodedSource.length + 3)).trim();
    } else {
      cleanTitle = cleanTitle.replace(/\s*-\s*[A-Za-z0-9 .&'|]+$/, '').trim() || cleanTitle;
    }

    const link = decodeXmlEntities(rawLink);
    if (!/^https?:\/\//i.test(link)) continue;

    items.push({
      id: `${scopeBadge}-${pubDateMs}-${cleanTitle.slice(0, 24).replace(/\W+/g, '')}`,
      title: cleanTitle,
      source: decodedSource || 'Google News',
      url: link,
      pubDateIso: new Date(pubDateMs).toISOString(),
      pubDateMs,
      relativeTime: formatRelativeTime(pubDateMs, nowMs),
      scopeBadge,
    });
  }

  return items;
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

async function fetchGoogleRss(url: string, scopeBadge: NewsBadge, nowMs: number): Promise<TieredNewsItem[]> {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const xml = await res.text();
    if (!xml || !xml.includes('<item')) return [];
    return parseRssXml(xml, scopeBadge, nowMs);
  } catch {
    return [];
  }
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

  const districtRssUrl = hasDistrict
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(
        `"${cleanDistrict}"${hasState ? ` ${state}` : ''} when:7d`,
      )}&hl=en-IN&gl=IN&ceid=IN:en`
    : null;

  const stateRssUrl = hasState
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(
        `"${state}" India news when:7d`,
      )}&hl=en-IN&gl=IN&ceid=IN:en`
    : null;

  const pharmaRssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    '(pharma OR pharmaceutical OR CDSCO OR DCGI OR NPPA OR healthcare OR "drug price" OR hospital) India when:7d',
  )}&hl=en-IN&gl=IN&ceid=IN:en`;

  const indiaRssUrl =
    'https://news.google.com/rss/headlines/section/topic/NATION?hl=en-IN&gl=IN&ceid=IN:en';
  const worldRssUrl =
    'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-IN&gl=IN&ceid=IN:en';

  const [weatherSettled, districtSettled, stateSettled, pharmaSettled, indiaSettled, worldSettled] =
    await Promise.allSettled([
      fetchLiveWeather(cleanDistrict, state),
      districtRssUrl ? fetchGoogleRss(districtRssUrl, 'District', nowMs) : Promise.resolve([]),
      stateRssUrl ? fetchGoogleRss(stateRssUrl, 'State', nowMs) : Promise.resolve([]),
      fetchGoogleRss(pharmaRssUrl, 'Pharma & Health', nowMs),
      fetchGoogleRss(indiaRssUrl, 'India', nowMs),
      fetchGoogleRss(worldRssUrl, 'World', nowMs),
    ]);

  const weather = weatherSettled.status === 'fulfilled' ? weatherSettled.value : null;
  const districtItems =
    districtSettled.status === 'fulfilled'
      ? dedupeAndSortNewestFirst(districtSettled.value, 6)
      : [];
  const stateItems =
    stateSettled.status === 'fulfilled'
      ? dedupeAndSortNewestFirst(stateSettled.value, 6)
      : [];
  const pharmaItems =
    pharmaSettled.status === 'fulfilled'
      ? dedupeAndSortNewestFirst(pharmaSettled.value, 8)
      : [];
  const indiaItems =
    indiaSettled.status === 'fulfilled'
      ? dedupeAndSortNewestFirst(indiaSettled.value, 6)
      : [];
  const worldItems =
    worldSettled.status === 'fulfilled'
      ? dedupeAndSortNewestFirst(worldSettled.value, 6)
      : [];

  // Bucket 1: Local Area & State (supplement with State if fewer than 3 fresh district items)
  const localState =
    districtItems.length >= 3
      ? districtItems.slice(0, 8)
      : dedupeAndSortNewestFirst([...districtItems, ...stateItems], 8);

  // Bucket 3: Interleave Pan-India & World newest-first
  const indiaWorld = dedupeAndSortNewestFirst([...indiaItems, ...worldItems], 10);

  const localFallbackNotice =
    localState.length === 0
      ? 'No major local headlines in the last 7 days — showing Top India & World News'
      : null;

  const payload = {
    district: cleanDistrict,
    state,
    updatedAtIst: formatUpdatedIst(new Date(nowMs)),
    weather,
    newsBuckets: {
      localState,
      pharmaHealth: pharmaItems,
      indiaWorld,
    },
    localFallbackNotice,
  };

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': nocache ? 'no-store' : 'public, max-age=900',
    },
  });
}
