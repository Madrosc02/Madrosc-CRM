import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  BookOpen,
  ChevronDown,
  Factory,
  FileText,
  LayoutGrid,
  LogOut,
  type LucideIcon,
  Moon,
  Package,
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
  clients: Users,
  ledger: BookOpen,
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
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  onSignOut: () => void
  onMobileClose: () => void
}

export function AppSidebar({
  workspace,
  sections,
  isMobileOpen,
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
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-transform duration-200',
          'lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:w-60 lg:translate-x-0 shrink-0',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-5">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-sidebar-primary text-base font-bold text-sidebar-primary-foreground">
              {workspace.appName.charAt(0)}
            </span>
            <div className="flex flex-col">
              <span className="text-sm font-semibold leading-tight text-sidebar-accent-foreground">
                {workspace.appName}
              </span>
              <span className="text-xs leading-tight text-sidebar-muted">{workspace.companyName}</span>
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
        </div>

        <nav className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-2">
          {sections.map((section) => (
            <div key={section.id} className="flex flex-col gap-1">
              <h2 className="font-sans px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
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
                      expandedGroups[item.id] !== undefined
                        ? expandedGroups[item.id]
                        : isChildRouteActive
                    return (
                      <li key={item.id} className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => toggleGroup(item.id, isOpen)}
                          className={cn(
                            'flex w-full items-center justify-between rounded-md px-3 py-2 text-sm transition-colors cursor-pointer',
                            'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                            isChildRouteActive
                              ? 'bg-sidebar-accent/70 font-medium text-sidebar-accent-foreground'
                              : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            {item.label}
                          </span>
                          <ChevronDown
                            className={cn(
                              'size-3.5 text-sidebar-muted transition-transform duration-150',
                              isOpen ? 'rotate-180' : '',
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
                        onClick={onMobileClose}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                            'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                            isActive
                              ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                              : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {item.label}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border px-3 py-3 flex flex-col gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-between rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              {theme === 'light' ? <Moon className="size-4 text-sidebar-muted" /> : <Sun className="size-4 text-amber-400" />}
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-sidebar-muted">{theme}</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-red-500/15 hover:text-red-300 transition-colors cursor-pointer"
          >
            <LogOut className="size-4 text-sidebar-muted" />
            Sign Out
          </button>
          <p className="px-3 pt-2 text-[11px] text-sidebar-muted">{workspace.footerLabel}</p>
        </div>
      </aside>
    </>
  )
}
