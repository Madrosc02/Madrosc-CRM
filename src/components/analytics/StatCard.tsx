import React from 'react';
import { useCountUp } from '../../hooks/useCountUp';
import { LineChart, Line, ResponsiveContainer } from 'recharts';

interface StatCardProps {
  icon: string;
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  formattedValueOverride?: string;
  gradient: string;
  trend?: 'up' | 'down' | 'neutral';
  trendValue?: string;
  className?: string;
  onClick?: () => void;
  onInfoClick?: (e: React.MouseEvent) => void;
  sparklineData?: { value: number }[];
}

const StatCard: React.FC<StatCardProps> = ({
  icon, label, value, prefix = '', suffix = '', decimals = 0, formattedValueOverride,
  gradient, trend, trendValue, className = '', onClick, onInfoClick, sparklineData
}) => {
  const animatedValue = useCountUp(value, 2000);

  const formattedValue = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(animatedValue);

  // Executive MNC color system (light & dark synchronized)
  let colorTheme = 'text-[#0F4C81] dark:text-sky-400 bg-blue-50 dark:bg-blue-950/60 ring-1 ring-blue-200/70 dark:ring-blue-500/20';
  let badgeTheme = 'text-[#0F4C81] dark:text-sky-300 bg-blue-50 dark:bg-blue-950/60 border-blue-200/70 dark:border-blue-500/25';
  let accentBar = 'bg-[#0F4C81] dark:bg-blue-500';
  let sparklineColor = '#1d4ed8';

  if (gradient.includes('emerald') || gradient.includes('teal')) {
    colorTheme = 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 ring-1 ring-emerald-200/70 dark:ring-emerald-500/20';
    badgeTheme = 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200/70 dark:border-emerald-500/25';
    accentBar = 'bg-emerald-600 dark:bg-emerald-500';
    sparklineColor = '#059669';
  } else if (gradient.includes('violet') || gradient.includes('purple')) {
    colorTheme = 'text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 ring-1 ring-sky-200/70 dark:ring-sky-500/20';
    badgeTheme = 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200/70 dark:border-sky-500/25';
    accentBar = 'bg-sky-600 dark:bg-sky-500';
    sparklineColor = '#0284c7';
  } else if (gradient.includes('rose') || gradient.includes('pink')) {
    colorTheme = 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 ring-1 ring-amber-200/70 dark:ring-amber-500/20';
    badgeTheme = 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200/70 dark:border-amber-500/25';
    accentBar = 'bg-amber-600 dark:bg-amber-500';
    sparklineColor = '#d97706';
  }

  return (
    <div
      onClick={onClick}
      className={`card-base relative overflow-hidden p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {/* Subtle corporate top hairline accent */}
      <div className={`absolute inset-x-0 top-0 h-[2px] ${accentBar} opacity-85`} />

      <div className="flex items-start justify-between mb-3 relative z-10">
        <div className={`w-9 h-9 flex items-center justify-center rounded-lg ${colorTheme}`}>
          <i className={`fas ${icon} text-sm`}></i>
        </div>

        {/* Sparkline */}
        {sparklineData && (
          <div className="w-20 h-9 pointer-events-none opacity-85">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sparklineData}>
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={sparklineColor}
                  strokeWidth={1.75}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {onInfoClick && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onInfoClick(e);
            }}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors z-20 p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-center gap-1 cursor-pointer"
            title="View Breakdown"
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider hidden sm:inline-block">Details</span>
            <i className="far fa-list-alt text-xs"></i>
          </button>
        )}
      </div>

      <div className="relative z-10 mt-1">
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.08em] mb-1.5">
          {label}
        </p>
        <h3 className="text-[26px] font-bold text-slate-900 dark:text-white mb-3 leading-none tracking-tight tabular-nums">
          {formattedValueOverride ?? `${prefix}${formattedValue}${suffix}`}
        </h3>

        {trend && (
          <div className="flex items-center">
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 border ${badgeTheme}`}>
              <i className={`fas ${trend === 'up' ? 'fa-arrow-up' : 'fa-arrow-down'} text-[8px]`}></i>
              {trendValue}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default StatCard;
