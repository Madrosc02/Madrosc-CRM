import * as XLSX from 'xlsx'
import type { ExecutivePerformance, FranchisePartner, TerritoryPerformance } from './types'

function escapeCell(value: string | number): string {
  const text = String(value)
  // Prefix formula-like cells so spreadsheets don't execute them.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

function triggerCsvDownload(csv: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export function downloadPartnersCsv(partners: FranchisePartner[], fileName = 'franchise-action-queue.csv') {
  const header = [
    'Partner',
    'Contact',
    'Tier',
    'Territory',
    'District',
    'Billed MTD (INR)',
    '90D Realized (INR)',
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
    p.district ?? '',
    p.billedThisMonth,
    p.rolling90dRevenue,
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
  triggerCsvDownload(csv, fileName)
}

export function downloadTerritoriesCsv(territories: TerritoryPerformance[], fileName = 'territory-matrix.csv') {
  const header = [
    'Territory',
    'Billed MTD (INR)',
    'Allocated Target (INR)',
    'Quota Source',
    'Attainment (%)',
    'Gap (INR)',
    'Collected MTD (INR)',
    'Collection Ratio (%)',
    'Overdue Receivables (INR)',
    'Total Accounts',
    'Active MTD Accounts',
    'Monopoly Districts',
    'Non-Monopoly Districts',
    'Vacant Districts',
  ]
  const rows = territories.map((t) => [
    t.state,
    t.billed,
    t.allocatedTarget ?? '',
    t.quotaSource ?? '',
    t.targetPct !== null ? `${Math.round(t.targetPct)}%` : '',
    t.gap ?? '',
    t.collectedMtd ?? '',
    t.collectionRatioPct !== null && t.collectionRatioPct !== undefined ? `${t.collectionRatioPct}%` : '',
    t.overdueReceivables,
    t.accountCount,
    t.activeAccountCount ?? '',
    t.monopolyCount ?? '',
    t.nonMonopolyCount ?? '',
    t.vacantCount ?? '',
  ])
  const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n')
  triggerCsvDownload(csv, fileName)
}

export function downloadExecutivesCsv(executives: ExecutivePerformance[], fileName = 'executive-scorecard.csv') {
  const header = [
    'Executive',
    'Role',
    'Accounts',
    'Active MTD',
    'Dormant',
    'Billed MTD (INR)',
    'Quota (INR)',
    'Attainment (%)',
    'Required Daily Run Rate (INR)',
    'Collected MTD (INR)',
    'Overdue Receivables (INR)',
    'Collection Ratio (%)',
    'Calls Logged',
    'Connected Calls',
    'Connect Rate (%)',
    'WhatsApp Sent',
    'Quotes Sent',
    'Emails Sent',
    'Avg Order Value (INR)',
    'SLA Breaches',
  ]
  const rows = executives.map((e) => [
    e.owner,
    e.role,
    e.accountCount,
    e.activeAccountCount,
    e.dormantAccountCount,
    e.billedMtd,
    e.quota,
    e.attainmentPct !== null ? `${Math.round(e.attainmentPct)}%` : '',
    Math.round(e.requiredDailyRunRate),
    e.collectedMtd,
    e.overdueReceivables,
    e.collectionRatioPct !== null ? `${e.collectionRatioPct}%` : '',
    e.callsLogged,
    e.connectedCalls,
    e.connectRatePct !== null ? `${e.connectRatePct}%` : '',
    e.whatsappSent,
    e.quotesSent,
    e.emailsSent,
    e.avgOrderValue,
    e.breachedFollowUps,
  ])
  const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n')
  triggerCsvDownload(csv, fileName)
}

/**
 * Multi-sheet Excel workbook (.xlsx) using existing xlsx package.
 * Strictly excludes internal Cost, Purchase Rate, Net Margin, Manufacturer, PTS, and PTR.
 */
export function downloadDashboardXlsx(params: {
  partners: FranchisePartner[]
  territories: TerritoryPerformance[]
  executives: ExecutivePerformance[]
  scopeLabel: string
  periodMonthLabel: string
  summaryKpis: Array<{ Metric: string; Value: string | number }>
  fileName?: string
}) {
  const {
    partners,
    territories,
    executives,
    scopeLabel,
    periodMonthLabel,
    summaryKpis,
    fileName = 'madrosc-commercial-overview.xlsx',
  } = params

  const wb = XLSX.utils.book_new()

  const kpiSheet = XLSX.utils.json_to_sheet([
    { Metric: 'Report Period', Value: periodMonthLabel },
    { Metric: 'Active Scope', Value: scopeLabel },
    ...summaryKpis,
  ])
  XLSX.utils.book_append_sheet(wb, kpiSheet, 'Executive Summary')

  const queueSheet = XLSX.utils.json_to_sheet(
    partners.map((p) => ({
      Partner: p.name,
      Contact: p.contactName,
      Tier: p.tier ?? '',
      Territory: p.territory,
      District: p.district ?? '',
      Division: p.division,
      Cohort: p.cohort,
      'Billed MTD (INR)': p.billedThisMonth,
      '90D Realized (INR)': p.rolling90dRevenue,
      'Avg 6M Sales (INR)': p.avg6MoSales,
      'MoM Trend (%)': p.momDeltaPct ?? '',
      'Overdue (INR)': p.overdueAmount,
      'Outstanding (INR)': p.outstanding,
      'Days Idle': p.daysSinceLastOrder ?? 'Never ordered',
      Status: p.status,
      Owner: p.owner ?? 'Unassigned',
      'Follow-up Due': p.nextDueDate ? p.nextDueDate.slice(0, 10) : '',
    })),
  )
  XLSX.utils.book_append_sheet(wb, queueSheet, 'Action Queue')

  const terrSheet = XLSX.utils.json_to_sheet(
    territories.map((t) => ({
      Territory: t.state,
      'Billed MTD (INR)': t.billed,
      'Target (INR)': t.allocatedTarget ?? '',
      'Quota Source': t.quotaSource ?? '',
      'Attainment (%)': t.targetPct !== null ? Math.round(t.targetPct) : '',
      'Gap (INR)': t.gap ?? '',
      'Collected MTD (INR)': t.collectedMtd ?? '',
      'Collection Ratio (%)': t.collectionRatioPct ?? '',
      'Overdue AR (INR)': t.overdueReceivables,
      'Active Accounts': t.activeAccountCount ?? '',
      'Total Accounts': t.accountCount,
      'Monopoly Districts': t.monopolyCount ?? '',
      'Vacant Districts': t.vacantCount ?? '',
    })),
  )
  XLSX.utils.book_append_sheet(wb, terrSheet, 'Territories')

  const execSheet = XLSX.utils.json_to_sheet(
    executives.map((e) => ({
      Executive: e.owner,
      Role: e.role,
      Accounts: e.accountCount,
      'Active MTD': e.activeAccountCount,
      Dormant: e.dormantAccountCount,
      'Billed MTD (INR)': e.billedMtd,
      'Quota (INR)': e.quota,
      'Attainment (%)': e.attainmentPct !== null ? Math.round(e.attainmentPct) : '',
      'Collected MTD (INR)': e.collectedMtd,
      'Overdue AR (INR)': e.overdueReceivables,
      'Collection Ratio (%)': e.collectionRatioPct ?? '',
      'Calls Logged': e.callsLogged,
      'Connected Calls': e.connectedCalls,
      'WhatsApp Sent': e.whatsappSent,
      'SLA Breaches': e.breachedFollowUps,
    })),
  )
  XLSX.utils.book_append_sheet(wb, execSheet, 'Executives')

  XLSX.writeFile(wb, fileName)
}
