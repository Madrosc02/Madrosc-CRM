import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface WeatherForecastDay {
    date: string;
    dayLabel: string;
    condition: string;
    tempMax: number;
    tempMin: number;
    precipProb: number;
}

export interface WeatherData {
    temperature: number;
    feelsLike?: number;
    windSpeed?: number;
    condition: string;
    isDay: boolean;
    humidity?: number;
    forecast5d: WeatherForecastDay[];
    resolvedPlace?: string;
}

export interface NewsItem {
    id: string;
    title: string;
    source: string;
    time: string;
    url: string;
}

export type NewsScope = 'local' | 'state' | 'national' | 'none';

export interface AreaPulseData {
    weather: WeatherData | null;
    seasonalTip: string;
    news: NewsItem[];
    newsScope: NewsScope;
    newsScopeLabel: string;
    isFallbackWeather: boolean;
    isLiveNews: boolean;
    cacheHit?: boolean;
}

const GEO_API_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_API_URL = 'https://api.open-meteo.com/v1/forecast';
const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
const clientPulseCache = new Map<string, { expiresAtMs: number; data: AreaPulseData }>();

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

function getWeatherCondition(code: number): string {
    if (code === 0) return 'Clear Sky';
    if (code >= 1 && code <= 3) return 'Partly Cloudy';
    if (code >= 45 && code <= 48) return 'Foggy';
    if (code >= 51 && code <= 55) return 'Drizzle';
    if (code >= 61 && code <= 67) return 'Rain';
    if (code >= 71 && code <= 77) return 'Snow';
    if (code >= 80 && code <= 82) return 'Showers';
    if (code >= 95 && code <= 99) return 'Thunderstorm';
    return 'Clear';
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

async function fetchRssQuery(query: string): Promise<NewsItem[]> {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(
            `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`,
            { signal: controller.signal },
        );
        clearTimeout(timer);
        if (!res.ok) return [];
        const json = await res.json();
        if (json?.status === 'ok' && Array.isArray(json.items) && json.items.length > 0) {
            return json.items.slice(0, 3).map((item: any, idx: number) => ({
                id: `rss-${idx}-${item.guid || item.link || idx}`,
                title: decodeHtmlEntities(String(item.title || '').replace(/\s*-\s*[^-]+$/, '')),
                source: decodeHtmlEntities(String(item.author || item.source || 'Google News')),
                time: item.pubDate
                    ? new Date(item.pubDate).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                      })
                    : 'Recent',
                url: item.link || '#',
            })).filter((it: NewsItem) => Boolean(it.title));
        }
    } catch {
        // Ignore offline/CORS errors
    }
    return [];
}

function formatScopeLabel(scope: NewsScope, areaLabel: string, state: string): string {
    if (scope === 'local') return `${areaLabel} Feed`;
    if (scope === 'state') return `${state || areaLabel} State Feed`;
    if (scope === 'national') return 'India Pharma Feed';
    return 'Offline';
}

export const locationService = {
    async getCoordinates(query: string): Promise<{ lat: number; lon: number; name?: string } | null> {
        const clean = query.trim();
        if (!clean || /^unknown$/i.test(clean)) return null;
        try {
            const response = await fetch(
                `${GEO_API_URL}?name=${encodeURIComponent(clean)}&count=3&language=en&format=json`,
            );
            if (!response.ok) return null;
            const data = await response.json();
            if (data.results && data.results.length > 0) {
                const indiaMatch =
                    data.results.find((r: any) => r.country_code === 'IN') || data.results[0];
                return {
                    lat: indiaMatch.latitude,
                    lon: indiaMatch.longitude,
                    name: indiaMatch.name,
                };
            }
            return null;
        } catch {
            return null;
        }
    },

    async getWeather(lat: number, lon: number, resolvedPlace?: string): Promise<WeatherData | null> {
        try {
            const response = await fetch(
                `${WEATHER_API_URL}?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=5&timezone=auto`,
            );
            if (!response.ok) return null;
            const data = await response.json();
            if (!data.current) return null;

            const daily = data.daily || {};
            const dates: string[] = Array.isArray(daily.time) ? daily.time : [];
            const forecast5d: WeatherForecastDay[] = dates.slice(0, 5).map((iso, idx) => {
                const parsed = new Date(`${iso}T00:00:00`);
                const dayLabel = Number.isNaN(parsed.getTime())
                    ? iso
                    : parsed.toLocaleDateString('en-US', { weekday: 'short' });
                return {
                    date: iso,
                    dayLabel,
                    condition: getWeatherCondition(Number(daily.weather_code?.[idx] ?? 0)),
                    tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? data.current.temperature_2m)),
                    tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? data.current.temperature_2m - 6)),
                    precipProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
                };
            });

            return {
                temperature: Math.round(Number(data.current.temperature_2m)),
                feelsLike:
                    data.current.apparent_temperature !== undefined
                        ? Math.round(Number(data.current.apparent_temperature))
                        : undefined,
                windSpeed:
                    data.current.wind_speed_10m !== undefined
                        ? Math.round(Number(data.current.wind_speed_10m))
                        : undefined,
                condition: getWeatherCondition(Number(data.current.weather_code)),
                isDay: data.current.is_day === 1,
                humidity:
                    data.current.relative_humidity_2m !== undefined
                        ? Math.round(Number(data.current.relative_humidity_2m))
                        : undefined,
                forecast5d,
                resolvedPlace,
            };
        } catch {
            return null;
        }
    },

    async getNews(cityOrDistrict: string, state = ''): Promise<NewsItem[]> {
        const res = await this.getNewsWithMeta(cityOrDistrict, state);
        return res.items;
    },

    async getNewsWithMeta(
        cityOrDistrict: string,
        state = '',
    ): Promise<{ items: NewsItem[]; isLive: boolean; newsScope: NewsScope }> {
        const cleanArea = cityOrDistrict.trim();
        const cleanState = state.trim();

        if (cleanArea && !/^unknown$/i.test(cleanArea)) {
            const localItems = await fetchRssQuery(`${cleanArea} healthcare OR pharma OR medical`);
            if (localItems.length > 0) return { items: localItems, isLive: true, newsScope: 'local' };
        }

        if (cleanState && !/^unknown$/i.test(cleanState) && cleanState.toLowerCase() !== cleanArea.toLowerCase()) {
            const stateItems = await fetchRssQuery(`${cleanState} pharmaceutical OR healthcare OR hospital`);
            if (stateItems.length > 0) return { items: stateItems, isLive: true, newsScope: 'state' };
        }

        const nationalItems = await fetchRssQuery('India pharmaceutical OR healthcare industry');
        if (nationalItems.length > 0) {
            return { items: nationalItems, isLive: true, newsScope: 'national' };
        }

        return { items: [], isLive: false, newsScope: 'none' };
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
        const candidates = [city, district, state]
            .map((v) => v?.trim())
            .filter((v): v is string => Boolean(v) && !/^unknown$/i.test(v));
        const areaLabel = candidates[0] || 'India';
        const cacheKey = [city || '', district || '', state || '', opts?.pincode || '']
            .map((v) => v.trim().toLowerCase())
            .join('|');

        // 1. Instant browser 3-hour cache hit
        if (!opts?.forceRefresh) {
            const mem = clientPulseCache.get(cacheKey);
            if (mem && mem.expiresAtMs > Date.now()) {
                return { ...mem.data, cacheHit: true };
            }
        }

        // 2. Try Supabase Edge Function (Open-Meteo + NewsData.io + Google News RSS cascade + 3-hour DB cache)
        if (isSupabaseConfigured) {
            try {
                const { data, error } = await supabase.functions.invoke('area-pulse-connector', {
                    body: {
                        customerId: opts?.customerId,
                        city,
                        district,
                        state,
                        pincode: opts?.pincode,
                        latitude: opts?.latitude ?? null,
                        longitude: opts?.longitude ?? null,
                        forceRefresh: Boolean(opts?.forceRefresh),
                    },
                });
                if (!error && data && !data.error) {
                    const scope: NewsScope =
                        data.newsScope || (Array.isArray(data.news) && data.news.length > 0 ? 'local' : 'none');
                    const edgePulse: AreaPulseData = {
                        weather: data.weather ?? null,
                        seasonalTip:
                            data.seasonalTip || buildPharmaSeasonalTip(areaLabel, data.weather ?? null),
                        news: Array.isArray(data.news)
                            ? data.news.slice(0, 3).map((it: any) => ({
                                  ...it,
                                  title: decodeHtmlEntities(String(it?.title || '')),
                                  source: decodeHtmlEntities(String(it?.source || '')),
                              }))
                            : [],
                        newsScope: scope,
                        newsScopeLabel: formatScopeLabel(scope, areaLabel, state),
                        isFallbackWeather: Boolean(data.isFallbackWeather),
                        isLiveNews: Boolean(data.isLiveNews),
                        cacheHit: Boolean(data.cacheHit),
                    };
                    clientPulseCache.set(cacheKey, {
                        expiresAtMs: Date.now() + THREE_HOURS_MS,
                        data: edgePulse,
                    });
                    return edgePulse;
                }
            } catch {
                // Graceful fallback to direct client fetch below
            }
        }

        // 3. Direct Open-Meteo + Google News RSS cascade fallback
        let coords: { lat: number; lon: number; name?: string } | null =
            typeof opts?.latitude === 'number' && typeof opts?.longitude === 'number'
                ? { lat: opts.latitude, lon: opts.longitude, name: areaLabel }
                : null;

        if (!coords) {
            for (const candidate of candidates) {
                coords = await this.getCoordinates(candidate);
                if (coords) break;
            }
        }

        const [weather, newsRes] = await Promise.all([
            coords ? this.getWeather(coords.lat, coords.lon, coords.name) : Promise.resolve(null),
            this.getNewsWithMeta(candidates[0] || areaLabel, state || ''),
        ]);

        const fallbackPulse: AreaPulseData = {
            weather,
            seasonalTip: buildPharmaSeasonalTip(areaLabel, weather),
            news: newsRes.items.slice(0, 3),
            newsScope: newsRes.newsScope,
            newsScopeLabel: formatScopeLabel(newsRes.newsScope, areaLabel, state),
            isFallbackWeather: weather === null,
            isLiveNews: newsRes.isLive,
            cacheHit: false,
        };
        clientPulseCache.set(cacheKey, {
            expiresAtMs: Date.now() + THREE_HOURS_MS,
            data: fallbackPulse,
        });
        return fallbackPulse;
    },
};
