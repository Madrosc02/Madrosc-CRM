import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Globe2, IndianRupee, RefreshCw, Save, Settings2, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { mergeAllLeadSources } from '../../lib/leadSourceResolver';
import {
  fetchPortalSyncConfigs,
  triggerPortalLeadPull,
  type PortalLeadSyncConfigRow,
} from '../../services/workingCapitalApi';
import type { AcquisitionIntelligenceSettings } from '../../types';

interface IntelligenceSettingsModalProps {
  open: boolean;
  settings: AcquisitionIntelligenceSettings;
  adSpendBySource: Record<string, number>;
  monthStartYmd: string;
  onChangeMonth: (monthStartYmd: string) => void;
  onSaveSettings: (next: AcquisitionIntelligenceSettings) => Promise<void>;
  onSaveAdSpend: (
    monthStartYmd: string,
    entries: Array<{ source: string; spend_amount: number }>,
  ) => Promise<void>;
  onClose: () => void;
}

export const IntelligenceSettingsModal: React.FC<IntelligenceSettingsModalProps> = ({
  open,
  settings,
  adSpendBySource,
  monthStartYmd,
  onChangeMonth,
  onSaveSettings,
  onSaveAdSpend,
  onClose,
}) => {
  const { availableSources } = useLeads();
  const { isDemoMode } = useApp();
  const { addToast } = useToast();
  const spendSources = useMemo(
    () => mergeAllLeadSources(availableSources, Object.keys(adSpendBySource || {})),
    [availableSources, adSpendBySource],
  );
  const [tab, setTab] = useState<'rules' | 'spend' | 'portals'>('spend');
  const [rulesDraft, setRulesDraft] = useState<AcquisitionIntelligenceSettings>(settings);
  const [spendDraft, setSpendDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [portalConfigs, setPortalConfigs] = useState<PortalLeadSyncConfigRow[]>([]);
  const [pullingPortal, setPullingPortal] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchPortalSyncConfigs(isDemoMode).then((rows) => {
      if (active) setPortalConfigs(rows);
    });
    return () => {
      active = false;
    };
  }, [open, isDemoMode]);

  const handleManualPortalPull = async (portal: 'indiamart' | 'tradeindia') => {
    if (pullingPortal) return;
    setPullingPortal(portal);
    try {
      const res = await triggerPortalLeadPull(portal);
      if (res.status === 'not_configured') {
        addToast(res.message || `${portal} API key not configured in Supabase secrets yet.`, 'info');
      } else {
        addToast(
          `${portal.toUpperCase()} sync: ${res.created || 0} new leads imported, ${res.duplicates || 0} duplicates linked.`,
          'success',
        );
      }
      const refreshed = await fetchPortalSyncConfigs(isDemoMode);
      setPortalConfigs(refreshed);
    } catch (err: any) {
      addToast(err?.message || `Portal pull failed for ${portal}.`, 'error');
    } finally {
      setPullingPortal(null);
    }
  };

  useEffect(() => {
    setRulesDraft(settings);
  }, [settings, open]);

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const src of spendSources) {
      const val = adSpendBySource[src] ?? adSpendBySource[src.toLowerCase()] ?? 0;
      initial[src] = val > 0 ? String(val) : '';
    }
    setSpendDraft(initial);
  }, [adSpendBySource, monthStartYmd, open, spendSources]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSaveSettings(rulesDraft);
      const entries = spendSources.map((src) => ({
        source: src,
        spend_amount: Math.max(0, Number(spendDraft[src] || 0) || 0),
      }));
      await onSaveAdSpend(monthStartYmd, entries);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const monthInputValue = monthStartYmd.slice(0, 7);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/40">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-[#162338] text-white dark:bg-sky-500/20 dark:text-sky-300">
              <Settings2 className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Acquisition Rules &amp; Monthly Ad Spend
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Super Admin controls · powers 7× Unresponsive &amp; First-Bill ROAS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 pt-2.5">
          <button
            type="button"
            onClick={() => setTab('spend')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer ${
              tab === 'spend'
                ? 'border-[#0F6B54] text-[#0F6B54] dark:border-emerald-400 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <IndianRupee className="size-3.5" />
            Monthly Ad Spend (ROAS)
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer ${
              tab === 'rules'
                ? 'border-[#0F6B54] text-[#0F6B54] dark:border-emerald-400 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Settings2 className="size-3.5" />
            Streak &amp; SLA Thresholds
          </button>
          <button
            type="button"
            onClick={() => setTab('portals')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer ${
              tab === 'portals'
                ? 'border-[#0F6B54] text-[#0F6B54] dark:border-emerald-400 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Globe2 className="size-3.5" />
            Portal Ingestion ({portalConfigs.filter((p) => p.isEnabled).length})
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'spend' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Calendar className="size-3.5 text-[#0F6B54] dark:text-emerald-400" />
                  <span>Target Spend Month:</span>
                </div>
                <input
                  type="month"
                  value={monthInputValue}
                  onChange={(e) => {
                    if (e.target.value) onChangeMonth(`${e.target.value}-01`);
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono font-semibold text-foreground"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#EBF2FC] dark:bg-slate-800 text-[10.5px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3.5 py-2 text-left">Lead Source / Channel</th>
                      <th className="px-3.5 py-2 text-right">Monthly Spend (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {spendSources.map((src) => (
                      <tr key={src} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-3.5 py-2 font-semibold text-slate-800 dark:text-slate-100">
                          {src}
                        </td>
                        <td className="px-3.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            step={100}
                            placeholder="0"
                            value={spendDraft[src] ?? ''}
                            onChange={(e) =>
                              setSpendDraft((prev) => ({ ...prev, [src]: e.target.value }))
                            }
                            className="w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-right font-mono font-semibold tabular-nums text-foreground"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === 'portals' ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                Separate webhook &amp; puller Edge Function (<code>portal-lead-sync</code>) with +91 normalization, phone deduplication, and round-robin assignment. Configure API secrets cleanly when ready — zero impact on Meta Ads HMAC.
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {(portalConfigs.length > 0
                  ? portalConfigs
                  : ([
                      { portalKey: 'indiamart', displayName: 'IndiaMART CRM Pull', isEnabled: false, lastSyncedAt: null, lastStatus: 'never_synced', lastImportedCount: 0, lastDuplicateCount: 0, lastError: null },
                      { portalKey: 'tradeindia', displayName: 'TradeIndia CRM Pull', isEnabled: false, lastSyncedAt: null, lastStatus: 'never_synced', lastImportedCount: 0, lastDuplicateCount: 0, lastError: null },
                      { portalKey: 'website', displayName: 'Website / Custom Webhook', isEnabled: false, lastSyncedAt: null, lastStatus: 'never_synced', lastImportedCount: 0, lastDuplicateCount: 0, lastError: null },
                    ] as PortalLeadSyncConfigRow[])
                ).map((cfg) => (
                  <div key={cfg.portalKey} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-slate-900">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>{cfg.displayName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            cfg.lastStatus === 'ok'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : cfg.lastStatus === 'not_configured'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {cfg.lastStatus || 'standby'}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
                        Last sync: {cfg.lastSyncedAt ? new Date(cfg.lastSyncedAt).toLocaleString('en-IN') : 'Never'} · Imported {cfg.lastImportedCount} · Deduped {cfg.lastDuplicateCount}
                      </p>
                      {cfg.lastError && (
                        <p className="text-[10.5px] text-amber-700 dark:text-amber-300 mt-0.5">
                          {cfg.lastError}
                        </p>
                      )}
                    </div>
                    {(cfg.portalKey === 'indiamart' || cfg.portalKey === 'tradeindia') && (
                      <button
                        type="button"
                        disabled={Boolean(pullingPortal)}
                        onClick={() => void handleManualPortalPull(cfg.portalKey as 'indiamart' | 'tradeindia')}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`size-3 ${pullingPortal === cfg.portalKey ? 'animate-spin' : ''}`} />
                        {pullingPortal === cfg.portalKey ? 'Pulling...' : 'Sync Now'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  Unresponsive Consecutive Streak Threshold
                </label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  value={rulesDraft.unresponsive_streak_threshold}
                  onChange={(e) =>
                    setRulesDraft((p) => ({
                      ...p,
                      unresponsive_streak_threshold: Math.max(2, Number(e.target.value) || 7),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums"
                />
                <p className="text-[10.5px] text-slate-500">Default: 7 consecutive No Answer / Busy / Ringing / Switched Off calls.</p>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  Negotiation Stall Alert (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={rulesDraft.negotiation_stall_days}
                  onChange={(e) =>
                    setRulesDraft((p) => ({
                      ...p,
                      negotiation_stall_days: Math.max(1, Number(e.target.value) || 7),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums"
                />
                <p className="text-[10.5px] text-slate-500">Flags Pitching/Closing leads without touchpoints after N days.</p>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  Speed-to-Lead Warning SLA (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={rulesDraft.speed_to_lead_warn_mins}
                  onChange={(e) =>
                    setRulesDraft((p) => ({
                      ...p,
                      speed_to_lead_warn_mins: Math.max(1, Number(e.target.value) || 15),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  Speed-to-Lead Critical SLA (Minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={rulesDraft.speed_to_lead_crit_mins}
                  onChange={(e) =>
                    setRulesDraft((p) => ({
                      ...p,
                      speed_to_lead_crit_mins: Math.max(5, Number(e.target.value) || 60),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  LPI Expiry Warning Window (Hours Before Expiry)
                </label>
                <input
                  type="number"
                  min={4}
                  max={240}
                  value={rulesDraft.lpi_expiry_warn_hours}
                  onChange={(e) =>
                    setRulesDraft((p) => ({
                      ...p,
                      lpi_expiry_warn_hours: Math.max(4, Number(e.target.value) || 48),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-4 py-1.5 text-xs font-bold text-white shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Save className="size-3.5" />
              {saving ? 'Saving...' : 'Save Rules & Spend'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
