import type { FranchisePartner } from './types'

function escapeCell(value: string | number): string {
  const text = String(value)
  // Prefix formula-like cells so spreadsheets don't execute them.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function downloadPartnersCsv(partners: FranchisePartner[], fileName = 'franchise-action-queue.csv') {
  const header = [
    'Partner',
    'Contact',
    'Tier',
    'Territory',
    'Billed MTD (INR)',
    'Avg 6M Sales (INR)',
    'Trajectory vs Baseline (%)',
    'Silent Churn Risk',
    'Overdue Now (INR)',
    'Oldest Overdue Invoice',
    'Total Outstanding (INR)',
    'Days Since Last Order',
    'Status',
    'Owner',
    'Follow-up Due',
    'Next Action',
  ]
  const rows = partners.map((p) => [
    p.name,
    p.contactName,
    p.tier ?? '',
    p.territory,
    p.billedThisMonth,
    p.avg6MoSales,
    p.momDeltaPct !== null ? `${p.momDeltaPct}%` : '',
    p.isSilentChurnRisk ? 'Yes' : 'No',
    p.overdueAmount,
    p.oldestOverdueInvoiceNo ? `${p.oldestOverdueInvoiceNo} (${p.oldestOverdueDays ?? 0}d)` : '',
    p.outstanding,
    p.daysSinceLastOrder ?? '',
    p.status,
    p.owner ?? 'Unassigned',
    p.nextDueDate ? p.nextDueDate.slice(0, 10) : '',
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
