import React from 'react';
import { BarChart3, DollarSign, Users, MapPin } from 'lucide-react';

export interface AnalyticsTabsProps {
  activeTab: string;
  setActiveTab: (tabId: string) => void;
  variant?: 'default' | 'hero';
}

const tabs = [
  {
    id: 'overview',
    label: 'Overview',
    icon: BarChart3,
    activeClass:
      'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80 shadow-xs dark:bg-[#1b2845] dark:text-blue-300 dark:ring-blue-500/35',
    inactiveClass:
      'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#141e33]',
  },
  {
    id: 'sales',
    label: 'Sales & Revenue',
    icon: DollarSign,
    activeClass:
      'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 shadow-xs dark:bg-[#1b2845] dark:text-emerald-300 dark:ring-emerald-500/35',
    inactiveClass:
      'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#141e33]',
  },
  {
    id: 'customers',
    label: 'Clients & Risk',
    icon: Users,
    activeClass:
      'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80 shadow-xs dark:bg-[#1b2845] dark:text-rose-300 dark:ring-rose-500/35',
    inactiveClass:
      'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#141e33]',
  },
  {
    id: 'territory',
    label: 'Territory & Performance',
    icon: MapPin,
    activeClass:
      'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80 shadow-xs dark:bg-[#1b2845] dark:text-indigo-300 dark:ring-indigo-500/35',
    inactiveClass:
      'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#141e33]',
  },
];

export function AnalyticsTabs({ activeTab, setActiveTab, variant = 'default' }: AnalyticsTabsProps) {
  if (variant === 'hero') {
    return (
      <div className="flex flex-wrap items-center p-1 bg-black/25 border border-white/15 rounded-xl w-fit gap-1 backdrop-blur-xs">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-white text-[#0F1E3D] shadow-sm'
                  : 'text-sky-100/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center p-1.5 bg-slate-100/85 dark:bg-[#0b1120]/90 backdrop-blur-sm border border-slate-200/80 dark:border-slate-800 rounded-xl w-fit mb-5 gap-1.5 shadow-xs">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${
              isActive ? tab.activeClass : tab.inactiveClass
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default AnalyticsTabs;
