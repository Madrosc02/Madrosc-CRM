// components/UpcomingTasks.tsx
import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNotifications } from './notifications/GlobalNotificationCenter';
import { completeSmartTask } from '../services/smartTasksApi';
import { emitScheduleUpdated, formatCallbackIst } from './common/FollowUpDateTimePicker';
import { isStrictlyAssignedToMe } from '../lib/smartTaskUtils';
import type { SmartTask } from '../types/notifications';
import TableSkeleton from './skeletons/TableSkeleton';

const TaskItem: React.FC<{ task: SmartTask; onCompleted: () => Promise<void> }> = ({ task, onCompleted }) => {
    const { customers } = useApp();
    const { user, userDisplayName } = useAuth();
    const { addToast } = useToast();
    const due = new Date(task.dueDate);
    const hasValidDate = !Number.isNaN(due.getTime());
    const isOverdue = hasValidDate && due < new Date() && !task.completed;
    const customerName =
        task.entityName ||
        task.customerName ||
        customers.find(c => c.id === task.customerId)?.firmName ||
        'Internal';

    const handleToggle = async () => {
        try {
            await completeSmartTask({
                task,
                completedByUserId: user?.id || null,
                completedByName: userDisplayName || user?.email?.split('@')[0] || 'User',
                completionNote: 'Completed from Dashboard widget',
            });
            emitScheduleUpdated();
            await onCompleted();
            addToast('Task completed!', 'success');
        } catch {
            addToast('Failed to update task.', 'error');
        }
    };

    return (
        <div className="flex items-start space-x-3 p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors">
            <input
                type="checkbox"
                checked={task.completed}
                onChange={() => void handleToggle()}
                className="mt-1 form-checkbox h-5 w-5 text-[var(--primary-light)] dark:text-[var(--primary-dark)] border-gray-300 rounded focus:ring-[var(--primary-light)] dark:focus:ring-[var(--primary-dark)] dark:bg-gray-600 dark:border-gray-500 cursor-pointer"
            />
            <div className="flex-1 min-w-0">
                <p className={`text-sm font-medium truncate ${task.completed ? 'line-through text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)]' : 'text-[var(--text-primary-light)] dark:text-[var(--text-primary-dark)]'}`}>
                    {task.title || task.task}
                </p>
                <p className="text-xs text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)] truncate">
                    For: <span className="font-semibold text-[var(--text-primary-light)] dark:text-[var(--text-primary-dark)]">{customerName}</span>
                </p>
                <p className={`text-xs font-semibold tabular-nums ${isOverdue ? 'text-red-500' : 'text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)]'}`}>
                    Due: {hasValidDate ? formatCallbackIst(task.dueDate) : 'No valid date'}
                </p>
            </div>
        </div>
    );
};


const UpcomingTasks: React.FC = () => {
    const { loading } = useApp();
    const { user, userDisplayName } = useAuth();
    const { smartTasks, refreshSmartTasks, openSmartTaskModal } = useNotifications();
    const [activeTab, setActiveTab] = useState<'overdue' | 'today' | 'upcoming'>('today');

    const myName = userDisplayName || user?.email?.split('@')[0] || '';
    const tasks = smartTasks.filter(t => isStrictlyAssignedToMe(t, user?.id, myName));

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const overdueTasks = tasks.filter(t => {
        const d = new Date(t.dueDate);
        return !t.completed && !Number.isNaN(d.getTime()) && d < todayStart;
    });
    const todayTasks = tasks.filter(t => {
        const d = new Date(t.dueDate);
        return !t.completed && !Number.isNaN(d.getTime()) && d >= todayStart && d <= todayEnd;
    });
    const upcomingTasks = tasks.filter(t => {
        const d = new Date(t.dueDate);
        return !t.completed && (Number.isNaN(d.getTime()) || d > todayEnd);
    });

    const TABS = {
        overdue: { label: 'Overdue', data: overdueTasks, color: 'border-red-500 text-red-500', badgeClass: 'bg-red-500 text-white' },
        today: { label: 'Today', data: todayTasks, color: 'border-blue-500 text-blue-500', badgeClass: 'bg-blue-500 text-white' },
        upcoming: { label: 'Upcoming', data: upcomingTasks, color: 'border-green-500 text-green-500', badgeClass: 'bg-green-500 text-white' },
    };

    const currentTasks = TABS[activeTab].data;

    return (
        <div className="card-base p-6 h-full flex flex-col">
            <div className="flex justify-between items-center mb-4">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">My Tasks &amp; Reminders</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Tasks assigned strictly to you</p>
                </div>
                <button onClick={() => openSmartTaskModal()} className="btn-primary-sm cursor-pointer">
                    <i className="fas fa-plus"></i> New
                </button>
            </div>

            <div className="border-b border-slate-200 dark:border-slate-800">
                <nav className="-mb-px flex space-x-4" aria-label="Tabs">
                    {Object.entries(TABS).map(([key, tab]) => (
                        <button
                            key={key}
                            onClick={() => setActiveTab(key as any)}
                            className={`${activeTab === key
                                ? tab.color
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 hover:border-slate-300 dark:hover:text-slate-200'
                                } whitespace-nowrap py-2 px-1 border-b-2 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors`}
                        >
                            {tab.label}
                            {tab.data.length > 0 && (
                                <span className={`px-1.5 py-0.5 text-[10px] rounded-full tabular-nums ${activeTab === key ? tab.badgeClass : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
                                    {tab.data.length}
                                </span>
                            )}
                        </button>
                    ))}
                </nav>
            </div>

            <div className="flex-grow overflow-y-auto space-y-2 mt-4 pr-1 custom-scrollbar">
                {loading ? <TableSkeleton rows={4} cols={1} /> :
                    currentTasks.length > 0 ? (
                        currentTasks.map(task => <TaskItem key={task.id} task={task} onCompleted={refreshSmartTasks} />)
                    ) : (
                        <div className="flex flex-col items-center justify-center py-10 text-center">
                            <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/40 rounded-full flex items-center justify-center mb-3">
                                <i className="fas fa-check text-2xl text-emerald-600 dark:text-emerald-400"></i>
                            </div>
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">All Caught Up</h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                No {activeTab} follow-ups queued.
                            </p>
                        </div>
                    )}
            </div>
        </div>
    );
};

export default UpcomingTasks;