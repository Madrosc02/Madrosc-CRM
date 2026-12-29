import React, { useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CheckSquare,
  ChevronDown,
  FileSpreadsheet,
  FlaskConical,
  FolderKanban,
  Layers,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  RotateCcw,
  Search,
  Settings2,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useTheme } from '../../contexts/ThemeContext';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { getSlaStatus } from '../../lib/leadsEngine';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { GrowthCommandBar } from './GrowthCommandBar';
import { NotificationBellDropdown, useNotifications } from '../notifications/GlobalNotificationCenter';

const ROUTE_TITLES: Record<string, string> = {
  '/leads/dashboard': 'Acquisition Command',
  '/leads/call-mode': 'Acquisition Call Mode',
  '/leads/tasks': 'Tasks',
  '/leads/activity': 'Activity Monitor',
  '/leads/proforma': 'Proforma Invoice Generator',
  '/leads/pipeline': 'Leads & Pipeline Hub',
  '/leads/sequences': 'Smart Sequences',
  '/leads/analytics': 'Acquisition Analytics',
  '/leads/territory': 'Territory Whitespace War-Room',
  '/leads/samples': 'Sample Kit & Courier Tracker',
  '/leads/catalog': 'Product Pitch Catalog',
  '/leads/vault': 'Brand & Collateral Vault',
  '/leads/intelligence': 'Lead Intelligence Hub',
};

const ROUTE_TITLES_SHORT: Record<string, string> = {
  '/leads/dashboard': 'Command',
  '/leads/call-mode': 'Call Mode',
  '/leads/tasks': 'Tasks',
  '/leads/activity': 'Activity',
  '/leads/proforma': 'Proforma',
  '/leads/pipeline': 'Pipeline',
  '/leads/sequences': 'Sequences',
  '/leads/analytics': 'Analytics',
  '/leads/territory': 'Territory',
  '/leads/samples': 'Samples',
  '/leads/catalog': 'Catalog',
  '/leads/vault': 'Vault',
  '/leads/intelligence': 'Intelligence',
};

export const AcquisitionLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const isCallModeRoute = location.pathname === '/leads/call-mode';

  // Auto-collapse sidebar to 64px Focus Rail on Call Mode for < 1440px laptops
  const [isRailCollapsed, setIsRailCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/leads/call-mode' && window.innerWidth < 1440;
  });

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isCallModeRoute && window.innerWidth < 1440) {
      setIsRailCollapsed(true);
    } else if (!isCallModeRoute) {
      setIsRailCollapsed(false);
    }
  }, [isCallModeRoute]);

  const { user, userDisplayName, enterpriseRole, workspaceAccess, selectWorkspace, signOut } = useAuth();
  const { canViewModule, isSuperAdmin } = useUserPermissions();
  const { theme, toggleTheme } = useTheme();
  const { isDemoMode, toggleDemoMode, resetDemoData } = useApp();
  const { leads } = useLeads();
  const { addToast } = useToast();
  const { myPendingBadgeCount } = useNotifications();

  const urgentLeadsCount = useMemo(
    () =>
      leads.filter((l) => {
        if (l.stage === 'Converted' || l.stage === 'Lost') return false;
        const sla = getSlaStatus(l);
        return l.stage === 'New' || sla.isDueToday || sla.isSlaBreached;
      }).length,
    [leads],
  );

  const navItems = [
    ...(canViewModule('leads_dashboard')
      ? [{ path: '/leads/dashboard', label: 'Acquisition Command', icon: LayoutGrid }]
      : []),
    ...(canViewModule('leads_call_mode')
      ? [
          {
            path: '/leads/call-mode',
            label: 'Acquisition Call Mode',
            icon: PhoneCall,
            badge: urgentLeadsCount > 0 ? urgentLeadsCount : undefined,
          },
        ]
      : []),
    {
      path: '/leads/tasks',
      label: 'Tasks',
      icon: CheckSquare,
      badge: myPendingBadgeCount > 0 ? myPendingBadgeCount : undefined,
    },
    ...(canViewModule('leads_proforma')
      ? [{ path: '/leads/proforma', label: 'Proforma Builder', icon: FileSpreadsheet }]
      : []),
    ...(canViewModule('leads_pipeline')
      ? [{ path: '/leads/pipeline', label: 'Leads & Pipeline Hub', icon: Target }]
      : []),
    ...(canViewModule('leads_pipeline')
      ? [{ path: '/leads/sequences', label: 'Smart Sequences', icon: Layers }]
      : []),
    ...(canViewModule('leads_analytics')
      ? [{ path: '/leads/analytics', label: 'Acquisition Analytics', icon: BarChart3 }]
      : []),
    ...(canViewModule('leads_territory')
      ? [{ path: '/leads/territory', label: 'Territory Radar', icon: MapPin }]
      : []),
    ...(canViewModule('leads_vault')
      ? [{ path: '/leads/vault', label: 'Collateral Vault', icon: FolderKanban }]
      : []),
    ...(canViewModule('leads_samples')
      ? [{ path: '/leads/samples', label: 'Sample Kit Tracker', icon: Package }]
      : []),
    ...(canViewModule('leads_catalog')
      ? [{ path: '/leads/catalog', label: 'Product Pitch Catalog', icon: BookOpen }]
      : []),
    ...(isSuperAdmin || enterpriseRole === 'sales_manager'
      ? [{ path: '/leads/activity', label: 'Activity Monitor', icon: Activity }]
      : []),
    ...((user?.email || '').trim().toLowerCase() === 'mirmehrajahmad31@gmail.com'
      ? [{ path: '/leads/intelligence', label: 'Lead Intelligence', icon: BarChart3 }]
      : []),
  ];

  const pageTitle = ROUTE_TITLES[location.pathname] || 'Growth & Acquisition';
  const shortPageTitle = ROUTE_TITLES_SHORT[location.pathname] || pageTitle;
  const username = userDisplayName || user?.email?.split('@')[0] || 'Executive';
  const roleLabel =
    enterpriseRole === 'super_admin'
      ? 'Super Admin'
      : enterpriseRole === 'sales_manager'
      ? 'Acquisition Manager'
      : 'Acquisition Exec';

  const handleSwitchToPartnerCrm = () => {
    selectWorkspace('partner_crm');
    navigate('/dashboard');
  };

  const isProformaRoute = location.pathname.startsWith('/leads/proforma');
  const dlpShieldActive = !isSuperAdmin && !isProformaRoute;

  // Phase 6A: Block Ctrl+P / Cmd+P printing of lead lists for non-Super Admin users
  React.useEffect(() => {
    if (!dlpShieldActive) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        addToast('Lead list printing & bulk export is disabled by Madrosc Security Policy.', 'error');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dlpShieldActive, addToast]);

  return (
    <div
      className={cn(
        'relative flex h-dvh w-full max-w-full overflow-hidden bg-background text-foreground font-sans',
        dlpShieldActive && 'select-none print:hidden',
      )}
    >
      {/* Mobile Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => setIsMobileOpen(false)}
        className={cn(
          'fixed inset-0 z-40 bg-foreground/50 transition-opacity lg:hidden',
          isMobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />

      {/* Dedicated Growth & Acquisition Sidebar (Auto-Collapsible 64px Focus Rail on Call Mode <1440px) */}
      <aside
        aria-label="Growth & Acquisition navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-all duration-200',
          'lg:relative lg:inset-auto lg:z-auto lg:h-full lg:translate-x-0 shrink-0',
          isRailCollapsed ? 'lg:w-16' : 'lg:w-56 xl:w-60',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div
          className={cn(
            'flex items-center gap-3 py-4',
            isRailCollapsed ? 'lg:justify-center lg:px-2 px-4' : 'justify-between px-4',
          )}
        >
          <div className={cn('flex items-center gap-3 min-w-0', isRailCollapsed && 'lg:justify-center')}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-base font-bold text-white">
              M
            </span>
            <div className={cn('flex flex-col min-w-0', isRailCollapsed && 'lg:hidden')}>
              <span className="text-sm font-semibold leading-tight text-sidebar-accent-foreground truncate">
                Madrosc Growth
              </span>
              <span className="text-xs leading-tight text-sidebar-muted truncate">Acquisition Engine</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            className="rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:hidden cursor-pointer"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
          {!isRailCollapsed && (
            <button
              type="button"
              onClick={() => setIsRailCollapsed(true)}
              title="Collapse sidebar to focus rail"
              className="hidden lg:inline-flex rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer shrink-0"
            >
              <PanelLeftClose className="size-4" />
            </button>
          )}
        </div>

        {isRailCollapsed && (
          <div className="hidden lg:flex justify-center pb-2">
            <button
              type="button"
              onClick={() => setIsRailCollapsed(false)}
              title="Expand sidebar"
              className="inline-flex size-8 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer"
            >
              <PanelLeftOpen className="size-4" />
            </button>
          </div>
        )}

        <nav className={cn('flex flex-1 flex-col gap-5 overflow-y-auto py-2', isRailCollapsed ? 'lg:px-2 px-3' : 'px-3')}>
          <div className="flex flex-col gap-1">
            <h2
              className={cn(
                'font-sans px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted',
                isRailCollapsed && 'lg:hidden',
              )}
            >
              Acquisition Suite
            </h2>
            <ul className="flex flex-col gap-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      title={isRailCollapsed ? item.label : undefined}
                      onClick={() => setIsMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'relative flex items-center rounded-md py-2 text-sm transition-colors',
                          isRailCollapsed ? 'lg:justify-center lg:px-0 px-3 justify-between gap-2' : 'justify-between gap-2 px-3',
                          isActive
                            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                            : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                        )
                      }
                    >
                      <span className={cn('flex items-center gap-3 min-w-0', isRailCollapsed && 'lg:gap-0')}>
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span className={cn('truncate', isRailCollapsed && 'lg:hidden')}>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span
                          className={cn(
                            'rounded-full bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums',
                            isRailCollapsed
                              ? 'lg:absolute lg:top-0.5 lg:right-0.5 lg:px-1 lg:py-0 lg:text-[8.5px] lg:leading-tight'
                              : 'ml-auto',
                          )}
                        >
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        <div className={cn('border-t border-sidebar-border py-3 flex flex-col gap-1', isRailCollapsed ? 'lg:px-2 px-3' : 'px-3')}>
          {enterpriseRole === 'super_admin' && (
            <button
              type="button"
              title={isRailCollapsed ? 'Admin: USPs & Offers' : undefined}
              onClick={() => {
                selectWorkspace('partner_crm');
                navigate('/admin?tab=usps');
              }}
              className={cn(
                'flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-sidebar-accent/60 transition-colors cursor-pointer',
                isRailCollapsed && 'lg:justify-center lg:px-0',
              )}
            >
              <Settings2 className="size-4 text-emerald-400 shrink-0" />
              <span className={cn(isRailCollapsed && 'lg:hidden')}>Admin: USPs &amp; Offers</span>
            </button>
          )}
          <button
            type="button"
            title={isRailCollapsed ? (theme === 'light' ? 'Dark Mode' : 'Light Mode') : undefined}
            onClick={toggleTheme}
            className={cn(
              'flex items-center rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground transition-colors cursor-pointer',
              isRailCollapsed ? 'lg:justify-center lg:px-0' : 'justify-between',
            )}
          >
            <span className="flex items-center gap-2.5">
              {theme === 'light' ? (
                <Moon className="size-4 text-sidebar-muted shrink-0" />
              ) : (
                <Sun className="size-4 text-amber-400 shrink-0" />
              )}
              <span className={cn(isRailCollapsed && 'lg:hidden')}>
                {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
              </span>
            </span>
            <span className={cn('text-[10px] uppercase tracking-wider text-sidebar-muted', isRailCollapsed && 'lg:hidden')}>
              {theme}
            </span>
          </button>
          <button
            type="button"
            title={isRailCollapsed ? 'Sign Out' : undefined}
            onClick={signOut}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-red-500/15 hover:text-red-300 transition-colors cursor-pointer',
              isRailCollapsed && 'lg:justify-center lg:px-0',
            )}
          >
            <LogOut className="size-4 text-sidebar-muted shrink-0" />
            <span className={cn(isRailCollapsed && 'lg:hidden')}>Sign Out</span>
          </button>
          <p className={cn('px-3 pt-2 text-[11px] text-sidebar-muted truncate', isRailCollapsed && 'lg:hidden')}>
            {isDemoMode ? 'Demo Sandbox Active' : 'Live Acquisition Workspace'}
          </p>
        </div>
      </aside>

      {/* Main Content — Unified Viewport-Locked Scroll Architecture */}
      <div className="flex min-w-0 min-h-0 h-full flex-1 flex-col app-canvas overflow-hidden">
        <header className="shrink-0 z-30 w-full max-w-full overflow-x-hidden border-b border-border bg-card/95 backdrop-blur">
          <div className="flex h-14 w-full max-w-full min-w-0 items-center justify-between gap-3 px-4 md:px-5">
            <div className="flex items-center gap-2 min-w-0 shrink">
              <button
                type="button"
                onClick={() => setIsMobileOpen(true)}
                className="-ml-1 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden cursor-pointer shrink-0"
              >
                <Menu className="size-5" aria-hidden="true" />
                <span className="sr-only">Open navigation</span>
              </button>

              <nav aria-label="Breadcrumb" className="hidden min-w-0 shrink sm:block overflow-hidden">
                <ol className="flex items-center gap-1.5 text-sm whitespace-nowrap min-w-0">
                  <li className="text-muted-foreground shrink-0">
                    <span className="hidden xl:inline">Growth &amp; Acquisition</span>
                    <span className="xl:hidden">Growth</span>
                  </li>
                  <li aria-hidden="true" className="text-muted-foreground shrink-0">/</li>
                  <li aria-current="page" className="font-semibold text-foreground truncate min-w-0">
                    <span className="hidden xl:inline">{pageTitle}</span>
                    <span className="xl:hidden">{shortPageTitle}</span>
                  </li>
                </ol>
              </nav>
            </div>

            <div className="flex items-center gap-2 min-w-0 shrink">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="hidden lg:inline-flex w-44 xl:w-56 2xl:w-72 min-w-0 items-center justify-between gap-2 rounded-full border border-border bg-background/80 px-3 py-1.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0 truncate">
                  <Search className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    <span className="hidden xl:inline">Search lead, phone, molecule, district...</span>
                    <span className="xl:hidden">Search leads...</span>
                  </span>
                </span>
                <kbd className="hidden xl:inline-block shrink-0 rounded border border-border bg-muted px-1.5 py-0.2 font-mono text-[10px] font-semibold text-foreground">
                  Ctrl+K
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                title="Quick Command Search (Ctrl+K)"
                className="lg:hidden inline-flex items-center justify-center rounded-full border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Search className="size-4" />
              </button>
              {(workspaceAccess === 'both' || isSuperAdmin) && (
                <div
                  role="group"
                  aria-label="Workspace switcher"
                  className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted/70 p-0.5 text-[11px] font-bold"
                >
                  <button
                    type="button"
                    onClick={handleSwitchToPartnerCrm}
                    className="rounded-full px-2.5 py-1 text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Partner CRM
                  </button>
                  <button
                    type="button"
                    className="rounded-full bg-emerald-600 px-2.5 py-1 text-white shadow-xs whitespace-nowrap"
                  >
                    Leads &amp; Call Mode
                  </button>
                </div>
              )}

              {isDemoMode ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-warning-border bg-warning-soft px-2.5 py-1.5 text-xs font-semibold text-warning hover:opacity-90 cursor-pointer whitespace-nowrap"
                    >
                      <FlaskConical className="size-3.5 shrink-0" />
                      <span>Demo</span>
                      <span className="hidden xl:inline">workspace</span>
                      <ChevronDown className="size-3.5 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60 bg-popover border-border shadow-xl">
                    <div className="px-3 py-2 border-b border-border text-[11px] text-muted-foreground">
                      Sample acquisition data active. Live records untouched.
                    </div>
                    <DropdownMenuItem onClick={resetDemoData} className="cursor-pointer">
                      <RotateCcw className="size-4 mr-2" />
                      Reset sample data
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={toggleDemoMode} className="cursor-pointer font-semibold text-primary">
                      <ArrowLeftRight className="size-4 mr-2" />
                      Switch to Live Data
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ? (
                <button
                  type="button"
                  onClick={toggleDemoMode}
                  title="Preview with isolated sample data (Super Admin only)"
                  className="hidden shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex cursor-pointer whitespace-nowrap"
                >
                  <FlaskConical className="size-3.5" />
                  <span>Demo Data</span>
                </button>
              ) : null}

              <div className="flex items-center gap-2">
                <NotificationBellDropdown />
                <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs">
                  <span className="flex size-6 items-center justify-center rounded-full bg-emerald-500/15 font-bold text-emerald-700 dark:text-emerald-300">
                    {username.charAt(0).toUpperCase()}
                  </span>
                  <div className="hidden sm:block leading-tight">
                    <p className="font-semibold text-foreground">{username}</p>
                    <p className="text-[10px] text-muted-foreground">{roleLabel}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="relative flex-1 min-h-0 overflow-y-auto overflow-x-clip">
          <main
            className={cn(
              'mx-auto flex w-full min-w-0 flex-col gap-4',
              isCallModeRoute
                ? 'max-w-[1680px] px-3 py-2.5 md:px-5 md:py-3'
                : 'max-w-7xl px-4 py-5 md:px-6 md:py-6 gap-5',
            )}
          >
            {children}
          </main>
        </div>
      </div>
      <GrowthCommandBar isOpen={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
};
