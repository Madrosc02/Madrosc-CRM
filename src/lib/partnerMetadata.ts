import type { Customer, MonopolyStatus } from '../types'

const DEFAULT_EXECUTIVES: string[] = []

export const MADROSC_DIVISIONS = [
  'Cardio-Diabetic',
  'Antibiotics',
  'Gastroenterology',
  'Ortho-Neuro',
  'Pediatrics',
  'Derma',
  'General',
] as const

export type BuyingRole = 'Proprietor' | 'Purchase Manager' | 'Accounts' | 'Store Incharge'
export type AgreementStatus = 'Signed' | 'Pending Renewal' | 'Unsigned'
export type PreferredPayMode = 'NEFT' | 'RTGS' | 'UPI' | 'PDC'

export interface BuyingContact {
  id: string
  role: BuyingRole
  name: string
  phone: string
  isPrimaryFallback?: boolean
}

export interface ParsedPartnerMeta {
  city: string
  pincode: string
  gstin: string
  dlExpiryDate: string
  dl20bExpiry: string
  dl21bExpiry: string
  dl20bNo: string
  dl21bNo: string
  agreementStatus: AgreementStatus
  monopolyExpiryDate: string
  lockedPincodes: string[]
  coveredDivisions: string[]
  openDivisions: string[]
  districtPotential: number
  fieldMrsCount: number
  promoSpendYtd: number
  preferredPayMode: PreferredPayMode | null
  chequeReturnCount: number
  creditLimitOverride: number | null
  creditDays: number
  preferredTransport: string
  buyingCommittee: BuyingContact[]
  owner: string | null
  monopolyStatus: MonopolyStatus
}

function findTagValue(tags: string[] | undefined, prefix: string): string {
  if (!tags || tags.length === 0) return ''
  const lowerPrefix = prefix.toLowerCase()
  const found = tags.find((t) => t.toLowerCase().startsWith(lowerPrefix))
  return found ? found.slice(prefix.length).trim() : ''
}

function findAllTagValues(tags: string[] | undefined, prefix: string): string[] {
  if (!tags || tags.length === 0) return []
  const lowerPrefix = prefix.toLowerCase()
  return tags
    .filter((t) => t.toLowerCase().startsWith(lowerPrefix))
    .map((t) => t.slice(prefix.length).trim())
    .filter(Boolean)
}

export function normalizeMonopolyStatus(raw?: string | null): MonopolyStatus {
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'monopoly') {
    return 'Monopoly'
  }
  return 'Non-Monopoly'
}

export function normalizeTerritoryPart(raw?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed || /^unknown$/i.test(trimmed)) return ''
  return trimmed
}

export function isValidGstin(gstin: string): boolean {
  if (!gstin) return false
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin.trim().toUpperCase())
}

function parseDivisionList(raw: string, fallbackTags: string[]): string[] {
  const fromCsv = raw
    ? raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
  if (fromCsv.length > 0) return Array.from(new Set(fromCsv))

  // Infer from legacy category tags if Divs: tag isn't explicitly saved yet
  const inferred = fallbackTags.filter((t) =>
    MADROSC_DIVISIONS.some((div) => div.toLowerCase() === t.trim().toLowerCase()),
  )
  return Array.from(new Set(inferred))
}

export function extractPartnerMeta(customer: Customer): ParsedPartnerMeta {
  const tags = customer.tags || []
  const city = normalizeTerritoryPart(customer.city || customer.town || findTagValue(tags, 'City:'))
  const pincode = (customer.pincode || findTagValue(tags, 'Pin:')).trim()
  const gstin = (customer.gstin || findTagValue(tags, 'GSTIN:')).toUpperCase().trim()

  const baseDl = (customer.dlExpiryDate || findTagValue(tags, 'DLExp:')).trim()
  const dl20bExpiry = (customer.dl20bExpiry || findTagValue(tags, 'DL20B:') || baseDl).trim()
  const dl21bExpiry = (customer.dl21bExpiry || findTagValue(tags, 'DL21B:') || baseDl).trim()
  const dl20bNo = findTagValue(tags, 'DL20BNo:').trim()
  const dl21bNo = findTagValue(tags, 'DL21BNo:').trim()

  const rawAgreement = customer.agreementStatus || findTagValue(tags, 'Agreement:')
  const agreementStatus: AgreementStatus =
    rawAgreement === 'Unsigned' || rawAgreement === 'Pending Renewal' || rawAgreement === 'Signed'
      ? rawAgreement
      : customer.agreementSigned === false
        ? 'Unsigned'
        : gstin || dl20bExpiry || customer.monopolyStatus === 'Monopoly' || customer.agreementSigned === true
          ? 'Signed'
          : 'Pending Renewal'

  const monopolyExpiryDate = (customer.monopolyExpiry || findTagValue(tags, 'MonoExp:')).trim()
  const lockedPinsRaw = findTagValue(tags, 'LockedPins:')
  const lockedPincodes =
    customer.lockedPincodes && customer.lockedPincodes.length > 0
      ? customer.lockedPincodes
      : lockedPinsRaw
        ? lockedPinsRaw
            .split(/[,;\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : pincode
          ? [pincode]
          : []

  const coveredDivisions =
    customer.coveredDivisions && customer.coveredDivisions.length > 0
      ? customer.coveredDivisions
      : parseDivisionList(findTagValue(tags, 'Divs:'), tags)
  const openDivisions =
    customer.openDivisions && customer.openDivisions.length > 0
      ? customer.openDivisions
      : MADROSC_DIVISIONS.filter(
          (d) => !coveredDivisions.some((c) => c.toLowerCase() === d.toLowerCase()),
        )

  const potentialRaw = customer.monthlyPotential ?? Number(findTagValue(tags, 'Potential:'))
  const districtPotential =
    Number.isFinite(potentialRaw) && potentialRaw > 0
      ? potentialRaw
      : Math.max(800000, Math.round(((customer.avg6MoSales || 250000) * 3) / 100000) * 100000)

  const mrsRaw = customer.mrCount ?? Number(findTagValue(tags, 'FieldMRs:'))
  const fieldMrsCount =
    Number.isFinite(mrsRaw) && mrsRaw >= 0 && (customer.mrCount !== undefined || findTagValue(tags, 'FieldMRs:') !== '')
      ? Math.round(mrsRaw)
      : 2

  const promoRaw = customer.promoSpendYtd ?? Number(findTagValue(tags, 'PromoYTD:'))
  const promoSpendYtd =
    Number.isFinite(promoRaw) && promoRaw >= 0 && (customer.promoSpendYtd !== undefined || findTagValue(tags, 'PromoYTD:') !== '')
      ? Math.round(promoRaw)
      : 0

  const payModeRaw = (customer.preferredPaymentMode || findTagValue(tags, 'PayMode:')).toUpperCase()
  const preferredPayMode: PreferredPayMode | null =
    payModeRaw === 'NEFT' || payModeRaw === 'RTGS' || payModeRaw === 'UPI' || payModeRaw === 'PDC'
      ? (payModeRaw as PreferredPayMode)
      : null

  const chqRetRaw = customer.chequeReturnCount ?? Number(findTagValue(tags, 'ChqRet:'))
  const chequeReturnCount = Number.isFinite(chqRetRaw) && chqRetRaw > 0 ? Math.round(chqRetRaw) : 0

  const creditRaw = Number(findTagValue(tags, 'CreditLimit:'))
  const creditLimitOverride = Number.isFinite(creditRaw) && creditRaw > 0 ? Math.round(creditRaw) : null
  const creditDaysRaw = Number(findTagValue(tags, 'CreditDays:'))
  const creditDays = Number.isFinite(creditDaysRaw) && creditDaysRaw > 0 ? Math.round(creditDaysRaw) : 30
  const preferredTransport = findTagValue(tags, 'Transport:').trim()

  const owner = findTagValue(tags, 'Owner:') || null

  // Buying committee contacts from `Contact:<Role>|<Name>|<Phone>` tags
  const taggedContacts: BuyingContact[] = findAllTagValues(tags, 'Contact:')
    .map((raw, idx) => {
      const [roleRaw, nameRaw, phoneRaw] = raw.split('|')
      const role: BuyingRole =
        roleRaw === 'Purchase Manager' ||
        roleRaw === 'Accounts' ||
        roleRaw === 'Store Incharge' ||
        roleRaw === 'Proprietor'
          ? (roleRaw as BuyingRole)
          : 'Purchase Manager'
      return {
        id: `tag-contact-${idx}-${role}-${(phoneRaw || nameRaw || '').trim()}`,
        role,
        name: (nameRaw || 'Desk Contact').trim(),
        phone: (phoneRaw || '').trim(),
      }
    })
    .filter((c) => Boolean(c.name || c.phone))

  const hasProprietor = taggedContacts.some((c) => c.role === 'Proprietor')
  const buyingCommittee: BuyingContact[] = [...taggedContacts]
  if (!hasProprietor && (customer.personName || customer.contact || customer.phone)) {
    buyingCommittee.unshift({
      id: 'primary-proprietor',
      role: 'Proprietor',
      name: customer.personName || 'Primary Proprietor',
      phone: customer.contact || customer.phone || '',
      isPrimaryFallback: true,
    })
  }
  if (!hasProprietor && customer.alternateContact && !buyingCommittee.some((c) => c.phone === customer.alternateContact)) {
    buyingCommittee.push({
      id: 'alt-purchase',
      role: 'Purchase Manager',
      name: 'Desk Order Desk',
      phone: customer.alternateContact,
      isPrimaryFallback: true,
    })
  }

  return {
    city,
    pincode,
    gstin,
    dlExpiryDate: baseDl,
    dl20bExpiry,
    dl21bExpiry,
    dl20bNo,
    dl21bNo,
    agreementStatus,
    monopolyExpiryDate,
    lockedPincodes,
    coveredDivisions,
    openDivisions,
    districtPotential,
    fieldMrsCount,
    promoSpendYtd,
    preferredPayMode,
    chequeReturnCount,
    creditLimitOverride,
    creditDays,
    preferredTransport,
    buyingCommittee,
    owner,
    monopolyStatus: normalizeMonopolyStatus(customer.monopolyStatus),
  }
}

const STRUCTURED_TAG_PREFIX_RE =
  /^(owner|city|pin|gstin|dlexp|dl20b|dl21b|dl20bno|dl21bno|agreement|monoexp|lockedpins|divs|potential|fieldmrs|promoytd|paymode|chqret|creditlimit|creditdays|transport|contact|gapreason):/i

export function isStructuredPartnerTag(tag: string): boolean {
  return STRUCTURED_TAG_PREFIX_RE.test(tag.trim())
}

const DUPLICATE_BADGE_TAG_RE =
  /^(monopoly|non[\s-]?monopoly|dl\s*expiry|dl\s*renewal|dl\s*hold|compliance\s*hold)$/i

export function getCustomerVisibleTags(tags?: string[]): string[] {
  return (tags || []).filter(
    (t) => t.trim() && !isStructuredPartnerTag(t) && !DUPLICATE_BADGE_TAG_RE.test(t.trim()),
  )
}

export function getSanctionedCreditLimit(customer: Customer): number {
  const meta = extractPartnerMeta(customer)
  if (meta.creditLimitOverride && meta.creditLimitOverride > 0) {
    return meta.creditLimitOverride
  }
  return Math.max(300000, Math.ceil(((customer.avg6MoSales || 200000) * 0.5) / 50000) * 50000)
}

export interface CustomerDlStatusInfo {
  status: 'valid' | 'expiring' | 'hold' | 'missing'
  label: 'DL Verified' | 'DL Expiring <60d' | 'DL Hold' | 'DL Missing'
  daysRemaining: number | null
}

export function getCustomerDlStatus(customer: Customer, now: Date = new Date()): CustomerDlStatusInfo {
  const meta = extractPartnerMeta(customer)
  const tagsLower = (customer.tags || []).map((t) => t.trim().toLowerCase())
  const hasHoldTag = tagsLower.some((t) => t === 'dl hold' || t === 'compliance hold')
  const hasExpiringTag = tagsLower.some((t) => t === 'dl expiry' || t === 'dl renewal')

  const dates = [meta.dl20bExpiry, meta.dl21bExpiry]
    .filter(Boolean)
    .map((iso) => {
      const normalized = iso.length === 10 ? `${iso}T00:00:00` : iso
      return new Date(normalized).getTime()
    })
    .filter((ms) => !Number.isNaN(ms))

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  let minDays: number | null = null
  for (const ms of dates) {
    const diff = Math.ceil((ms - todayStart) / (1000 * 60 * 60 * 24))
    if (minDays === null || diff < minDays) minDays = diff
  }

  if (hasHoldTag || (minDays !== null && minDays < 0)) {
    return { status: 'hold', label: 'DL Hold', daysRemaining: minDays }
  }
  if (hasExpiringTag || (minDays !== null && minDays < 60)) {
    return { status: 'expiring', label: 'DL Expiring <60d', daysRemaining: minDays }
  }
  // Honest statutory check: only show green "DL Verified" when an actual expiry date is on file
  if (minDays !== null) {
    return { status: 'valid', label: 'DL Verified', daysRemaining: minDays }
  }
  return { status: 'missing', label: 'DL Missing', daysRemaining: null }
}

export function upsertStructuredTag(
  tags: string[] | undefined,
  prefix: string,
  value: string | null | undefined,
): string[] {
  const lowerPrefix = prefix.toLowerCase()
  const cleaned = (tags || []).filter((t) => !t.toLowerCase().startsWith(lowerPrefix))
  const trimmed = value?.trim()
  if (trimmed) {
    cleaned.push(`${prefix}${trimmed}`)
  }
  return cleaned
}

export function replaceBuyingCommitteeTags(
  tags: string[] | undefined,
  contacts: BuyingContact[],
): string[] {
  const cleaned = (tags || []).filter((t) => !t.toLowerCase().startsWith('contact:'))
  for (const c of contacts) {
    if (c.isPrimaryFallback) continue
    if (!c.name.trim() && !c.phone.trim()) continue
    cleaned.push(`Contact:${c.role}|${c.name.trim()}|${c.phone.trim()}`)
  }
  return cleaned
}

export function getAvailableExecutives(customers: Customer[]): string[] {
  const set = new Set<string>(DEFAULT_EXECUTIVES)
  for (const c of customers) {
    const owner = findTagValue(c.tags, 'Owner:')
    if (owner) set.add(owner)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b))
}

export function extractGapReasons(tags?: string[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const t of tags || []) {
    if (t.toLowerCase().startsWith('gapreason:')) {
      const rest = t.slice('gapreason:'.length)
      const [period, ...reasonParts] = rest.split('|')
      if (period?.trim() && reasonParts.length > 0) {
        map[period.trim()] = reasonParts.join('|').trim()
      }
    }
  }
  return map
}

export function upsertGapReasonTag(
  tags: string[] | undefined,
  periodLabel: string,
  reason: string,
): string[] {
  const targetPrefix = `gapreason:${periodLabel.trim().toLowerCase()}|`
  const cleaned = (tags || []).filter((t) => !t.toLowerCase().startsWith(targetPrefix))
  if (reason.trim()) {
    cleaned.push(`GapReason:${periodLabel.trim()}|${reason.trim()}`)
  }
  return cleaned
}

export function reconcilePartnerDivisions(params: {
  coveredDivisions: string[]
  invoicedSegments: string[]
}): {
  contractedMonopoly: string[]
  activeUnlocked: string[]
  untappedVacant: string[]
} {
  const contractedLower = new Set(params.coveredDivisions.map((d) => d.toLowerCase()))
  const invoicedNormalized = Array.from(new Set(params.invoicedSegments.filter(Boolean)))
  const invoicedLower = new Set(invoicedNormalized.map((d) => d.toLowerCase()))

  const activeUnlocked = invoicedNormalized.filter((d) => !contractedLower.has(d.toLowerCase()))
  const untappedVacant = MADROSC_DIVISIONS.filter(
    (d) => !contractedLower.has(d.toLowerCase()) && !invoicedLower.has(d.toLowerCase()),
  )

  return {
    contractedMonopoly: params.coveredDivisions,
    activeUnlocked,
    untappedVacant,
  }
}
