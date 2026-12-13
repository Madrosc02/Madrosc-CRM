import React, { useMemo, useState } from 'react';
import { ComposableMap, Geographies, Geography, ZoomableGroup, Marker } from 'react-simple-maps';
import { scaleLinear } from 'd3-scale';
import { Tooltip } from 'react-tooltip';
import { useApp } from '../../contexts/AppContext';
import StateProfileDrawer from './StateProfileDrawer';
import { Customer } from '../../types';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';

const INDIA_TOPO_JSON = '/india-states.json';

const PROJECTION_CONFIG = {
    scale: 1050,
    center: [78.9629, 22.5937] as [number, number],
};

type MetricType = 'revenue' | 'customers' | 'growth' | 'monopoly';

interface TerritoryHeatmapProps {
    filteredCustomers?: Customer[];
}

const STATE_CENTERS: Record<string, [number, number]> = {
    Maharashtra: [76.0, 19.5],
    Karnataka: [76.5, 14.5],
    Delhi: [77.2, 28.6],
    Gujarat: [71.5, 22.5],
    'Tamil Nadu': [79.0, 11.0],
    'Uttar Pradesh': [80.5, 27.0],
    'West Bengal': [88.0, 23.5],
    Telangana: [79.0, 17.5],
    Haryana: [76.0, 29.0],
    Rajasthan: [73.5, 26.5],
    'Andhra Pradesh': [79.7, 15.9],
    'Madhya Pradesh': [78.6, 22.9],
    Punjab: [75.3, 31.1],
    Kerala: [76.2, 10.8],
};

const TerritoryHeatmap: React.FC<TerritoryHeatmapProps> = ({ filteredCustomers }) => {
    const { customers, invoices, allPayments, products, userSettings } = useApp();
    const [activeMetric, setActiveMetric] = useState<MetricType>('revenue');
    const [hoveredState, setHoveredState] = useState<string | null>(null);
    const [selectedState, setSelectedState] = useState<string | null>(null);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);

    const activeCustomers = filteredCustomers ?? customers;

    const stateData = useMemo(() => {
        if (!activeCustomers) return {};

        const matrix = computeStateDivisionMatrix({
            customers: activeCustomers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
        });

        const data: Record<string, {
            revenue: number;
            customerCount: number;
            prevRevenue: number;
            growthPct: number;
            monopolyPct: number;
            monopolyCount: number;
            overdueExposure: number;
            customers: Customer[];
            hasAlert: boolean;
            alertMsg: string;
        }> = {};

        matrix.states.forEach((row) => {
            const monopolyPct = row.customersCount > 0 ? (row.monopolyCount / row.customersCount) * 100 : 0;
            let hasAlert = false;
            let alertMsg = '';

            if (row.growthPct < -15) {
                hasAlert = true;
                alertMsg = `Revenue dropped by ${Math.abs(row.growthPct).toFixed(1)}% vs 6mo avg.`;
            } else if (row.overdueExposure > 0) {
                hasAlert = true;
                alertMsg = `31d+ Overdue exposure: ${formatINR(row.overdueExposure)}.`;
            }

            data[row.state] = {
                revenue: row.revenue,
                customerCount: row.customersCount,
                prevRevenue: row.prevRevenue,
                growthPct: row.growthPct,
                monopolyPct,
                monopolyCount: row.monopolyCount,
                overdueExposure: row.overdueExposure,
                customers: row.customers,
                hasAlert,
                alertMsg,
            };
        });

        return data;
    }, [activeCustomers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget]);

    const colorScale = useMemo(() => {
        if (activeMetric === 'revenue') {
            const maxVal = Math.max(...Object.values(stateData).map(d => d.revenue), 1000);
            return scaleLinear<string>().domain([0, maxVal]).range(['#EEF2FF', '#312E81']);
        }
        if (activeMetric === 'customers') {
            const maxVal = Math.max(...Object.values(stateData).map(d => d.customerCount), 5);
            return scaleLinear<string>().domain([0, maxVal]).range(['#ECFEFF', '#083344']);
        }
        if (activeMetric === 'monopoly') {
            return scaleLinear<string>().domain([0, 50, 100]).range(['#FEF3C7', '#D97706', '#065F46']);
        }
        const growths = Object.values(stateData).map(d => d.growthPct);
        const maxVal = Math.max(...growths, 1);
        const minVal = Math.min(...growths, -1);
        return scaleLinear<string>().domain([minVal, 0, maxVal]).range(['#7F1D1D', '#F8FAFC', '#064E3B']);
    }, [stateData, activeMetric]);

    const handleStateClick = (stateName: string) => {
        const matchedKey = Object.keys(stateData).find(k => k.toLowerCase() === stateName.toLowerCase());
        if (matchedKey && stateData[matchedKey]?.customerCount > 0) {
            setSelectedState(matchedKey);
            setIsDrawerOpen(true);
        }
    };

    const getHoveredEntry = (name: string | null) => {
        if (!name) return null;
        if (stateData[name]) return stateData[name];
        const key = Object.keys(stateData).find(k => k.toLowerCase() === name.toLowerCase());
        return key ? stateData[key] : null;
    };

    const hoveredEntry = getHoveredEntry(hoveredState);

    return (
        <>
            <div className="card-base p-0 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 flex flex-col h-[550px] shadow-sm relative overflow-hidden group">
                {/* Header Section */}
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-start gap-3 z-10 bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm">
                    <div>
                        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                            Territory Intelligence
                            <span className="bg-indigo-100/80 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300 text-[9px] px-2 py-0.5 rounded-full uppercase font-black tracking-widest shadow-sm">PCD Network</span>
                        </h3>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                            Geographic revenue & franchise partner concentration
                        </p>
                    </div>

                    <div className="flex bg-slate-100/80 dark:bg-slate-800/80 p-1 rounded-xl shadow-inner border border-slate-200/50 dark:border-slate-700/50 backdrop-blur-md">
                        {(['revenue', 'customers', 'growth', 'monopoly'] as const).map(m => (
                            <button
                                key={m}
                                onClick={() => setActiveMetric(m)}
                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all duration-300 ${activeMetric === m ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400 scale-100' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 scale-95 hover:scale-100'}`}
                            >
                                {m === 'monopoly' ? 'Monopoly' : m === 'customers' ? 'Partners' : m.charAt(0).toUpperCase() + m.slice(1)}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Map Container */}
                <div className="flex-1 relative bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-slate-50 to-slate-100 dark:from-slate-800/40 dark:to-slate-900 overflow-hidden">
                    <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9InJnYmEoMTUwLCAxNTAsIDE1MCwgMC4xKSIvPjwvc3ZnPg==')] z-0 opacity-50 dark:opacity-20"></div>

                    {activeMetric === 'monopoly' && (
                        <div className="absolute bottom-6 left-6 z-10 bg-white/90 dark:bg-slate-800/90 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl p-3 shadow-lg flex items-center gap-3">
                            <span className="font-bold text-xs text-slate-700 dark:text-slate-300 tracking-wide">MONOPOLY SHARE:</span>
                            <div className="flex gap-1 items-center">
                                <div className="w-5 h-5 bg-[#FEF3C7] rounded-md border border-slate-300/50"></div>
                                <span className="text-[10px] text-slate-500 font-medium mr-1">Low</span>
                                <div className="w-5 h-5 bg-[#D97706] rounded-md border border-slate-300/50"></div>
                                <div className="w-5 h-5 bg-[#065F46] rounded-md border border-slate-300/50"></div>
                                <span className="text-[10px] text-slate-500 font-medium ml-1">High</span>
                            </div>
                        </div>
                    )}

                    <ComposableMap
                        projection="geoMercator"
                        projectionConfig={PROJECTION_CONFIG}
                        className="w-full h-full outline-none drop-shadow-2xl z-10 relative"
                    >
                        <ZoomableGroup center={[78.9629, 22.5937]} zoom={1.3}>
                            <Geographies geography={INDIA_TOPO_JSON}>
                                {({ geographies }) =>
                                    geographies.map((geo) => {
                                        const stateName = geo.properties?.NAME_1 || geo.properties?.name || '';
                                        if (!stateName) return null;
                                        const cur = stateData[stateName] || Object.entries(stateData).find(([k]) => k.toLowerCase() === stateName.toLowerCase())?.[1] || null;
                                        const hasData = Boolean(cur && cur.customerCount > 0);

                                        let val = 0;
                                        if (cur) {
                                            if (activeMetric === 'revenue') val = cur.revenue;
                                            else if (activeMetric === 'customers') val = cur.customerCount;
                                            else if (activeMetric === 'monopoly') val = cur.monopolyPct;
                                            else val = cur.growthPct;
                                        }

                                        const fill = hasData ? colorScale(val) : '#E2E8F0';

                                        return (
                                            <Geography
                                                key={geo.rsmKey}
                                                geography={geo}
                                                fill={fill}
                                                stroke="#CBD5E1"
                                                strokeWidth={0.5}
                                                style={{
                                                    default: { outline: 'none', transition: 'all 250ms' },
                                                    hover: { fill: hasData ? '#F59E0B' : fill, outline: 'none', cursor: hasData ? 'pointer' : 'default', opacity: hasData ? 1 : 0.8 },
                                                    pressed: { outline: 'none' },
                                                }}
                                                onClick={() => hasData && handleStateClick(stateName)}
                                                onMouseEnter={() => {
                                                    if (hasData) setHoveredState(stateName);
                                                }}
                                                onMouseLeave={() => setHoveredState(null)}
                                                data-tooltip-id="map-tooltip"
                                            />
                                        );
                                    })
                                }
                            </Geographies>

                            {Object.entries(stateData).map(([state, data]) => {
                                if (data.hasAlert && STATE_CENTERS[state]) {
                                    return (
                                        <Marker key={`${state}-alert`} coordinates={STATE_CENTERS[state]}>
                                            <g
                                                transform="translate(-12, -24)"
                                                className="cursor-pointer"
                                                onClick={() => handleStateClick(state)}
                                                onMouseEnter={() => setHoveredState(state)}
                                                onMouseLeave={() => setHoveredState(null)}
                                                data-tooltip-id="map-tooltip"
                                            >
                                                <circle cx="12" cy="12" r="14" fill="#EF4444" opacity="0.3" className="animate-ping" />
                                                <circle cx="12" cy="12" r="10" fill="#EF4444" className="drop-shadow-md" />
                                                <path d="M12 8v4" stroke="white" strokeWidth="2" strokeLinecap="round" />
                                                <path d="M12 16h.01" stroke="white" strokeWidth="2" strokeLinecap="round" />
                                            </g>
                                        </Marker>
                                    );
                                }
                                return null;
                            })}
                        </ZoomableGroup>
                    </ComposableMap>

                    <Tooltip
                        id="map-tooltip"
                        isOpen={!!hoveredState}
                        className="!bg-slate-900/95 !backdrop-blur-xl !p-5 !rounded-2xl !shadow-2xl z-50 !border !border-slate-700/50 !transition-all !duration-200"
                    >
                        {hoveredState && hoveredEntry && (
                            <div className="min-w-[230px]">
                                <h4 className="font-bold text-white mb-3 pb-3 border-b border-slate-700/50 flex justify-between items-center text-base">
                                    {hoveredState}
                                    {hoveredEntry.hasAlert && (
                                        <div className="bg-red-500/20 px-2 py-0.5 rounded text-[10px] text-red-400 font-black uppercase tracking-wider animate-pulse border border-red-500/30">
                                            Alert
                                        </div>
                                    )}
                                </h4>
                                <div className="space-y-3">
                                    {hoveredEntry.hasAlert && (
                                        <div className="bg-red-500/10 border-l-2 border-red-500 text-red-300 text-xs p-2 rounded-r bg-gradient-to-r from-red-500/10 to-transparent mb-4 font-medium leading-relaxed">
                                            {hoveredEntry.alertMsg}
                                        </div>
                                    )}
                                    <div className="flex justify-between items-end gap-6 text-sm">
                                        <span className="text-slate-400 font-medium">Revenue (MTD)</span>
                                        <span className="font-mono text-emerald-400 font-bold text-base leading-none">{formatINR(hoveredEntry.revenue)}</span>
                                    </div>
                                    <div className="flex justify-between items-end gap-6 text-sm">
                                        <span className="text-slate-400 font-medium">Franchise Partners</span>
                                        <span className="font-mono text-white font-bold leading-none">{hoveredEntry.customerCount}</span>
                                    </div>
                                    <div className="flex justify-between items-end gap-6 text-sm">
                                        <span className="text-slate-400 font-medium">Overdue (31d+)</span>
                                        <span className="font-mono text-amber-300 font-bold leading-none">{formatINR(hoveredEntry.overdueExposure)}</span>
                                    </div>

                                    <div className="pt-3 mt-3 border-t border-slate-800">
                                        <div className="flex justify-between items-end gap-6 text-sm mb-1">
                                            <span className="text-slate-400 font-medium">Monopoly Share</span>
                                            <span className="font-mono text-indigo-300 font-bold leading-none">{hoveredEntry.monopolyPct.toFixed(0)}%</span>
                                        </div>
                                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                            <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${hoveredEntry.monopolyPct}%` }}></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </Tooltip>
                </div>
            </div>

            <StateProfileDrawer
                isOpen={isDrawerOpen}
                onClose={() => setIsDrawerOpen(false)}
                stateName={selectedState}
                customers={selectedState ? (stateData[selectedState]?.customers || []) : []}
            />
        </>
    );
};

export default TerritoryHeatmap;
