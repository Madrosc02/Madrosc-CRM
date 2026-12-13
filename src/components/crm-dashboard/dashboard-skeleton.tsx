import type React from 'react'
import { cn } from '@/lib/utils'

function Bone({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} />
}

function CardShell({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-4 rounded-lg border border-border bg-card p-4 md:p-5', className)}>{children}</div>
  )
}

export function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Loading dashboard…</span>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CardShell key={i}>
            <Bone className="h-4 w-32" />
            <Bone className="h-7 w-24" />
            <Bone className="h-3 w-40" />
          </CardShell>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <CardShell className="lg:col-span-3">
          <Bone className="h-5 w-36" />
          <Bone className="h-8 w-full" />
          <Bone className="h-2.5 w-full" />
          <Bone className="h-3 w-2/3" />
        </CardShell>
        <CardShell className="lg:col-span-2">
          <Bone className="h-5 w-32" />
          {Array.from({ length: 3 }, (_, i) => (
            <Bone key={i} className="h-10 w-full" />
          ))}
        </CardShell>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CardShell>
          <Bone className="h-5 w-48" />
          <Bone className="h-40 w-full" />
        </CardShell>
        <CardShell>
          <Bone className="h-5 w-40" />
          <Bone className="h-40 w-full" />
        </CardShell>
      </div>
      <CardShell>
        <Bone className="h-5 w-44" />
        {Array.from({ length: 4 }, (_, i) => (
          <Bone key={i} className="h-12 w-full" />
        ))}
      </CardShell>
      <CardShell>
        <Bone className="h-5 w-32" />
        <Bone className="h-56 w-full" />
      </CardShell>
    </div>
  )
}
