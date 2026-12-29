import React, { useMemo, useState } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { findFuzzyKnownSource, resolveSmartLeadSource } from '../../lib/leadSourceResolver';
import type { LeadSource } from '../../types';

interface SmartLeadSourcePickerProps {
  value: LeadSource;
  onChange: (nextSource: LeadSource) => void;
  label?: string;
  compact?: boolean;
  className?: string;
}

const ADD_NEW_SENTINEL = '__ADD_CUSTOM_SOURCE__';

export const SmartLeadSourcePicker: React.FC<SmartLeadSourcePickerProps> = ({
  value,
  onChange,
  label = 'Lead Source',
  compact = false,
  className = '',
}) => {
  const { availableSources, addCustomLeadSource } = useLeads();
  const { addToast } = useToast();

  const [addingNew, setAddingNew] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const fuzzySuggestion = useMemo(() => {
    const trimmed = draft.trim();
    if (!trimmed) return null;
    const direct = availableSources.find((s) => s.toLowerCase() === trimmed.toLowerCase());
    if (direct && direct !== trimmed) return direct;
    const resolved = resolveSmartLeadSource({
      rawSource: trimmed,
      knownSources: availableSources,
      fallbackSource: '',
    });
    if (!resolved.isNewCustom && resolved.canonicalSource) {
      return resolved.canonicalSource;
    }
    return findFuzzyKnownSource(trimmed, availableSources);
  }, [draft, availableSources]);

  const handleSaveCustom = async (forceRaw = false) => {
    const raw = draft.trim();
    if (raw.length < 2 || saving) return;
    setSaving(true);
    try {
      if (!forceRaw && fuzzySuggestion) {
        onChange(fuzzySuggestion);
        setAddingNew(false);
        setDraft('');
        addToast(`Matched existing source "${fuzzySuggestion}" cleanly (avoids duplicate reporting).`, 'info');
        return;
      }

      if (forceRaw) {
        const clean = raw.replace(/\s+/g, ' ').slice(0, 60);
        // Save verbatim cleaned custom source without collapsing to alias
        const res = await addCustomLeadSource(clean);
        onChange(res.canonicalSource);
        setAddingNew(false);
        setDraft('');
        addToast(`Added custom source "${res.canonicalSource}" (now live in Lead Intelligence too).`, 'success');
        return;
      }

      const res = await addCustomLeadSource(raw);
      onChange(res.canonicalSource);
      setAddingNew(false);
      setDraft('');
      addToast(
        res.wasCorrected && res.correctionNote
          ? `${res.correctionNote} (synced with Lead Intelligence)`
          : `Added source "${res.canonicalSource}" (synced with Lead Intelligence).`,
        'success',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={className}>
      {label && (
        <div className="mb-1 flex items-center justify-between gap-2">
          <label className="block text-xs font-semibold text-muted-foreground">
            {label}
          </label>
          {!addingNew && (
            <button
              type="button"
              onClick={() => setAddingNew(true)}
              className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-primary hover:underline cursor-pointer"
            >
              <Plus className="size-3" />
              Add Source
            </button>
          )}
        </div>
      )}

      <select
        value={availableSources.includes(value) ? value : value || availableSources[0]}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === ADD_NEW_SENTINEL) {
            setAddingNew(true);
            return;
          }
          onChange(picked as LeadSource);
        }}
        className={`w-full rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
        }`}
      >
        {!availableSources.includes(value) && value && (
          <option value={value}>{value}</option>
        )}
        {availableSources.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
        <option value={ADD_NEW_SENTINEL}>+ Add Custom Lead Source...</option>
      </select>

      {addingNew && (
        <div className="mt-2 rounded-lg border border-primary/35 bg-primary/5 p-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveCustom(false);
                } else if (e.key === 'Escape') {
                  setAddingNew(false);
                  setDraft('');
                }
              }}
              placeholder="e.g., Medical Expo Delhi, Google Ads, WhatsApp..."
              className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              disabled={draft.trim().length < 2 || saving}
              onClick={() => void handleSaveCustom(false)}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-45 cursor-pointer"
            >
              <Check className="size-3" />
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingNew(false);
                setDraft('');
              }}
              className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
            >
              <X className="size-3" />
            </button>
          </div>

          {fuzzySuggestion && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300/80 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
              <span className="inline-flex items-center gap-1 font-medium">
                <Sparkles className="size-3 text-amber-600 shrink-0" />
                Spelling match: use <strong>{fuzzySuggestion}</strong>?
              </span>
              <button
                type="button"
                onClick={() => {
                  onChange(fuzzySuggestion);
                  setAddingNew(false);
                  setDraft('');
                }}
                className="rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
              >
                Use {fuzzySuggestion}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
