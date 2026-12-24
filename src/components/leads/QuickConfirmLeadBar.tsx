import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, MapPin } from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import type { Lead } from '../../types';

interface QuickConfirmLeadBarProps {
  lead: Lead;
}

export const QuickConfirmLeadBar: React.FC<QuickConfirmLeadBarProps> = ({ lead }) => {
  const { updateLeadDetails } = useLeads();
  const { addToast } = useToast();

  const needsLocation =
    lead.locationConfirmed === false || !lead.state || !lead.district;
  const needsFirm = lead.firmNameConfirmed === false;

  const [firmName, setFirmName] = useState(lead.firmName || '');
  const [state, setState] = useState(lead.state || '');
  const [district, setDistrict] = useState(lead.district || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFirmName(lead.firmName || '');
    setState(lead.state || '');
    setDistrict(lead.district || '');
  }, [lead.id, lead.firmName, lead.state, lead.district]);

  const districts = useMemo(
    () => (state && indianStatesAndDistricts[state] ? [...indianStatesAndDistricts[state]].sort() : []),
    [state],
  );

  if (!needsLocation && !needsFirm) return null;

  const handleSave = async () => {
    const cleanFirm = firmName.trim();
    const hasValidLocation = Boolean(state && district);
    if (needsFirm && !cleanFirm) {
      addToast('Enter the confirmed Firm Name to save.', 'error');
      return;
    }
    if (!hasValidLocation && needsLocation && !needsFirm) {
      addToast('Select both State and District to confirm location.', 'error');
      return;
    }

    setSaving(true);
    try {
      await updateLeadDetails(lead.id, {
        ...(needsFirm && cleanFirm
          ? { firmName: cleanFirm, firmNameConfirmed: true }
          : {}),
        ...(hasValidLocation
          ? {
              state,
              district,
              cityTown: district,
              locationConfirmed: true,
            }
          : {}),
      });
      addToast('Lead details confirmed & saved!', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not save confirmed details.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/50 dark:bg-amber-500/15 dark:text-amber-100">
      <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200 whitespace-nowrap">
        <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
        <span>Quick Confirm Details:</span>
      </div>

      {lead.rawLocationHint && needsLocation && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-white/80 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-transparent dark:bg-black/25 dark:text-amber-200">
          <MapPin className="size-3" />
          Sheet clue: &ldquo;{lead.rawLocationHint}&rdquo;
        </span>
      )}

      {needsFirm && (
        <input
          type="text"
          value={firmName}
          onChange={(e) => setFirmName(e.target.value)}
          placeholder="Confirmed Firm Name..."
          className="min-w-[160px] rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 dark:border-amber-300/60 dark:bg-slate-900/70 dark:text-white"
        />
      )}

      {needsLocation && (
        <>
          <select
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setDistrict('');
            }}
            className="rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-amber-300/60 dark:bg-slate-900/70 dark:text-white"
          >
            <option value="">State...</option>
            {indianStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            disabled={!state}
            className="rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs text-slate-900 disabled:opacity-50 dark:border-amber-300/60 dark:bg-slate-900/70 dark:text-white"
          >
            <option value="">District...</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
      >
        <Check className="size-3.5" />
        {saving ? 'Saving...' : 'Save Details'}
      </button>
    </div>
  );
};
