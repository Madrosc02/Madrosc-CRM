const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const LAKH = 100_000

export function formatINR(value: number): string {
  return rupeeFormatter.format(Number.isFinite(value) ? value : 0)
}

export function formatLakh(value: number, digits = 2): string {
  const safe = Number.isFinite(value) ? value : 0
  return `₹${(safe / LAKH).toFixed(digits)}L`
}

export function formatLakhAxis(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  return `₹${Math.round(safe / LAKH)}L`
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
