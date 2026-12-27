import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface PanelProps {
  id: string
  title: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  headerClassName?: string
  bodyClassName?: string
}

export function Panel({
  id,
  title,
  subtitle,
  action,
  children,
  className,
  headerClassName,
  bodyClassName,
}: PanelProps) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn('flex flex-col rounded-lg border border-border bg-white shadow-xs dark:bg-slate-900', className)}
    >
      <header className={cn('flex flex-wrap items-start justify-between gap-3 px-4 pt-4 md:px-5 md:pt-5', headerClassName)}>
        <div className="flex flex-col gap-0.5">
          <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className={cn('flex flex-1 flex-col px-4 pb-4 pt-4 md:px-5 md:pb-5', bodyClassName)}>{children}</div>
    </section>
  )
}

export function PanelBadge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">{children}</span>
  )
}

export type StatusTone = 'critical' | 'warning' | 'info' | 'success' | 'neutral'

const TONE_CLASSES: Record<StatusTone, string> = {
  critical: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50',
  info: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/50',
  success: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/50',
  neutral: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
}

export function StatusPill({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={cn('inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium', TONE_CLASSES[tone])}
    >
      {children}
    </span>
  )
}
