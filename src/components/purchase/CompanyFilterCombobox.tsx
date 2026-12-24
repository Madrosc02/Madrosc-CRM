import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Search, X } from 'lucide-react';
import type { Manufacturer } from '../../types/purchase';

interface CompanyFilterComboboxProps {
  manufacturers: Manufacturer[];
  approvalCounts: Map<string, number>;
  selectedManufacturerId: string;
  onChange: (manufacturerId: string) => void;
}

export const CompanyFilterCombobox: React.FC<CompanyFilterComboboxProps> = ({
  manufacturers,
  approvalCounts,
  selectedManufacturerId,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const activeManufacturers = useMemo(
    () => manufacturers.filter((m) => m.is_active),
    [manufacturers],
  );

  const selectedMfg = useMemo(
    () => manufacturers.find((m) => m.id === selectedManufacturerId) || null,
    [manufacturers, selectedManufacturerId],
  );

  const sortedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = activeManufacturers.filter((m) => {
      if (!q) return true;
      const hay = `${m.manufacturer_name} ${m.city || ''} ${m.state || ''}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      const ca = approvalCounts.get(a.id) || 0;
      const cb = approvalCounts.get(b.id) || 0;
      if (cb !== ca) return cb - ca;
      return a.manufacturer_name.localeCompare(b.manufacturer_name);
    });
  }, [activeManufacturers, approvalCounts, query]);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const totalCount = activeManufacturers.length;

  return (
    <div ref={containerRef} className="relative min-w-[230px] max-w-[320px] flex-1 sm:flex-initial">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full inline-flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
          selectedMfg
            ? 'border-blue-300 bg-blue-50/70 text-blue-900 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-input dark:bg-background dark:text-foreground dark:hover:bg-muted'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Building2 className={`size-3.5 shrink-0 ${selectedMfg ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
          <span className="truncate font-semibold">
            {selectedMfg ? (
              selectedMfg.manufacturer_name
            ) : (
              <>
                <span className="font-normal text-slate-500 dark:text-muted-foreground">Company: </span>
                All Companies ({totalCount})
              </>
            )}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {selectedMfg && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear company filter"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange('');
                }
              }}
              className="rounded p-0.5 hover:bg-blue-200/70 dark:hover:bg-blue-900/60"
            >
              <X className="size-3" />
            </span>
          )}
          <ChevronDown className={`size-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[70] mt-1.5 w-[330px] max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-2xl">
          <div className="border-b border-slate-100 dark:border-border p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type company name or city..."
                className="w-full rounded-lg border border-slate-200 dark:border-input bg-slate-50/70 dark:bg-background pl-8 pr-7 py-1.5 text-xs text-foreground placeholder:text-slate-400 focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-border/60 po-sheet-scrollbar">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
                setQuery('');
              }}
              className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                !selectedManufacturerId
                  ? 'bg-blue-50/80 text-blue-800 font-bold dark:bg-blue-950/40 dark:text-blue-200'
                  : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-muted dark:text-foreground'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Check className={`size-3.5 ${!selectedManufacturerId ? 'opacity-100 text-blue-600' : 'opacity-0'}`} />
                All Companies
              </span>
              <span className="rounded-full bg-slate-100 dark:bg-muted px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-muted-foreground tabular-nums">
                {totalCount}
              </span>
            </button>

            {sortedAndFiltered.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-muted-foreground">
                No companies match &ldquo;{query.trim()}&rdquo;
              </div>
            ) : (
              sortedAndFiltered.map((m) => {
                const count = approvalCounts.get(m.id) || 0;
                const active = m.id === selectedManufacturerId;
                const loc = [m.city, m.state].filter(Boolean).join(', ');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onChange(m.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50/80 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                        : 'hover:bg-slate-50 text-slate-800 dark:hover:bg-muted dark:text-foreground'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Check
                        className={`size-3.5 mt-0.5 shrink-0 ${
                          active ? 'opacity-100 text-blue-600' : 'opacity-0'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className={`truncate ${active ? 'font-bold' : 'font-semibold'}`}>
                          {m.manufacturer_name}
                        </div>
                        {loc && (
                          <div className="text-[10.5px] text-slate-500 dark:text-muted-foreground truncate">
                            {loc}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        count > 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                          : 'bg-slate-100 text-slate-400 dark:bg-muted dark:text-muted-foreground'
                      }`}
                    >
                      {count.toLocaleString('en-IN')}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
