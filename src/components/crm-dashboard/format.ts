const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const LAKH = 100_000
const CRORE = 10_000_000

export function formatINR(value: number): string {
  return rupeeFormatter.format(Number.isFinite(value) ? value : 0)
}

export function formatLakh(value: number, digits = 2): string {
  const safe = Number.isFinite(value) ? value : 0
  if (Math.abs(safe) >= CRORE) {
    return `₹${(safe / CRORE).toFixed(2)}Cr`
  }
  return `₹${(safe / LAKH).toFixed(digits)}L`
}

/**
 * Smart Y-axis formatter: avoids repeating "₹0L" for small partners or 7-day views.
 * - >= ₹1Cr -> ₹1.2Cr
 * - >= ₹1L  -> ₹2L or ₹1.5L when non-integer
 * - < ₹1L   -> ₹45K / ₹0
 */
export function formatLakhAxis(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const abs = Math.abs(safe)
  if (abs === 0) return '₹0'
  if (abs >= CRORE) {
    const cr = safe / CRORE
    return `₹${Number.isInteger(cr) ? cr.toFixed(0) : cr.toFixed(1)}Cr`
  }
  if (abs >= LAKH) {
    const l = safe / LAKH
    return `₹${Math.abs(l - Math.round(l)) < 0.05 ? Math.round(l) : l.toFixed(1)}L`
  }
  const k = Math.round(safe / 1000)
  return `₹${k}K`
}

export function toLakh(value: number): number {
  return (Number.isFinite(value) ? value : 0) / LAKH
}

export function fromLakh(value: number): number {
  return (Number.isFinite(value) ? value : 0) * LAKH
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—'
  const date = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) return isoDate
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}

export function formatIstTime(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) return ''
  return `${d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  })} IST`
}

export function formatIstDateTime(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) return '—'
  const datePart = d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  })
  return `${datePart}, ${formatIstTime(d)}`
}
