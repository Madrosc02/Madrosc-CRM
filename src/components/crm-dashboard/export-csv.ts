import type { FranchisePartner } from './types'

function escapeCell(value: string | number): string {
  const text = String(value)
  // Prefix formula-like cells so spreadsheets don't execute them.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function downloadPartnersCsv(partners: FranchisePartner[], fileName = 'franchise-follow-ups.csv') {
  const header = ['Partner', 'Contact', 'Tier', 'Territory', 'Days since last order', 'Outstanding (INR)', 'Status', 'Owner', 'Next action']
  const rows = partners.map((p) => [
    p.name,
    p.contactName,
    p.tier ?? '',
    p.territory,
    p.daysSinceLastOrder,
    p.outstanding,
    p.status,
    p.owner ?? '',
    p.nextAction.label,
  ])
  const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
