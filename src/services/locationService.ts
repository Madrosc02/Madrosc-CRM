export type WeatherIconKey =
    | 'sun'
    | 'cloud'
    | 'fog'
    | 'drizzle'
    | 'rain'
    | 'snow'
    | 'thunder';

export interface WeatherForecastDay {
    date: string;
    dayLabel: string;
    condition: string;
    iconKey?: WeatherIconKey;
    tempMax: number;
    tempMin: number;
    precipProb: number;
}

export interface WeatherData {
    temperature: number;
    feelsLike?: number;
    windSpeed?: number;
    precipitation?: number;
    condition: string;
    iconKey?: WeatherIconKey;
    isDay: boolean;
    humidity?: number;
    todayHigh?: number;
    todayLow?: number;
    rainChance?: number;
    matchedCity?: string;
    matchedState?: string;
    isStateFallback?: boolean;
    notice?: string | null;
    updatedAtIst?: string;
    forecast5d: WeatherForecastDay[];
    resolvedPlace?: string;
}

export type NewsBadge = 'District' | 'State' | 'Pharma' | 'Pharma & Health' | 'India' | 'World';

export interface NewsItem {
    id: string;
    title: string;
    source: string;
    time: string;
    url: string;
    pubDateIso?: string;
    pubDateMs?: number;
    relativeTime?: string;
    scopeBadge?: NewsBadge;
}

export interface TieredNewsBuckets {
    localState: NewsItem[];
    pharmaHealth: NewsItem[];
    indiaWorld: NewsItem[];
}

export type NewsScope = 'local' | 'state' | 'national' | 'none';
export type NewsStatus = 'live' | 'dev_fallback' | 'empty';

export interface AreaPulseData {
    weather: WeatherData | null;
    seasonalTip: string;
    news: NewsItem[];
    newsBuckets: TieredNewsBuckets;
    localFallbackUsed: boolean;
    localMatchedCount: number;
    localFallbackNotice: string | null;
    newsScope: NewsScope;
    newsScopeLabel: string;
    newsStatus: NewsStatus;
    updatedAtIst: string;
    isFallbackWeather: boolean;
    isLiveNews: boolean;
    cacheHit?: boolean;
}

const GEO_API_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_API_URL = 'https://api.open-meteo.com/v1/forecast';
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const clientPulseCache = new Map<string, { expiresAtMs: number; data: AreaPulseData }>();

const STATE_ALIASES: Record<string, string[]> = {
    'jammu and kashmir': ['jammu and kashmir', 'jammu & kashmir', 'j&k', 'jk'],
    delhi: ['delhi', 'nct of delhi', 'national capital territory of delhi', 'new delhi'],
    uttarakhand: ['uttarakhand', 'uttaranchal'],
    odisha: ['odisha', 'orissa'],
    puducherry: ['puducherry', 'pondicherry'],
    chhattisgarh: ['chhattisgarh', 'chattisgarh'],
    'andaman and nicobar islands': ['andaman and nicobar islands', 'andaman and nicobar', 'andaman & nicobar'],
    'dadra and nagar haveli and daman and diu': [
        'dadra and nagar haveli and daman and diu',
        'dadra and nagar haveli',
        'daman and diu',
    ],
    karnataka: ['karnataka', 'mysore'],
    'tamil nadu': ['tamil nadu', 'tamilnadu'],
    'west bengal': ['west bengal', 'bengal'],
    'uttar pradesh': ['uttar pradesh', 'up'],
    'madhya pradesh': ['madhya pradesh', 'mp'],
    'himachal pradesh': ['himachal pradesh', 'hp'],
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
    if (na === nb || na.includes(nb) || nb.includes(na)) return true;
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

function formatUpdatedIst(now = new Date()): string {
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

export function decodeHtmlEntities(input: string): string {
    if (!input) return '';
    return input
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&apos;/gi, "'")
        .replace(/&nbsp;/gi, ' ')
        .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
        .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/\s+/g, ' ')
        .trim();
}

function getWeatherConditionMeta(code: number): { condition: string; iconKey: WeatherIconKey } {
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

export function buildPharmaSeasonalTip(
    areaLabel: string,
    weather: WeatherData | null,
    now: Date = new Date(),
): string {
    const temp = weather?.temperature;
    const cond = (weather?.condition || '').toLowerCase();
    const rainLikely =
        /rain|drizzle|shower|thunder/.test(cond) ||
        (weather?.rainChance ?? 0) >= 45 ||
        (weather?.forecast5d || []).some((d) => d.precipProb >= 45);

    if (rainLikely) {
        return `${areaLabel}: Wet spell expected — pitch antibiotics (MADRO-CEF), antipyretics, ORS & anti-fungal creams.`;
    }
    if (typeof temp === 'number' && temp >= 34) {
        return `${areaLabel}: High heat (${Math.round(temp)}°C) — push ORS electrolytes, PPIs (PANMAD-DSR) & prickly-heat derma SKUs.`;
    }
    if (typeof temp === 'number' && temp <= 17) {
        return `${areaLabel}: Cool/foggy spell (${Math.round(temp)}°C) — stock cough syrups, anti-allergics & winter cardio refills.`;
    }
    const month = now.getMonth();
    if (month >= 5 && month <= 8) {
        return `${areaLabel}: Monsoon demand window — prioritize pediatric anti-infectives, GI probiotics & dermatology stock.`;
    }
    if (month >= 10 || month <= 1) {
        return `${areaLabel}: Winter peak — lead with respiratory, cough/cold syrups & chronic cardiac/diabetic refills.`;
    }
    return `${areaLabel}: Steady seasonal weather — reinforce high-margin chronic cardio/diabetic (CARDIOMAD-AM) & PPI schemes.`;
}

function normalizeServerNewsList(raw: unknown): NewsItem[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .map((it: any, idx: number): NewsItem | null => {
            const title = decodeHtmlEntities(String(it?.title || ''));
            const url = String(it?.url || '').trim();
            if (!title || !/^https?:\/\//i.test(url)) return null;
            const rel = String(it?.relativeTime || it?.time || 'Recent');
            return {
                id: String(it?.id || `news-${idx}`),
                title,
                source: decodeHtmlEntities(String(it?.source || 'Google News')),
                time: rel,
                relativeTime: rel,
                url,
                pubDateIso: it?.pubDateIso ? String(it.pubDateIso) : undefined,
                pubDateMs: typeof it?.pubDateMs === 'number' ? it.pubDateMs : undefined,
                scopeBadge: it?.scopeBadge as NewsBadge | undefined,
            };
        })
        .filter((x): x is NewsItem => x !== null);
}

const EMPTY_BUCKETS: TieredNewsBuckets = {
    localState: [],
    pharmaHealth: [],
    indiaWorld: [],
};

export const locationService = {
    async getCoordinates(
        query: string,
        preferredState = '',
    ): Promise<{
        lat: number;
        lon: number;
        name: string;
        admin1: string;
        stateMatched: boolean;
    } | null> {
        const clean = query.trim().replace(/\([^)]*\)/g, '').trim();
        if (!clean || /^unknown$/i.test(clean)) return null;
        try {
            const response = await fetch(
                `${GEO_API_URL}?name=${encodeURIComponent(
                    clean,
                )}&count=10&language=en&format=json&countryCode=IN`,
            );
            if (!response.ok) return null;
            const data = await response.json();
            const indiaResults = (data?.results || []).filter(
                (r: any) => String(r?.country_code || '').toUpperCase() === 'IN',
            );
            if (indiaResults.length === 0) return null;

            if (preferredState) {
                const exact = indiaResults.find((r: any) =>
                    statesMatch(String(r?.admin1 || ''), preferredState),
                );
                if (exact) {
                    return {
                        lat: Number(exact.latitude),
                        lon: Number(exact.longitude),
                        name: String(exact.name || clean),
                        admin1: String(exact.admin1 || preferredState),
                        stateMatched: true,
                    };
                }
            }

            const first = indiaResults[0];
            return {
                lat: Number(first.latitude),
                lon: Number(first.longitude),
                name: String(first.name || clean),
                admin1: String(first.admin1 || preferredState || 'India'),
                stateMatched: !preferredState,
            };
        } catch {
            return null;
        }
    },

    async getWeather(
        lat: number,
        lon: number,
        meta?: {
            matchedCity?: string;
            matchedState?: string;
            isStateFallback?: boolean;
        },
    ): Promise<WeatherData | null> {
        try {
            const response = await fetch(
                `${WEATHER_API_URL}?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,precipitation,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=Asia%2FKolkata`,
            );
            if (!response.ok) return null;
            const data = await response.json();
            if (!data?.current) return null;

            const daily = data.daily || {};
            const dates: string[] = Array.isArray(daily.time) ? daily.time : [];
            const forecast5d: WeatherForecastDay[] = dates.slice(0, 3).map((iso, idx) => {
                const parsed = new Date(`${iso}T00:00:00+05:30`);
                const cond = getWeatherConditionMeta(Number(daily.weather_code?.[idx] ?? 0));
                const dayLabel =
                    idx === 0
                        ? 'Today'
                        : Number.isNaN(parsed.getTime())
                          ? iso
                          : parsed.toLocaleDateString('en-IN', {
                                weekday: 'short',
                                timeZone: 'Asia/Kolkata',
                            });
                return {
                    date: iso,
                    dayLabel,
                    condition: cond.condition,
                    iconKey: cond.iconKey,
                    tempMax: Math.round(
                        Number(daily.temperature_2m_max?.[idx] ?? data.current.temperature_2m),
                    ),
                    tempMin: Math.round(
                        Number(daily.temperature_2m_min?.[idx] ?? data.current.temperature_2m - 6),
                    ),
                    precipProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
                };
            });

            const curCond = getWeatherConditionMeta(Number(data.current.weather_code ?? 0));
            const resolvedPlace = [meta?.matchedCity, meta?.matchedState]
                .filter(Boolean)
                .join(', ');
            const isStateFallback = Boolean(meta?.isStateFallback);

            return {
                temperature: Math.round(Number(data.current.temperature_2m)),
                feelsLike: Math.round(
                    Number(data.current.apparent_temperature ?? data.current.temperature_2m),
                ),
                windSpeed: Math.round(Number(data.current.wind_speed_10m ?? 0)),
                precipitation: Number(Number(data.current.precipitation ?? 0).toFixed(1)),
                condition: curCond.condition,
                iconKey: curCond.iconKey,
                isDay: data.current.is_day === 1,
                humidity: Math.round(Number(data.current.relative_humidity_2m ?? 0)),
                todayHigh: forecast5d[0]?.tempMax ?? Math.round(Number(data.current.temperature_2m)),
                todayLow: forecast5d[0]?.tempMin ?? Math.round(Number(data.current.temperature_2m - 5)),
                rainChance: forecast5d[0]?.precipProb ?? 0,
                matchedCity: meta?.matchedCity,
                matchedState: meta?.matchedState,
                resolvedPlace: resolvedPlace || meta?.matchedCity || 'India',
                isStateFallback,
                notice:
                    isStateFallback && resolvedPlace
                        ? `Showing State Weather: ${resolvedPlace}`
                        : null,
                updatedAtIst: formatUpdatedIst(),
                forecast5d,
            };
        } catch {
            return null;
        }
    },

    async getNews(district: string, state = ''): Promise<NewsItem[]> {
        const pulse = await this.getAreaPulse('', district, state);
        return pulse.news;
    },

    async getAreaPulse(
        city: string,
        district: string,
        state: string,
        opts?: {
            customerId?: string;
            pincode?: string;
            latitude?: number;
            longitude?: number;
            forceRefresh?: boolean;
        },
    ): Promise<AreaPulseData> {
        const cleanDistrict = (district || city || '').trim();
        const cleanState = (state || '').trim();
        const areaLabel =
            [cleanDistrict, cleanState].find((v) => v && !/^unknown$/i.test(v)) || 'India';
        const cacheKey = [cleanDistrict, cleanState].map((v) => v.toLowerCase()).join('|');

        // 1. Instant browser 15-minute cache hit
        if (!opts?.forceRefresh) {
            const mem = clientPulseCache.get(cacheKey);
            if (mem && mem.expiresAtMs > Date.now()) {
                return { ...mem.data, cacheHit: true };
            }
        }

        // 2. Primary: Cloudflare Pages Function (/api/territory-intel)
        try {
            const params = new URLSearchParams();
            if (cleanDistrict && !/^unknown$/i.test(cleanDistrict)) {
                params.set('district', cleanDistrict);
            }
            if (cleanState && !/^unknown$/i.test(cleanState)) {
                params.set('state', cleanState);
            }
            if (opts?.forceRefresh) {
                params.set('nocache', '1');
                params.set('t', String(Date.now()));
            }

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 9000);
            const res = await fetch(`/api/territory-intel?${params.toString()}`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' },
                cache: opts?.forceRefresh ? 'no-store' : 'default',
            });
            clearTimeout(timer);

            const contentType = res.headers.get('content-type') || '';
            if (res.ok && contentType.includes('application/json')) {
                const json = await res.json();
                const rawWeather = json?.weather;
                const weather: WeatherData | null = rawWeather
                    ? {
                          temperature: Math.round(Number(rawWeather.temperature)),
                          feelsLike:
                              typeof rawWeather.feelsLike === 'number'
                                  ? Math.round(rawWeather.feelsLike)
                                  : undefined,
                          humidity:
                              typeof rawWeather.humidity === 'number'
                                  ? Math.round(rawWeather.humidity)
                                  : undefined,
                          windSpeed:
                              typeof rawWeather.windSpeed === 'number'
                                  ? Math.round(rawWeather.windSpeed)
                                  : undefined,
                          precipitation:
                              typeof rawWeather.precipitation === 'number'
                                  ? rawWeather.precipitation
                                  : undefined,
                          condition: String(rawWeather.condition || 'Clear'),
                          iconKey: rawWeather.iconKey as WeatherIconKey | undefined,
                          isDay: true,
                          todayHigh: rawWeather.todayHigh,
                          todayLow: rawWeather.todayLow,
                          rainChance: rawWeather.rainChance,
                          matchedCity: rawWeather.matchedCity,
                          matchedState: rawWeather.matchedState,
                          resolvedPlace: rawWeather.resolvedPlace || areaLabel,
                          isStateFallback: Boolean(rawWeather.isStateFallback),
                          notice: rawWeather.notice || null,
                          updatedAtIst: rawWeather.updatedAtIst || json?.updatedAtIst || formatUpdatedIst(),
                          forecast5d: Array.isArray(rawWeather.forecast3d)
                              ? rawWeather.forecast3d
                              : [],
                      }
                    : null;

                const localState = normalizeServerNewsList(json?.newsBuckets?.localState);
                const pharmaHealth = normalizeServerNewsList(json?.newsBuckets?.pharmaHealth);
                const indiaWorld = normalizeServerNewsList(json?.newsBuckets?.indiaWorld);
                const localFallbackUsed = Boolean(
                    json?.localFallbackUsed ?? (localState.length === 0),
                );
                const localMatchedCount =
                    typeof json?.localMatchedCount === 'number'
                        ? json.localMatchedCount
                        : localFallbackUsed
                          ? 0
                          : localState.length;
                const anyNews =
                    localState.length > 0 || pharmaHealth.length > 0 || indiaWorld.length > 0;

                const newsScope: NewsScope =
                    !localFallbackUsed && localState.length > 0
                        ? localState[0].scopeBadge === 'District'
                            ? 'local'
                            : 'state'
                        : pharmaHealth.length > 0 || indiaWorld.length > 0
                          ? 'national'
                          : 'none';

                const data: AreaPulseData = {
                    weather,
                    seasonalTip: buildPharmaSeasonalTip(
                        weather?.resolvedPlace || areaLabel,
                        weather,
                    ),
                    news:
                        localState.length > 0
                            ? localState.slice(0, 6)
                            : [...pharmaHealth.slice(0, 3), ...indiaWorld.slice(0, 3)],
                    newsBuckets: { localState, pharmaHealth, indiaWorld },
                    localFallbackUsed,
                    localMatchedCount,
                    localFallbackNotice:
                        json?.localFallbackNotice ||
                        (localFallbackUsed
                            ? `No major headlines for ${
                                  [cleanDistrict, cleanState].filter(Boolean).join(', ') || 'this territory'
                              } in the last 14 days — showing latest Pan-India & World headlines.`
                            : null),
                    newsScope,
                    newsScopeLabel:
                        newsScope === 'local'
                            ? `${cleanDistrict} Local`
                            : newsScope === 'state'
                              ? `${cleanState} State`
                              : newsScope === 'national'
                                ? 'Pharma & India'
                                : 'No fresh news',
                    newsStatus: anyNews ? 'live' : 'empty',
                    updatedAtIst: String(json?.updatedAtIst || formatUpdatedIst()),
                    isFallbackWeather: weather === null,
                    isLiveNews: anyNews,
                    cacheHit: false,
                };
                // Anti-empty-cache protection: only cache client-side when live news exists
                if (anyNews) {
                    clientPulseCache.set(cacheKey, {
                        expiresAtMs: Date.now() + FIFTEEN_MIN_MS,
                        data,
                    });
                } else {
                    clientPulseCache.delete(cacheKey);
                }
                return data;
            }
        } catch {
            // Fall through to direct India-locked Open-Meteo weather in local vite dev mode
        }

        // 3. Direct Open-Meteo India-locked fallback (local dev mode — zero fake news!)
        let geo: {
            lat: number;
            lon: number;
            name: string;
            admin1: string;
            stateMatched: boolean;
        } | null = null;
        let isStateFallback = false;

        if (cleanDistrict && !/^unknown$/i.test(cleanDistrict)) {
            const candidate = await this.getCoordinates(cleanDistrict, cleanState);
            if (candidate && (!cleanState || candidate.stateMatched)) {
                geo = candidate;
            }
        }

        if (!geo && cleanState && !/^unknown$/i.test(cleanState)) {
            const capital = getStateCapital(cleanState);
            geo = await this.getCoordinates(capital, cleanState);
            if (!geo) geo = await this.getCoordinates(cleanState, cleanState);
            if (geo) isStateFallback = true;
        }

        if (!geo && city && city.trim() && city.trim().toLowerCase() !== cleanDistrict.toLowerCase()) {
            const candidate = await this.getCoordinates(city, cleanState);
            if (candidate) geo = candidate;
        }

        const weather = geo
            ? await this.getWeather(geo.lat, geo.lon, {
                  matchedCity: geo.name,
                  matchedState: geo.admin1,
                  isStateFallback,
              })
            : null;

        const devPulse: AreaPulseData = {
            weather,
            seasonalTip: buildPharmaSeasonalTip(weather?.resolvedPlace || areaLabel, weather),
            news: [],
            newsBuckets: EMPTY_BUCKETS,
            localFallbackUsed: false,
            localMatchedCount: 0,
            localFallbackNotice: null,
            newsScope: 'none',
            newsScopeLabel: 'Live RSS on Cloudflare',
            newsStatus: 'dev_fallback',
            updatedAtIst: formatUpdatedIst(),
            isFallbackWeather: weather === null,
            isLiveNews: false,
            cacheHit: false,
        };
        clientPulseCache.set(cacheKey, {
            expiresAtMs: Date.now() + FIFTEEN_MIN_MS,
            data: devPulse,
        });
        return devPulse;
    },
};
