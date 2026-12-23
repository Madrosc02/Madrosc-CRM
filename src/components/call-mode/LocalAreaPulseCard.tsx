import React, { useEffect, useState } from 'react';
import {
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudRain,
    CloudSnow,
    Droplets,
    ExternalLink,
    Globe,
    Info,
    MapPin,
    Newspaper,
    RefreshCw,
    Sparkles,
    Stethoscope,
    Sun,
    Thermometer,
    Wind,
} from 'lucide-react';
import {
    decodeHtmlEntities,
    locationService,
    type AreaPulseData,
    type NewsBadge,
    type NewsItem,
} from '../../services/locationService';

interface LocalAreaPulseCardProps {
    customerId?: string;
    city?: string;
    district?: string;
    state?: string;
    pincode?: string;
    latitude?: number;
    longitude?: number;
}

type NewsTabId = 'local_state' | 'pharma_health' | 'india_world';

function WeatherGlyph({ condition, className = 'h-4 w-4' }: { condition: string; className?: string }) {
    const c = (condition || '').toLowerCase();
    if (c.includes('thunder')) return <CloudLightning className={`${className} text-amber-500 dark:text-amber-400`} />;
    if (c.includes('snow')) return <CloudSnow className={`${className} text-sky-400 dark:text-sky-300`} />;
    if (c.includes('rain') || c.includes('shower')) return <CloudRain className={`${className} text-blue-500 dark:text-blue-400`} />;
    if (c.includes('drizzle')) return <CloudDrizzle className={`${className} text-sky-500 dark:text-sky-300`} />;
    if (c.includes('fog')) return <CloudFog className={`${className} text-slate-500 dark:text-slate-300`} />;
    if (c.includes('cloud') || c.includes('overcast')) return <Cloud className={`${className} text-slate-500 dark:text-slate-300`} />;
    return <Sun className={`${className} text-amber-500 dark:text-amber-300`} />;
}

const BADGE_CLASSES: Record<NewsBadge, string> = {
    District: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
    State: 'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300',
    'Pharma & Health': 'bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300',
    India: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-300',
    World: 'bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300',
};

export const LocalAreaPulseCard: React.FC<LocalAreaPulseCardProps> = ({
    customerId,
    city,
    district,
    state,
    pincode,
    latitude,
    longitude,
}) => {
    const [pulse, setPulse] = useState<AreaPulseData | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);
    const [activeNewsTab, setActiveNewsTab] = useState<NewsTabId>('local_state');

    const areaLabel =
        [district, city, state].find((v) => v && !/^unknown$/i.test(v.trim())) || 'India';

    useEffect(() => {
        let cancelled = false;
        setIsLoading(true);
        locationService
            .getAreaPulse(city || '', district || '', state || '', {
                customerId,
                pincode,
                latitude,
                longitude,
                forceRefresh: refreshTick > 0,
            })
            .then((data) => {
                if (!cancelled) setPulse(data);
            })
            .catch(() => {
                // Handled inside locationService
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [customerId, city, district, state, pincode, latitude, longitude, refreshTick]);

    const localStateItems = pulse?.newsBuckets.localState || [];
    const pharmaHealthItems = pulse?.newsBuckets.pharmaHealth || [];
    const indiaWorldItems = pulse?.newsBuckets.indiaWorld || [];

    const showingAutoFallback =
        activeNewsTab === 'local_state' &&
        localStateItems.length === 0 &&
        indiaWorldItems.length > 0;

    const displayedNews: NewsItem[] =
        activeNewsTab === 'local_state'
            ? localStateItems.length > 0
                ? localStateItems
                : indiaWorldItems.slice(0, 6)
            : activeNewsTab === 'pharma_health'
              ? pharmaHealthItems
              : indiaWorldItems;

    const newsTabs: {
        id: NewsTabId;
        label: string;
        count: number;
        icon: React.ComponentType<{ className?: string }>;
    }[] = [
        { id: 'local_state', label: 'Local & State', count: localStateItems.length, icon: MapPin },
        { id: 'pharma_health', label: 'Pharma & Health', count: pharmaHealthItems.length, icon: Stethoscope },
        { id: 'india_world', label: 'India & World', count: indiaWorldItems.length, icon: Globe },
    ];

    return (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            {/* Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <div className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Thermometer className="h-3.5 w-3.5" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground truncate">
                        Live India Weather &amp; Fresh Territory News · {areaLabel}
                    </h3>
                    {pulse?.weather?.updatedAtIst && (
                        <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                            {pulse.weather.updatedAtIst}
                        </span>
                    )}
                    {pulse?.cacheHit && (
                        <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Edge Cached
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setRefreshTick((t) => t + 1)}
                    disabled={isLoading}
                    title="Refresh live weather & fresh headlines (bypass cache)"
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                    Refresh
                </button>
            </div>

            {/* 2-Column Live Panel: Weather (Left) + Fresh Tiered News (Right) */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-stretch">
                {/* Column 1: India-Locked Open-Meteo Weather */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-gradient-to-br from-blue-500/5 via-muted/35 to-amber-500/5 p-3.5">
                    {pulse?.weather ? (
                        <div className="space-y-3">
                            {pulse.weather.isStateFallback && pulse.weather.notice && (
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                                    <Info className="h-3.5 w-3.5 shrink-0" />
                                    {pulse.weather.notice}
                                </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-card shadow-sm">
                                        <WeatherGlyph condition={pulse.weather.condition} className="h-6 w-6" />
                                    </div>
                                    <div>
                                        <div className="flex items-baseline gap-2">
                                            <span className="text-2xl font-bold tabular-nums text-foreground">
                                                {pulse.weather.temperature}°C
                                            </span>
                                            <span className="text-xs font-semibold text-foreground/90">
                                                {pulse.weather.condition}
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                                            <span className="font-medium text-foreground/80">
                                                {pulse.weather.resolvedPlace || areaLabel}
                                            </span>
                                            {typeof pulse.weather.feelsLike === 'number' && (
                                                <span>· Feels {pulse.weather.feelsLike}°C</span>
                                            )}
                                            {typeof pulse.weather.humidity === 'number' && (
                                                <span className="inline-flex items-center gap-0.5">
                                                    · <Droplets className="h-3 w-3 text-sky-500" />
                                                    {pulse.weather.humidity}%
                                                </span>
                                            )}
                                            {typeof pulse.weather.windSpeed === 'number' && (
                                                <span className="inline-flex items-center gap-0.5">
                                                    · <Wind className="h-3 w-3" />
                                                    {pulse.weather.windSpeed} km/h
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {typeof pulse.weather.todayHigh === 'number' &&
                                    typeof pulse.weather.todayLow === 'number' && (
                                        <div className="rounded-lg border border-border bg-card/90 px-2.5 py-1.5 text-right text-[11px] tabular-nums">
                                            <p className="font-bold text-foreground">
                                                H {pulse.weather.todayHigh}° · L {pulse.weather.todayLow}°
                                            </p>
                                            <p className="text-[10px] text-sky-600 dark:text-sky-400 font-semibold">
                                                {pulse.weather.rainChance ?? 0}% rain chance
                                            </p>
                                        </div>
                                    )}
                            </div>

                            {pulse.weather.forecast5d.length > 0 && (
                                <div className="grid grid-cols-3 gap-2">
                                    {pulse.weather.forecast5d.slice(0, 3).map((day) => (
                                        <div
                                            key={day.date}
                                            className="flex flex-col items-center rounded-lg border border-border bg-card/85 px-2 py-2 text-center"
                                        >
                                            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                                {day.dayLabel}
                                            </span>
                                            <div className="my-1">
                                                <WeatherGlyph condition={day.condition} className="h-4 w-4" />
                                            </div>
                                            <span className="text-xs font-bold tabular-nums text-foreground">
                                                {day.tempMax}°{' '}
                                                <span className="font-normal text-muted-foreground">
                                                    / {day.tempMin}°
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-sky-600 dark:text-sky-400 tabular-nums">
                                                {day.precipProb}% rain
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="flex flex-1 items-center justify-center py-6 text-xs text-muted-foreground">
                            {isLoading
                                ? `Fetching live India-verified weather for ${areaLabel}…`
                                : `Live weather unavailable right now for ${areaLabel}. Click Refresh to retry.`}
                        </div>
                    )}

                    {/* Seasonal Pharma Pitch Cue */}
                    {pulse?.seasonalTip && (
                        <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 leading-snug">
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                            <span>{pulse.seasonalTip}</span>
                        </div>
                    )}
                </div>

                {/* Column 2: Fresh Tiered Google News RSS (Newest First, Max 14 Days) */}
                <div className="flex flex-col rounded-xl border border-border bg-muted/30 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
                            <Newspaper className="h-3.5 w-3.5 text-primary" />
                            Fresh Headlines (≤ 14d · Newest First)
                        </span>
                        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-0.5">
                            {newsTabs.map((tab) => {
                                const Icon = tab.icon;
                                const active = activeNewsTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveNewsTab(tab.id)}
                                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                                            active
                                                ? 'bg-primary text-primary-foreground shadow-xs'
                                                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                                        }`}
                                    >
                                        <Icon className="h-3 w-3" />
                                        <span>{tab.label}</span>
                                        {tab.count > 0 && (
                                            <span
                                                className={`rounded-full px-1 text-[9px] font-bold tabular-nums ${
                                                    active ? 'bg-white/20 text-white' : 'bg-muted text-foreground'
                                                }`}
                                            >
                                                {tab.count}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {showingAutoFallback && (
                        <div className="mb-2 flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                            <Info className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                {pulse?.localFallbackNotice ||
                                    'No major local headlines in the last 7 days — showing Top India & World News'}
                            </span>
                        </div>
                    )}

                    {isLoading && !pulse ? (
                        <div className="space-y-2 flex-1">
                            {[1, 2, 3].map((k) => (
                                <div
                                    key={k}
                                    className="h-12 rounded-lg border border-border bg-card/70 animate-pulse"
                                />
                            ))}
                        </div>
                    ) : displayedNews.length > 0 ? (
                        <ul className="space-y-2 max-h-[290px] overflow-y-auto pr-1 flex-1">
                            {displayedNews.map((item) => (
                                <li
                                    key={item.id}
                                    className="rounded-lg border border-border bg-card px-3 py-2 text-xs hover:border-primary/40 transition-colors"
                                >
                                    <a
                                        href={item.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="group flex items-start justify-between gap-2 font-semibold text-foreground hover:text-primary"
                                    >
                                        <span className="line-clamp-2 leading-snug">
                                            {decodeHtmlEntities(item.title)}
                                        </span>
                                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary mt-0.5" />
                                    </a>
                                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
                                        <div className="flex items-center gap-1.5">
                                            {item.scopeBadge && (
                                                <span
                                                    className={`rounded border px-1.5 py-0.2 font-semibold ${
                                                        BADGE_CLASSES[item.scopeBadge] || BADGE_CLASSES.India
                                                    }`}
                                                >
                                                    {item.scopeBadge}
                                                </span>
                                            )}
                                            <span className="rounded bg-muted px-1.5 py-0.2 font-medium text-foreground/80">
                                                {decodeHtmlEntities(item.source)}
                                            </span>
                                        </div>
                                        <span className="tabular-nums font-medium">
                                            {item.relativeTime || item.time}
                                        </span>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : pulse?.newsStatus === 'dev_fallback' ? (
                        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-5 text-center text-xs text-muted-foreground gap-1.5">
                            <Newspaper className="h-5 w-5 opacity-60" />
                            <p className="font-semibold text-foreground">
                                Live RSS feed runs via Cloudflare Pages Function
                            </p>
                            <p className="text-[11px] max-w-sm">
                                In local Vite dev mode, <code className="font-mono">/api/territory-intel</code> is offline, so live India weather is shown directly from Open-Meteo with zero fabricated news.
                            </p>
                        </div>
                    ) : (
                        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-5 text-center text-xs text-muted-foreground">
                            No fresh headlines from the last 14 days for this tab. Click Refresh to check again.
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};
