import { parseSchemeRatio } from './leadsEngine';
import type { PartnerProformaRow } from './partnerProforma';

export type MargCellField = 'qty' | 'free' | 'rate' | 'disc' | 'gst';

export const MARG_CELL_ORDER: MargCellField[] = ['qty', 'free', 'rate', 'disc', 'gst'];

export interface BillDiscountSpec {
  mode: 'pct' | 'flat';
  value: number;
}

export interface PharmaSchemeOption {
  id: string;
  label: string;
  hint: string;
}

export const PHARMA_SCHEME_PRESETS: PharmaSchemeOption[] = [
  { id: '10+1', label: '10+1', hint: '1 free per 10 paid (~9.1% bonus)' },
  { id: '10+2', label: '10+2', hint: '2 free per 10 paid (~16.7% bonus)' },
  { id: '20+3', label: '20+3', hint: '3 free per 20 paid (~13.0% bonus)' },
  { id: '10+3', label: '10+3', hint: '3 free per 10 paid (~23.1% bonus)' },
  { id: '5+1', label: '5+1', hint: '1 free per 5 paid (~16.7% bonus)' },
  { id: 'Net', label: 'Net', hint: '0 free units (Net rate billing)' },
];

export interface RemovedRowUndoEntry {
  row: PartnerProformaRow;
  index: number;
  removedAt: number;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Reverse Net-Rate Calculator (Marg F5 / *):
 * Given a desired per-unit net landing price INCLUSIVE of GST, computes exact
 * taxable base Rate (excl. GST) rounded cleanly to 2 decimal places.
 * Example: ₹250 incl. 5% GST => 250 / 1.05 = ₹238.10.
 */
export function computeReverseBaseRate(targetNetInclGst: number, gstPct: number): number {
  const safeTarget = Math.max(0, Number(targetNetInclGst) || 0);
  const safeGst = Math.max(0, Number(gstPct) || 0);
  if (safeTarget <= 0) return 0;
  if (safeGst <= 0) return round2(safeTarget);
  return round2(safeTarget / (1 + safeGst / 100));
}

/**
 * Quick Pharma Scheme Calculator (Marg F3 / F6):
 * Converts a scheme ratio like "10+1", "10+2", "20+3", "10+3" + paid quantity
 * into exact free units.
 * Examples:
 * - Qty 22 + 10+1 => Free 2
 * - Qty 20 + 10+2 => Free 4
 * - Qty 20 + 20+3 => Free 3
 */
export function computePharmaSchemeFreeQty(
  qty: number,
  schemeStr: string,
): { paid: number; free: number; freeQty: number; label: string } {
  const safeQty = Math.max(0, Math.round(Number(qty) || 0));
  const clean = String(schemeStr || '').trim();
  if (!clean || /^net$/i.test(clean)) {
    return { paid: 10, free: 0, freeQty: 0, label: 'Net' };
  }
  const { paid, free } = parseSchemeRatio(clean);
  const freeQty = safeQty > 0 && free > 0 ? Math.floor(safeQty / paid) * free : 0;
  return {
    paid,
    free,
    freeQty,
    label: free > 0 ? `${paid}+${free}` : 'Net',
  };
}

/**
 * Bill-Level Cash Discount (Marg F4):
 * Computes exact ₹ discount amount bounded to [0, taxableGoodsBeforeBillDisc].
 */
export function computeBillDiscountAmount(
  taxableGoodsBeforeBillDisc: number,
  spec: BillDiscountSpec,
): number {
  const base = Math.max(0, round2(taxableGoodsBeforeBillDisc));
  const rawVal = Math.max(0, Number(spec?.value) || 0);
  if (base <= 0 || rawVal <= 0) return 0;
  if (spec.mode === 'pct') {
    const cappedPct = Math.min(99, rawVal);
    return round2(Math.min(base, (base * cappedPct) / 100));
  }
  return round2(Math.min(base, rawVal));
}

const BILL_DISC_TAG_RE = /\s*\[BillCashDisc:(pct|flat):([0-9]+(?:\.[0-9]+)?)\]\s*$/i;

export function serializeBillDiscountIntoNotes(
  rawNotes: string,
  spec: BillDiscountSpec,
): string {
  const stripped = String(rawNotes || '').replace(BILL_DISC_TAG_RE, '').trim();
  const val = Math.max(0, Number(spec?.value) || 0);
  if (val <= 0) return stripped;
  const tag = `[BillCashDisc:${spec.mode}:${round2(val)}]`;
  return stripped ? `${stripped} ${tag}` : tag;
}

export function parseBillDiscountFromNotes(rawNotes?: string | null): {
  cleanNotes: string;
  spec: BillDiscountSpec;
} {
  const str = String(rawNotes || '');
  const m = str.match(BILL_DISC_TAG_RE);
  if (!m) {
    return { cleanNotes: str, spec: { mode: 'pct', value: 0 } };
  }
  return {
    cleanNotes: str.replace(BILL_DISC_TAG_RE, '').trim(),
    spec: {
      mode: m[1].toLowerCase() === 'flat' ? 'flat' : 'pct',
      value: Math.max(0, Number(m[2]) || 0),
    },
  };
}

/**
 * Mode 2: Enter moves forward across row cells and returns to bottom blank row after GST%.
 */
export function resolveMargNextCellOnEnter(field: MargCellField): MargCellField | 'blank_row' {
  const idx = MARG_CELL_ORDER.indexOf(field);
  if (idx < 0 || idx >= MARG_CELL_ORDER.length - 1) return 'blank_row';
  return MARG_CELL_ORDER[idx + 1];
}

/**
 * Mode 2: Esc steps backward inside a row for fast typo correction, and removes row from Qty.
 */
export function resolveMargPrevCellOnEsc(field: MargCellField): MargCellField | 'remove_row' {
  const idx = MARG_CELL_ORDER.indexOf(field);
  if (idx <= 0) return 'remove_row';
  return MARG_CELL_ORDER[idx - 1];
}

export type BlankRowNavAction =
  | { type: 'noop' }
  | { type: 'highlight_row'; nextIndex: number }
  | { type: 'focus_blank_row' }
  | { type: 'open_item_master' }
  | { type: 'open_item_master_for_row'; rowIndex: number }
  | { type: 'remove_row'; rowIndex: number }
  | { type: 'jump_to_freight' };

/**
 * Mode 3: Exact Marg navigation loop between bottom blank row, ↑↓ row highlights,
 * Item Master replacement, row deletion, and Freight jump.
 */
export function resolveBlankRowNavStep(params: {
  key: 'ArrowUp' | 'ArrowDown' | 'Enter' | 'End' | 'Tab' | 'Escape' | 'Delete';
  highlightedRowIndex: number | null;
  rowCount: number;
  hasBlankSearchText?: boolean;
}): BlankRowNavAction {
  const { key, highlightedRowIndex, rowCount, hasBlankSearchText = false } = params;

  if (key === 'ArrowUp') {
    if (rowCount <= 0) return { type: 'noop' };
    if (highlightedRowIndex === null) {
      return { type: 'highlight_row', nextIndex: rowCount - 1 };
    }
    return { type: 'highlight_row', nextIndex: Math.max(0, highlightedRowIndex - 1) };
  }

  if (key === 'ArrowDown') {
    if (highlightedRowIndex === null) return { type: 'noop' };
    if (highlightedRowIndex < rowCount - 1) {
      return { type: 'highlight_row', nextIndex: highlightedRowIndex + 1 };
    }
    return { type: 'focus_blank_row' };
  }

  if (key === 'Enter') {
    if (highlightedRowIndex !== null && highlightedRowIndex >= 0 && highlightedRowIndex < rowCount) {
      return { type: 'open_item_master_for_row', rowIndex: highlightedRowIndex };
    }
    if (!hasBlankSearchText) {
      return { type: 'open_item_master' };
    }
    return { type: 'noop' };
  }

  if (key === 'Escape' || key === 'Delete') {
    if (highlightedRowIndex !== null && highlightedRowIndex >= 0 && highlightedRowIndex < rowCount) {
      return { type: 'remove_row', rowIndex: highlightedRowIndex };
    }
    return { type: 'noop' };
  }

  if (key === 'End' || key === 'Tab') {
    if (highlightedRowIndex === null) {
      return { type: 'jump_to_freight' };
    }
    // End while inspecting a row drops highlight and returns straight to bottom blank row
    if (key === 'End') {
      return { type: 'focus_blank_row' };
    }
    return { type: 'noop' };
  }

  return { type: 'noop' };
}

/**
 * Mode 1: Intercepts single printable alphanumeric keys when focus rests on the bottom blank row.
 */
export function isPrintableBlankRowTrigger(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return /^[a-zA-Z0-9]$/.test(String(e.key || ''));
}

export type FreightField = 'amount' | 'gst' | 'note';

export function resolveNextFreightTarget(field: FreightField): FreightField | 'save_prompt' {
  if (field === 'amount') return 'gst';
  if (field === 'gst') return 'note';
  return 'save_prompt';
}

export function pushRemovedRowUndo(
  stack: RemovedRowUndoEntry[],
  entry: RemovedRowUndoEntry,
  maxSize = 15,
): RemovedRowUndoEntry[] {
  return [...stack.slice(-(maxSize - 1)), entry];
}
