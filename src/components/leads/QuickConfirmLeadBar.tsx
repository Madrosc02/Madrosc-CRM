import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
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
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/12 px-2.5 py-1.5 text-[11px] text-amber-100">
      <div className="inline-flex items-center gap-1 font-semibold text-amber-200 whitespace-nowrap">
        <AlertTriangle className="size-3 text-amber-300 shrink-0" />
        <span>{needsLocation ? 'Location pending' : 'Firm pending'}</span>
        {lead.rawLocationHint && needsLocation && (
          <span className="font-normal text-amber-100/80 max-w-[160px] truncate" title={lead.rawLocationHint}>
            ({lead.rawLocationHint})
          </span>
        )}
      </div>

      {needsFirm && (
        <input
          type="text"
          value={firmName}
          onChange={(e) => setFirmName(e.target.value)}
          placeholder="Firm name..."
          className="h-6 w-36 rounded border border-white/20 bg-[#16221F] px-2 text-[11px] text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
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
            className="h-6 max-w-[140px] rounded border border-white/20 bg-[#16221F] px-1.5 text-[11px] font-medium text-white focus:border-emerald-400 focus:outline-none"
          >
            <option value="" className="bg-[#0E1715] text-slate-200">State...</option>
            {indianStates.map((st) => (
              <option key={st} value={st} className="bg-[#0E1715] text-white">
                {st}
              </option>
            ))}
          </select>

          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            disabled={!state}
            className="h-6 max-w-[140px] rounded border border-white/20 bg-[#16221F] px-1.5 text-[11px] font-medium text-white disabled:opacity-45 focus:border-emerald-400 focus:outline-none"
          >
            <option value="" className="bg-[#0E1715] text-slate-200">District...</option>
            {districts.map((d) => (
              <option key={d} value={d} className="bg-[#0E1715] text-white">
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
        className="inline-flex h-6 items-center gap-1 rounded bg-[#108A68] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0D7557] disabled:opacity-50 cursor-pointer ml-auto sm:ml-0"
      >
        <Check className="size-3" />
        {saving ? 'Saving...' : 'Save'}
      </button>
    </div>
  );
};
