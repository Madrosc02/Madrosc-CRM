import type { Customer, MonopolyStatus } from '../types'

const DEFAULT_EXECUTIVES = ['Rajesh K.', 'Sneha M.', 'Arjun V.']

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
    buyingCommittee,
    owner,
    monopolyStatus: normalizeMonopolyStatus(customer.monopolyStatus),
  }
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
