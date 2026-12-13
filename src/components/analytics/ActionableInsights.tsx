import { ArrowRight, ChevronDown, TrendingUp, AlertTriangle, Clock, AlertCircle, Phone } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InsightCategoryData, InsightItem } from '../../hooks/useAnalyticsData';
import { useApp } from '../../contexts/AppContext';
import { buildPartnerCallContext } from '../../lib/analyticsHubEngine';

const iconMap = {
  TrendingUp,
  AlertTriangle,
  Clock,
  AlertCircle
};

interface InsightCategoryProps {
  insight: InsightCategoryData;
  expanded: boolean;
  onToggle: (category: string) => void;
}

function InsightCategory({ insight, expanded, onToggle, openDetailModal, onCallMode }: InsightCategoryProps & { openDetailModal: (customer: any) => void; onCallMode: (callModeUrl: string) => void }) {
  const Icon = iconMap[insight.iconType];
  const { invoices, allPayments, products } = useApp();
  const [showAll, setShowAll] = useState(false);
  const items = insight.items || [];
  const visibleItems = showAll ? items : items.slice(0, 5);

  const contextByCustomerId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildPartnerCallContext>>();
    if (!expanded) return map;
    for (const item of visibleItems) {
      if (item.customer) {
        map.set(
          item.customer.id,
          buildPartnerCallContext({
            customer: item.customer,
            invoices,
            payments: allPayments,
            products,
            source: insight.category,
          }),
        );
      }
    }
    return map;
  }, [expanded, visibleItems, invoices, allPayments, products, insight.category]);

  return (
    <div key={insight.category} className="border-b border-slate-200 dark:border-slate-800 last:border-b-0">
      <button
        type="button"
        onClick={() => onToggle(insight.category)}
        className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3">
          {Icon && <Icon className="w-5 h-5 text-slate-600 dark:text-slate-300" />}
          <span className="font-semibold text-slate-900 dark:text-slate-100">{insight.category}</span>
          <span className={`px-2 py-0.5 text-xs font-bold rounded-full ${insight.badgeColor || 'bg-blue-50 text-blue-700'}`}>
            {insight.count}
          </span>
        </div>
        <ChevronDown
          className={`w-5 h-5 text-slate-400 transition-transform ${
            expanded ? 'rotate-180' : ''
          }`}
        />
      </button>

      {expanded && items.length > 0 ? (
        <div className="bg-slate-50/70 dark:bg-slate-800/20 px-6 py-4 space-y-3">
          {visibleItems.map((item: InsightItem) => {
            const callCtx = item.customer ? contextByCustomerId.get(item.customer.id) : undefined;
            return (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-xl shadow-xs border border-slate-200/80 dark:border-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => item.customer && openDetailModal(item.customer)}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 text-left truncate cursor-pointer"
                    >
                      {item.name}
                    </button>
                    <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <i className="fas fa-map-marker-alt text-slate-400 text-[10px]"></i> {item.location}
                    </span>
                  </div>
                  {callCtx && (
                    <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-md bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-800/40 px-2.5 py-1 text-[11px] font-medium text-blue-900 dark:text-blue-200">
                      <span className="font-bold text-blue-700 dark:text-blue-300">Call Context:</span>
                      <span>{callCtx.bannerText}</span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md tabular-nums">
                    {item.metric}
                  </span>
                  {callCtx && (
                    <button
                      type="button"
                      onClick={() => onCallMode(callCtx.callModeUrl)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 transition-colors cursor-pointer"
                      title={`Launch Call Mode — ${callCtx.bannerText}`}
                    >
                      <Phone className="w-3 h-3" />
                      <span>Call Mode</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {items.length > 5 && (
            <div className="text-center mt-2">
              <button
                type="button"
                onClick={() => setShowAll(prev => !prev)}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
              >
                {showAll ? 'Show top 5' : `View all ${insight.count} customers`}
              </button>
            </div>
          )}
        </div>
      ) : expanded && (
         <div className="bg-slate-50/70 dark:bg-slate-800/20 px-6 py-4">
           <p className="text-sm text-slate-500 italic">No customers match this criteria.</p>
         </div>
      )}
    </div>
  );
}

interface ActionableInsightsProps {
  data: InsightCategoryData[];
}

const ActionableInsights: React.FC<ActionableInsightsProps> = ({ data }) => {
  const [expanded, setExpanded] = useState<string>('Engagement Opportunities');
  const { openDetailModal } = useApp();
  const navigate = useNavigate();

  const toggleExpanded = (category: string) => {
    setExpanded(expanded === category ? '' : category);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Actionable Insights</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">{data.length} categories · Direct Call Mode Bridge</span>
        </div>
      </div>

      <div>
        {data.map((insight) => (
          <InsightCategory
            key={insight.category}
            insight={insight}
            expanded={expanded === insight.category}
            onToggle={toggleExpanded}
            openDetailModal={openDetailModal}
            onCallMode={(callModeUrl) => navigate(callModeUrl)}
          />
        ))}
      </div>
    </div>
  );
};

export default ActionableInsights;