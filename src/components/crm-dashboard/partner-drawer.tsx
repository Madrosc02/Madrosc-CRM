import { ExternalLink, Mail, Phone } from 'lucide-react'
import { useState } from 'react'
import { formatINR } from './format'
import { OverlayDialog } from './overlay-dialog'
import { StatusPill } from './panel'
import type { FranchisePartner, PartnerActionType } from './types'

const STATUS_LABEL = { overdue: 'Overdue', reactivation: 'Reactivation', upsell: 'Upsell ready' } as const
const STATUS_TONE = { overdue: 'critical', reactivation: 'warning', upsell: 'info' } as const

interface PartnerDrawerProps {
  partner: FranchisePartner | null
  onClose: () => void
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
  onOpenFullProfile?: (partner: FranchisePartner) => void
  onLogFollowUp: (partnerId: string, note: string) => void | Promise<void>
}

export function PartnerDrawer({ partner, onClose, onAction, onOpenFullProfile, onLogFollowUp }: PartnerDrawerProps) {
  return (
    <OverlayDialog
      open={partner !== null}
      variant="drawer"
      title={partner?.name ?? 'Partner details'}
      description={partner ? `${partner.territory} · ${partner.tier ?? 'No tier'}` : undefined}
      onClose={onClose}
    >
      {partner && (
        <PartnerDetails
          key={partner.id}
          partner={partner}
          onAction={onAction}
          onOpenFullProfile={onOpenFullProfile}
          onLogFollowUp={onLogFollowUp}
        />
      )}
    </OverlayDialog>
  )
}

function PartnerDetails({
  partner,
  onAction,
  onOpenFullProfile,
  onLogFollowUp,
}: Omit<PartnerDrawerProps, 'partner' | 'onClose'> & { partner: FranchisePartner }) {
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = note.trim()
    if (!trimmed) return
    setIsSaving(true)
    try {
      await onLogFollowUp(partner.id, trimmed)
      setNote('')
      setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusPill tone={STATUS_TONE[partner.status]}>{STATUS_LABEL[partner.status]}</StatusPill>
          <span className="text-xs text-muted-foreground">Owner: {partner.owner ?? 'Unassigned'}</span>
        </div>
        {onOpenFullProfile && (
          <button
            type="button"
            onClick={() => onOpenFullProfile(partner)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            Full profile
            <ExternalLink className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-lg border border-border p-4">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Outstanding</dt>
          <dd className={partner.status === 'overdue' ? 'text-lg font-bold text-destructive tabular-nums' : 'text-lg font-bold tabular-nums'}>
            {formatINR(partner.outstanding)}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Last order</dt>
          <dd className="text-lg font-bold text-foreground">{partner.daysSinceLastOrder} days ago</dd>
        </div>
        <div className="col-span-2 flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Primary contact</dt>
          <dd className="text-sm font-medium text-foreground">{partner.contactName || '—'}</dd>
        </div>
      </dl>

      <div className="flex flex-col gap-2">
        {partner.phone && (
          <a
            href={`tel:${partner.phone.replace(/\s/g, '')}`}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            <Phone className="size-4 text-primary" aria-hidden="true" />
            {partner.phone}
          </a>
        )}
        {partner.email && (
          <a
            href={`mailto:${partner.email}`}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            <Mail className="size-4 text-primary" aria-hidden="true" />
            {partner.email}
          </a>
        )}
        <button
          type="button"
          onClick={() => onAction(partner, partner.nextAction.type)}
          className="rounded-md bg-primary px-3 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 cursor-pointer"
        >
          {partner.nextAction.label}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <label htmlFor="follow-up-note" className="text-sm font-semibold text-foreground">
          Log follow-up
        </label>
        <textarea
          id="follow-up-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={4}
          maxLength={1000}
          placeholder="Call outcome, promised payment date, order intent…"
          className="w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <div className="flex items-center justify-between gap-2">
          <p aria-live="polite" className="text-xs text-muted-foreground">
            {savedAt ? `Saved at ${savedAt}` : ''}
          </p>
          <button
            type="submit"
            disabled={!note.trim() || isSaving}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? 'Saving…' : 'Save note'}
          </button>
        </div>
      </form>
    </div>
  )
}
