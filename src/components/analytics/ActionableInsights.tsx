import { ChevronDown, TrendingUp, AlertTriangle, Clock, AlertCircle, Phone } from 'lucide-react';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InsightCategoryData, InsightItem } from '../../hooks/useAnalyticsData';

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

function InsightCategory({ insight, expanded, onToggle, openDetailModal, onCallMode }: InsightCategoryProps & { openDetailModal: (customer: any) => void; onCallMode: (customerId: string) => void }) {
  const Icon = iconMap[insight.iconType];
  const [showAll, setShowAll] = useState(false);
  const items = insight.items || [];
  const visibleItems = showAll ? items : items.slice(0, 5);

  return (
    <div key={insight.category} className="border-b border-slate-200 last:border-b-0">
      <button
        onClick={() => onToggle(insight.category)}
        className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
      >
        <div className="flex items-center gap-3">
          {Icon && <Icon className="w-5 h-5 text-slate-600" />}
          <span className="font-semibold text-slate-900">{insight.category}</span>
          <span className={`px-2 py-1 text-xs font-bold rounded-full ${insight.badgeColor || 'bg-blue-100 text-blue-700'}`}>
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
        <div className="bg-slate-50 px-6 py-4 space-y-3">
          {visibleItems.map((item: InsightItem) => (
            <div key={item.id} className="flex items-center justify-between bg-white p-3 rounded-xl shadow-sm border border-slate-100">
              <div>
                <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                  <i className="fas fa-map-marker-alt text-slate-400"></i> {item.location}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-md tabular-nums">{item.metric}</span>
                {item.customer && (
                  <button
                    type="button"
                    onClick={() => onCallMode(item.customer!.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                    title="Open in Call Mode"
                  >
                    <Phone className="w-3 h-3" />
                    Call
                  </button>
                )}
                <button 
                  onClick={() => item.customer && openDetailModal(item.customer)}
                  className="text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 w-8 h-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer"
                  title="View Client Profile"
                >
                  <i className="fas fa-arrow-right"></i>
                </button>
              </div>
            </div>
          ))}
          {items.length > 5 && (
            <div className="text-center mt-2">
              <button
                type="button"
                onClick={() => setShowAll(prev => !prev)}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
              >
                {showAll ? 'Show top 5' : `View all ${insight.count} customers`}
              </button>
            </div>
          )}
        </div>
      ) : expanded && (
         <div className="bg-slate-50 px-6 py-4">
           <p className="text-sm text-slate-500 italic">No customers match this criteria.</p>
         </div>
      )}
    </div>
  );
}

import { useApp } from '../../contexts/AppContext';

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
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
      <div className="px-6 py-4 border-b border-slate-200">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">Actionable Insights</h3>
          <span className="text-xs text-slate-500">{data.length} categories</span>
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
            onCallMode={(customerId) => navigate(`/call-mode?customerId=${encodeURIComponent(customerId)}`)}
          />
        ))}
      </div>
    </div>
  );
};

export default ActionableInsights;