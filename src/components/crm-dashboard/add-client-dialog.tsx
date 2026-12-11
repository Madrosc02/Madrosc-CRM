import { useState } from 'react'
import { OverlayDialog } from './overlay-dialog'
import type { FilterOption, NewClientInput } from './types'

const EMPTY_CLIENT: NewClientInput = {
  name: '',
  contactName: '',
  phone: '',
  email: '',
  territory: '',
  district: '',
  division: '',
  tier: '',
  owner: '',
}

type FieldErrors = Partial<Record<keyof NewClientInput, string>>

function validate(input: NewClientInput): FieldErrors {
  const errors: FieldErrors = {}
  if (input.name.trim().length < 2) errors.name = 'Enter the firm name.'
  if (input.contactName.trim().length < 2) errors.contactName = 'Enter a contact person.'
  if (!/^\+?[0-9\s-]{10,15}$/.test(input.phone.trim())) errors.phone = 'Enter a valid phone number.'
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) errors.email = 'Enter a valid email.'
  if (!input.territory) errors.territory = 'Select a territory.'
  if (!input.owner.trim()) errors.owner = 'Assign an inside-sales executive.'
  return errors
}

interface AddClientDialogProps {
  open: boolean
  territories: FilterOption[]
  divisions: FilterOption[]
  owners: string[]
  recommendOwner?: (territory: string) => string | null
  onClose: () => void
  onSubmit: (input: NewClientInput) => void | Promise<void>
}

export function AddClientDialog({
  open,
  territories,
  divisions,
  owners,
  recommendOwner,
  onClose,
  onSubmit,
}: AddClientDialogProps) {
  const [values, setValues] = useState<NewClientInput>(EMPTY_CLIENT)
  const [ownerManuallyChosen, setOwnerManuallyChosen] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const set = (key: keyof NewClientInput) => (value: string) => {
    if (key === 'territory') {
      const suggested = !ownerManuallyChosen && recommendOwner ? recommendOwner(value) || '' : undefined
      setValues((prev) => ({
        ...prev,
        territory: value,
        ...(suggested !== undefined ? { owner: suggested } : {}),
      }))
      return
    }
    if (key === 'owner') {
      setOwnerManuallyChosen(Boolean(value.trim()))
    }
    setValues((prev) => ({ ...prev, [key]: value }))
  }

  function handleClose() {
    setValues(EMPTY_CLIENT)
    setOwnerManuallyChosen(false)
    setErrors({})
    onClose()
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextErrors = validate(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    setIsSubmitting(true)
    try {
      await onSubmit({
        ...values,
        name: values.name.trim(),
        contactName: values.contactName.trim(),
        district: values.district.trim(),
      })
      handleClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <OverlayDialog
      open={open}
      variant="modal"
      title="Add client"
      description="Create a new franchise partner or distributor account."
      onClose={handleClose}
      footer={
        <>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="add-client-form"
            disabled={isSubmitting}
            className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? 'Saving…' : 'Save client'}
          </button>
        </>
      }
    >
      <form id="add-client-form" noValidate onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="client-name" label="Firm name" error={errors.name} className="sm:col-span-2">
          <input
            id="client-name"
            value={values.name}
            onChange={(e) => set('name')(e.target.value)}
            maxLength={120}
            placeholder="e.g. Shree Ganesh Pharma Distributors"
            className={inputClass}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'client-name-error' : undefined}
          />
        </Field>
        <Field id="client-contact" label="Contact person" error={errors.contactName}>
          <input
            id="client-contact"
            value={values.contactName}
            onChange={(e) => set('contactName')(e.target.value)}
            maxLength={80}
            className={inputClass}
            aria-invalid={Boolean(errors.contactName)}
            aria-describedby={errors.contactName ? 'client-contact-error' : undefined}
          />
        </Field>
        <Field id="client-phone" label="Phone" error={errors.phone}>
          <input
            id="client-phone"
            type="tel"
            inputMode="tel"
            value={values.phone}
            onChange={(e) => set('phone')(e.target.value)}
            placeholder="+91 98XXX XXXXX"
            className={inputClass}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? 'client-phone-error' : undefined}
          />
        </Field>
        <Field id="client-email" label="Email (optional)" error={errors.email} className="sm:col-span-2">
          <input
            id="client-email"
            type="email"
            value={values.email}
            onChange={(e) => set('email')(e.target.value)}
            className={inputClass}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'client-email-error' : undefined}
          />
        </Field>
        <Field id="client-territory" label="State / Territory" error={errors.territory}>
          <select
            id="client-territory"
            value={values.territory}
            onChange={(e) => set('territory')(e.target.value)}
            className={inputClass}
            aria-invalid={Boolean(errors.territory)}
            aria-describedby={errors.territory ? 'client-territory-error' : undefined}
          >
            <option value="">Select…</option>
            {territories.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="client-district" label="District / City">
          <input
            id="client-district"
            value={values.district}
            onChange={(e) => set('district')(e.target.value)}
            placeholder="e.g. Mumbai"
            maxLength={60}
            className={inputClass}
          />
        </Field>
        <Field id="client-division" label="Territory type">
          <select
            id="client-division"
            value={values.division}
            onChange={(e) => set('division')(e.target.value)}
            className={inputClass}
          >
            <option value="">Non-Monopoly</option>
            {divisions.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="client-tier" label="Partner tier">
          <select id="client-tier" value={values.tier} onChange={(e) => set('tier')(e.target.value)} className={inputClass}>
            <option value="Bronze">Bronze</option>
            <option value="Silver">Silver</option>
            <option value="Gold">Gold</option>
            <option value="Platinum">Platinum</option>
          </select>
        </Field>
        <Field
          id="client-owner"
          label="Assigned executive (auto-routed by territory)"
          error={errors.owner}
          className="sm:col-span-2"
        >
          <input
            id="client-owner"
            list="available-executive-owners"
            value={values.owner}
            onChange={(e) => set('owner')(e.target.value)}
            placeholder="Select or type executive name (e.g. Rajesh K.)"
            className={inputClass}
            aria-invalid={Boolean(errors.owner)}
            aria-describedby={errors.owner ? 'client-owner-error' : undefined}
          />
          <datalist id="available-executive-owners">
            {owners.map((ownerName) => (
              <option key={ownerName} value={ownerName} />
            ))}
          </datalist>
        </Field>
      </form>
    </OverlayDialog>
  )
}

const inputClass =
  'h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 aria-invalid:border-destructive'

function Field({
  id,
  label,
  error,
  className,
  children,
}: {
  id: string
  label: string
  error?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
