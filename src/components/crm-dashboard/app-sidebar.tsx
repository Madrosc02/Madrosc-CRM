import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Activity,
  BookOpen,
  CheckSquare,
  ChevronDown,
  Factory,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  LogOut,
  type LucideIcon,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { NavIconKey, NavSection, WorkspaceInfo } from './types'

const NAV_ICONS: Record<NavIconKey, LucideIcon> = {
  dashboard: LayoutGrid,
  analytics: TrendingUp,
  call: Phone,
  tasks: CheckSquare,
  activity: Activity,
  clients: Users,
  ledger: BookOpen,
  proforma: FileSpreadsheet,
  sync: RefreshCw,
  purchase: Factory,
  products: Package,
  reports: FileText,
  settings: Settings,
  admin: ShieldCheck,
}

interface AppSidebarProps {
  workspace: WorkspaceInfo
  sections: NavSection[]
  isMobileOpen: boolean
  isCollapsed?: boolean
  onToggleCollapse?: () => void
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  onSignOut: () => void
  onMobileClose: () => void
}

export function AppSidebar({
  workspace,
  sections,
  isMobileOpen,
  isCollapsed = false,
  onToggleCollapse,
  theme,
  onToggleTheme,
  onSignOut,
  onMobileClose,
}: AppSidebarProps) {
  const location = useLocation()
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})

  const toggleGroup = (id: string, currentlyOpen: boolean) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !currentlyOpen }))
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onMobileClose}
        className={cn(
          'fixed inset-0 z-40 bg-foreground/50 transition-opacity lg:hidden',
          isMobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-all duration-200',
          'lg:relative lg:inset-auto lg:z-auto lg:h-full lg:translate-x-0 shrink-0',
          isCollapsed ? 'lg:w-16' : 'lg:w-60',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div
          className={cn(
            'flex items-center gap-3 py-4',
            isCollapsed ? 'lg:justify-center lg:px-2 px-4' : 'justify-between px-4',
          )}
        >
          <div className={cn('flex items-center gap-3 min-w-0', isCollapsed && 'lg:justify-center')}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-base font-bold text-sidebar-primary-foreground">
              {workspace.appName.charAt(0)}
            </span>
            <div className={cn('flex flex-col min-w-0', isCollapsed && 'lg:hidden')}>
              <span className="text-sm font-semibold leading-tight text-sidebar-accent-foreground truncate">
                {workspace.appName}
              </span>
              <span className="text-xs leading-tight text-sidebar-muted truncate">{workspace.companyName}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onMobileClose}
            className="rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:hidden cursor-pointer"
          >
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">Close navigation</span>
          </button>
          {onToggleCollapse && !isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse sidebar to focus rail"
              className="hidden lg:inline-flex rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer shrink-0"
            >
              <PanelLeftClose className="size-4" />
            </button>
          )}
        </div>

        {onToggleCollapse && isCollapsed && (
          <div className="hidden lg:flex justify-center pb-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Expand sidebar"
              className="inline-flex size-8 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer"
            >
              <PanelLeftOpen className="size-4" />
            </button>
          </div>
        )}

        <nav className={cn('flex flex-1 flex-col gap-5 overflow-y-auto py-2', isCollapsed ? 'lg:px-2 px-3' : 'px-3')}>
          {sections.map((section) => (
            <div key={section.id} className="flex flex-col gap-1">
              <h2 className={cn('font-sans px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted', isCollapsed && 'lg:hidden')}>
                {section.label}
              </h2>
              <ul className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const Icon = NAV_ICONS[item.icon]
                  if (item.children && item.children.length > 0) {
                    const isChildRouteActive = item.children.some(
                      (c) => location.pathname === c.href || location.pathname.startsWith(`${c.href}/`),
                    )
                    const isOpen =
                      !isCollapsed &&
                      (expandedGroups[item.id] !== undefined
                        ? expandedGroups[item.id]
                        : isChildRouteActive)
                    return (
                      <li key={item.id} className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          title={isCollapsed ? item.label : undefined}
                          onClick={() => {
                            if (isCollapsed && onToggleCollapse) {
                              onToggleCollapse()
                              setExpandedGroups((prev) => ({ ...prev, [item.id]: true }))
                              return
                            }
                            toggleGroup(item.id, isOpen)
                          }}
                          className={cn(
                            'flex w-full items-center rounded-md py-2 text-sm transition-colors cursor-pointer',
                            isCollapsed ? 'lg:justify-center lg:px-0 px-3 justify-between' : 'justify-between px-3',
                            'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                            isChildRouteActive
                              ? 'bg-sidebar-accent/70 font-medium text-sidebar-accent-foreground'
                              : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            <span className={cn(isCollapsed && 'lg:hidden')}>{item.label}</span>
                          </span>
                          <ChevronDown
                            className={cn(
                              'size-3.5 text-sidebar-muted transition-transform duration-150',
                              isOpen ? 'rotate-180' : '',
                              isCollapsed && 'lg:hidden',
                            )}
                          />
                        </button>
                        {isOpen && (
                          <ul className="ml-6 flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5 py-0.5">
                            {item.children.map((child) => (
                              <li key={child.id}>
                                <NavLink
                                  to={child.href}
                                  end
                                  onClick={onMobileClose}
                                  className={({ isActive }) =>
                                    cn(
                                      'flex items-center rounded-md px-2.5 py-1.5 text-xs transition-colors',
                                      'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                                      isActive
                                        ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground'
                                        : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                                    )
                                  }
                                >
                                  {child.label}
                                </NavLink>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  }
                  return (
                    <li key={item.id}>
                      <NavLink
                        to={item.href}
                        title={isCollapsed ? item.label : undefined}
                        onClick={onMobileClose}
                        className={({ isActive }) =>
                          cn(
                            'relative flex items-center rounded-md py-2 text-sm transition-colors',
                            isCollapsed ? 'lg:justify-center lg:px-0 px-3' : 'justify-between gap-2 px-3',
                            'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                            isActive
                              ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                              : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                          )
                        }
                      >
                        <span className={cn('flex items-center gap-3 min-w-0', isCollapsed && 'lg:gap-0')}>
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          <span className={cn('truncate', isCollapsed && 'lg:hidden')}>{item.label}</span>
                        </span>
                        {item.badge !== undefined && item.badge > 0 && (
                          <span
                            className={cn(
                              'rounded-full bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums',
                              isCollapsed
                                ? 'lg:absolute lg:top-0.5 lg:right-0.5 lg:px-1 lg:py-0 lg:text-[8.5px] lg:leading-tight'
                                : 'ml-auto',
                            )}
                          >
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        )}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className={cn('border-t border-sidebar-border py-3 flex flex-col gap-1', isCollapsed ? 'lg:px-2 px-3' : 'px-3')}>
          <button
            type="button"
            title={isCollapsed ? (theme === 'light' ? 'Dark Mode' : 'Light Mode') : undefined}
            onClick={onToggleTheme}
            className={cn(
              'flex items-center rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground transition-colors cursor-pointer',
              isCollapsed ? 'lg:justify-center lg:px-0' : 'justify-between',
            )}
          >
            <span className="flex items-center gap-2.5">
              {theme === 'light' ? <Moon className="size-4 text-sidebar-muted shrink-0" /> : <Sun className="size-4 text-amber-400 shrink-0" />}
              <span className={cn(isCollapsed && 'lg:hidden')}>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
            </span>
            <span className={cn('text-[10px] uppercase tracking-wider text-sidebar-muted', isCollapsed && 'lg:hidden')}>{theme}</span>
          </button>
          <button
            type="button"
            title={isCollapsed ? 'Sign Out' : undefined}
            onClick={onSignOut}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-red-500/15 hover:text-red-300 transition-colors cursor-pointer',
              isCollapsed && 'lg:justify-center lg:px-0',
            )}
          >
            <LogOut className="size-4 text-sidebar-muted shrink-0" />
            <span className={cn(isCollapsed && 'lg:hidden')}>Sign Out</span>
          </button>
          <p className={cn('px-3 pt-2 text-[11px] text-sidebar-muted truncate', isCollapsed && 'lg:hidden')}>{workspace.footerLabel}</p>
        </div>
      </aside>
    </>
  )
}
