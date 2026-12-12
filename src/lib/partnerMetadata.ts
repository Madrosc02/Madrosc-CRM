import type { Customer, MonopolyStatus } from '../types'

const DEFAULT_EXECUTIVES = ['Rajesh K.', 'Sneha M.', 'Arjun V.']

export interface ParsedPartnerMeta {
  city: string
  pincode: string
  gstin: string
  dlExpiryDate: string
  owner: string | null
  monopolyStatus: MonopolyStatus
}

function findTagValue(tags: string[] | undefined, prefix: string): string {
  if (!tags || tags.length === 0) return ''
  const lowerPrefix = prefix.toLowerCase()
  const found = tags.find((t) => t.toLowerCase().startsWith(lowerPrefix))
  return found ? found.slice(prefix.length).trim() : ''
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

export function extractPartnerMeta(customer: Customer): ParsedPartnerMeta {
  const tags = customer.tags || []
  const cityFromTag = findTagValue(tags, 'City:')
  const pinFromTag = findTagValue(tags, 'Pin:')
  const gstinFromTag = findTagValue(tags, 'GSTIN:')
  const dlFromTag = findTagValue(tags, 'DLExp:')
  const ownerFromTag = findTagValue(tags, 'Owner:')

  return {
    city: normalizeTerritoryPart(customer.city || customer.town || cityFromTag),
    pincode: (customer.pincode || pinFromTag).trim(),
    gstin: (customer.gstin || gstinFromTag).toUpperCase().trim(),
    dlExpiryDate: (customer.dlExpiryDate || dlFromTag).trim(),
    owner: ownerFromTag || null,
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

export function getAvailableExecutives(customers: Customer[]): string[] {
  const set = new Set<string>(DEFAULT_EXECUTIVES)
  for (const c of customers) {
    const owner = findTagValue(c.tags, 'Owner:')
    if (owner) set.add(owner)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b))
}
