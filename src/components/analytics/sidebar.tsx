import React from 'react';
import { NavLink } from 'react-router-dom';
import { BarChart3, Calendar, LogOut, Moon, Sun, Phone, Users, Package, FileText, Settings, Shield, Building2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useApp } from '../../contexts/AppContext';
import { formatWorkspaceSubtitle, getWorkspaceBranding } from '../../lib/workspace';

export function Sidebar() {
  const { signOut, userRole } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { customers, remarks } = useApp();
  const branding = getWorkspaceBranding();

  const todayStr = new Date().toDateString();
  const interactionsToday = remarks.filter(r => {
    const d = new Date(r.timestamp);
    return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
  }).length;
  const activeClients = customers.filter(c => (c.salesThisMonth || 0) > 0).length;
  const activeRate = customers.length > 0 ? Math.round((activeClients / customers.length) * 100) : 0;

  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: Calendar },
    { name: 'Analytics', path: '/analytics', icon: BarChart3 },
    { name: 'Call Mode', path: '/call-mode', icon: Phone },
    { name: 'Clients', path: '/clients', icon: Users },
    { name: 'Products', path: '/products', icon: Package },
    { name: 'Reports', path: '/reports', icon: FileText },
    { name: 'Settings', path: '/settings', icon: Settings },
    ...(userRole === 'admin' ? [{ name: 'Admin Panel', path: '/admin', icon: Shield }] : []),
  ];

  return (
    <aside className="w-[248px] bg-gradient-to-b from-[#070D19] via-[#0A1222] to-[#070C17] border-r border-slate-800/80 text-white h-screen flex flex-col px-3.5 py-4 shrink-0 relative select-none">
      {/* Subtle top corporate glow */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-blue-600/10 to-transparent" />

      {/* Corporate Brand Header */}
      <div className="relative flex items-center gap-3 mb-5 px-2 pt-1">
        <div className="w-9 h-9 bg-gradient-to-br from-[#0F4C81] to-[#2563EB] rounded-xl flex items-center justify-center shadow-lg shadow-blue-950/50 ring-1 ring-white/15">
          <Building2 className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="font-bold text-[15px] tracking-tight text-white leading-none">Madrosc</h1>
            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-400/20">
              CRM
            </span>
          </div>
          <p className="text-[10px] text-slate-400 font-medium mt-1 truncate">{formatWorkspaceSubtitle(branding)}</p>
        </div>
      </div>

      {/* Executive Telemetry Box */}
      <div className="relative mb-5 bg-slate-900/75 border border-slate-800/90 rounded-xl p-3.5 shadow-inner">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-[0.14em]">
            Live Telemetry
          </p>
          <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Sync
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-slate-950/60 border border-slate-800/70 rounded-lg px-2.5 py-2">
            <p className="text-slate-400 text-[10px] font-medium mb-1">Calls Today</p>
            <p className="text-lg font-bold text-white leading-none tabular-nums">{interactionsToday}</p>
          </div>
          <div className="bg-slate-950/60 border border-slate-800/70 rounded-lg px-2.5 py-2">
            <p className="text-slate-400 text-[10px] font-medium mb-1">Active Base</p>
            <div className="flex items-baseline gap-1">
              <p className="text-lg font-bold text-white leading-none tabular-nums">{activeRate}%</p>
              <span className="text-[9px] font-semibold text-sky-400 tabular-nums">
                {activeClients}/{customers.length}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="px-2 mb-2">
        <p className="text-[9px] font-bold text-slate-500 uppercase tracking-[0.14em]">Workspace</p>
      </div>
      <nav className="space-y-1 flex-1 overflow-y-auto custom-scrollbar pr-0.5">
        {navItems.map((item) => (
          <NavLink
            key={item.name}
            to={item.path}
            className={({ isActive }) =>
              `relative flex items-center gap-2.5 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-150 ${
                isActive
                  ? 'bg-gradient-to-r from-[#0F4C81]/90 to-[#1D4ED8]/80 text-white shadow-md shadow-blue-950/40 ring-1 ring-blue-400/25'
                  : 'hover:bg-slate-800/55 text-slate-400 hover:text-slate-100'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-sky-300" />
                )}
                <item.icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-200' : 'text-slate-400'}`} />
                <span className="text-[13px] font-medium tracking-tight">{item.name}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer Options */}
      <div className="space-y-1 border-t border-slate-800/80 pt-3 mt-2">
        <button
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-slate-400 hover:text-slate-100 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            {theme === 'light' ? <Moon className="w-4 h-4 text-sky-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
            <span className="text-[13px] font-medium">
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </span>
          </span>
          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
            {theme}
          </span>
        </button>
        <button
          onClick={signOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-red-500/10 cursor-pointer text-slate-400 hover:text-red-300 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span className="text-[13px] font-medium">Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
