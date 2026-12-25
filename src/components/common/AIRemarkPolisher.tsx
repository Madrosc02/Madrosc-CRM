import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Loader2,
  RotateCcw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  cleanRemarkLocally,
  type PolishOutcomeHint,
  type RemarkPolishResult,
  type RemarkWorkspace,
} from '../../utils/localRemarkCleaner';

const AUTO_SUGGEST_STORAGE_KEY = 'madrosc_ai_remark_autosuggest';

function readAutoSuggestPref(fallbackDefault: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_SUGGEST_STORAGE_KEY);
    if (raw === null) return fallbackDefault;
    return raw === 'true';
  } catch {
    return fallbackDefault;
  }
}

function getTodayIstIso(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatShortDate(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  } catch {
    return isoDate;
  }
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export interface AIRemarkPolisherProps {
  value: string;
  onApply: (nextText: string) => void;
  workspace: RemarkWorkspace;
  /** Increment to auto-run polish right after voice dictation inserts text. */
  voiceTriggerKey?: number;
  /** Default auto-suggest state when no user preference is saved. */
  autoSuggest?: boolean;
  /** Show the Auto-suggest toggle pill in the toolbar. */
  showAutoToggle?: boolean;
  /** Visual variant to blend with Partner CRM, Growth Call Mode, or Task Modal. */
  variant?: 'partner' | 'growth' | 'compact';
  /** Currently selected outcome label (used to hide redundant outcome hint chip). */
  currentOutcomeLabel?: string;
  /** Optional click-to-apply callback when AI detects a follow-up date (YYYY-MM-DD). */
  onApplyFollowUpDate?: (isoDate: string) => void;
  /** Optional click-to-apply callback when AI detects an outcome hint. */
  onApplyOutcomeHint?: (hint: Exclude<PolishOutcomeHint, null>) => void;
  /** Renders only the compact trigger button (use with shared hook if needed) — default renders toolbar+card. */
  mode?: 'button' | 'card' | 'inline';
  className?: string;
}

export interface UseAIRemarkPolishOptions {
  value: string;
  onApply: (nextText: string) => void;
  workspace: RemarkWorkspace;
  voiceTriggerKey?: number;
  autoSuggestDefault?: boolean;
  /** When false, strictly uses autoSuggestDefault instead of reading the shared localStorage pref. */
  respectStoredAutoPref?: boolean;
  currentOutcomeLabel?: string;
  onApplyFollowUpDate?: (isoDate: string) => void;
  onApplyOutcomeHint?: (hint: Exclude<PolishOutcomeHint, null>) => void;
}

export function useAIRemarkPolish({
  value,
  onApply,
  workspace,
  voiceTriggerKey = 0,
  autoSuggestDefault = true,
  respectStoredAutoPref = true,
}: UseAIRemarkPolishOptions) {
  const [autoEnabled, setAutoEnabled] = useState<boolean>(() =>
    respectStoredAutoPref ? readAutoSuggestPref(autoSuggestDefault) : autoSuggestDefault,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<RemarkPolishResult | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<'standard' | 'concise'>('standard');
  const [undoText, setUndoText] = useState<string | null>(null);

  const lastCheckedRef = useRef<string>('');
  const lastAcceptedRef = useRef<string>('');
  const requestSeqRef = useRef(0);
  const undoTimerRef = useRef<number | null>(null);
  const lastVoiceKeyRef = useRef(voiceTriggerKey);

  const toggleAutoSuggest = useCallback(() => {
    setAutoEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_SUGGEST_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const clearUndo = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoText(null);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const runPolish = useCallback(
    async (rawInput: string, isManual: boolean) => {
      const text = rawInput.trim();
      if (!text) return;
      if (!isManual && (text.length < 18 || countWords(text) < 4)) return;
      if (!isManual && (text === lastCheckedRef.current || text === lastAcceptedRef.current)) return;

      lastCheckedRef.current = text;
      const seq = ++requestSeqRef.current;
      setIsLoading(true);

      const currentDateIst = getTodayIstIso();

      const invokeWithTimeout = async (): Promise<RemarkPolishResult> => {
        let timerId: number | null = null;
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            timerId = window.setTimeout(() => reject(new Error('timeout')), 5000);
          });
          const invokePromise = supabase.functions.invoke('ai-remark-parser', {
            body: {
              action: 'polish_remark',
              text,
              workspace,
              currentDateIst,
              style: 'standard',
            },
          });
          const { data, error } = (await Promise.race([invokePromise, timeoutPromise])) as {
            data?: Partial<RemarkPolishResult> | null;
            error?: unknown;
          };
          if (error || !data || typeof data.polished !== 'string') {
            return cleanRemarkLocally(text, { currentDateIst });
          }
          return {
            polished: data.polished,
            concise:
              typeof data.concise === 'string' && data.concise.trim()
                ? data.concise
                : data.polished,
            changed: Boolean(data.changed) && data.polished.trim() !== text,
            detected_followup_date:
              typeof data.detected_followup_date === 'string' ? data.detected_followup_date : null,
            detected_outcome_hint: data.detected_outcome_hint ?? null,
            source: data.source === 'ai' ? 'ai' : 'local',
          };
        } catch {
          return cleanRemarkLocally(text, { currentDateIst });
        } finally {
          if (timerId !== null) window.clearTimeout(timerId);
        }
      };

      const result = await invokeWithTimeout();
      if (seq !== requestSeqRef.current) return;

      setIsLoading(false);
      if (
        result.changed ||
        isManual ||
        result.detected_followup_date ||
        result.detected_outcome_hint
      ) {
        if (result.changed || result.detected_followup_date || result.detected_outcome_hint) {
          setSuggestion(result);
          setSelectedStyle('standard');
        } else {
          setSuggestion(null);
        }
      } else {
        setSuggestion(null);
      }
    },
    [workspace],
  );

  // Auto-suggest 1.6s after typing stops
  useEffect(() => {
    if (!autoEnabled) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setSuggestion(null);
      lastCheckedRef.current = '';
      return;
    }
    if (trimmed === lastAcceptedRef.current) return;
    if (trimmed.length < 18 || countWords(trimmed) < 4) return;
    if (trimmed === lastCheckedRef.current) return;

    const timer = window.setTimeout(() => {
      void runPolish(trimmed, false);
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [value, autoEnabled, runPolish]);

  // Auto-trigger immediately after Voice Dictation completes
  useEffect(() => {
    if (voiceTriggerKey === lastVoiceKeyRef.current) return;
    lastVoiceKeyRef.current = voiceTriggerKey;
    const trimmed = value.trim();
    if (trimmed.length >= 6) {
      lastCheckedRef.current = '';
      void runPolish(trimmed, false);
    }
  }, [voiceTriggerKey, value, runPolish]);

  // Clear stale suggestion if user completely empties textarea
  useEffect(() => {
    if (!value.trim()) {
      setSuggestion(null);
      lastCheckedRef.current = '';
    }
  }, [value]);

  const applySuggestion = useCallback(() => {
    if (!suggestion) return;
    const nextText =
      selectedStyle === 'concise' && suggestion.concise
        ? suggestion.concise
        : suggestion.polished;
    const prev = value;
    lastAcceptedRef.current = nextText.trim();
    lastCheckedRef.current = nextText.trim();
    onApply(nextText);
    setSuggestion(null);

    clearUndo();
    setUndoText(prev);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoText(null);
      undoTimerRef.current = null;
    }, 10000);
  }, [suggestion, selectedStyle, value, onApply, clearUndo]);

  const undoApply = useCallback(() => {
    if (undoText === null) return;
    lastAcceptedRef.current = '';
    lastCheckedRef.current = undoText.trim();
    onApply(undoText);
    clearUndo();
  }, [undoText, onApply, clearUndo]);

  const dismissSuggestion = useCallback(() => {
    setSuggestion(null);
  }, []);

  const triggerManualPolish = useCallback(() => {
    void runPolish(value, true);
  }, [runPolish, value]);

  // Keyboard shortcut Alt+Enter to apply active suggestion
  useEffect(() => {
    if (!suggestion || !suggestion.changed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        applySuggestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [suggestion, applySuggestion]);

  return {
    autoEnabled,
    toggleAutoSuggest,
    isLoading,
    suggestion,
    selectedStyle,
    setSelectedStyle,
    undoText,
    applySuggestion,
    undoApply,
    dismissSuggestion,
    triggerManualPolish,
  };
}

export const AIRemarkPolishButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  isLoading?: boolean;
  autoEnabled?: boolean;
  onToggleAuto?: () => void;
  showAutoToggle?: boolean;
  variant?: 'partner' | 'growth' | 'compact';
}> = ({
  onClick,
  disabled,
  isLoading,
  autoEnabled = true,
  onToggleAuto,
  showAutoToggle = true,
  variant = 'partner',
}) => {
  const isGrowth = variant === 'growth';
  const btnClass = isGrowth
    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-[#0F6B54] dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50'
    : 'border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/75 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50';

  const autoActiveClass = isGrowth
    ? 'border-emerald-300 dark:border-emerald-700 bg-[#0F6B54] text-white'
    : 'border-indigo-300 dark:border-indigo-700 bg-indigo-600 text-white';

  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || isLoading}
        title="Polish grammar, Hinglish & pharma terms with AI"
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${btnClass}`}
      >
        {isLoading ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        <span>{variant === 'compact' ? 'Polish' : 'AI Polish'}</span>
      </button>

      {showAutoToggle && onToggleAuto && (
        <button
          type="button"
          onClick={onToggleAuto}
          title={
            autoEnabled
              ? 'Auto-suggest is ON (runs 1.6s after you pause typing). Click to pause.'
              : 'Auto-suggest is OFF. Click to enable automatic suggestions.'
          }
          className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide transition-colors cursor-pointer ${
            autoEnabled
              ? autoActiveClass
              : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
          }`}
        >
          Auto
        </button>
      )}
    </div>
  );
};

export const AIRemarkSuggestionCard: React.FC<{
  isLoading: boolean;
  suggestion: RemarkPolishResult | null;
  selectedStyle: 'standard' | 'concise';
  onSelectStyle: (style: 'standard' | 'concise') => void;
  onApply: () => void;
  onDismiss: () => void;
  undoAvailable: boolean;
  onUndo: () => void;
  currentOutcomeLabel?: string;
  onApplyFollowUpDate?: (isoDate: string) => void;
  onApplyOutcomeHint?: (hint: Exclude<PolishOutcomeHint, null>) => void;
  variant?: 'partner' | 'growth' | 'compact';
}> = ({
  isLoading,
  suggestion,
  selectedStyle,
  onSelectStyle,
  onApply,
  onDismiss,
  undoAvailable,
  onUndo,
  currentOutcomeLabel,
  onApplyFollowUpDate,
  onApplyOutcomeHint,
  variant = 'partner',
}) => {
  const isGrowth = variant === 'growth';

  if (isLoading) {
    return (
      <div
        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] animate-pulse ${
          isGrowth
            ? 'border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 text-[#0F6B54] dark:text-emerald-300'
            : 'border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
        }`}
      >
        <Loader2 className="h-3 w-3 animate-spin shrink-0" />
        <span>Polishing remark...</span>
      </div>
    );
  }

  if (undoAvailable && !suggestion) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
          Remark updated
        </span>
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
          Undo
        </button>
      </div>
    );
  }

  if (!suggestion) return null;

  const showOutcomeChip =
    Boolean(suggestion.detected_outcome_hint) &&
    Boolean(onApplyOutcomeHint) &&
    suggestion.detected_outcome_hint!.toLowerCase() !== (currentOutcomeLabel || '').toLowerCase() &&
    !(currentOutcomeLabel || '').toLowerCase().includes(suggestion.detected_outcome_hint!.toLowerCase());

  const showDateChip = Boolean(suggestion.detected_followup_date) && Boolean(onApplyFollowUpDate);

  const displayedText =
    selectedStyle === 'concise' && suggestion.concise
      ? suggestion.concise
      : suggestion.polished;

  const cardSurface = isGrowth
    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/55 dark:bg-emerald-950/35'
    : 'border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/55 dark:bg-indigo-950/35';

  const headerText =
    suggestion.source === 'ai'
      ? '✨ Suggested Professional Remark'
      : '✨ Quick Autocorrect';

  return (
    <div className={`rounded-lg border p-2.5 text-xs space-y-2 transition-all ${cardSurface}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span
          className={`text-[10.5px] font-bold tracking-tight ${
            isGrowth
              ? 'text-[#0F6B54] dark:text-emerald-300'
              : 'text-indigo-800 dark:text-indigo-300'
          }`}
        >
          {headerText}
        </span>

        <div className="inline-flex items-center gap-1">
          {suggestion.changed && (
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 p-0.5 text-[9.5px] font-semibold">
              <button
                type="button"
                onClick={() => onSelectStyle('standard')}
                className={`rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                  selectedStyle === 'standard'
                    ? isGrowth
                      ? 'bg-[#0F6B54] text-white'
                      : 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                }`}
              >
                Clear Explanation
              </button>
              <button
                type="button"
                onClick={() => onSelectStyle('concise')}
                className={`rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                  selectedStyle === 'concise'
                    ? isGrowth
                      ? 'bg-[#0F6B54] text-white'
                      : 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                }`}
              >
                Short
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onDismiss}
            title="Dismiss suggestion"
            className="rounded p-0.5 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {suggestion.changed && (
        <p className="rounded-md bg-white/85 dark:bg-slate-900/75 border border-white/80 dark:border-slate-800 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-800 dark:text-slate-100">
          {displayedText}
        </p>
      )}

      {(showDateChip || showOutcomeChip) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {showDateChip && suggestion.detected_followup_date && (
            <button
              type="button"
              onClick={() => onApplyFollowUpDate?.(suggestion.detected_followup_date!)}
              className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
            >
              <Calendar className="h-2.5 w-2.5" />
              Set follow-up: {formatShortDate(suggestion.detected_followup_date)}?
            </button>
          )}
          {showOutcomeChip && suggestion.detected_outcome_hint && (
            <button
              type="button"
              onClick={() => onApplyOutcomeHint?.(suggestion.detected_outcome_hint!)}
              className="inline-flex items-center gap-1 rounded-full border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-100 cursor-pointer"
            >
              <Tag className="h-2.5 w-2.5" />
              Tag: {suggestion.detected_outcome_hint}?
            </button>
          )}
        </div>
      )}

      {suggestion.changed && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] text-slate-500 dark:text-slate-400">
            Shortcut: <kbd className="rounded border border-slate-300 dark:border-slate-600 bg-white/70 dark:bg-slate-800 px-1 py-0.2 font-mono text-[9.5px]">Alt+Enter</kbd>
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-md px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={onApply}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10.5px] font-semibold text-white shadow-xs cursor-pointer ${
                isGrowth
                  ? 'bg-[#0F6B54] hover:bg-[#0D5B47]'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              <Check className="h-3 w-3" />
              Apply Suggestion
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
