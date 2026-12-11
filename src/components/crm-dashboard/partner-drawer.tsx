import { CalendarPlus, ExternalLink, FileWarning, Mail, Phone, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { formatDisplayDate, formatINR } from './format'
import { OverlayDialog } from './overlay-dialog'
import { StatusPill } from './panel'
import type { FranchisePartner, PartnerActionType } from './types'

const STATUS_LABEL = { overdue: 'Overdue', reactivation: 'Reactivation', upsell: 'Upsell ready' } as const
const STATUS_TONE = { overdue: 'critical', reactivation: 'warning', upsell: 'info' } as const

interface PartnerDrawerProps {
  partner: FranchisePartner | null
  availableOwners: string[]
  onClose: () => void
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onScheduleFollowUp: (partner: FranchisePartner) => void
  onOpenFullProfile?: (partner: FranchisePartner, tab?: string) => void
  onLogFollowUp: (partnerId: string, note: string) => void | Promise<void>
}

export function PartnerDrawer({
  partner,
  availableOwners,
  onClose,
  onAction,
  onAssignOwner,
  onScheduleFollowUp,
  onOpenFullProfile,
  onLogFollowUp,
}: PartnerDrawerProps) {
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
          availableOwners={availableOwners}
          onAction={onAction}
          onAssignOwner={onAssignOwner}
          onScheduleFollowUp={onScheduleFollowUp}
          onOpenFullProfile={onOpenFullProfile}
          onLogFollowUp={onLogFollowUp}
        />
      )}
    </OverlayDialog>
  )
}

function PartnerDetails({
  partner,
  availableOwners,
  onAction,
  onAssignOwner,
  onScheduleFollowUp,
  onOpenFullProfile,
  onLogFollowUp,
}: Omit<PartnerDrawerProps, 'partner' | 'onClose'> & { partner: FranchisePartner }) {
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [ownerInput, setOwnerInput] = useState(partner.owner || '')
  const [isSavingOwner, setIsSavingOwner] = useState(false)

  async function handleOwnerSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSavingOwner(true)
    try {
      await onAssignOwner(partner.id, ownerInput.trim())
    } finally {
      setIsSavingOwner(false)
    }
  }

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
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusPill tone={STATUS_TONE[partner.status]}>{STATUS_LABEL[partner.status]}</StatusPill>
          <span className="text-xs text-muted-foreground">
            Due: {partner.nextDueDate ? formatDisplayDate(partner.nextDueDate.slice(0, 10)) : 'Unscheduled'}
          </span>
        </div>
        {onOpenFullProfile && (
          <button
            type="button"
            onClick={() => onOpenFullProfile(partner, 'overview')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            Full profile
            <ExternalLink className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-lg border border-border p-4">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Overdue now</dt>
          <dd className={partner.overdueAmount > 0 ? 'text-lg font-bold text-destructive tabular-nums' : 'text-lg font-bold tabular-nums'}>
            {formatINR(partner.overdueAmount)}
          </dd>
          {partner.oldestOverdueInvoiceNo && (
            <span className="text-[11px] text-muted-foreground">
              Oldest: {partner.oldestOverdueInvoiceNo} ({partner.oldestOverdueDays}d)
            </span>
          )}
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Total outstanding</dt>
          <dd className="text-lg font-bold text-foreground tabular-nums">{formatINR(partner.outstanding)}</dd>
          <span className="text-[11px] text-muted-foreground">Last order {partner.daysSinceLastOrder}d ago</span>
        </div>
        <div className="col-span-2 flex flex-col gap-0.5 border-t border-border pt-2.5">
          <dt className="text-xs text-muted-foreground">Primary contact</dt>
          <dd className="text-sm font-medium text-foreground">{partner.contactName || '—'}</dd>
        </div>
      </dl>

      {/* Inline Owner Assignment */}
      <form onSubmit={handleOwnerSave} className="rounded-lg border border-border bg-muted/30 p-3.5 flex flex-col gap-2">
        <label htmlFor="assign-owner-input" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <UserCheck className="size-3.5 text-primary" aria-hidden="true" />
          Assigned Owner
        </label>
        <div className="flex gap-2">
          <input
            id="assign-owner-input"
            list="crm-owner-suggestions"
            value={ownerInput}
            onChange={(e) => setOwnerInput(e.target.value)}
            placeholder="Unassigned — type name (e.g. Rajesh K.)"
            className="h-8 flex-1 rounded-md border border-input bg-card px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <datalist id="crm-owner-suggestions">
            {availableOwners.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <button
            type="submit"
            disabled={isSavingOwner}
            className="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
          >
            {isSavingOwner ? 'Saving…' : 'Assign'}
          </button>
        </div>
      </form>

      {/* Direct Action Bar */}
      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          onClick={() => onScheduleFollowUp(partner)}
          className="flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 cursor-pointer"
        >
          <CalendarPlus className="size-4" aria-hidden="true" />
          Schedule follow-up task
        </button>

        <button
          type="button"
          onClick={() =>
            onOpenFullProfile ? onOpenFullProfile(partner, 'invoices') : onAction(partner, 'open-overdue-invoices')
          }
          className="flex items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
        >
          <FileWarning className="size-4 text-destructive" aria-hidden="true" />
          Open overdue invoices &amp; payments
        </button>

        <div className="grid grid-cols-2 gap-2">
          {partner.phone && (
            <a
              href={`tel:${partner.phone.replace(/\s/g, '')}`}
              className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted truncate"
            >
              <Phone className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{partner.phone}</span>
            </a>
          )}
          {partner.email && (
            <a
              href={`mailto:${partner.email}`}
              className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted truncate"
            >
              <Mail className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{partner.email}</span>
            </a>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-t border-border pt-4">
        <label htmlFor="follow-up-note" className="text-sm font-semibold text-foreground">
          Log follow-up note
        </label>
        <textarea
          id="follow-up-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          maxLength={1000}
          placeholder="Call outcome, promised payment date, dispatch hold update…"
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
