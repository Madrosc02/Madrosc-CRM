import { formatINR, formatIstDateTime, formatLakh } from './format'
import type { ExecutivePerformance, FranchisePartner, TerritoryPerformance } from './types'

export interface BoardroomSnapshotData {
  scopeLabel: string
  periodMonthLabel: string
  generatedAt: Date
  billedMtd: number
  target: number
  eomRunRate: number
  cashCollectedMtd: number
  collectionEfficiencyPct: number | null
  totalReceivables: number
  overdue31Plus: number
  dsoDays: number | null
  dueIn7Days: number
  activePartnersMtd: number
  activePartners90d: number
  totalPartners: number
  avgOrderValue: number
  chequeReturnCount: number
  missingGstCount: number
  dlAlertCount: number
  monopolyExpiringCount: number
  avgDispatchTatDays: number | null
  territories: TerritoryPerformance[]
  executives: ExecutivePerformance[]
  topRiskPartners: FranchisePartner[]
}

const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/**
 * Opens a clean printable A4 1-page Boardroom Executive Snapshot.
 * Strictly zero Cost / Purchase Rate / Net Margin / Manufacturer / PTS / PTR exposure.
 */
export function openBoardroomPdfSnapshot(data: BoardroomSnapshotData): boolean {
  const win = window.open('', '_blank', 'width=1024,height=760')
  if (!win) return false

  const attPct = data.target > 0 ? Math.round((data.billedMtd / data.target) * 100) : 0
  const terrRows = data.territories
    .filter((t) => t.billed > 0 || t.overdueReceivables > 0)
    .sort((a, b) => b.billed - a.billed)
    .slice(0, 10)
    .map(
      (t) => `
      <tr>
        <td>${esc(t.state)}</td>
        <td class="num">${esc(formatLakh(t.billed))}</td>
        <td class="num">${t.allocatedTarget !== null ? esc(formatLakh(t.allocatedTarget)) : '—'}</td>
        <td class="num">${t.targetPct !== null ? `${Math.round(t.targetPct)}%` : '—'}</td>
        <td class="num">${t.overdueReceivables > 0 ? esc(formatLakh(t.overdueReceivables)) : '—'}</td>
        <td class="num">${t.activeAccountCount ?? '—'}/${t.accountCount}</td>
      </tr>`,
    )
    .join('')

  const execRows = data.executives
    .slice(0, 8)
    .map(
      (e) => `
      <tr>
        <td>${esc(e.owner)} <span class="muted">(${esc(e.role)})</span></td>
        <td class="num">${esc(formatLakh(e.billedMtd))} / ${esc(formatLakh(e.quota))}</td>
        <td class="num">${e.attainmentPct !== null ? `${Math.round(e.attainmentPct)}%` : '—'}</td>
        <td class="num">${esc(formatLakh(e.collectedMtd))}</td>
        <td class="num">${e.callsLogged} / ${e.whatsappSent} WA</td>
        <td class="num">${e.breachedFollowUps}</td>
      </tr>`,
    )
    .join('')

  const riskRows = data.topRiskPartners
    .slice(0, 8)
    .map(
      (p) => `
      <tr>
        <td>${esc(p.name)}</td>
        <td>${esc(p.territory)}</td>
        <td>${esc(p.status.toUpperCase())}</td>
        <td class="num">${p.overdueAmount > 0 ? esc(formatINR(p.overdueAmount)) : '—'}</td>
        <td class="num">${esc(formatINR(p.outstanding))}</td>
        <td class="num">${p.daysSinceLastOrder === null ? 'Never' : `${p.daysSinceLastOrder}d`}</td>
      </tr>`,
    )
    .join('')

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Madrosc Pharma — Executive Snapshot (${esc(data.periodMonthLabel)})</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0F172A; margin: 0; font-size: 11px; line-height: 1.4; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F1E3D; padding-bottom: 8px; margin-bottom: 12px; }
    .hdr h1 { margin: 0; font-size: 18px; color: #0F1E3D; }
    .hdr .sub { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px; background: #F8FAFC; }
    .kpi .lbl { font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #64748B; font-weight: 700; }
    .kpi .val { font-size: 15px; font-weight: 800; color: #0F172A; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .kpi .meta { font-size: 9.5px; color: #475569; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .strip { display: flex; gap: 12px; flex-wrap: wrap; border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px 10px; margin-bottom: 12px; background: #FFFFFF; font-size: 10px; }
    h2 { font-size: 11.5px; text-transform: uppercase; letter-spacing: .04em; color: #1E3A8A; margin: 12px 0 4px; border-bottom: 1px solid #CBD5E1; padding-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 6px; }
    th, td { border-bottom: 1px solid #E2E8F0; padding: 4px 6px; text-align: left; }
    th { background: #EBF2FC; color: #1E3A5F; font-size: 9px; text-transform: uppercase; letter-spacing: .03em; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: #64748B; }
    .print-bar { margin-bottom: 10px; text-align: right; }
    .print-btn { background: #0F1E3D; color: #FFF; border: 0; border-radius: 5px; padding: 6px 12px; font-weight: 600; cursor: pointer; font-size: 11px; }
    @media print { .print-bar { display: none; } }
  </style>
</head>
<body>
  <div class="print-bar"><button class="print-btn" onclick="window.print()">Print / Save PDF</button></div>
  <div class="hdr">
    <div>
      <h1>Madrosc Pharma — Executive Boardroom Snapshot</h1>
      <div class="sub">${esc(data.periodMonthLabel)} · Scope: ${esc(data.scopeLabel)} · Generated ${esc(formatIstDateTime(data.generatedAt))}</div>
    </div>
    <div class="sub">Commercial Summary (Strictly Confidential)</div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="lbl">Billed MTD</div>
      <div class="val">${esc(formatLakh(data.billedMtd))}</div>
      <div class="meta">EOM Pace: ${esc(formatLakh(data.eomRunRate))}</div>
    </div>
    <div class="kpi">
      <div class="lbl">Target Attainment</div>
      <div class="val">${attPct}%</div>
      <div class="meta">Goal: ${esc(formatLakh(data.target))}</div>
    </div>
    <div class="kpi">
      <div class="lbl">Cash Collected</div>
      <div class="val">${esc(formatLakh(data.cashCollectedMtd))}</div>
      <div class="meta">CEI: ${data.collectionEfficiencyPct !== null ? `${data.collectionEfficiencyPct}%` : '—'}</div>
    </div>
    <div class="kpi">
      <div class="lbl">Receivables / DSO</div>
      <div class="val">${esc(formatLakh(data.totalReceivables))}</div>
      <div class="meta">OD: ${esc(formatLakh(data.overdue31Plus))} · DSO ${data.dsoDays ?? '—'}d</div>
    </div>
    <div class="kpi">
      <div class="lbl">Active Base (90D)</div>
      <div class="val">${data.activePartners90d}/${data.totalPartners}</div>
      <div class="meta">${data.activePartnersMtd} MTD · AOV ${esc(formatLakh(data.avgOrderValue, 1))}</div>
    </div>
  </div>

  <div class="strip">
    <span><strong>Due Next 7d:</strong> ${esc(formatLakh(data.dueIn7Days))}</span>
    <span><strong>Cheque Returns:</strong> ${data.chequeReturnCount} accts</span>
    <span><strong>DL 20B/21B Alerts:</strong> ${data.dlAlertCount}</span>
    <span><strong>Missing GST:</strong> ${data.missingGstCount}</span>
    <span><strong>Monopoly Renewals (&le;60d):</strong> ${data.monopolyExpiringCount}</span>
    <span><strong>Avg Dispatch TAT:</strong> ${data.avgDispatchTatDays !== null ? `${data.avgDispatchTatDays}d` : 'N/A'}</span>
  </div>

  <h2>Top Territories</h2>
  <table>
    <thead><tr><th>Territory</th><th class="num">Billed</th><th class="num">Target</th><th class="num">%</th><th class="num">Overdue AR</th><th class="num">Active/Total</th></tr></thead>
    <tbody>${terrRows || '<tr><td colspan="6" class="muted">No territory activity recorded.</td></tr>'}</tbody>
  </table>

  <h2>Executive Scorecard</h2>
  <table>
    <thead><tr><th>Executive</th><th class="num">Billed / Quota</th><th class="num">%</th><th class="num">Collected</th><th class="num">Calls / WA</th><th class="num">SLA Breaches</th></tr></thead>
    <tbody>${execRows || '<tr><td colspan="6" class="muted">No executives in scope.</td></tr>'}</tbody>
  </table>

  <h2>Priority Risk &amp; Action Accounts</h2>
  <table>
    <thead><tr><th>Partner</th><th>Territory</th><th>Status</th><th class="num">Overdue</th><th class="num">Outstanding</th><th class="num">Idle</th></tr></thead>
    <tbody>${riskRows || '<tr><td colspan="6" class="muted">No urgent accounts flagged.</td></tr>'}</tbody>
  </table>
</body>
</html>`

  win.document.open()
  win.document.write(html)
  win.document.close()
  return true
}
