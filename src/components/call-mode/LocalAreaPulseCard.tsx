import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudRain,
    Droplets,
    ExternalLink,
    Newspaper,
    PackageCheck,
    RefreshCw,
    Sparkles,
    Sun,
    Thermometer,
    Wind,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { decodeHtmlEntities, locationService, type AreaPulseData } from '../../services/locationService';

interface LocalAreaPulseCardProps {
    customerId?: string;
    city?: string;
    district?: string;
    state?: string;
    pincode?: string;
    latitude?: number;
    longitude?: number;
}

interface SeasonalSignal {
    id: string;
    category: string;
    driver: string;
    skus: string;
}

function WeatherGlyph({ condition, className = 'h-4 w-4' }: { condition: string; className?: string }) {
    const c = condition.toLowerCase();
    if (c.includes('thunder')) return <CloudLightning className={`${className} text-amber-500 dark:text-amber-400`} />;
    if (c.includes('rain') || c.includes('shower')) return <CloudRain className={`${className} text-blue-500 dark:text-blue-400`} />;
    if (c.includes('drizzle')) return <CloudDrizzle className={`${className} text-sky-500 dark:text-sky-300`} />;
    if (c.includes('fog')) return <CloudFog className={`${className} text-slate-500 dark:text-slate-300`} />;
    if (c.includes('cloud')) return <Cloud className={`${className} text-slate-500 dark:text-slate-300`} />;
    return <Sun className={`${className} text-amber-500 dark:text-amber-300`} />;
}

export const LocalAreaPulseCard: React.FC<LocalAreaPulseCardProps> = ({
    customerId,
    city,
    district,
    state,
    pincode,
    latitude,
    longitude,
}) => {
    const { products } = useApp();
    const [pulse, setPulse] = useState<AreaPulseData | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);

    const areaLabel =
        [city, district, state].find((v) => v && !/^unknown$/i.test(v.trim())) || 'India';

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

    // Real seasonal SKU fallback signals when live news RSS/NewsData returns empty
    const demandSignals: SeasonalSignal[] = useMemo(() => {
        const w = pulse?.weather;
        const temp = w?.temperature ?? null;
        const humidity = w?.humidity ?? null;
        const cond = (w?.condition || '').toLowerCase();
        const maxPrecip = Math.max(0, ...(w?.forecast5d || []).map((d) => d.precipProb || 0));

        const matchSkus = (regex: RegExp, fallback: string) => {
            const matched = products
                .filter((p) => p.status !== 'Inactive' && regex.test(`${p.segment || ''} ${p.brandName} ${p.composition}`))
                .map((p) => p.brandName)
                .slice(0, 2);
            return matched.length > 0 ? matched.join(', ') : fallback;
        };

        const signals: SeasonalSignal[] = [];
        if (/rain|drizzle|shower|thunder/.test(cond) || maxPrecip >= 40) {
            signals.push({
                id: 'wet',
                category: 'Anti-Infectives & Antifungals',
                driver: `${areaLabel}: ${maxPrecip}% precipitation lifts respiratory & dermal velocity`,
                skus: matchSkus(/antibio|cefixime|derm|fungal/i, 'MADRO-CEF 200, DERMAMAD CREAM'),
            });
        } else if (humidity !== null && humidity >= 65) {
            signals.push({
                id: 'humid',
                category: 'Dermatology & Electrolyte Demand',
                driver: `${areaLabel}: ${humidity}% humidity drives anti-fungal & GI probiotic refills`,
                skus: matchSkus(/derm|fungal|gastro/i, 'DERMAMAD CREAM, PANMAD-DSR'),
            });
        }
        if (temp !== null && temp >= 32) {
            signals.push({
                id: 'heat',
                category: 'GI & Hydration Core',
                driver: `${Math.round(temp)}°C peak elevates PPI & multivitamin clinic footfall`,
                skus: matchSkus(/gastro|panto|vita/i, 'PANMAD-DSR, VITAMAD-GOLD'),
            });
        } else {
            signals.push({
                id: 'chronic',
                category: 'Chronic Cardio-Diabetic Core',
                driver: `${state || areaLabel}: Lock 30-day stockist slabs on chronic maintenance SKUs`,
                skus: matchSkus(/cardio|diab|amlod|glime/i, 'CARDIOMAD-AM, GLUCOMAD-M1'),
            });
        }
        return signals.slice(0, 2);
    }, [pulse?.weather, areaLabel, state, products]);

    const hasLiveNews = Boolean(pulse?.news && pulse.news.length > 0);

    return (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            {/* Strip Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Thermometer className="h-3.5 w-3.5" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground truncate">
                        Territory Weather &amp; Regional Market Pulse · {areaLabel}
                    </h3>
                    {pulse?.cacheHit && (
                        <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            3h Cached
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setRefreshTick((t) => t + 1)}
                    disabled={isLoading}
                    title="Refresh live weather & headlines"
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                    Refresh
                </button>
            </div>

            {/* 2-Column Executive Strip: Weather (Left) + Regional News / Signals (Right) */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-stretch">
                {/* Column 1: Executive Weather Card */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-gradient-to-br from-blue-500/5 via-muted/40 to-amber-500/5 p-3.5">
                    {pulse?.weather ? (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-card shadow-sm">
                                        <WeatherGlyph condition={pulse.weather.condition} className="h-6 w-6" />
                                    </div>
                                    <div>
                                        <div className="flex items-baseline gap-2">
                                            <span className="text-2xl font-bold tabular-nums text-foreground">
                                                {pulse.weather.temperature}°C
                                            </span>
                                            <span className="text-xs font-semibold text-foreground/85">
                                                {pulse.weather.condition}
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                            <span>{pulse.weather.resolvedPlace || areaLabel}</span>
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
                            </div>

                            {pulse.weather.forecast5d.length > 0 && (
                                <div className="grid grid-cols-5 gap-1.5">
                                    {pulse.weather.forecast5d.map((day) => (
                                        <div
                                            key={day.date}
                                            className="flex flex-col items-center rounded-lg border border-border bg-card/85 px-1.5 py-1.5 text-center"
                                        >
                                            <span className="text-[10px] font-bold text-muted-foreground">
                                                {day.dayLabel}
                                            </span>
                                            <div className="my-1">
                                                <WeatherGlyph condition={day.condition} className="h-3.5 w-3.5" />
                                            </div>
                                            <span className="text-[11px] font-bold tabular-nums text-foreground">
                                                {day.tempMax}°
                                                <span className="font-normal text-muted-foreground">
                                                    /{day.tempMin}°
                                                </span>
                                            </span>
                                            <span className="text-[9px] text-sky-600 dark:text-sky-400 tabular-nums">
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
                                ? `Fetching live Open-Meteo telemetry for ${areaLabel}…`
                                : `Open-Meteo weather unavailable offline for ${areaLabel}.`}
                        </div>
                    )}

                    {/* 1-Line Pharma Seasonal Pitch Banner */}
                    {pulse?.seasonalTip && (
                        <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 leading-snug">
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                            <span>{pulse.seasonalTip}</span>
                        </div>
                    )}
                </div>

                {/* Column 2: Real Live Regional/National Pharma Headlines */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/35 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
                            {hasLiveNews ? (
                                <Newspaper className="h-3.5 w-3.5 text-primary" />
                            ) : (
                                <Activity className="h-3.5 w-3.5 text-primary" />
                            )}
                            {hasLiveNews
                                ? 'Regional Pharma & Healthcare News'
                                : 'Territory Demand & Seasonal Signals'}
                        </span>
                        <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                hasLiveNews
                                    ? 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                                    : 'border-border bg-card text-muted-foreground'
                            }`}
                        >
                            {hasLiveNews ? pulse?.newsScopeLabel || 'Live Feed' : 'Open-Meteo Driven'}
                        </span>
                    </div>

                    {isLoading && !pulse ? (
                        <div className="space-y-2">
                            {[1, 2, 3].map((k) => (
                                <div
                                    key={k}
                                    className="h-12 rounded-lg border border-border bg-card/70 animate-pulse"
                                />
                            ))}
                        </div>
                    ) : hasLiveNews ? (
                        <ul className="space-y-2 flex-1">
                            {pulse!.news.slice(0, 3).map((item) => (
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
                                        <span className="line-clamp-2 leading-snug">{decodeHtmlEntities(item.title)}</span>
                                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary mt-0.5" />
                                    </a>
                                    <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                                        <span className="rounded bg-muted px-1.5 py-0.2 font-medium text-foreground/80">
                                            {decodeHtmlEntities(item.source)}
                                        </span>
                                        <span>{item.time}</span>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <ul className="space-y-2 flex-1">
                            {demandSignals.map((sig) => (
                                <li
                                    key={sig.id}
                                    className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                                >
                                    <p className="font-semibold text-foreground">{sig.category}</p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">{sig.driver}</p>
                                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                                        <PackageCheck className="h-3 w-3 shrink-0" />
                                        Pitch: {sig.skus}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>
        </section>
    );
};
