import React from 'react';
import { AlertCircle, CheckCircle2, TriangleAlert, Lightbulb } from 'lucide-react';
import { HealthScoreData, HealthAction } from '../../hooks/useAnalyticsData';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../contexts/AppContext';
import { getHealthBadgeStatus } from '../../lib/analyticsHubEngine';

interface ExecutiveSummaryProps {
  data: HealthScoreData;
}

const ExecutiveSummary: React.FC<ExecutiveSummaryProps> = ({ data }) => {
  const { score, wins, concerns, actions } = data;
  const navigate = useNavigate();
  const { setKpiFilter } = useApp();

  const maxScore = 100;
  const percentage = (score / maxScore) * 100;
  const circumference = 2 * Math.PI * 32;
  const healthBadge = getHealthBadgeStatus(score);

  const handleActionClick = (action: HealthAction) => {
    if (action.type === 'collection') {
      setKpiFilter('outstanding');
    } else if (action.type === 'churn' || action.type === 'campaign') {
      setKpiFilter('pending');
    }
    navigate('/clients');
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[20px] border border-slate-200 dark:border-slate-800 p-6 shadow-sm flex flex-col h-full">
      {/* Top Section */}
      <div className="flex items-start gap-5 mb-8">
        {/* Left: Circle Chart (clean ring without duplicate conflicting badge) */}
        <div className="flex flex-col items-center justify-start w-[100px] shrink-0">
          <div className="relative w-20 h-20">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="32" fill="none" stroke="currentColor" strokeWidth="7" className="text-slate-100 dark:text-slate-800" />
              <circle
                cx="50"
                cy="50"
                r="32"
                fill="none"
                stroke={healthBadge.strokeColor}
                strokeWidth="7"
                strokeDasharray={circumference}
                strokeDashoffset={circumference - (circumference * percentage) / 100}
                strokeLinecap="round"
                className="transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <p className="text-[22px] font-extrabold text-slate-900 dark:text-slate-100 leading-none tabular-nums">{score}</p>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">/100</p>
            </div>
          </div>
        </div>

        {/* Right: Header & Single Consistent Status Pill */}
        <div className="flex-1 pt-1">
          <div className="flex flex-wrap items-center gap-2.5 mb-2.5">
            <h3 className="text-[16px] font-bold text-slate-800 dark:text-slate-100 tracking-tight">
              Executive Summary
            </h3>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 border text-[11px] font-bold rounded-full shadow-xs ${healthBadge.pillClasses}`}
            >
              {healthBadge.tone === 'critical' ? (
                <AlertCircle className="w-3 h-3" />
              ) : healthBadge.tone === 'warning' ? (
                <TriangleAlert className="w-3 h-3" />
              ) : (
                <CheckCircle2 className="w-3 h-3" />
              )}
              {healthBadge.label}
            </span>
          </div>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed pr-4">
            Health score is{' '}
            <span className={`font-bold ${healthBadge.textColorClass}`}>
              {healthBadge.label.toLowerCase()}
            </span>{' '}
            ({score}/100). {concerns.length}{' '}
            {concerns.length === 1 ? 'concern needs' : 'concerns need'} resolution this week.
          </p>
        </div>
      </div>

      {/* Bottom Section: Columns */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-auto">
        {/* Column 1: Wins */}
        <div className="bg-blue-50/45 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/40 rounded-xl p-4 flex flex-col">
          <h4 className="text-[12px] font-bold text-blue-700 dark:text-blue-300 mb-3 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-100/80 dark:bg-blue-900/40 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            </span>
            <span className="leading-tight">This Week&apos;s Wins</span>
          </h4>
          <ul className="text-[12px] text-slate-600 dark:text-slate-300 space-y-2.5 list-none pl-3.5 flex-1">
             {wins.length > 0 ? wins.map((win, idx) => (
                <li key={idx} className="relative before:content-[''] before:w-1.5 before:h-1.5 before:bg-blue-400 before:rounded-full before:absolute before:-left-3 before:top-1.5">
                   {win}
                </li>
             )) : (
               <li className="text-slate-400 italic">No major wins this week.</li>
             )}
          </ul>
        </div>

        {/* Column 2: Concerns */}
        <div className="bg-amber-50/45 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40 rounded-xl p-4 flex flex-col">
          <h4 className="text-[12px] font-bold text-amber-800 dark:text-amber-300 mb-3 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-amber-100/80 dark:bg-amber-900/40 shrink-0">
              <TriangleAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            </span>
            <span className="leading-tight">Concerns</span>
          </h4>
          <ul className="text-[12px] text-slate-600 dark:text-slate-300 space-y-2.5 list-none pl-3.5 flex-1">
             {concerns.length > 0 ? concerns.map((concern, idx) => (
               <li key={idx} className="relative before:content-[''] before:w-1.5 before:h-1.5 before:bg-amber-400 before:rounded-full before:absolute before:-left-3 before:top-1.5">
                 {concern}
               </li>
             )) : (
               <li className="text-slate-400 italic">No major concerns.</li>
             )}
          </ul>
        </div>

        {/* Column 3: Actions */}
        <div className="bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 rounded-xl p-4 flex flex-col">
          <h4 className="text-[12px] font-bold text-slate-800 dark:text-slate-200 mb-3 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-indigo-100/80 dark:bg-indigo-900/40 shrink-0">
              <Lightbulb className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            </span>
            <span className="leading-tight">Recommended Actions</span>
          </h4>
          <ul className="text-[12px] text-slate-600 dark:text-slate-300 space-y-2.5 list-none pl-3.5 flex-1">
             {actions.length > 0 ? actions.map((action, idx) => (
                <li key={idx} className="relative before:content-[''] before:w-1.5 before:h-1.5 before:bg-indigo-400 before:rounded-full before:absolute before:-left-3 before:top-1.5">
                  <button
                    onClick={() => handleActionClick(action)}
                    className="text-left hover:text-blue-600 dark:hover:text-blue-300 hover:underline transition-colors focus:outline-none cursor-pointer"
                  >
                    {action.label}
                  </button>
                </li>
             )) : (
               <li className="text-slate-400 italic">Keep up the good work!</li>
             )}
          </ul>
        </div>
      </div>
    </div>
  );
};

export default ExecutiveSummary;
