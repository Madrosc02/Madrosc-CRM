import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatLakhs } from '../../lib/currencyFormat';
import type { GiftCategory, YearlyIncentiveSlab } from '../../types';
import Spinner from '../ui/Spinner';

const GIFT_CATEGORIES: GiftCategory[] = [
  'Electronics',
  'Gold / Bullion',
  'Travel',
  'Vehicle',
  'Cash / Credit Note',
];

interface YearlyIncentiveSlabsSectionProps {
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => Promise<void> | void;
}

export const YearlyIncentiveSlabsSection: React.FC<YearlyIncentiveSlabsSectionProps> = ({
  onAuditLog,
}) => {
  const {
    yearlyIncentiveSlabs,
    createYearlySlab,
    updateYearlySlab,
    reorderYearlySlab,
    deleteYearlySlab,
  } = useLeads();
  const { addToast } = useToast();

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<YearlyIncentiveSlab | null>(null);
  const [financialYear, setFinancialYear] = useState('FY 2026-27');
  const [slabName, setSlabName] = useState('');
  const [minTurnoverLakhs, setMinTurnoverLakhs] = useState('10');
  const [maxTurnoverLakhs, setMaxTurnoverLakhs] = useState('20');
  const [incentivePercent, setIncentivePercent] = useState('2.5');
  const [bonusReward, setBonusReward] = useState('');
  const [giftArticleName, setGiftArticleName] = useState('');
  const [giftCategory, setGiftCategory] = useState<string>('Electronics');
  const [giftImageUrl, setGiftImageUrl] = useState('');
  const [appliesTo, setAppliesTo] = useState<'BOTH' | 'LEAD' | 'CLIENT'>('BOTH');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const sortedSlabs = useMemo(
    () => [...yearlyIncentiveSlabs].sort((a, b) => a.sortOrder - b.sortOrder),
    [yearlyIncentiveSlabs],
  );

  // Detect turnover range overlaps or gaps among active slabs
  const rangeIssues = useMemo(() => {
    const active = sortedSlabs
      .filter((s) => s.isActive)
      .sort((a, b) => a.minAnnualTurnover - b.minAnnualTurnover);
    const issues: string[] = [];
    for (let i = 1; i < active.length; i++) {
      const prev = active[i - 1];
      const curr = active[i];
      if (prev.maxAnnualTurnover !== null && prev.maxAnnualTurnover !== undefined) {
        if (curr.minAnnualTurnover < prev.maxAnnualTurnover) {
          issues.push(`Overlap between ${prev.slabName} and ${curr.slabName}.`);
        } else if (curr.minAnnualTurnover > prev.maxAnnualTurnover) {
          issues.push(
            `Gap between ${prev.slabName} (${formatLakhs(prev.maxAnnualTurnover)}) and ${curr.slabName} (${formatLakhs(curr.minAnnualTurnover)}).`,
          );
        }
      }
    }
    return issues;
  }, [sortedSlabs]);

  const openCreate = () => {
    setEditing(null);
    setFinancialYear('FY 2026-27');
    setSlabName('');
    setMinTurnoverLakhs('10');
    setMaxTurnoverLakhs('20');
    setIncentivePercent('2.0');
    setBonusReward('');
    setGiftArticleName('');
    setGiftCategory('Electronics');
    setGiftImageUrl('');
    setAppliesTo('BOTH');
    setDescription('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (slab: YearlyIncentiveSlab) => {
    setEditing(slab);
    setFinancialYear(slab.financialYear);
    setSlabName(slab.slabName);
    setMinTurnoverLakhs(String(Math.round((slab.minAnnualTurnover / 100_000) * 100) / 100));
    setMaxTurnoverLakhs(
      slab.maxAnnualTurnover !== null && slab.maxAnnualTurnover !== undefined
        ? String(Math.round((slab.maxAnnualTurnover / 100_000) * 100) / 100)
        : '',
    );
    setIncentivePercent(String(slab.incentivePercent));
    setBonusReward(slab.bonusReward);
    setGiftArticleName(slab.giftArticleName || '');
    setGiftCategory(slab.giftCategory || 'Electronics');
    setGiftImageUrl(slab.giftImageUrl || '');
    setAppliesTo(slab.appliesTo || 'BOTH');
    setDescription(slab.description);
    setIsActive(slab.isActive);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slabName.trim()) {
      addToast('Slab name is required.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const minVal = Math.max(0, (Number(minTurnoverLakhs) || 0) * 100_000);
      const maxVal = maxTurnoverLakhs.trim()
        ? Math.max(minVal, (Number(maxTurnoverLakhs) || 0) * 100_000)
        : null;
      const pct = Math.max(0, Number(incentivePercent) || 0);

      if (editing) {
        await updateYearlySlab(editing.id, {
          financialYear: financialYear.trim() || 'FY 2026-27',
          slabName: slabName.trim(),
          minAnnualTurnover: minVal,
          maxAnnualTurnover: maxVal,
          incentivePercent: pct,
          bonusReward: bonusReward.trim(),
          giftArticleName: giftArticleName.trim() || null,
          giftCategory: giftArticleName.trim() ? giftCategory : null,
          giftImageUrl: giftImageUrl.trim() || null,
          appliesTo,
          description: description.trim(),
          isActive,
        });
        addToast(`Updated ${slabName.trim()} yearly slab.`, 'success');
      } else {
        await createYearlySlab({
          financialYear: financialYear.trim() || 'FY 2026-27',
          slabName: slabName.trim(),
          minAnnualTurnover: minVal,
          maxAnnualTurnover: maxVal,
          incentivePercent: pct,
          bonusReward: bonusReward.trim(),
          giftArticleName: giftArticleName.trim() || null,
          giftCategory: giftArticleName.trim() ? giftCategory : null,
          giftImageUrl: giftImageUrl.trim() || null,
          appliesTo,
          description: description.trim(),
          isActive,
        });
        addToast(`Created ${slabName.trim()} yearly slab.`, 'success');
      }
      await onAuditLog?.({
        actionTitle: editing ? 'Updated Yearly Incentive Slab' : 'Created Yearly Incentive Slab',
        targetRecord: `${slabName.trim()} (${financialYear})`,
        details: `Turnover ${formatLakhs(minVal)}–${
          maxVal ? formatLakhs(maxVal) : 'Above'
        }, Incentive ${pct}%, Reward: ${bonusReward.trim()}`,
      });
      setModalOpen(false);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save yearly incentive slab', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async (slab: YearlyIncentiveSlab) => {
    setConfirmDeleteId(null);
    await deleteYearlySlab(slab.id);
    await onAuditLog?.({
      actionTitle: 'Deleted Yearly Incentive Slab',
      targetRecord: `${slab.slabName} (${slab.financialYear})`,
      details: 'Removed annual partner turnover rebate tier.',
      severity: 'warning',
    });
    addToast(`Removed ${slab.slabName} slab.`, 'info');
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <Award className="size-4 text-amber-500" />
            Yearly Incentive Slabs Manager
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Annual partner turnover rebate tiers displayed side-by-side in Call Mode.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="size-3.5" />
          Add Incentive Slab
        </button>
      </div>

      {rangeIssues.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-50/75 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
          <span>
            <strong>Tier Range Check:</strong> {rangeIssues.join(' ')}
          </span>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <tr>
              <th className="px-3.5 py-2.5">FY &amp; Slab</th>
              <th className="px-3.5 py-2.5">Turnover Range</th>
              <th className="px-3.5 py-2.5">Incentive %</th>
              <th className="px-3.5 py-2.5">Gift Article &amp; Reward</th>
              <th className="px-3.5 py-2.5">Status</th>
              <th className="px-3.5 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedSlabs.map((slab, idx) => (
              <tr key={slab.id} className={slab.isActive ? 'hover:bg-muted/25' : 'bg-muted/20 opacity-60'}>
                <td className="px-3.5 py-2.5">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                    {slab.financialYear}
                  </span>
                  <p className="mt-0.5 font-bold text-foreground">{slab.slabName}</p>
                </td>
                <td className="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-foreground tabular-nums">
                  {formatLakhs(slab.minAnnualTurnover)} –{' '}
                  {slab.maxAnnualTurnover ? formatLakhs(slab.maxAnnualTurnover) : 'Above'}
                  <span className="block font-sans text-[10px] font-normal text-muted-foreground tabular-nums">
                    Min rebate: {formatLakhs((slab.minAnnualTurnover * slab.incentivePercent) / 100)}
                  </span>
                </td>
                <td className="px-3.5 py-2.5">
                  <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-50/75 px-2.5 py-0.5 font-mono font-bold text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300 tabular-nums">
                    {slab.incentivePercent}%
                  </span>
                </td>
                <td className="max-w-xs px-3.5 py-2.5">
                  {slab.giftArticleName && (
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        Gift: {slab.giftArticleName}
                      </span>
                      {slab.giftCategory && (
                        <span className="text-[10px] text-muted-foreground">{slab.giftCategory}</span>
                      )}
                    </div>
                  )}
                  <p className="font-semibold text-foreground">{slab.bonusReward}</p>
                  {slab.description && (
                    <p className="line-clamp-1 text-[10.5px] text-muted-foreground">{slab.description}</p>
                  )}
                </td>
                <td className="px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => void updateYearlySlab(slab.id, { isActive: !slab.isActive })}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                      slab.isActive
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-border bg-muted text-muted-foreground'
                    }`}
                  >
                    <CheckCircle2 className="size-3" />
                    {slab.isActive ? 'Active' : 'Paused'}
                  </button>
                </td>
                <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void reorderYearlySlab(slab.id, 'up')}
                      title="Move Up"
                      className="rounded border border-border p-1 hover:bg-muted disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="size-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedSlabs.length - 1}
                      onClick={() => void reorderYearlySlab(slab.id, 'down')}
                      title="Move Down"
                      className="rounded border border-border p-1 hover:bg-muted disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(slab)}
                      title="Edit Slab"
                      className="rounded border border-border p-1 hover:bg-muted cursor-pointer"
                    >
                      <Edit3 className="size-3" />
                    </button>
                    {confirmDeleteId === slab.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleConfirmDelete(slab)}
                          className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Del
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(slab.id)}
                        title="Delete Slab"
                        className="rounded border border-rose-500/35 p-1 text-rose-600 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h3 className="text-sm font-bold text-foreground">
                {editing ? 'Edit Yearly Incentive Slab' : 'New Yearly Incentive Slab'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Financial Year</label>
                  <input
                    type="text"
                    value={financialYear}
                    onChange={(e) => setFinancialYear(e.target.value)}
                    placeholder="FY 2026-27"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Slab Tier Name *</label>
                  <input
                    type="text"
                    required
                    value={slabName}
                    onChange={(e) => setSlabName(e.target.value)}
                    placeholder="e.g. Gold Partner"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Min (₹ Lakhs)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={minTurnoverLakhs}
                    onChange={(e) => setMinTurnoverLakhs(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Max (blank = +)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={maxTurnoverLakhs}
                    onChange={(e) => setMaxTurnoverLakhs(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Incentive %</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.25}
                    value={incentivePercent}
                    onChange={(e) => setIncentivePercent(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Gift Article Name</label>
                  <input
                    type="text"
                    value={giftArticleName}
                    onChange={(e) => setGiftArticleName(e.target.value)}
                    placeholder='e.g. 43" Smart TV / 10g Gold Coin'
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Gift Category</label>
                  <select
                    value={giftCategory}
                    onChange={(e) => setGiftCategory(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  >
                    {GIFT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Gift Image URL (Optional)</label>
                  <input
                    type="url"
                    value={giftImageUrl}
                    onChange={(e) => setGiftImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Applies To</label>
                  <select
                    value={appliesTo}
                    onChange={(e) => setAppliesTo(e.target.value as 'BOTH' | 'LEAD' | 'CLIENT')}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  >
                    <option value="BOTH">Both Clients &amp; Leads</option>
                    <option value="CLIENT">Partner CRM Clients Only</option>
                    <option value="LEAD">Acquisition Leads Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Bonus Reward Headline</label>
                <input
                  type="text"
                  value={bonusReward}
                  onChange={(e) => setBonusReward(e.target.value)}
                  placeholder="e.g. 2.5% Credit Note + Annual Partner Summit"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Show actively in Acquisition Call Mode
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-border bg-background px-4 py-2 font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-4 py-2 font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer"
                >
                  {isSaving && <Spinner className="size-3.5" />}
                  {editing ? 'Save Changes' : 'Create Slab'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
