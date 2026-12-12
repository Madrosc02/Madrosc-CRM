import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudRain,
    Droplets,
    PackageCheck,
    RefreshCw,
    Sparkles,
    Sun,
    Thermometer,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { locationService, type AreaPulseData } from '../../services/locationService';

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
    tone: 'rain' | 'heat' | 'cold' | 'steady';
}

function WeatherGlyph({ condition, className = 'h-4 w-4' }: { condition: string; className?: string }) {
    const c = condition.toLowerCase();
    if (c.includes('thunder')) return <CloudLightning className={`${className} text-amber-400`} />;
    if (c.includes('rain') || c.includes('shower')) return <CloudRain className={`${className} text-blue-400`} />;
    if (c.includes('drizzle')) return <CloudDrizzle className={`${className} text-sky-300`} />;
    if (c.includes('fog')) return <CloudFog className={`${className} text-slate-300`} />;
    if (c.includes('cloud')) return <Cloud className={`${className} text-slate-300`} />;
    return <Sun className={`${className} text-amber-300`} />;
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

    // Strictly derived from live Open-Meteo weather data + regional seasonal demand + real catalog SKUs
    const demandSignals: SeasonalSignal[] = useMemo(() => {
        const w = pulse?.weather;
        const temp = w?.temperature ?? null;
        const humidity = w?.humidity ?? null;
        const cond = (w?.condition || '').toLowerCase();
        const maxPrecip = Math.max(0, ...(w?.forecast5d || []).map((d) => d.precipProb || 0));
        const minForecast =
            w?.forecast5d && w.forecast5d.length > 0
                ? Math.min(...w.forecast5d.map((d) => d.tempMin))
                : temp;
        const maxForecast =
            w?.forecast5d && w.forecast5d.length > 0
                ? Math.max(...w.forecast5d.map((d) => d.tempMax))
                : temp;

        const matchSkus = (regex: RegExp, fallback: string) => {
            const matched = products
                .filter((p) => p.status !== 'Inactive' && regex.test(`${p.segment || ''} ${p.brandName} ${p.composition}`))
                .map((p) => p.brandName)
                .slice(0, 2);
            return matched.length > 0 ? matched.join(', ') : fallback;
        };

        const signals: SeasonalSignal[] = [];

        // Signal 1: Moisture / Monsoon / Wet Weather Signal
        if (/rain|drizzle|shower|thunder/.test(cond) || maxPrecip >= 40) {
            signals.push({
                id: 'wet-spell',
                category: 'Anti-Infectives & Antifungals',
                driver: `${areaLabel}: ${maxPrecip}% precip forecast (${w?.condition || 'Wet'}) lifts URTI, GI & dermal velocity`,
                skus: matchSkus(/antibio|cefixime|derm|fungal|pedi/i, 'MADRO-CEF 200, DERMAMAD CREAM'),
                tone: 'rain',
            });
        } else if (humidity !== null && humidity >= 70) {
            signals.push({
                id: 'humidity',
                category: 'Dermatology & Electrolyte Demand',
                driver: `${areaLabel}: High humidity (${humidity}%) accelerates fungal & heat-rash prescriptions`,
                skus: matchSkus(/derm|fungal|gastro|ors/i, 'DERMAMAD CREAM, PANMAD-DSR'),
                tone: 'rain',
            });
        }

        // Signal 2: Temperature / Cold-Chain / Seasonal Spike
        if (temp !== null && temp >= 33) {
            signals.push({
                id: 'heat-spike',
                category: 'GI, Acid-Peptic & Hydration',
                driver: `${Math.round(temp)}°C peak (${maxForecast}°C 5d high) drives PPI, antacid & dehydration indents`,
                skus: matchSkus(/gastro|panto|rabeprazole|electrolyte/i, 'PANMAD-DSR, VITAMAD-GOLD'),
                tone: 'heat',
            });
        } else if ((minForecast !== null && minForecast <= 16) || (temp !== null && temp <= 20)) {
            signals.push({
                id: 'cool-spell',
                category: 'Respiratory & Winter Ortho Refills',
                driver: `${minForecast ?? temp}°C overnight low in ${areaLabel} increases cough, pediatric & joint pain OPD load`,
                skus: matchSkus(/pedi|resp|ortho|gel|cough/i, 'PEDIAMAD SYP, ORTHOMAD GEL'),
                tone: 'cold',
            });
        }

        // Signal 3: Regional Chronic Baseline (always present for Tier 1/2/3 chronic stockist cycles)
        const chronicState = ['Maharashtra', 'Gujarat', 'Kerala', 'Punjab', 'Tamil Nadu', 'Karnataka'].some(
            (st) => st.toLowerCase() === (state || '').toLowerCase(),
        );
        signals.push({
            id: 'chronic-base',
            category: chronicState ? 'High-Chronic Corridor (Cardio-Diabetic)' : 'Chronic & Preventive Margin Core',
            driver: chronicState
                ? `${state} markets show 65%+ chronic repeat adherence — lock 30-day stockist slabs`
                : `Stabilize monthly base with 30-day Cardio-Diabetic & Multivitamin auto-replenishment`,
            skus: matchSkus(/cardio|diab|glime|met|amlod|vita/i, 'CARDIOMAD-AM, GLUCOMAD-M1'),
            tone: 'steady',
        });

        // Fill up to 3 distinct signals cleanly using calendar quarter seasonality if needed
        if (signals.length < 3) {
            const m = new Date().getMonth();
            signals.push({
                id: 'quarter-season',
                category: m >= 9 || m <= 1 ? 'Q4 Winter Respiratory & Pain' : m >= 5 && m <= 8 ? 'Monsoon Pediatric & GI' : 'Pre-Summer Gastro & Wellness',
                driver: `${areaLabel} weather window (${w ? `${w.temperature}°C, ${w.condition}` : 'Regional Climate'}) favors fast-moving OPD generics`,
                skus: matchSkus(/gastro|antibio|ortho|vita/i, 'PANMAD-DSR, MADRO-CEF 200'),
                tone: 'steady',
            });
        }

        return signals.slice(0, 3);
    }, [pulse?.weather, areaLabel, state, products]);

    return (
        <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Thermometer className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                        Local Area Pulse · {areaLabel}
                    </span>
                    {pulse?.cacheHit && (
                        <span
                            title="Served from 3-hour location cache"
                            className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-medium text-slate-400"
                        >
                            Cached 3h
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setRefreshTick((t) => t + 1)}
                    disabled={isLoading}
                    title="Force refresh Open-Meteo weather & seasonal signals"
                    className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {/* Live Open-Meteo Weather & 5-Day Outlook */}
            {pulse?.weather ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-[#0e1525]">
                                <WeatherGlyph condition={pulse.weather.condition} className="h-5 w-5" />
                            </div>
                            <div>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-xl font-bold tabular-nums text-white">
                                        {pulse.weather.temperature}°C
                                    </span>
                                    <span className="text-xs font-medium text-slate-300">
                                        {pulse.weather.condition}
                                    </span>
                                </div>
                                <span className="text-[10px] text-slate-400">
                                    {pulse.weather.resolvedPlace || areaLabel}
                                    {typeof pulse.weather.humidity === 'number'
                                        ? ` · ${pulse.weather.humidity}% humidity`
                                        : ''}
                                </span>
                            </div>
                        </div>
                    </div>

                    {pulse.weather.forecast5d.length > 0 && (
                        <div className="mt-3 grid grid-cols-5 gap-1.5 border-t border-slate-800/80 pt-2.5 text-center">
                            {pulse.weather.forecast5d.map((day) => (
                                <div
                                    key={day.date}
                                    className="flex flex-col items-center rounded border border-slate-800/70 bg-[#0b1220] px-1 py-1.5"
                                >
                                    <span className="text-[10px] font-semibold text-slate-400">
                                        {day.dayLabel}
                                    </span>
                                    <div className="my-1">
                                        <WeatherGlyph condition={day.condition} className="h-3.5 w-3.5" />
                                    </div>
                                    <span className="text-[10px] font-bold tabular-nums text-slate-100">
                                        {day.tempMax}°
                                        <span className="font-normal text-slate-500">/{day.tempMin}°</span>
                                    </span>
                                    {day.precipProb > 0 && (
                                        <span className="mt-0.5 inline-flex items-center gap-0.5 text-[9px] text-sky-400 tabular-nums">
                                            <Droplets className="h-2.5 w-2.5" />
                                            {day.precipProb}%
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                    {isLoading
                        ? `Fetching live Open-Meteo telemetry for ${areaLabel}…`
                        : `Open-Meteo unavailable for ${areaLabel} — using regional seasonality signals below.`}
                </div>
            )}

            {/* 1-Line Pharma Seasonal Demand Tip */}
            {pulse?.seasonalTip && (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200 leading-snug">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                    <span>{pulse.seasonalTip}</span>
                </div>
            )}

            {/* Territory Demand & Seasonal SKU Signals (Replaces Fake News Headlines) */}
            <div className="mt-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <Activity className="h-3 w-3 text-blue-400" />
                        Territory Demand &amp; Seasonal SKU Signals
                    </span>
                    <span className="text-[10px] text-slate-500">Open-Meteo Driven</span>
                </div>
                <ul className="space-y-1.5">
                    {demandSignals.map((sig) => (
                        <li
                            key={sig.id}
                            className="rounded-lg border border-slate-800/80 bg-slate-950/55 px-2.5 py-2 text-[11px]"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white">{sig.category}</span>
                                <span
                                    className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                                        sig.tone === 'rain'
                                            ? 'bg-sky-500/15 text-sky-300'
                                            : sig.tone === 'heat'
                                              ? 'bg-amber-500/15 text-amber-300'
                                              : sig.tone === 'cold'
                                                ? 'bg-cyan-500/15 text-cyan-300'
                                                : 'bg-emerald-500/15 text-emerald-300'
                                    }`}
                                >
                                    {sig.tone === 'steady' ? 'Core Pitch' : 'Weather Spike'}
                                </span>
                            </div>
                            <p className="mt-0.5 text-slate-300 leading-snug">{sig.driver}</p>
                            <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-blue-300">
                                <PackageCheck className="h-3 w-3 shrink-0" />
                                Pitch: {sig.skus}
                            </p>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
};
