import React, { useState, useEffect, useCallback } from 'react';
import { Task } from '../../types';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { parseTaskMetadata } from '../../lib/taskMetadata';

const inputStyle = "block w-full px-3 py-2 rounded-md bg-card-bg-light dark:bg-card-bg-dark border border-border-light dark:border-border-dark text-text-primary-light dark:text-text-primary-dark transition-colors shadow-sm focus:outline-none focus:border-primary-light dark:focus:border-primary-dark focus:ring-2 focus:ring-primary-light/30 dark:focus:ring-primary-dark/30";
const btnPrimary = "px-4 py-2 font-medium text-white bg-primary-light dark:bg-primary-dark rounded-md transition-colors hover:bg-primary-hover-light dark:hover:bg-primary-hover-dark disabled:opacity-60 disabled:cursor-not-allowed";

export const CustomerTasks: React.FC<{ customerId: string; customerName?: string }> = ({ customerId, customerName }) => {
    const { getTasksForCustomer, addTask, toggleTaskComplete } = useApp();
    const { addToast } = useToast();
    const [tasks, setTasks] = useState<Task[]>([]);
    const [newTaskText, setNewTaskText] = useState('');
    const [newDueDate, setNewDueDate] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const fetchTasks = useCallback(async () => {
        try {
            const tasksData = await getTasksForCustomer(customerId);
            setTasks(tasksData);
        } catch (e) {
            addToast('Could not fetch tasks.', 'error');
        }
    }, [customerId, getTasksForCustomer, addToast]);

    useEffect(() => {
        fetchTasks();
    }, [fetchTasks]);

    const handleAddTask = async () => {
        if (!newTaskText.trim() || !newDueDate) return;
        const parsedDate = new Date(newDueDate);
        if (Number.isNaN(parsedDate.getTime())) {
            addToast('Please select a valid due date.', 'error');
            return;
        }
        setIsSubmitting(true);
        try {
            await addTask({ customerId, customerName, task: newTaskText.trim(), dueDate: parsedDate.toISOString() });
            addToast('Task added!', 'success');
            setNewTaskText('');
            setNewDueDate('');
            await fetchTasks();
        } catch (e) {
            addToast('Failed to add task.', 'error');
        } finally {
            setIsSubmitting(false);
        }
    }

    const handleToggleComplete = async (taskId: string) => {
        try {
            await toggleTaskComplete(taskId);
            await fetchTasks();
        } catch (e) {
            addToast('Failed to update task status.', 'error');
        }
    }

    return (
        <div>
            <div className="flex gap-2 mb-4">
                <input type="text" value={newTaskText} onChange={e => setNewTaskText(e.target.value)} placeholder="New task..." className={`${inputStyle} flex-grow`} />
                <input type="datetime-local" value={newDueDate} onChange={e => setNewDueDate(e.target.value)} className={inputStyle} />
                <button onClick={handleAddTask} disabled={isSubmitting} className={btnPrimary}>{isSubmitting ? 'Adding...' : 'Add'}</button>
            </div>
            <ul className="space-y-2">
                {tasks.map(task => {
                    const parsed = parseTaskMetadata(task);
                    return (
                        <li key={task.id} className="flex items-start p-2.5 bg-gray-50 dark:bg-white/5 rounded-lg border border-slate-200/70 dark:border-slate-800">
                            <input type="checkbox" checked={task.completed} onChange={() => handleToggleComplete(task.id)} className="h-4 w-4 mr-3 mt-1 cursor-pointer" />
                            <div className="flex-grow min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                                        {parsed.taskType}
                                    </span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${parsed.priority === 'High' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'}`}>
                                        {parsed.priority}
                                    </span>
                                    {parsed.assignedExecutive && (
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                            · {parsed.assignedExecutive}
                                        </span>
                                    )}
                                </div>
                                <p className={task.completed ? 'line-through text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)] text-xs' : 'text-xs font-medium'}>{parsed.title}</p>
                                <p className="text-[11px] text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)]">Due: {new Date(task.dueDate).toLocaleString('en-IN')}</p>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </div>
    )
}
