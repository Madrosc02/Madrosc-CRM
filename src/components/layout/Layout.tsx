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
  '/proforma': 'Proforma Invoice',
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
  const isProformaRoute = location.pathname === '/proforma';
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
      ...(canViewModule('clients') || canViewModule('call_mode') || hasAuthority('can_generate_proforma')
        ? [{ id: 'proforma', label: 'Proforma Invoice', icon: 'proforma' as const, href: '/proforma' }]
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
      ...(isSuperAdmin || userRole === 'admin'
        ? [{ id: 'admin', label: 'Admin Panel', icon: 'admin' as const, href: '/admin' }]
        : []),
    ];
    return [
      { id: 'core', label: 'Workspace', items: coreItems },
      { id: 'operations', label: 'Operations', items: opsItems },
    ];
  }, [canViewModule, hasAuthority, hasPurchaseAccess, isSuperAdmin, userRole, myPendingBadgeCount]);

  const pendingTasks = useMemo(() => tasks.filter((t) => !t.completed).slice(0, 5), [tasks]);
  const overdueCount = useMemo(
    () => tasks.filter((t) => !t.completed && getOverdueFollowUpDays(t.dueDate) > 0).length,
    [tasks],
  );

  return (
    <div className="relative flex h-dvh w-full max-w-full overflow-hidden bg-background text-foreground font-sans">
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

      <div className="flex min-w-0 min-h-0 flex-1 flex-col app-canvas overflow-hidden">
        <div className="shrink-0 z-30 w-full max-w-full min-w-0 bg-card">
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

        <div className="relative flex-1 min-h-0 overflow-y-auto overflow-x-clip">
          <main
            className={
              isProformaRoute
                ? 'mx-auto flex w-full max-w-[1640px] min-w-0 flex-col gap-3 px-3 pt-3 pb-4 md:px-5 md:pt-4'
                : isOverflowContainedRoute
                  ? 'mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 px-4 pt-4 pb-8 md:px-6 md:pt-5 overflow-x-clip'
                  : 'mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4 px-4 pt-4 pb-8 md:px-6 md:pt-5'
            }
          >
            {children}
          </main>
        </div>
      </div>

      <AIChatAssistant />
    </div>
  );
};

export default Layout;
