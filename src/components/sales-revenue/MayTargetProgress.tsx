'use client';

import { useMemo } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computeUnifiedPeriodMetrics } from '../../lib/analyticsHubEngine';
import { formatLakhs } from '../../lib/currencyFormat';

export default function MayTargetProgress() {
  const { customers, sales, invoices, userSettings, analyticsFilters } = useApp();

  const { achieved, actual, target, isOnTrack } = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers: customers,
      scopedCustomers: customers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    const pct = Math.min(100, Math.round(unified.targetAchievementPct));
    return {
      achieved: pct,
      actual: unified.mtdBilledRevenue,
      target: unified.monthlyTarget,
      isOnTrack: unified.targetAchievementPct >= 80,
    };
  }, [customers, sales, invoices, userSettings, analyticsFilters.dateRange]);

  const monthLabel = new Date().toLocaleString('en-US', { month: 'long' });
  const circumference = 2 * Math.PI * 45;
  const strokeDashoffset = circumference - (achieved / 100) * circumference;

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">{monthLabel} Target Progress</h3>
      <p className="text-sm text-muted-foreground mb-6">Current month achievement</p>

      <div className="flex flex-col items-center justify-center py-8">
        <div className="relative w-48 h-48 flex items-center justify-center">
          <svg className="absolute w-full h-full" viewBox="0 0 120 120">
            <circle
              cx="60"
              cy="60"
              r="45"
              fill="none"
              stroke="var(--border)"
              strokeWidth="8"
            />
            <circle
              cx="60"
              cy="60"
              r="45"
              fill="none"
              stroke={isOnTrack ? '#10B981' : '#F59E0B'}
              strokeWidth="8"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              className="transition-all duration-500"
              style={{ transform: 'rotate(-90deg)', transformOrigin: '60px 60px' }}
            />
          </svg>
          <div className="text-center">
            <p className="text-4xl font-bold text-foreground tabular-nums">{achieved}%</p>
            <p className="text-sm text-muted-foreground mt-2">Achieved</p>
          </div>
        </div>
      </div>

      <div className="mt-6 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Achievement</span>
          <span className="text-sm font-semibold text-foreground tabular-nums">{formatLakhs(actual)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Target</span>
          <span className="text-sm font-semibold text-foreground tabular-nums">{formatLakhs(target)}</span>
        </div>
      </div>

      <div className={`mt-4 flex items-center gap-2 text-sm font-medium ${isOnTrack ? 'text-emerald-600' : 'text-orange-600'}`}>
        {isOnTrack ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
        {isOnTrack ? 'On Track' : 'At Risk'}
      </div>
    </div>
  );
}
