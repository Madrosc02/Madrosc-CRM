import React, { useMemo, useState } from 'react';
import {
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

  return (
    <section className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <Award className="size-4 text-amber-500" />
            Section B — Yearly Incentive Slabs Manager
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Annual partner turnover rebate tiers displayed side-by-side inside Acquisition Call Mode (Tab 1).
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
        >
          <Plus className="size-3.5" />
          Add Incentive Slab
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-3.5 py-2.5">FY &amp; Slab</th>
              <th className="px-3.5 py-2.5">Annual Turnover Range</th>
              <th className="px-3.5 py-2.5">Incentive %</th>
              <th className="px-3.5 py-2.5">Gift Article &amp; Reward</th>
              <th className="px-3.5 py-2.5">Status</th>
              <th className="px-3.5 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedSlabs.map((slab, idx) => (
              <tr key={slab.id} className={slab.isActive ? '' : 'opacity-60 bg-muted/20'}>
                <td className="px-3.5 py-3">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                    {slab.financialYear}
                  </span>
                  <p className="mt-1 font-bold text-foreground">{slab.slabName}</p>
                </td>
                <td className="px-3.5 py-3 font-mono font-semibold text-foreground whitespace-nowrap">
                  {formatLakhs(slab.minAnnualTurnover)} –{' '}
                  {slab.maxAnnualTurnover ? formatLakhs(slab.maxAnnualTurnover) : 'Above'}
                </td>
                <td className="px-3.5 py-3">
                  <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2.5 py-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {slab.incentivePercent}%
                  </span>
                </td>
                <td className="px-3.5 py-3 max-w-xs">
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
                    <p className="text-[11px] text-muted-foreground line-clamp-1">{slab.description}</p>
                  )}
                </td>
                <td className="px-3.5 py-3">
                  <button
                    type="button"
                    onClick={() => void updateYearlySlab(slab.id, { isActive: !slab.isActive })}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                      slab.isActive
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-border bg-muted text-muted-foreground'
                    }`}
                  >
                    <CheckCircle2 className="size-3" />
                    {slab.isActive ? 'Active' : 'Paused'}
                  </button>
                </td>
                <td className="px-3.5 py-3 text-right whitespace-nowrap">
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
                    <button
                      type="button"
                      onClick={() => void deleteYearlySlab(slab.id)}
                      title="Delete Slab"
                      className="rounded border border-rose-500/35 p-1 text-rose-600 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="size-3" />
                    </button>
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
            className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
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
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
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
                  <label className="mb-1 block font-semibold text-muted-foreground">Min Turnover (₹ Lakhs)</label>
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
                  <label className="mb-1 block font-semibold text-muted-foreground">Max (₹ Lakhs / blank = +)</label>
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

              <label className="flex items-center gap-2 font-semibold text-foreground cursor-pointer">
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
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
