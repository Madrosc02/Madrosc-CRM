import {
  ArrowLeftRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  FlaskConical,
  Menu,
  RotateCcw,
  Search,
  Settings,
  User,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Task, Customer } from '../../types'
import { getOverdueFollowUpDays } from '../../lib/workspace'
import type { CurrentUser } from './types'

interface TopBarProps {
  breadcrumbs: string[]
  searchQuery: string
  isDemo: boolean
  user: CurrentUser
  pendingTasks: Task[]
  overdueCount: number
  customers: Customer[]
  canSwitchWorkspace?: boolean
  currentWorkspace?: 'partner_crm' | 'leads_acquisition'
  onSwitchWorkspace?: () => void
  onSearchChange: (query: string) => void
  onOpenCommandPalette: () => void
  onToggleDemo: () => void
  onResetDemo: () => void
  onMenuClick: () => void
  onTaskClick: (customer?: Customer) => void
  onNavigateSettings: () => void
  onSignOut: () => void
}

export function TopBar({
  breadcrumbs,
  searchQuery,
  isDemo,
  user,
  pendingTasks,
  overdueCount,
  customers,
  canSwitchWorkspace = false,
  currentWorkspace = 'partner_crm',
  onSwitchWorkspace,
  onSearchChange,
  onOpenCommandPalette,
  onToggleDemo,
  onResetDemo,
  onMenuClick,
  onTaskClick,
  onNavigateSettings,
  onSignOut,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 w-full max-w-full overflow-x-hidden border-b border-border bg-card/95 backdrop-blur">
      <div className="flex h-14 w-full max-w-full min-w-0 items-center gap-3 px-4 md:px-6">
        <button
          type="button"
          onClick={onMenuClick}
          aria-controls="app-sidebar"
          className="-ml-1 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden cursor-pointer"
        >
          <Menu className="size-5" aria-hidden="true" />
          <span className="sr-only">Open navigation</span>
        </button>

        <nav aria-label="Breadcrumb" className="hidden min-w-0 shrink sm:block overflow-hidden">
          <ol className="flex items-center gap-1.5 text-sm whitespace-nowrap min-w-0">
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1
              return (
                <li key={crumb} className={`flex items-center gap-1.5 ${isLast ? 'min-w-0' : 'shrink-0'}`}>
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={isLast ? 'font-semibold text-foreground truncate min-w-0' : 'text-muted-foreground'}
                  >
                    {crumb}
                  </span>
                  {!isLast && (
                    <span aria-hidden="true" className="text-muted-foreground shrink-0">
                      /
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>

        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          {canSwitchWorkspace && onSwitchWorkspace && (
            <div
              role="group"
              aria-label="Workspace switcher"
              className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted/70 p-0.5 text-[11px] font-bold"
            >
              <button
                type="button"
                onClick={currentWorkspace === 'partner_crm' ? undefined : onSwitchWorkspace}
                className={`rounded-full px-2.5 py-1 transition-colors whitespace-nowrap cursor-pointer ${
                  currentWorkspace === 'partner_crm'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Partner CRM
              </button>
              <button
                type="button"
                onClick={currentWorkspace === 'leads_acquisition' ? undefined : onSwitchWorkspace}
                className={`rounded-full px-2.5 py-1 transition-colors whitespace-nowrap cursor-pointer ${
                  currentWorkspace === 'leads_acquisition'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Leads &amp; Call Mode
              </button>
            </div>
          )}
          <div role="search" className="relative min-w-0 flex-1 max-w-48 lg:max-w-60 xl:max-w-72">
            <label htmlFor="global-search" className="sr-only">
              Search accounts or products
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="global-search"
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search accounts or products"
              className="h-9 w-full rounded-md border border-transparent bg-muted pl-9 pr-11 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Open Command Palette (Ctrl+K)"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
            >
              ⌘K
            </button>
          </div>

          {isDemo ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title="Demo Sandbox Controls"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-warning-border bg-warning-soft px-2.5 py-1.5 text-xs font-semibold text-warning hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <FlaskConical className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Demo</span>
                  <span className="hidden xl:inline">workspace</span>
                  <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 bg-popover border-border shadow-xl">
                <div className="px-3 py-2 border-b border-border text-[11px] text-muted-foreground">
                  Sample pharma data active. Live Supabase records are untouched.
                </div>
                <DropdownMenuItem onClick={onResetDemo} className="cursor-pointer">
                  <RotateCcw className="size-4 mr-2" />
                  Reset sample data
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onToggleDemo} className="cursor-pointer font-semibold text-primary">
                  <ArrowLeftRight className="size-4 mr-2" />
                  Switch to Live Data
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button
              type="button"
              onClick={onToggleDemo}
              title="Preview with isolated sample pharma data"
              className="hidden shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex cursor-pointer whitespace-nowrap"
            >
              <FlaskConical className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Demo Data</span>
              <span className="xl:hidden">Demo</span>
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="relative shrink-0 rounded-md border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                title="Notifications & Pending Tasks"
              >
                <Bell className="size-4" aria-hidden="true" />
                {overdueCount > 0 && (
                  <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-destructive" />
                )}
                <span className="sr-only">Notifications ({overdueCount} overdue)</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 bg-popover border-border shadow-xl">
              <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Pending Tasks</span>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-destructive-soft text-destructive">
                  {overdueCount} overdue
                </span>
              </div>
              {pendingTasks.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600" /> All caught up!
                </div>
              ) : (
                pendingTasks.map((task) => {
                  const cust = customers.find((c) => c.id === task.customerId)
                  const lateDays = getOverdueFollowUpDays(task.dueDate)
                  return (
                    <DropdownMenuItem
                      key={task.id}
                      onClick={() => onTaskClick(cust)}
                      className="flex flex-col items-start gap-0.5 py-2.5 px-3.5 cursor-pointer"
                    >
                      <span className="text-xs font-medium text-foreground line-clamp-1">{task.task}</span>
                      <span
                        className={`text-[11px] flex items-center gap-1 ${
                          lateDays > 0 ? 'text-destructive font-semibold' : 'text-muted-foreground'
                        }`}
                      >
                        <Clock className="size-3" /> {cust?.firmName || task.customerName || 'Task'}
                        {lateDays > 0 ? ` · ${lateDays}d overdue` : ''}
                      </span>
                    </DropdownMenuItem>
                  )
                })
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={`${user.name} (${user.role})`}
                className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-info-soft text-xs font-semibold text-primary">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden xl:inline">{user.name}</span>
                <ChevronDown className="hidden xl:inline size-4 text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">Open user menu</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-popover border-border shadow-xl">
              <div className="px-3 py-2 border-b border-border">
                <p className="text-xs font-semibold text-foreground truncate">{user.name}</p>
                <p className="text-[11px] text-muted-foreground">{user.role}</p>
              </div>
              <DropdownMenuItem onClick={onNavigateSettings} className="cursor-pointer">
                <User className="size-4 mr-2" />
                Profile
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onNavigateSettings} className="cursor-pointer">
                <Settings className="size-4 mr-2" />
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onSignOut} className="cursor-pointer text-destructive">
                Logout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
