import React, { useEffect, useState } from 'react';
import {
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudRain,
    ExternalLink,
    Newspaper,
    RefreshCw,
    Sparkles,
    Sun,
    Thermometer,
} from 'lucide-react';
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
    const [pulse, setPulse] = useState<AreaPulseData | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);

    const areaLabel = [city, district, state].find((v) => v && !/^unknown$/i.test(v.trim())) || 'India';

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

    return (
        <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Thermometer className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                        Local Area Pulse · {areaLabel}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => setRefreshTick((t) => t + 1)}
                    disabled={isLoading}
                    title="Refresh local weather & headlines"
                    className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {/* Weather & 5-Day Outlook */}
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
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                    {isLoading
                        ? `Fetching weather & 5-day outlook for ${areaLabel}…`
                        : `Weather telemetry offline for ${areaLabel} — showing seasonal desk guidance below.`}
                </div>
            )}

            {/* 1-Line Pharma Seasonal Demand Tip */}
            {pulse?.seasonalTip && (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200 leading-snug">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                    <span>{pulse.seasonalTip}</span>
                </div>
            )}

            {/* Top 3 Local / Healthcare Headlines */}
            <div className="mt-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <Newspaper className="h-3 w-3 text-blue-400" />
                        Local &amp; Healthcare Headlines
                    </span>
                    <span className="text-[10px] text-slate-500">
                        {pulse?.isLiveNews ? 'Live Feed' : 'Regional Brief'}
                    </span>
                </div>
                <ul className="space-y-1.5">
                    {(pulse?.news || []).slice(0, 3).map((item) => (
                        <li
                            key={item.id}
                            className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-2.5 py-2 text-[11px] hover:border-slate-700 transition-colors"
                        >
                            <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group flex items-start justify-between gap-2 text-slate-200 hover:text-blue-300"
                            >
                                <span className="line-clamp-2 leading-snug">{item.title}</span>
                                <ExternalLink className="h-3 w-3 shrink-0 text-slate-500 group-hover:text-blue-400 mt-0.5" />
                            </a>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                                <span>{item.source}</span>
                                <span>{item.time}</span>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
};
