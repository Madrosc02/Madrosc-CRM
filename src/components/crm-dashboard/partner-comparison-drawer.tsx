import { Mail, MessageCircle, Phone, StickyNote } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PartnerComparisonData } from '@/lib/partnerTrajectory'
import { formatDisplayDate, formatLakh } from './format'
import { OverlayDialog } from './overlay-dialog'
import { StatusPill } from './panel'

interface PartnerComparisonDrawerProps {
  open: boolean
  profiles: PartnerComparisonData[]
  showSuperAdminMargin?: boolean
  onClose: () => void
  onSelectPartner: (partnerId: string) => void
}

const COHORT_TONE = {
  Scaling: 'info',
  Steady: 'info',
  Slipping: 'warning',
  'At-Risk': 'critical',
} as const

export function PartnerComparisonDrawer({
  open,
  profiles,
  showSuperAdminMargin = false,
  onClose,
  onSelectPartner,
}: PartnerComparisonDrawerProps) {
  const monthHeaders = profiles[0]?.monthly6m ?? []

  return (
    <OverlayDialog
      open={open}
      variant="drawer"
      size="wide"
      title={`Side-by-Side Partner Comparison (${profiles.length})`}
      description="6-month billing history, therapeutic segment mix, payment discipline, catalog rate variance & latest outreach notes"
      onClose={onClose}
    >
      {profiles.length < 2 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Select 2 to 4 franchise partners to compare side by side.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {/* 1. Partner Overview & Tier Governance Cards */}
          <div
            className={cn(
              'grid gap-3',
              profiles.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : profiles.length === 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
            )}
          >
            {profiles.map((p) => (
              <div key={p.partnerId} className="rounded-lg border border-border bg-muted/25 p-3.5 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      onSelectPartner(p.partnerId)
                    }}
                    className="text-left font-semibold text-sm text-foreground hover:text-primary hover:underline cursor-pointer line-clamp-2"
                  >
                    {p.name}
                  </button>
                  <StatusPill tone={COHORT_TONE[p.cohort]}>{p.cohort}</StatusPill>
                </div>
                <p className="text-xs text-muted-foreground">
                  {p.territory} · {p.owner ?? 'Unassigned'}
                </p>
                <div className="grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs tabular-nums">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">90D Realized</span>
                    <span className="font-bold text-foreground">{formatLakh(p.rolling90dRevenue)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">Tier (90D Sugg.)</span>
                    <span className="font-semibold text-foreground">
                      {p.currentTier}
                      {p.recommendedTier !== p.currentTier && (
                        <span className="text-primary"> → {p.recommendedTier}</span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 2. 6-Month Billing History Table */}
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              6-Month Billing History &amp; Rolling Average
            </h3>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Partner</th>
                    {monthHeaders.map((m) => (
                      <th key={m.key} scope="col" className="px-3 py-2 text-right font-medium">
                        {m.label}
                        {m.isPartial ? '*' : ''}
                      </th>
                    ))}
                    <th scope="col" className="px-3 py-2 text-right font-medium">3M Avg</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {profiles.map((p) => (
                    <tr key={p.partnerId}>
                      <td className="px-3 py-2.5 font-semibold text-foreground">{p.name}</td>
                      {p.monthly6m.map((m) => (
                        <td
                          key={m.key}
                          className={cn(
                            'px-3 py-2.5 text-right',
                            m.amount > 0 ? 'font-medium text-foreground' : 'text-muted-foreground',
                          )}
                        >
                          {m.amount > 0 ? formatLakh(m.amount) : '—'}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right font-semibold text-primary">
                        {formatLakh(p.rolling3mAvg)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Category Mix, Payment Discipline & Rate Variance */}
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Partner</th>
                  <th scope="col" className="px-3 py-2 font-medium">Product Category Mix</th>
                  <th scope="col" className="px-3 py-2 font-medium">Payment Discipline</th>
                  <th scope="col" className="px-3 py-2 font-medium">Rate vs. MRP</th>
                  {showSuperAdminMargin && (
                    <th scope="col" className="px-3 py-2 font-medium text-right">Net Margin (Admin)</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {profiles.map((p) => (
                  <tr key={p.partnerId}>
                    <td className="px-3 py-2.5 font-semibold text-foreground align-top">{p.name}</td>
                    <td className="px-3 py-2.5 align-top">
                      {p.categoryMix.length === 0 ? (
                        <span className="text-muted-foreground">No itemized division history</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {p.categoryMix.slice(0, 4).map((cat) => (
                            <span
                              key={cat.segment}
                              className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground"
                            >
                              {cat.segment} {cat.sharePct > 0 ? `${cat.sharePct}%` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums">
                      <span className="font-semibold text-foreground block">
                        {p.avgDaysToPay !== null ? `${p.avgDaysToPay} days avg to pay` : 'Unmatched'}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{p.paymentDisciplineNote}</span>
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums">
                      <span className="font-semibold text-foreground block">
                        {p.mrpRealizationPct !== null
                          ? `${p.mrpRealizationPct}% of MRP`
                          : 'Not tracked'}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{p.rateSummaryNote}</span>
                    </td>
                    {showSuperAdminMargin && (
                      <td className="px-3 py-2.5 align-top text-right tabular-nums">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {p.superAdminGrossMarginPct !== null && p.superAdminGrossMarginPct !== undefined
                            ? `${p.superAdminGrossMarginPct}%`
                            : '—'}
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 4. Last 5 Call / WhatsApp / Email Notes per Partner */}
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Last 5 Call, WhatsApp &amp; Outreach Notes
            </h3>
            <div
              className={cn(
                'grid gap-3',
                profiles.length <= 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2',
              )}
            >
              {profiles.map((p) => (
                <div key={p.partnerId} className="rounded-lg border border-border p-3.5 flex flex-col gap-2">
                  <h4 className="text-xs font-semibold text-foreground border-b border-border pb-1.5">{p.name}</h4>
                  {p.recentNotes.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">No outreach notes recorded yet.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {p.recentNotes.map((n) => (
                        <li key={n.id} className="text-xs flex items-start gap-2">
                          <span className="mt-0.5 shrink-0 text-muted-foreground">
                            {n.channel === 'Call' ? (
                              <Phone className="size-3 text-primary" />
                            ) : n.channel === 'WhatsApp' ? (
                              <MessageCircle className="size-3 text-emerald-600" />
                            ) : n.channel === 'Email' ? (
                              <Mail className="size-3 text-primary" />
                            ) : (
                              <StickyNote className="size-3" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-foreground leading-snug">{n.text}</p>
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              {formatDisplayDate(n.date)} · {n.channel} · {n.execName}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </OverlayDialog>
  )
}
