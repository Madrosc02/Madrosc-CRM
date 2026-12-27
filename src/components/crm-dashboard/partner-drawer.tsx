import { CalendarPlus, CheckCircle2, ExternalLink, FileWarning, Mail, MessageCircle, Phone, ShieldAlert, ShieldCheck, UserCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { formatActivityRemark, type ActivityChannel, type ActivityOutcome } from '@/lib/activityTelemetry'
import { formatOrderRecency } from '@/lib/orderRecency'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { buildWhatsAppUrl } from '../../utils'
import { getInvoicePdfUrl } from '../../services/api'
import type { Invoice, Task } from '../../types'
import { formatDisplayDate, formatINR, formatLakh } from './format'
import { OverlayDialog } from './overlay-dialog'
import { StatusPill } from './panel'
import type { FranchisePartner } from './types'

const STATUS_LABEL = {
  overdue: 'Overdue',
  reactivation: 'Reactivation',
  cooling: 'Slipping',
  onboarding: 'Onboarding',
  active: 'Active',
  upsell: 'Upsell ready',
} as const
const STATUS_TONE = {
  overdue: 'critical',
  reactivation: 'warning',
  cooling: 'warning',
  onboarding: 'neutral',
  active: 'success',
  upsell: 'info',
} as const

export type DrawerSection = 'overview' | 'invoices' | 'assign' | 'schedule'

interface PartnerDrawerProps {
  partner: FranchisePartner | null
  initialSection?: DrawerSection
  partnerInvoices: Invoice[]
  partnerTasks: Task[]
  availableOwners: string[]
  isDemoMode: boolean
  onClose: () => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onToggleCreditHold: (partnerId: string, hold: boolean) => void | Promise<void>
  onRecordPayment: (partnerId: string, amount: number, mode: string, referenceNo?: string) => void | Promise<void>
  onCreateTask: (partnerId: string, customerName: string, task: string, dueDateIso: string) => void | Promise<void>
  onToggleTask: (taskId: string) => void | Promise<void>
  onOpenFullProfile?: (partner: FranchisePartner, tab?: string) => void
  onLogFollowUp: (partnerId: string, note: string) => void | Promise<void>
}

export function PartnerDrawer({
  partner,
  initialSection = 'overview',
  partnerInvoices,
  partnerTasks,
  availableOwners,
  isDemoMode,
  onClose,
  onAssignOwner,
  onToggleCreditHold,
  onRecordPayment,
  onCreateTask,
  onToggleTask,
  onOpenFullProfile,
  onLogFollowUp,
}: PartnerDrawerProps) {
  return (
    <OverlayDialog
      open={partner !== null}
      variant="drawer"
      title={partner?.name ?? 'Partner details'}
      description={partner ? `${partner.territory}${partner.district ? ` · ${partner.district}` : ''} · ${partner.tier ?? 'No tier'}` : undefined}
      onClose={onClose}
    >
      {partner && (
        <PartnerDetails
          key={`${partner.id}-${initialSection}`}
          partner={partner}
          initialSection={initialSection}
          partnerInvoices={partnerInvoices}
          partnerTasks={partnerTasks}
          availableOwners={availableOwners}
          isDemoMode={isDemoMode}
          onAssignOwner={onAssignOwner}
          onToggleCreditHold={onToggleCreditHold}
          onRecordPayment={onRecordPayment}
          onCreateTask={onCreateTask}
          onToggleTask={onToggleTask}
          onOpenFullProfile={onOpenFullProfile}
          onLogFollowUp={onLogFollowUp}
        />
      )}
    </OverlayDialog>
  )
}

function PartnerDetails({
  partner,
  initialSection,
  partnerInvoices,
  partnerTasks,
  availableOwners,
  isDemoMode,
  onAssignOwner,
  onToggleCreditHold,
  onRecordPayment,
  onCreateTask,
  onToggleTask,
  onOpenFullProfile,
  onLogFollowUp,
}: Omit<PartnerDrawerProps, 'partner' | 'onClose'> & { partner: FranchisePartner; initialSection: DrawerSection }) {
  const [section, setSection] = useState<'overview' | 'invoices' | 'schedule'>(
    initialSection === 'invoices' ? 'invoices' : initialSection === 'schedule' ? 'schedule' : 'overview',
  )
  const ownerInputRef = useRef<HTMLInputElement>(null)

  const [note, setNote] = useState('')
  const [noteChannel, setNoteChannel] = useState<ActivityChannel>('Call')
  const [noteOutcome, setNoteOutcome] = useState<ActivityOutcome>('Connected')
  const [isSaving, setIsSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const [ownerInput, setOwnerInput] = useState(partner.owner || '')
  const [isSavingOwner, setIsSavingOwner] = useState(false)
  const [isUpdatingHold, setIsUpdatingHold] = useState(false)

  // Payment mini-form state
  const [payAmount, setPayAmount] = useState(() =>
    partner.overdueAmount > 0 ? String(partner.overdueAmount) : partner.outstanding > 0 ? String(partner.outstanding) : '',
  )
  const [payMode, setPayMode] = useState('NEFT')
  const [payRef, setPayRef] = useState('')
  const [isRecordingPay, setIsRecordingPay] = useState(false)

  // Schedule follow-up mini-form state
  const [taskText, setTaskText] = useState(() =>
    partner.overdueAmount > 0
      ? `Collect overdue ${formatINR(partner.overdueAmount)}${partner.oldestOverdueInvoiceNo ? ` (${partner.oldestOverdueInvoiceNo})` : ''}`
      : `Follow up with ${partner.name} for monthly indent`,
  )
  const [taskDue, setTaskDue] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T10:00`
  })
  const [isScheduling, setIsScheduling] = useState(false)

  useEffect(() => {
    if (initialSection === 'assign') {
      ownerInputRef.current?.focus()
    }
  }, [initialSection])

  async function handleOwnerSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSavingOwner(true)
    try {
      await onAssignOwner(partner.id, ownerInput.trim())
    } finally {
      setIsSavingOwner(false)
    }
  }

  async function handleHoldToggle() {
    setIsUpdatingHold(true)
    try {
      await onToggleCreditHold(partner.id, !partner.hasCreditHold)
    } finally {
      setIsUpdatingHold(false)
    }
  }

  async function handlePaymentSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amt = Number(payAmount)
    if (!Number.isFinite(amt) || amt <= 0) return
    setIsRecordingPay(true)
    try {
      await onRecordPayment(partner.id, amt, payMode, payRef.trim() || undefined)
      setPayAmount('')
      setPayRef('')
    } finally {
      setIsRecordingPay(false)
    }
  }

  async function handleScheduleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!taskText.trim() || !taskDue) return
    setIsScheduling(true)
    try {
      await onCreateTask(partner.id, partner.name, taskText.trim(), new Date(taskDue).toISOString())
      setTaskText('')
    } finally {
      setIsScheduling(false)
    }
  }

  async function handleNoteSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = note.trim()
    if (!trimmed) return
    setIsSaving(true)
    try {
      const formatted = formatActivityRemark({
        channel: noteChannel,
        outcome: noteOutcome,
        execName: partner.owner,
        body: trimmed,
      })
      await onLogFollowUp(partner.id, formatted)
      setNote('')
      setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))
    } finally {
      setIsSaving(false)
    }
  }

  function handleQuickOutreach(channel: ActivityChannel) {
    const outcome: ActivityOutcome = channel === 'WhatsApp' ? 'QuoteSent' : 'Sent'
    const label =
      channel === 'Call'
        ? `Initiated outbound call to ${partner.phone || partner.contactName}`
        : channel === 'WhatsApp'
          ? `Sent WhatsApp quote / follow-up to ${partner.phone || partner.contactName}`
          : `Sent email follow-up to ${partner.email || partner.contactName}`
    void onLogFollowUp(
      partner.id,
      formatActivityRemark({
        channel,
        outcome,
        execName: partner.owner,
        body: label,
      }),
    )
  }

  const handleOpenPdf = async (pdfUrl?: string) => {
    if (!pdfUrl) return
    if (isDemoMode) return
    const signed = await getInvoicePdfUrl(pdfUrl)
    if (signed) window.open(signed, '_blank', 'noopener,noreferrer')
  }

  const nowMs = Date.now()
  const openTasks = partnerTasks.filter((t) => !t.completed)

  return (
    <div className="flex flex-col gap-4">
      {/* Status + Full Profile escape hatch */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusPill tone={STATUS_TONE[partner.status]}>{STATUS_LABEL[partner.status]}</StatusPill>
          <span className="text-xs text-muted-foreground">
            Owner:{' '}
            <strong className={partner.owner ? 'text-foreground' : 'text-destructive font-semibold'}>
              {partner.owner ?? 'Unassigned'}
            </strong>
          </span>
        </div>
        {onOpenFullProfile && (
          <button
            type="button"
            onClick={() => onOpenFullProfile(partner, 'overview')}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary cursor-pointer"
          >
            Full CRM record
            <ExternalLink className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Credit Hold / Blocked Dispatch Resolution Box */}
      {partner.hasCreditHold && (
        <div className="rounded-lg border border-destructive/40 bg-destructive-soft p-3.5 flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="size-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs font-bold text-destructive uppercase tracking-wide">Dispatch Blocked — Credit Hold</p>
                <p className="text-xs text-foreground mt-0.5">
                  Overdue balance: <strong>{formatINR(partner.overdueAmount || partner.outstanding)}</strong>
                  {partner.oldestOverdueInvoiceNo ? ` · Oldest: ${partner.oldestOverdueInvoiceNo} (${partner.oldestOverdueDays}d)` : ''}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Owner: {partner.owner ?? 'Unassigned'} · Next action: {partner.nextAction.label}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isUpdatingHold}
              onClick={handleHoldToggle}
              className="shrink-0 rounded border border-destructive/30 bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              {isUpdatingHold ? 'Updating…' : 'Lift hold'}
            </button>
          </div>
        </div>
      )}

      {/* Section Tabs inside the side panel (never leaves dashboard) */}
      <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-muted/60 p-1 text-xs">
        <button
          type="button"
          onClick={() => setSection('overview')}
          className={cn(
            'rounded py-1.5 font-medium transition-colors cursor-pointer',
            section === 'overview' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Summary &amp; Owner
        </button>
        <button
          type="button"
          onClick={() => setSection('invoices')}
          className={cn(
            'rounded py-1.5 font-medium transition-colors cursor-pointer',
            section === 'invoices' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Invoices ({partnerInvoices.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('schedule')}
          className={cn(
            'rounded py-1.5 font-medium transition-colors cursor-pointer',
            section === 'schedule' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Follow-up ({openTasks.length})
        </button>
      </div>

      {/* SECTION 1: OVERVIEW, OWNER & HOLD CONTROLS */}
      {section === 'overview' && (
        <>
          <dl className="grid grid-cols-2 gap-4 rounded-lg border border-border p-3.5">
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
              <span className="text-[11px] text-muted-foreground">
                {partner.daysSinceLastOrder === null ? 'Never ordered' : `Last order ${formatOrderRecency(partner.daysSinceLastOrder)}`}
              </span>
            </div>
            <div className="col-span-2 flex items-center justify-between border-t border-border pt-2.5 text-xs">
              <div>
                <span className="text-muted-foreground">Contact: </span>
                <span className="font-medium text-foreground">{partner.contactName || '—'}</span>
              </div>
              {!partner.hasCreditHold && partner.overdueAmount > 0 && (
                <button
                  type="button"
                  disabled={isUpdatingHold}
                  onClick={handleHoldToggle}
                  className="text-[11px] font-semibold text-destructive hover:underline cursor-pointer"
                >
                  Place credit hold
                </button>
              )}
            </div>
          </dl>

          {/* 6-Month Partner Billing Trajectory */}
          {partner.monthlyTrajectory.length > 0 && (
            <div className="rounded-lg border border-border p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">6-Month Order Trajectory</span>
                <span
                  className={cn(
                    'text-[11px] font-semibold tabular-nums',
                    partner.isSilentChurnRisk
                      ? 'text-destructive'
                      : (partner.momDeltaPct ?? 0) >= 0
                        ? 'text-primary'
                        : 'text-warning',
                  )}
                >
                  {partner.momDeltaPct !== null
                    ? `${partner.momDeltaPct >= 0 ? '+' : ''}${partner.momDeltaPct}% MoM · 3M avg ${formatLakh(partner.rolling3mAvg)}`
                    : `3M avg ${formatLakh(partner.rolling3mAvg)}`}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                {partner.monthlyTrajectory.map((pt) => (
                  <div key={pt.label} className="rounded-md bg-muted/45 px-2 py-1.5">
                    <p className="text-[10px] text-muted-foreground">
                      {pt.label}
                      {pt.isPartial ? ' (MTD)' : ''}
                    </p>
                    <p className="text-xs font-semibold tabular-nums text-foreground mt-0.5">
                      {pt.amount > 0 ? formatLakh(pt.amount) : '₹0'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Inline Owner Assignment */}
          <form onSubmit={handleOwnerSave} className="rounded-lg border border-border bg-muted/30 p-3.5 flex flex-col gap-2">
            <label htmlFor="assign-owner-input" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <UserCheck className="size-3.5 text-primary" aria-hidden="true" />
              Assign Account Owner
            </label>
            <div className="flex gap-2">
              <input
                ref={ownerInputRef}
                id="assign-owner-input"
                list="crm-owner-suggestions"
                value={ownerInput}
                onChange={(e) => setOwnerInput(e.target.value)}
                placeholder="Type owner name (leave blank for Unassigned)"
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
                {isSavingOwner ? 'Saving…' : 'Save owner'}
              </button>
            </div>
          </form>

          {/* Quick Jump Buttons within same panel */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSection('invoices')}
              className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <FileWarning className="size-3.5 text-destructive" aria-hidden="true" />
              Open overdue invoices
            </button>
            <button
              type="button"
              onClick={() => setSection('schedule')}
              className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <CalendarPlus className="size-3.5 text-primary" aria-hidden="true" />
              Schedule follow-up
            </button>
            {partner.phone && (
              <a
                href={`tel:${partner.phone.replace(/\s/g, '')}`}
                onClick={() => handleQuickOutreach('Call')}
                className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted truncate"
              >
                <Phone className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="truncate">{partner.phone}</span>
              </a>
            )}
            {partner.phone && buildWhatsAppUrl(partner.phone) && (
              <a
                href={buildWhatsAppUrl(
                  partner.phone,
                  `Hi ${partner.contactName || partner.name}, sharing an update from Madrosc Pharma.`,
                ) || '#'}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleQuickOutreach('WhatsApp')}
                className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted truncate"
              >
                <MessageCircle className="size-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                <span className="truncate">WhatsApp</span>
              </a>
            )}
            {partner.email && (
              <a
                href={`mailto:${partner.email}`}
                onClick={() => handleQuickOutreach('Email')}
                className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted truncate"
              >
                <Mail className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="truncate">{partner.email}</span>
              </a>
            )}
          </div>

          {/* Log follow-up note */}
          <form onSubmit={handleNoteSubmit} className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="follow-up-note" className="text-xs font-semibold text-foreground">
                Log call / follow-up note
              </label>
              <div className="flex items-center gap-1">
                {(['Call', 'WhatsApp', 'Email'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setNoteChannel(ch)
                      setNoteOutcome(ch === 'Call' ? 'Connected' : ch === 'WhatsApp' ? 'QuoteSent' : 'Sent')
                    }}
                    className={cn(
                      'rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors',
                      noteChannel === ch ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(noteChannel === 'Call'
                ? ([
                    { value: 'Connected', label: 'Connected' },
                    { value: 'NoAnswer', label: 'No answer' },
                    { value: 'QuoteSent', label: 'Quote discussed' },
                  ] as const)
                : ([
                    { value: 'QuoteSent', label: 'Quote / rate card sent' },
                    { value: 'Sent', label: 'Follow-up sent' },
                  ] as const)
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setNoteOutcome(opt.value)}
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors',
                    noteOutcome === opt.value
                      ? 'border-primary bg-info-soft text-primary font-semibold'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <textarea
              id="follow-up-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Call outcome, promised payment date, dispatch hold update…"
              className="w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <p aria-live="polite" className="text-xs text-muted-foreground">
                {savedAt ? `Saved at ${savedAt}` : ''}
              </p>
              <button
                type="submit"
                disabled={!note.trim() || isSaving}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {isSaving ? 'Saving…' : 'Save note'}
              </button>
            </div>
          </form>
        </>
      )}

      {/* SECTION 2: OVERDUE INVOICES & INLINE PAYMENT COLLECTION */}
      {section === 'invoices' && (
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-border p-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Collectible overdue now</p>
              <p className="text-xl font-bold text-destructive tabular-nums">{formatINR(partner.overdueAmount)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Total open balance</p>
              <p className="text-base font-semibold text-foreground tabular-nums">{formatINR(partner.outstanding)}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Recorded Invoices
            </h3>
            {partnerInvoices.length === 0 ? (
              <p className="rounded-lg border border-border p-4 text-center text-xs text-muted-foreground">
                No itemized invoice rows logged for this account yet.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {partnerInvoices.map((inv) => {
                  const ageDays = Math.max(
                    0,
                    Math.floor((nowMs - new Date(inv.date).getTime()) / (1000 * 60 * 60 * 24)),
                  )
                  const isAgedOverdue = partner.outstanding > 0 && ageDays >= 30
                  return (
                    <li key={inv.id} className="flex items-center justify-between gap-2 p-3 text-xs">
                      <div>
                        <p className="font-semibold text-foreground">{inv.invoiceNo || 'Invoice'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDisplayDate(inv.date.slice(0, 10))} · {inv.items?.length || 0} items
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-right">
                        <div>
                          <p className="font-semibold tabular-nums text-foreground">{formatINR(inv.totalAmount)}</p>
                          <span
                            className={cn(
                              'text-[10px] font-semibold',
                              isAgedOverdue ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {isAgedOverdue ? `${ageDays}d overdue` : `${ageDays}d old`}
                          </span>
                        </div>
                        {inv.pdfUrl && !isDemoMode && (
                          <button
                            type="button"
                            onClick={() => handleOpenPdf(inv.pdfUrl)}
                            className="rounded border border-border px-2 py-1 text-[11px] font-medium text-primary hover:bg-muted cursor-pointer"
                          >
                            PDF
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* Inline Payment Recording */}
          <form onSubmit={handlePaymentSubmit} className="rounded-lg border border-border bg-muted/30 p-3.5 flex flex-col gap-3">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
              Record Collection / Payment (stays on dashboard)
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="Amount (₹)"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
              />
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value)}
                className="h-8 rounded-md border border-input bg-card px-2 text-xs text-foreground"
              >
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="UTR / Reference no. (optional)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
            />
            <button
              type="submit"
              disabled={!payAmount || Number(payAmount) <= 0 || isRecordingPay}
              className="h-8 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {isRecordingPay ? 'Recording…' : 'Record payment'}
            </button>
          </form>
        </div>
      )}

      {/* SECTION 3: INLINE FOLLOW-UP SCHEDULING & OPEN TASKS */}
      {section === 'schedule' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleScheduleSubmit} className="rounded-lg border border-border bg-muted/30 p-3.5 flex flex-col gap-3">
            <h3 className="text-xs font-semibold text-foreground">Schedule Follow-up Task</h3>
            <textarea
              rows={2}
              required
              value={taskText}
              onChange={(e) => setTaskText(e.target.value)}
              placeholder="Action required…"
              className="w-full resize-none rounded-md border border-input bg-card px-2.5 py-2 text-xs text-foreground"
            />
            <div className="flex flex-col gap-1">
              <label htmlFor="inline-task-due" className="text-[11px] font-medium text-muted-foreground">
                Follow-up due date &amp; time
              </label>
              <input
                id="inline-task-due"
                type="datetime-local"
                required
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
              />
            </div>
            <button
              type="submit"
              disabled={!taskText.trim() || !taskDue || isScheduling}
              className="h-8 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {isScheduling ? 'Scheduling…' : 'Save follow-up task'}
            </button>
          </form>

          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Open Follow-up Tasks ({openTasks.length})
            </h3>
            {openTasks.length === 0 ? (
              <p className="rounded-lg border border-border p-4 text-center text-xs text-muted-foreground">
                No open follow-up tasks scheduled for this account.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {openTasks.map((t) => {
                  const lateDays = getOverdueFollowUpDays(t.dueDate)
                  const isLate = lateDays > 0
                  return (
                    <li
                      key={t.id}
                      className={cn(
                        'flex items-start justify-between gap-2 p-3 text-xs',
                        isLate && 'bg-destructive-soft/35',
                      )}
                    >
                      <div>
                        <p className="font-medium text-foreground">{t.task}</p>
                        <p className={cn('text-[11px] mt-0.5', isLate ? 'text-destructive font-semibold' : 'text-muted-foreground')}>
                          Follow-up due: {formatDisplayDate(t.dueDate.slice(0, 10))}
                          {isLate ? ` (${lateDays}d overdue)` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleTask(t.id)}
                        title="Mark task done"
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer shrink-0"
                      >
                        <CheckCircle2 className="size-3 text-emerald-600" />
                        Done
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
