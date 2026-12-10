import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FlaskConical, RotateCcw, ArrowLeftRight } from 'lucide-react';
import { AppSidebar } from '../crm-dashboard/app-sidebar';
import { TopBar } from '../crm-dashboard/top-bar';
import type { NavSection } from '../crm-dashboard/types';
import AIChatAssistant from '../ai/AIChatAssistant';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/analytics': 'Analytics',
  '/call-mode': 'Call Mode',
  '/clients': 'Clients',
  '/products': 'Products',
  '/reports': 'Reports',
  '/settings': 'Settings',
  '/admin': 'Admin Panel',
};

const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, userRole, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const {
    isDemoMode,
    toggleDemoMode,
    exitDemoMode,
    resetDemoData,
    searchQuery,
    setSearchQuery,
    openCommandPalette,
    tasks,
    customers,
    openDetailModal,
  } = useApp();

  const username = user?.email?.split('@')[0] || 'User';
  const pageTitle = ROUTE_TITLES[location.pathname] || 'Dashboard';

  const navSections: NavSection[] = useMemo(() => {
    const coreItems: NavSection['items'] = [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/dashboard' },
      { id: 'analytics', label: 'Analytics', icon: 'analytics', href: '/analytics' },
      { id: 'call-mode', label: 'Call Mode', icon: 'call', href: '/call-mode' },
      { id: 'clients', label: 'Clients', icon: 'clients', href: '/clients' },
      { id: 'products', label: 'Products', icon: 'products', href: '/products' },
    ];
    const opsItems: NavSection['items'] = [
      { id: 'reports', label: 'Reports', icon: 'reports', href: '/reports' },
      { id: 'settings', label: 'Settings', icon: 'settings', href: '/settings' },
      ...(userRole === 'admin'
        ? [{ id: 'admin', label: 'Admin Panel', icon: 'admin' as const, href: '/admin' }]
        : []),
    ];
    return [
      { id: 'core', label: 'Workspace', items: coreItems },
      { id: 'operations', label: 'Operations', items: opsItems },
    ];
  }, [userRole]);

  const pendingTasks = useMemo(() => tasks.filter((t) => !t.completed).slice(0, 5), [tasks]);
  const overdueCount = useMemo(
    () =>
      tasks.filter((t) => {
        if (t.completed) return false;
        const d = new Date(t.dueDate);
        return !Number.isNaN(d.getTime()) && d < new Date();
      }).length,
    [tasks],
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground font-sans">
      <AppSidebar
        workspace={{
          appName: 'Madrosc CRM',
          companyName: 'SJS Pharma · Enterprise',
          isDemo: isDemoMode,
          footerLabel: isDemoMode ? 'Demo Sandbox Active' : 'Live Supabase Workspace',
        }}
        sections={navSections}
        isMobileOpen={isMobileSidebarOpen}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSignOut={signOut}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col app-canvas">
        <TopBar
          breadcrumbs={['Workspace', pageTitle]}
          searchQuery={searchQuery}
          isDemo={isDemoMode}
          user={{
            id: user?.id || 'user',
            name: username,
            role: userRole === 'admin' ? 'Administrator' : 'Executive',
          }}
          pendingTasks={pendingTasks}
          overdueCount={overdueCount}
          customers={customers}
          onSearchChange={setSearchQuery}
          onOpenCommandPalette={openCommandPalette}
          onToggleDemo={toggleDemoMode}
          onMenuClick={() => setIsMobileSidebarOpen(true)}
          onTaskClick={(cust) => {
            if (cust) openDetailModal(cust, 'tasks');
            else navigate('/dashboard');
          }}
          onNavigateSettings={() => navigate('/settings')}
          onSignOut={signOut}
        />

        {isDemoMode && (
          <div className="bg-warning-soft border-b border-warning-border px-4 md:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-warning">
              <FlaskConical className="size-4 shrink-0" />
              <span>
                <strong>Demo Showcase Active:</strong> Exploring sample pharma data. Changes stay in this sandbox and never touch your live Supabase database.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetDemoData}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-card border border-warning-border text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <RotateCcw className="size-3" />
                Reset Sample Data
              </button>
              <button
                type="button"
                onClick={exitDemoMode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="size-3" />
                Switch to Live Data
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
          {children}
        </main>
      </div>

      <AIChatAssistant />
    </div>
  );
};

export default Layout;
