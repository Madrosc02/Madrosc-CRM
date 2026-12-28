import { useCallback, useEffect } from 'react';
import type React from 'react';
import {
  isPrintableBlankRowTrigger,
  resolveBlankRowNavStep,
  resolveMargNextCellOnEnter,
  resolveMargPrevCellOnEsc,
  resolveNextFreightTarget,
  type FreightField,
  type MargCellField,
} from '../lib/margProformaEngine';
import type { PartnerProformaRow } from '../lib/partnerProforma';

interface UseMargProformaKeyboardOptions {
  enabled: boolean;
  items: PartnerProformaRow[];
  highlightedRowIndex: number | null;
  setHighlightedRowIndex: React.Dispatch<React.SetStateAction<number | null>>;
  focusedRowId: string | null;
  autoOpenNextItem: boolean;
  addSearch: string;
  addMenuOpen: boolean;
  highlightedAddIdx: number;
  filteredQuickAddLength: number;
  hasBlockingOverlay: boolean;
  hasUndoHistory: boolean;
  refs: {
    addInputRef: React.RefObject<HTMLInputElement | null>;
    qtyRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
    freeRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
    rateRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
    discRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
    gstRefs: React.MutableRefObject<Record<string, HTMLSelectElement | null>>;
    freightInputRef: React.RefObject<HTMLInputElement | null>;
    freightGstRef: React.RefObject<HTMLSelectElement | null>;
    freightNoteRef: React.RefObject<HTMLInputElement | null>;
  };
  actions: {
    openItemMasterNew: (initialQuery?: string) => void;
    openItemMasterForRow: (row: PartnerProformaRow) => void;
    stepQuickAdd: (delta: -1 | 1) => void;
    pickQuickAddAt: (index: number) => void;
    closeAddMenu: () => void;
    clearAddSearch: () => void;
    removeRowWithUndo: (row: PartnerProformaRow, index: number) => void;
    undoLastRemovedRow: () => void;
    applyQtySchemeFree: (row: PartnerProformaRow) => void;
    jumpToFreight: () => void;
    openSavePrompt: () => void;
    openDealHistory: (row: PartnerProformaRow) => void;
    openSchemePicker: (row: PartnerProformaRow) => void;
    openReverseNetRate: (row: PartnerProformaRow) => void;
    openBillDiscount: () => void;
    openCopyProforma: () => void;
    openGstSummary: () => void;
    openShareHub: () => void;
    openHelpCheatSheet: () => void;
    triggerPdfDownload: () => void;
    onSheetTopLevelEscape: () => void;
  };
}

function focusAndSelectInput(el: HTMLInputElement | HTMLSelectElement | null | undefined) {
  if (!el) return;
  el.focus();
  if ('select' in el && typeof el.select === 'function') {
    el.select();
  }
}

function isTextEditableElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return type !== 'checkbox' && type !== 'radio' && type !== 'button';
  }
  return Boolean(el.isContentEditable);
}

/**
 * Centralized 4-Mode Marg ERP Keyboard State Controller shared cleanly across
 * Partner CRM and Growth & Acquisition Proforma Billing Sheets.
 */
export function useMargProformaKeyboard(opts: UseMargProformaKeyboardOptions) {
  const {
    enabled,
    items,
    highlightedRowIndex,
    setHighlightedRowIndex,
    focusedRowId,
    autoOpenNextItem,
    addSearch,
    addMenuOpen,
    highlightedAddIdx,
    filteredQuickAddLength,
    hasBlockingOverlay,
    hasUndoHistory,
    refs,
    actions,
  } = opts;

  const focusCell = useCallback(
    (rowId: string, field: MargCellField) => {
      switch (field) {
        case 'qty':
          focusAndSelectInput(refs.qtyRefs.current[rowId]);
          break;
        case 'free':
          focusAndSelectInput(refs.freeRefs.current[rowId]);
          break;
        case 'rate':
          focusAndSelectInput(refs.rateRefs.current[rowId]);
          break;
        case 'disc':
          focusAndSelectInput(refs.discRefs.current[rowId]);
          break;
        case 'gst':
          refs.gstRefs.current[rowId]?.focus();
          break;
      }
    },
    [refs],
  );

  const focusBlankRow = useCallback(() => {
    setHighlightedRowIndex(null);
    window.setTimeout(() => {
      refs.addInputRef.current?.focus();
    }, 10);
  }, [refs.addInputRef, setHighlightedRowIndex]);

  const resolveActiveTargetRow = useCallback((): PartnerProformaRow | null => {
    if (highlightedRowIndex !== null && items[highlightedRowIndex]) {
      return items[highlightedRowIndex];
    }
    if (focusedRowId) {
      const found = items.find((r) => r.rowId === focusedRowId);
      if (found) return found;
    }
    return items[items.length - 1] || null;
  }, [highlightedRowIndex, items, focusedRowId]);

  const handleRowCellKeyDown = useCallback(
    (
      row: PartnerProformaRow,
      rowIndex: number,
      field: MargCellField,
      e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    ) => {
      // Allow browser-safe power shortcuts right inside row cells
      if (e.key === 'F3' || e.key === 'F6') {
        e.preventDefault();
        e.stopPropagation();
        if (field === 'qty') actions.applyQtySchemeFree(row);
        actions.openSchemePicker(row);
        return;
      }
      if (e.key === 'F5' || (field === 'rate' && e.key === '*')) {
        e.preventDefault();
        e.stopPropagation();
        actions.openReverseNetRate(row);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        e.stopPropagation();
        actions.openDealHistory(row);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        if (field === 'qty') actions.applyQtySchemeFree(row);
        focusBlankRow();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const prev = resolveMargPrevCellOnEsc(field);
        if (prev === 'remove_row') {
          actions.removeRowWithUndo(row, rowIndex);
          window.setTimeout(() => {
            const fallbackRow = items[rowIndex + 1] || items[rowIndex - 1] || null;
            if (fallbackRow) {
              focusAndSelectInput(refs.qtyRefs.current[fallbackRow.rowId]);
            } else {
              focusBlankRow();
            }
          }, 20);
        } else {
          focusCell(row.rowId, prev);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (field === 'qty') {
          actions.applyQtySchemeFree(row);
        }
        if (field === 'disc' && autoOpenNextItem) {
          actions.openItemMasterNew('');
          return;
        }
        const next = resolveMargNextCellOnEnter(field);
        if (next === 'blank_row') {
          focusBlankRow();
        } else {
          focusCell(row.rowId, next);
        }
      }
    },
    [actions, autoOpenNextItem, focusBlankRow, focusCell, items, refs.qtyRefs],
  );

  const handleBlankRowKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      // Quick dropdown search mode active (if dropdown is manually open with typed text)
      if (addMenuOpen && addSearch.trim()) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          actions.stepQuickAdd(1);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          actions.stepQuickAdd(-1);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          actions.closeAddMenu();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (filteredQuickAddLength > 0) {
            actions.pickQuickAddAt(highlightedAddIdx);
          } else {
            actions.closeAddMenu();
            actions.openItemMasterNew(addSearch.trim());
          }
          return;
        }
      }

      // Mode 1: Typing any alphanumeric character on bottom blank row -> immediate Marg Item Master
      if (
        highlightedRowIndex === null &&
        !addSearch.trim() &&
        isPrintableBlankRowTrigger(e)
      ) {
        e.preventDefault();
        e.stopPropagation();
        actions.closeAddMenu();
        actions.openItemMasterNew(e.key);
        return;
      }

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Enter' ||
        e.key === 'End' ||
        e.key === 'Tab' ||
        e.key === 'Escape' ||
        e.key === 'Delete'
      ) {
        const step = resolveBlankRowNavStep({
          key: e.key,
          highlightedRowIndex,
          rowCount: items.length,
          hasBlankSearchText: Boolean(addSearch.trim()),
        });

        if (step.type === 'highlight_row') {
          e.preventDefault();
          e.stopPropagation();
          setHighlightedRowIndex(step.nextIndex);
          return;
        }
        if (step.type === 'focus_blank_row') {
          e.preventDefault();
          e.stopPropagation();
          focusBlankRow();
          return;
        }
        if (step.type === 'open_item_master') {
          e.preventDefault();
          e.stopPropagation();
          actions.closeAddMenu();
          actions.openItemMasterNew('');
          return;
        }
        if (step.type === 'open_item_master_for_row') {
          const targetRow = items[step.rowIndex];
          if (targetRow) {
            e.preventDefault();
            e.stopPropagation();
            actions.openItemMasterForRow(targetRow);
          }
          return;
        }
        if (step.type === 'remove_row') {
          const targetRow = items[step.rowIndex];
          if (targetRow) {
            e.preventDefault();
            e.stopPropagation();
            actions.removeRowWithUndo(targetRow, step.rowIndex);
            const nextLen = items.length - 1;
            if (nextLen <= 0) {
              setHighlightedRowIndex(null);
            } else {
              setHighlightedRowIndex(Math.min(step.rowIndex, nextLen - 1));
            }
          }
          return;
        }
        if (step.type === 'jump_to_freight') {
          e.preventDefault();
          e.stopPropagation();
          actions.closeAddMenu();
          actions.jumpToFreight();
        }
      }
    },
    [
      actions,
      addMenuOpen,
      addSearch,
      filteredQuickAddLength,
      focusBlankRow,
      highlightedAddIdx,
      highlightedRowIndex,
      items,
      setHighlightedRowIndex,
    ],
  );

  const handleFreightKeyDown = useCallback(
    (field: FreightField, e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        focusBlankRow();
        return;
      }
      if (e.key === 'Enter' || e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'End') {
          actions.openSavePrompt();
          return;
        }
        const next = resolveNextFreightTarget(field);
        if (next === 'gst') {
          refs.freightGstRef.current?.focus();
        } else if (next === 'note') {
          focusAndSelectInput(refs.freightNoteRef.current);
        } else {
          actions.openSavePrompt();
        }
      }
    },
    [actions, focusBlankRow, refs.freightGstRef, refs.freightNoteRef],
  );

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (hasBlockingOverlay) return;

      const active = document.activeElement as HTMLElement | null;
      const inEditable = isTextEditableElement(active);
      const onBlankInput = active === refs.addInputRef.current;

      // Global Power Shortcuts (safe from browser Ctrl+W / Ctrl+T hijacks)
      if (e.key === 'F1') {
        e.preventDefault();
        actions.openHelpCheatSheet();
        return;
      }
      if (e.key === '?' && !inEditable) {
        e.preventDefault();
        actions.openHelpCheatSheet();
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        actions.closeAddMenu();
        actions.openItemMasterNew(addSearch.trim());
        return;
      }
      if (e.key === 'F3' || e.key === 'F6') {
        const target = resolveActiveTargetRow();
        if (target) {
          e.preventDefault();
          actions.openSchemePicker(target);
        }
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        actions.openBillDiscount();
        return;
      }
      if (e.key === 'F5') {
        const target = resolveActiveTargetRow();
        if (target) {
          e.preventDefault();
          actions.openReverseNetRate(target);
        }
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        actions.openGstSummary();
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        actions.openShareHub();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'l') {
        const target = resolveActiveTargetRow();
        if (target) {
          e.preventDefault();
          actions.openDealHistory(target);
        }
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        actions.openCopyProforma();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        actions.openSavePrompt();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        actions.openSavePrompt();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        actions.triggerPdfDownload();
        return;
      }
      if ((e.ctrlKey && e.key === 'Enter') || (e.altKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        actions.jumpToFreight();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && hasUndoHistory) {
        if (!inEditable || (onBlankInput && !addSearch.trim())) {
          e.preventDefault();
          actions.undoLastRemovedRow();
          return;
        }
      }

      // Highlighted Row Navigation when focus is NOT in a different text input (e.g. blank row or table)
      if (highlightedRowIndex !== null && (!inEditable || onBlankInput)) {
        if (
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'Enter' ||
          e.key === 'End' ||
          e.key === 'Escape' ||
          e.key === 'Delete'
        ) {
          if (onBlankInput) return; // handled by handleBlankRowKeyDown
          const step = resolveBlankRowNavStep({
            key: e.key,
            highlightedRowIndex,
            rowCount: items.length,
          });
          if (step.type === 'highlight_row') {
            e.preventDefault();
            setHighlightedRowIndex(step.nextIndex);
            return;
          }
          if (step.type === 'focus_blank_row') {
            e.preventDefault();
            focusBlankRow();
            return;
          }
          if (step.type === 'open_item_master_for_row' && items[step.rowIndex]) {
            e.preventDefault();
            actions.openItemMasterForRow(items[step.rowIndex]);
            return;
          }
          if (step.type === 'remove_row' && items[step.rowIndex]) {
            e.preventDefault();
            actions.removeRowWithUndo(items[step.rowIndex], step.rowIndex);
            const nextLen = items.length - 1;
            setHighlightedRowIndex(nextLen > 0 ? Math.min(step.rowIndex, nextLen - 1) : null);
            return;
          }
        }
      }

      if (e.key === 'End' && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        actions.closeAddMenu();
        if (onBlankInput && highlightedRowIndex === null) {
          actions.jumpToFreight();
        } else {
          focusBlankRow();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (onBlankInput && addSearch.trim()) {
          e.preventDefault();
          actions.clearAddSearch();
          return;
        }
        if (inEditable && !onBlankInput) {
          e.preventDefault();
          focusBlankRow();
          return;
        }
        e.preventDefault();
        actions.onSheetTopLevelEscape();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    enabled,
    hasBlockingOverlay,
    hasUndoHistory,
    highlightedRowIndex,
    items,
    addSearch,
    refs.addInputRef,
    actions,
    focusBlankRow,
    resolveActiveTargetRow,
    setHighlightedRowIndex,
  ]);

  return {
    focusCell,
    focusBlankRow,
    handleRowCellKeyDown,
    handleBlankRowKeyDown,
    handleFreightKeyDown,
  };
}
