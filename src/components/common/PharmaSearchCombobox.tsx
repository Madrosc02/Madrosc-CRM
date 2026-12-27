import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';

export interface PharmaSearchOption {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  badge?: string;
  badgeTone?: 'emerald' | 'amber' | 'rose' | 'blue' | 'slate';
  searchText: string;
  value: string;
  payload?: any;
}

interface PharmaSearchComboboxProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (option: PharmaSearchOption) => void;
  options: PharmaSearchOption[];
  placeholder?: string;
  minChars?: number;
  maxResults?: number;
  disabled?: boolean;
  loading?: boolean;
  disableLocalFilter?: boolean;
  inputClassName?: string;
  hideIcon?: boolean;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

const BADGE_CLASSES: Record<NonNullable<PharmaSearchOption['badgeTone']>, string> = {
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  rose: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  slate: 'bg-muted text-muted-foreground',
};

function matchesTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const lower = haystack.toLowerCase();
  const words = lower.split(/[^a-z0-9.]+/).filter(Boolean);
  return tokens.every((tok) => words.some((w) => w.startsWith(tok)) || lower.includes(tok));
}

function renderHighlighted(text: string, tokens: string[]): React.ReactNode {
  if (tokens.length === 0 || !text) return text;
  const escaped = tokens
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const exactRegex = new RegExp(`^(?:${escaped.join('|')})$`, 'i');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    exactRegex.test(part) ? (
      <strong key={idx} className="font-extrabold text-primary">
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const PharmaSearchCombobox: React.FC<PharmaSearchComboboxProps> = ({
  value,
  onChange,
  onSelect,
  options,
  placeholder = 'Type initials (e.g. cef, amox clav, rab dom)...',
  minChars = 2,
  maxResults = 15,
  disabled = false,
  loading = false,
  disableLocalFilter = false,
  inputClassName,
  hideIcon = false,
  autoFocus = false,
  inputRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const activeRef = inputRef || internalInputRef;
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null);

  const tokens = useMemo(
    () => value.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [value],
  );

  const filtered = useMemo(() => {
    if (value.trim().length < minChars) return [];
    if (disableLocalFilter) return options.slice(0, maxResults);
    const hits: PharmaSearchOption[] = [];
    for (const opt of options) {
      if (matchesTokens(opt.searchText, tokens)) {
        hits.push(opt);
        if (hits.length >= maxResults) break;
      }
    }
    return hits;
  }, [options, tokens, value, minChars, maxResults, disableLocalFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, { option: PharmaSearchOption; flatIndex: number }[]>();
    filtered.forEach((opt, idx) => {
      if (!map.has(opt.group)) map.set(opt.group, []);
      map.get(opt.group)!.push({ option: opt, flatIndex: idx });
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current && containerRef.current.contains(target)) return;
      if (dropdownRef.current && dropdownRef.current.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const showDropdown = open && !disabled && value.trim().length >= minChars;

  const updateDropdownPosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const minWidth = Math.max(rect.width, 320);
    const maxWidth = Math.min(minWidth, window.innerWidth - 16);
    let left = rect.left;
    if (left + maxWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - maxWidth - 8);
    }
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    if (openUpward) {
      setDropdownStyle({
        position: 'fixed',
        left,
        bottom: window.innerHeight - rect.top + 6,
        width: maxWidth,
        zIndex: 120,
      });
    } else {
      setDropdownStyle({
        position: 'fixed',
        left,
        top: rect.bottom + 6,
        width: maxWidth,
        zIndex: 120,
      });
    }
  }, []);

  useEffect(() => {
    if (!showDropdown) {
      setDropdownStyle(null);
      return;
    }
    updateDropdownPosition();
    const onMove = () => updateDropdownPosition();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [showDropdown, updateDropdownPosition, filtered.length]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-idx="${highlightIdx}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightIdx, open]);

  const commitSelect = (opt: PharmaSearchOption) => {
    onSelect(opt);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || filtered.length === 0) {
      if (e.key === 'ArrowDown' && value.trim().length >= minChars) {
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightIdx] || filtered[0];
      if (target) commitSelect(target);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {!hideIcon && (
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
      )}
      <input
        ref={activeRef as React.RefObject<HTMLInputElement>}
        type="text"
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onFocus={() => {
          if (value.trim().length >= minChars) setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(e.target.value.trim().length >= minChars);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={
          inputClassName ||
          `w-full rounded-lg border border-slate-300 dark:border-input bg-white dark:bg-background ${
            hideIcon ? 'pl-2.5' : 'pl-9'
          } pr-9 py-2 text-[13px] font-medium text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-primary/15 disabled:opacity-50`
        }
      />
      {value && !disabled && !hideIcon && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            setOpen(false);
            (activeRef.current as HTMLInputElement | null)?.focus();
          }}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      )}

      {showDropdown &&
        dropdownStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            style={dropdownStyle}
            className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
          >
            {loading && filtered.length === 0 ? (
              <div className="px-4 py-3 text-xs text-muted-foreground">
                Searching database...
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-4 py-3 text-xs text-muted-foreground">
                No matches found for &ldquo;{value.trim()}&rdquo;
              </div>
            ) : (
              <div ref={listRef} className="max-h-80 overflow-y-auto divide-y divide-border">
                {grouped.map(([groupLabel, entries]) => (
                  <div key={groupLabel}>
                    <div className="sticky top-0 bg-muted/95 backdrop-blur px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {groupLabel}
                    </div>
                    <div className="divide-y divide-border/50">
                      {entries.map(({ option, flatIndex }) => {
                        const active = flatIndex === highlightIdx;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            data-idx={flatIndex}
                            onMouseEnter={() => setHighlightIdx(flatIndex)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              commitSelect(option);
                            }}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              active ? 'bg-primary/10' : 'hover:bg-muted/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-foreground truncate">
                                {renderHighlighted(option.label, tokens)}
                              </div>
                              {option.sublabel && (
                                <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                                  {renderHighlighted(option.sublabel, tokens)}
                                </div>
                              )}
                            </div>
                            {option.badge && (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  BADGE_CLASSES[option.badgeTone || 'slate']
                                }`}
                              >
                                {option.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="border-t border-border bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground flex items-center justify-between">
              <span>↑↓ navigate · Enter to select · Esc to close</span>
              <span>{filtered.length} shown</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
