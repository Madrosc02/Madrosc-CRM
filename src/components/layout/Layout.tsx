import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppSidebar } from '../crm-dashboard/app-sidebar';
import { TopBar } from '../crm-dashboard/top-bar';
import type { NavSection } from '../crm-dashboard/types';
import AIChatAssistant from '../ai/AIChatAssistant';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useTheme } from '../../contexts/ThemeContext';
import { useNotifications } from '../notifications/GlobalNotificationCenter';
import {
  formatWorkspaceSubtitle,
  getOverdueFollowUpDays,
  getWorkspaceBranding,
  WORKSPACE_UPDATED_EVENT,
  type WorkspaceBranding,
} from '../../lib/workspace';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/analytics': 'Analytics',
  '/call-mode': 'Call Mode',
  '/tasks': 'Tasks',
  '/activity': 'Activity Monitor',
  '/clients': 'Clients',
  '/ledger': 'Party Ledger',
  '/marg-sync': 'Marg Daily Sync',
  '/purchase': 'Purchase Control Tower',
  '/purchase/vendors': 'Vendors & Approvals',
  '/products': 'Products',
  '/reports': 'Reports',
  '/settings': 'Settings',
  '/admin': 'Admin Panel',
};

const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [branding, setBranding] = useState<WorkspaceBranding>(() => getWorkspaceBranding());
  const location = useLocation();
  const navigate = useNavigate();
  const isCallModeRoute = location.pathname === '/call-mode';

  // Auto-collapse sidebar to 64px Focus Rail on Call Mode for < 1440px laptops
  const [isRailCollapsed, setIsRailCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/call-mode' && window.innerWidth < 1440;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isCallModeRoute && window.innerWidth < 1440) {
      setIsRailCollapsed(true);
    } else if (!isCallModeRoute) {
      setIsRailCollapsed(false);
    }
  }, [isCallModeRoute]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty(
      '--crm-sidebar-w',
      isRailCollapsed ? '4rem' : '15rem',
    );
  }, [isRailCollapsed]);

  useEffect(() => {
    const syncBranding = () => setBranding(getWorkspaceBranding());
    window.addEventListener(WORKSPACE_UPDATED_EVENT, syncBranding);
    window.addEventListener('storage', syncBranding);
    return () => {
      window.removeEventListener(WORKSPACE_UPDATED_EVENT, syncBranding);
      window.removeEventListener('storage', syncBranding);
    };
  }, []);
  const { user, userRole, workspaceAccess, selectWorkspace, signOut } = useAuth();
  const { canViewModule, hasAuthority, hasPurchaseAccess, isSuperAdmin } = useUserPermissions();
  const { theme, toggleTheme } = useTheme();
  const { myPendingBadgeCount } = useNotifications();
  const {
    isDemoMode,
    toggleDemoMode,
    resetDemoData,
    searchQuery,
    setSearchQuery,
    openCommandPalette,
    tasks,
    customers,
    openDetailModal,
  } = useApp();

  const username = user?.email?.split('@')[0] || 'User';
  const pageTitle = location.pathname.startsWith('/ledger')
    ? 'Party Ledger'
    : ROUTE_TITLES[location.pathname] || 'Dashboard';
  const isAnalyticsRoute = location.pathname === '/analytics';
  const isOverflowContainedRoute =
    isAnalyticsRoute ||
    location.pathname === '/clients' ||
    location.pathname.startsWith('/ledger') ||
    location.pathname === '/products' ||
    location.pathname === '/reports';

  const navSections: NavSection[] = useMemo(() => {
    const coreItems: NavSection['items'] = [
      ...(canViewModule('dashboard')
        ? [{ id: 'dashboard', label: 'Dashboard', icon: 'dashboard' as const, href: '/dashboard' }]
        : []),
      ...(canViewModule('analytics')
        ? [{ id: 'analytics', label: 'Analytics', icon: 'analytics' as const, href: '/analytics' }]
        : []),
      ...(canViewModule('call_mode')
        ? [{ id: 'call-mode', label: 'Call Mode', icon: 'call' as const, href: '/call-mode' }]
        : []),
      {
        id: 'tasks',
        label: 'Tasks',
        icon: 'tasks' as const,
        href: '/tasks',
        badge: myPendingBadgeCount > 0 ? myPendingBadgeCount : undefined,
      },
      ...(canViewModule('clients')
        ? [{ id: 'clients', label: 'Clients', icon: 'clients' as const, href: '/clients' }]
        : []),
      ...(canViewModule('party_ledger')
        ? [{ id: 'ledger', label: 'Party Ledger', icon: 'ledger' as const, href: '/ledger' }]
        : []),
      ...(canViewModule('products')
        ? [{ id: 'products', label: 'Products', icon: 'products' as const, href: '/products' }]
        : []),
    ];
    const opsItems: NavSection['items'] = [
      ...(hasPurchaseAccess
        ? [
            {
              id: 'purchase',
              label: 'Purchase',
              icon: 'purchase' as const,
              href: '/purchase',
              children: [
                {
                  id: 'purchase-orders',
                  label: 'Orders & Dashboard',
                  href: '/purchase',
                },
                {
                  id: 'purchase-vendors',
                  label: 'Vendors & Approvals',
                  href: '/purchase/vendors',
                },
              ],
            },
          ]
        : []),
      ...(isSuperAdmin || hasAuthority('can_upload_marg_ledger') || canViewModule('marg_daily_sync')
        ? [{ id: 'marg-sync', label: 'Marg Daily Sync', icon: 'sync' as const, href: '/marg-sync' }]
        : []),
      ...(isSuperAdmin || userRole === 'manager'
        ? [{ id: 'activity', label: 'Activity Monitor', icon: 'activity' as const, href: '/activity' }]
        : []),
      ...(canViewModule('reports')
        ? [{ id: 'reports', label: 'Reports', icon: 'reports' as const, href: '/reports' }]
        : []),
      ...(canViewModule('settings')
        ? [{ id: 'settings', label: 'Settings', icon: 'settings' as const, href: '/settings' }]
        : []),
      ...(isSuperAdmin || canViewModule('admin_panel')
        ? [{ id: 'admin', label: 'Admin Panel', icon: 'admin' as const, href: '/admin' }]
        : []),
    ];
    return [
      { id: 'core', label: 'Workspace', items: coreItems },
      { id: 'operations', label: 'Operations', items: opsItems },
    ];
  }, [canViewModule, hasAuthority, hasPurchaseAccess, isSuperAdmin, myPendingBadgeCount]);

  const pendingTasks = useMemo(() => tasks.filter((t) => !t.completed).slice(0, 5), [tasks]);
  const overdueCount = useMemo(
    () => tasks.filter((t) => !t.completed && getOverdueFollowUpDays(t.dueDate) > 0).length,
    [tasks],
  );

  return (
    <div className={isOverflowContainedRoute ? 'flex min-h-dvh w-full max-w-full overflow-x-clip bg-background text-foreground font-sans' : 'flex min-h-dvh bg-background text-foreground font-sans'}>
      <AppSidebar
        workspace={{
          appName: branding.appName,
          companyName: formatWorkspaceSubtitle(branding),
          isDemo: isDemoMode,
          footerLabel: isDemoMode ? 'Demo Sandbox Active' : 'Live Supabase Workspace',
        }}
        sections={navSections}
        isMobileOpen={isMobileSidebarOpen}
        isCollapsed={isRailCollapsed}
        onToggleCollapse={() => setIsRailCollapsed((v) => !v)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSignOut={signOut}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      <div className={isOverflowContainedRoute ? 'flex min-w-0 w-full max-w-full flex-1 flex-col app-canvas overflow-x-clip' : 'flex min-w-0 flex-1 flex-col app-canvas'}>
        <div className={isOverflowContainedRoute ? 'sticky top-0 z-50 w-full max-w-full min-w-0 bg-card' : undefined}>
          <TopBar
            breadcrumbs={['Workspace', pageTitle]}
            searchQuery={searchQuery}
            isDemo={isDemoMode}
            canToggleDemo={user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com'}
            canSwitchWorkspace={workspaceAccess === 'both'}
            currentWorkspace="partner_crm"
            onSwitchWorkspace={() => {
              selectWorkspace('leads_acquisition');
              navigate('/leads/call-mode');
            }}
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
            onResetDemo={resetDemoData}
            onMenuClick={() => setIsMobileSidebarOpen(true)}
            onTaskClick={(cust) => {
              if (cust) openDetailModal(cust, 'tasks');
              else navigate('/dashboard');
            }}
            onNavigateSettings={() => navigate('/settings')}
            onSignOut={signOut}
          />
        </div>

        <main
          className={
            isOverflowContainedRoute
              ? 'mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col gap-5 px-4 py-5 md:px-6 md:py-6 overflow-x-clip'
              : 'mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 md:px-6 md:py-6'
          }
        >
          {children}
        </main>
      </div>

      <AIChatAssistant />
    </div>
  );
};

export default Layout;
