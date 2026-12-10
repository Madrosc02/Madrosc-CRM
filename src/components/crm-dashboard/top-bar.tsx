import { Bell, CheckCircle2, ChevronDown, Clock, FlaskConical, Menu, Search, Settings, User } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Task, Customer } from '../../types'
import type { CurrentUser } from './types'

interface TopBarProps {
  breadcrumbs: string[]
  searchQuery: string
  isDemo: boolean
  user: CurrentUser
  pendingTasks: Task[]
  overdueCount: number
  customers: Customer[]
  onSearchChange: (query: string) => void
  onOpenCommandPalette: () => void
  onToggleDemo: () => void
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
  onSearchChange,
  onOpenCommandPalette,
  onToggleDemo,
  onMenuClick,
  onTaskClick,
  onNavigateSettings,
  onSignOut,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-4 md:px-6">
        <button
          type="button"
          onClick={onMenuClick}
          aria-controls="app-sidebar"
          className="-ml-1 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden cursor-pointer"
        >
          <Menu className="size-5" aria-hidden="true" />
          <span className="sr-only">Open navigation</span>
        </button>

        <nav aria-label="Breadcrumb" className="hidden min-w-0 sm:block">
          <ol className="flex items-center gap-2 text-sm">
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1
              return (
                <li key={crumb} className="flex items-center gap-2">
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={isLast ? 'font-medium text-foreground' : 'text-muted-foreground'}
                  >
                    {crumb}
                  </span>
                  {!isLast && (
                    <span aria-hidden="true" className="text-muted-foreground">
                      /
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>

        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 md:gap-3">
          <div role="search" className="relative w-full max-w-64">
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
              className="h-9 w-full rounded-md border border-transparent bg-muted pl-9 pr-12 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/20"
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

          <button
            type="button"
            onClick={onToggleDemo}
            title={isDemo ? 'Exit Demo Data Mode' : 'Preview with isolated sample pharma data'}
            className={
              isDemo
                ? 'hidden shrink-0 items-center gap-1.5 rounded-md border border-warning-border bg-warning-soft px-3 py-1.5 text-xs font-medium text-warning md:inline-flex cursor-pointer'
                : 'hidden shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex cursor-pointer'
            }
          >
            <FlaskConical className="size-3.5" aria-hidden="true" />
            {isDemo ? 'Demo workspace' : 'Demo Data'}
          </button>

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
                  return (
                    <DropdownMenuItem
                      key={task.id}
                      onClick={() => onTaskClick(cust)}
                      className="flex flex-col items-start gap-0.5 py-2.5 px-3.5 cursor-pointer"
                    >
                      <span className="text-xs font-medium text-foreground line-clamp-1">{task.task}</span>
                      <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Clock className="size-3" /> {cust?.firmName || task.customerName || 'Task'}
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
                className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-info-soft text-xs font-semibold text-primary">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden sm:inline">{user.name}</span>
                <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">Open user menu</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-popover border-border shadow-xl">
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
