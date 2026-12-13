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

export type StatusTone = 'critical' | 'warning' | 'info'

const TONE_CLASSES: Record<StatusTone, string> = {
  critical: 'bg-destructive-soft text-destructive',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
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
