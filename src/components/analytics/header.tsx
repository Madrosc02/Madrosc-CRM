import React from 'react';
import { Bell, Plus, User, Settings, CheckCircle2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import { useNavigate } from 'react-router-dom';

export function Header() {
  const { user, signOut, userRole } = useAuth();
  const { openAddCustomerModal, openCommandPalette, tasks, openDetailModal, customers } = useApp();
  const navigate = useNavigate();

  const username = user?.email?.split('@')[0] || 'User';
  const initials = username.substring(0, 2).toUpperCase();

  const pendingTasks = tasks.filter(t => !t.completed).slice(0, 5);
  const overdueCount = tasks.filter(t => {
    if (t.completed) return false;
    const d = new Date(t.dueDate);
    return !Number.isNaN(d.getTime()) && d < new Date();
  }).length;

  return (
    <header className="bg-white border-b border-slate-200 px-8 py-4 flex items-center justify-between">
      {/* Search */}
      <div className="flex-1 max-w-md">
        <div 
          className="relative cursor-text"
          onClick={openCommandPalette}
        >
          <input
            type="text"
            placeholder="Search or press ⌘K"
            readOnly
            className="w-full px-4 py-2 bg-slate-100 rounded-lg text-sm placeholder-slate-500 focus:outline-none focus:bg-white focus:border border-slate-300 cursor-text pointer-events-none"
          />
          <kbd className="absolute right-3 top-1/2 -translate-y-1/2 text-xs bg-white px-2 py-1 rounded border border-slate-200 pointer-events-none">
            ⌘K
          </kbd>
        </div>
      </div>

      {/* Right Section */}
      <div className="flex items-center gap-4 ml-8">
        {/* Notification */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" title="Notifications & Pending Tasks">
              <Bell className="w-5 h-5" />
              {overdueCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full"></span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Pending Tasks</span>
              <span className="text-[11px] font-semibold text-indigo-600">{overdueCount} overdue</span>
            </div>
            {pendingTasks.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" /> All caught up!
              </div>
            ) : (
              pendingTasks.map(task => {
                const cust = customers.find(c => c.id === task.customerId);
                return (
                  <DropdownMenuItem
                    key={task.id}
                    onClick={() => {
                      if (cust) openDetailModal(cust, 'tasks');
                      else navigate('/dashboard');
                    }}
                    className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                  >
                    <span className="text-xs font-semibold text-slate-800 line-clamp-1">{task.task}</span>
                    <span className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {cust?.firmName || task.customerName || 'Task'}
                    </span>
                  </DropdownMenuItem>
                );
              })
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Add Client Button */}
        <Button 
          onClick={openAddCustomerModal}
          className="bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Add Client
        </Button>

        {/* User Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full">
              <div className="w-8 h-8 bg-indigo-600 rounded-full flex items-center justify-center text-white text-sm font-semibold">
                {initials}
              </div>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => navigate('/settings')}>
              <User className="w-4 h-4 mr-2" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/settings')}>
              <Settings className="w-4 h-4 mr-2" />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={signOut}>Logout</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="text-sm">
          <p className="font-semibold text-slate-900">{username}</p>
          <p className="text-xs text-slate-500">{userRole === 'admin' ? 'Admin' : 'User'}</p>
        </div>
      </div>
    </header>
  );
}
