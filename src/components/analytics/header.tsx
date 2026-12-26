import React from 'react';
import { Bell, Plus, User, Settings, CheckCircle2, Clock, Search, ChevronRight, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Executive Overview',
  '/analytics': 'Enterprise Analytics',
  '/call-mode': 'Call Mode Cockpit',
  '/clients': 'Client Directory',
  '/products': 'Product Catalog',
  '/reports': 'Reports & Exports',
  '/settings': 'Workspace Settings',
  '/admin': 'Administration',
};

export function Header() {
  const { user, signOut, userRole } = useAuth();
  const { openAddCustomerModal, openCommandPalette, tasks, openDetailModal, customers, isDemoMode, toggleDemoMode } = useApp();
  const canToggleDemo = isDemoMode || user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com';
  const navigate = useNavigate();
  const location = useLocation();

  const username = user?.email?.split('@')[0] || 'User';
  const initials = username.substring(0, 2).toUpperCase();
  const pageTitle = ROUTE_TITLES[location.pathname] || 'Madrosc CRM';

  const pendingTasks = tasks.filter(t => !t.completed).slice(0, 5);
  const overdueCount = tasks.filter(t => {
    if (t.completed) return false;
    const d = new Date(t.dueDate);
    return !Number.isNaN(d.getTime()) && d < new Date();
  }).length;

  return (
    <header className="sticky top-0 z-20 bg-white/85 dark:bg-[#0B1221]/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
      {/* Left Context + Command Search */}
      <div className="flex items-center gap-6 flex-1 min-w-0">
        <div className="hidden lg:flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Madrosc</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="text-slate-900 dark:text-white font-semibold">{pageTitle}</span>
        </div>

        <div className="flex-1 max-w-md">
          <div
            className="relative cursor-pointer group"
            onClick={openCommandPalette}
          >
            <Search className="w-4 h-4 text-slate-400 group-hover:text-primary transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search accounts, products, or commands..."
              readOnly
              className="w-full pl-10 pr-14 py-2 bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-700/70 rounded-lg text-sm text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none group-hover:border-primary/40 dark:group-hover:border-blue-500/40 transition-colors cursor-pointer pointer-events-none"
            />
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 shadow-2xs pointer-events-none">
              ⌘K
            </kbd>
          </div>
        </div>
      </div>

      {/* Right Actions */}
      <div className="flex items-center gap-3 shrink-0">
        {/* Demo Mode Toggle (Super Admin only unless currently active) */}
        {canToggleDemo && (
          <button
            onClick={toggleDemoMode}
            title={isDemoMode ? 'Exit Demo Data Mode and return to live Supabase records' : 'Load isolated dummy pharma data to test all features safely'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
              isDemoMode
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                : 'bg-slate-100/90 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-primary/40 hover:text-primary dark:hover:text-blue-400'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{isDemoMode ? 'Demo Mode ON' : 'Demo Data'}</span>
          </button>
        )}

        {/* Notifications */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-600 dark:text-slate-300"
              title="Notifications & Pending Tasks"
            >
              <Bell className="w-4.5 h-4.5" />
              {overdueCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white dark:ring-[#0B1221]" />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80 bg-white dark:bg-[#0E1525] border-slate-200 dark:border-slate-800 shadow-xl">
            <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">Pending Tasks</span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400">
                {overdueCount} overdue
              </span>
            </div>
            {pendingTasks.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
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
                    className="flex flex-col items-start gap-0.5 py-2.5 px-3.5 cursor-pointer focus:bg-slate-100 dark:focus:bg-slate-800/70"
                  >
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-1">{task.task}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {cust?.firmName || task.customerName || 'Task'}
                    </span>
                  </DropdownMenuItem>
                );
              })
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Add Client CTA */}
        <Button
          onClick={openAddCustomerModal}
          className="bg-gradient-to-r from-[#0F4C81] to-[#1D4ED8] hover:from-[#0A3761] hover:to-[#1E40AF] text-white shadow-sm shadow-blue-900/20 flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Client</span>
        </Button>

        <div className="h-6 w-px bg-slate-200 dark:bg-slate-800 mx-1 hidden sm:block" />

        {/* User Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer text-left">
              <div className="w-8 h-8 bg-gradient-to-br from-[#0F4C81] to-[#2563EB] rounded-lg flex items-center justify-center text-white text-xs font-bold shadow-xs ring-1 ring-black/5 dark:ring-white/15">
                {initials}
              </div>
              <div className="hidden sm:block leading-tight">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{username}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium capitalize">
                  {userRole === 'admin' ? 'Administrator' : 'Executive'}
                </p>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-[#0E1525] border-slate-200 dark:border-slate-800 shadow-xl">
            <DropdownMenuItem onClick={() => navigate('/settings')} className="cursor-pointer">
              <User className="w-4 h-4 mr-2" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/settings')} className="cursor-pointer">
              <Settings className="w-4 h-4 mr-2" />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={signOut} className="cursor-pointer text-red-600 dark:text-red-400">
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
