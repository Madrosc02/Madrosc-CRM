import React, { useState } from 'react';
import { ChevronLeft, Bot } from 'lucide-react';
import { cn } from '../../utils';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import { useAIActions } from '../../hooks/useAIActions';

interface RightSidebarProps {
    customer?: Customer;
    openGoals: () => void;
    openSalesHistory: () => void;
    openTasks: () => void;
    openQuickActions: () => void;
    openInvoiceModal: () => void;
    setShowAICallPrep: (show: boolean) => void;
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
    customer,
    openGoals,
    openSalesHistory,
    openTasks,
    openQuickActions,
    openInvoiceModal,
    setShowAICallPrep
}) => {
    const { invoices, tasks, remarks, customers } = useApp();
    const [isCollapsed, setIsCollapsed] = useState(true);
    const aiActions = useAIActions(customer, invoices);

    const customerPendingTasks = customer
        ? tasks.filter(t => t.customerId === customer.id && !t.completed).length
        : 0;
    const customerInvoicesCount = customer
        ? invoices.filter(i => i.customerId === customer.id).length
        : 0;

    const recentInteractions = remarks.slice(0, 5).map(r => {
        const matchedCustomer = customers.find(c => c.id === r.customerId);
        const parsedTime = new Date(r.timestamp);
        return {
            id: r.id,
            title: matchedCustomer?.firmName || matchedCustomer?.name || 'Customer',
            remark: r.remark,
            team: r.user || 'Sales Team',
            date: Number.isNaN(parsedTime.getTime()) ? '' : parsedTime.toLocaleDateString()
        };
    });

    const quickActions = [
        { icon: '📄', label: 'Upload Invoice', count: `${customerInvoicesCount} saved`, onClick: openInvoiceModal },
        { icon: '⚡', label: 'Quick Actions', count: 'Sale / Payment', onClick: openQuickActions },
        { icon: '🎯', label: 'Goals', count: 'View targets', onClick: openGoals },
        { icon: '✓', label: 'Tasks', count: `${customerPendingTasks} pending`, onClick: openTasks },
        { icon: '📈', label: 'Sales History', count: 'View ledger', onClick: openSalesHistory },
    ];

    if (isCollapsed) {
        return (
            <button
                onClick={() => setIsCollapsed(false)}
                className="fixed right-4 bottom-20 w-10 h-10 bg-purple-600 text-white rounded-full flex items-center justify-center hover:bg-purple-700 transition-all duration-300 shadow-lg hover:shadow-xl z-[90]"
                title="Expand sidebar"
            >
                <ChevronLeft className="w-5 h-5 rotate-180" />
            </button>
        );
    }

    return (
        <div className="w-72 bg-white border-l border-slate-200 p-6 overflow-y-auto flex flex-col gap-6 h-full shrink-0 relative z-[90] custom-scrollbar shadow-[-10px_0_20px_-10px_rgba(0,0,0,0.05)]">
            <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-900">Activity & Insights</h2>
                <button
                    onClick={() => setIsCollapsed(true)}
                    className="p-1 hover:bg-slate-100 rounded-lg transition-colors"
                    title="Collapse sidebar"
                >
                    <ChevronLeft className="w-5 h-5 text-slate-500" />
                </button>
            </div>

            {/* AI Recommendations */}
            <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <span className="text-lg">✨</span> AI Next Best Action
                </h3>
                <div 
                    className="space-y-3 cursor-pointer group"
                    onClick={() => setShowAICallPrep(true)}
                >
                    {aiActions.map((action, idx) => (
                        <div key={idx} className={`${action.priorityBg} border rounded-xl p-4 group-hover:shadow-md transition-shadow duration-300 relative overflow-hidden`}>
                            <div className={`absolute top-0 right-0 w-8 h-8 ${action.priorityIconBg} rounded-bl-xl flex items-center justify-center translate-x-2 -translate-y-2 group-hover:translate-x-0 group-hover:translate-y-0 transition-transform`}>
                                <Bot className={`w-3.5 h-3.5 ${action.iconColor}`} />
                            </div>
                            <p className={`text-[10px] font-black tracking-wider ${action.priorityColor} mb-2`}>{action.priority}</p>
                            <p className="text-sm font-semibold text-slate-900 leading-tight">{action.title}</p>
                            <p className="text-xs text-slate-600 mt-2">{action.desc}</p>
                            <p className="text-xs text-slate-500 mt-2 font-medium">⏰ Suggested: {action.suggested}</p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Quick Actions */}
            <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Quick Actions</h3>
                <div className="space-y-2">
                    {quickActions.map((action, index) => (
                        <div
                            key={index}
                            onClick={action.onClick}
                            className="flex items-center justify-between p-3 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 border border-transparent rounded-lg transition-colors duration-200 cursor-pointer group"
                        >
                            <div className="flex items-center gap-3">
                                <span className="text-lg w-6 text-center">{action.icon}</span>
                                <div>
                                    <p className="text-sm font-semibold text-slate-900 group-hover:text-purple-600 transition-colors">{action.label}</p>
                                    <p className="text-[10px] text-slate-500 font-medium">{action.count}</p>
                                </div>
                            </div>
                            <i className="fas fa-chevron-right text-[10px] text-slate-300 group-hover:text-purple-400 group-hover:translate-x-1 transition-all"></i>
                        </div>
                    ))}
                </div>
            </div>

            {/* Call Script */}
            <div 
                className="bg-blue-50 border border-blue-100 rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
                onClick={() => setShowAICallPrep(true)}
            >
                <h4 className="text-sm font-bold text-slate-900 flex items-center justify-between mb-3">
                    <span className="flex items-center gap-2">
                        <span className="w-6 h-6 bg-blue-500 text-white rounded flex items-center justify-center text-xs font-bold shadow-inner">📋</span>
                        Call Script
                    </span>
                    <i className="fas fa-external-link-alt text-blue-400 group-hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-all text-xs"></i>
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">Click to view AI generated talking points for this customer interaction</p>
            </div>

            {/* Interaction History */}
            <div className="flex-1 flex flex-col pb-6">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Recent Team Interactions</h3>
                <div className="space-y-2 flex-1">
                    {recentInteractions.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">No recent team interactions.</p>
                    ) : (
                        recentInteractions.map((item, index) => (
                            <div key={item.id || index} className="p-3 bg-white hover:bg-slate-50 rounded-xl transition-all duration-200 border border-slate-100 shadow-sm hover:shadow-md group">
                                <div className="flex items-center justify-between mb-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <div className="w-6 h-6 rounded-full bg-purple-100 flex items-center justify-center text-purple-600 font-bold text-[10px] shrink-0">
                                            {index + 1}
                                        </div>
                                        <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                                    </div>
                                    <span className="text-[9px] text-slate-400 font-medium group-hover:text-purple-500 shrink-0 ml-2">{item.date}</span>
                                </div>
                                <p className="text-[11px] text-slate-600 ml-8 line-clamp-2">{item.remark}</p>
                                <p className="text-[10px] font-bold text-slate-400 ml-8 mt-1 uppercase tracking-wider">{item.team}</p>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
};

