import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Eye,
  Gift,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import type { CompanyPitchAsset, PitchAssetType } from '../../types';
import Spinner from '../ui/Spinner';

interface CompanyPitchAssetsTabProps {
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => Promise<void>;
}

export const CompanyPitchAssetsTab: React.FC<CompanyPitchAssetsTabProps> = ({ onAuditLog }) => {
  const {
    companyPitchAssets,
    createPitchAsset,
    updatePitchAsset,
    reorderPitchAsset,
    deletePitchAsset,
  } = useLeads();
  const { addToast } = useToast();

  const [subFilter, setSubFilter] = useState<'ALL' | PitchAssetType>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<CompanyPitchAsset | null>(null);

  const [assetType, setAssetType] = useState<PitchAssetType>('USP');
  const [title, setTitle] = useState('');
  const [badgeTag, setBadgeTag] = useState('');
  const [description, setDescription] = useState('');
  const [whatsappSnippet, setWhatsappSnippet] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const usps = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'USP')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const offers = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'FRANCHISE_OFFER')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const openCreateModal = (type: PitchAssetType) => {
    setEditingAsset(null);
    setAssetType(type);
    setTitle('');
    setBadgeTag(type === 'USP' ? 'WHO-GMP' : 'Intro Offer');
    setDescription('');
    setWhatsappSnippet('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (asset: CompanyPitchAsset) => {
    setEditingAsset(asset);
    setAssetType(asset.assetType);
    setTitle(asset.title);
    setBadgeTag(asset.badgeTag);
    setDescription(asset.description);
    setWhatsappSnippet(asset.whatsappSnippet);
    setIsActive(asset.isActive);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      addToast('Title is required.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const cleanSnippet =
        whatsappSnippet.trim() ||
        `${assetType === 'FRANCHISE_OFFER' ? '🎁' : '•'} *${title.trim()}* — ${description.trim()}`;

      if (editingAsset) {
        await updatePitchAsset(editingAsset.id, {
          assetType,
          title: title.trim(),
          badgeTag: badgeTag.trim(),
          description: description.trim(),
          whatsappSnippet: cleanSnippet,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: `Updated ${assetType === 'USP' ? 'Company USP' : 'Franchise Offer'}`,
          targetRecord: title.trim(),
          details: `Badge: ${badgeTag.trim() || 'None'} · Active: ${isActive ? 'Yes' : 'No'}`,
          severity: 'info',
        });
        addToast('Pitch asset updated across Acquisition Call Mode.', 'success');
      } else {
        await createPitchAsset({
          assetType,
          title: title.trim(),
          badgeTag: badgeTag.trim(),
          description: description.trim(),
          whatsappSnippet: cleanSnippet,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: `Added ${assetType === 'USP' ? 'Company USP' : 'Franchise Offer'}`,
          targetRecord: title.trim(),
          details: `Created new ${assetType} pitch card for Acquisition Executives.`,
          severity: 'info',
        });
        addToast('Added new pitch asset.', 'success');
      }
      setModalOpen(false);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save pitch asset', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (asset: CompanyPitchAsset) => {
    try {
      await updatePitchAsset(asset.id, { isActive: !asset.isActive });
      addToast(
        `${asset.title} ${!asset.isActive ? 'activated' : 'paused'} in dialer.`,
        'info',
      );
    } catch (err: any) {
      addToast(err?.message || 'Update failed', 'error');
    }
  };

  const handleDelete = async (asset: CompanyPitchAsset) => {
    if (!window.confirm(`Delete "${asset.title}"? This removes it from all Acquisition Call Mode pitches.`)) {
      return;
    }
    try {
      await deletePitchAsset(asset.id);
      await onAuditLog?.({
        actionTitle: `Deleted ${asset.assetType === 'USP' ? 'Company USP' : 'Franchise Offer'}`,
        targetRecord: asset.title,
        details: 'Removed from active inside-sales pitch library.',
        severity: 'warning',
      });
      addToast('Pitch asset deleted.', 'info');
    } catch (err: any) {
      addToast(err?.message || 'Delete failed', 'error');
    }
  };

  const renderAssetTable = (
    items: CompanyPitchAsset[],
    type: PitchAssetType,
    heading: string,
    subtitle: string,
  ) => (
    <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
      <div className="border-b border-border px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-lg ${
              type === 'USP'
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {type === 'USP' ? <ShieldCheck className="h-4.5 w-4.5" /> : <Gift className="h-4.5 w-4.5" />}
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">{heading}</h3>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openCreateModal(type)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add {type === 'USP' ? 'Company USP' : 'Franchise Offer'}
        </button>
      </div>

      <div className="divide-y divide-border">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No items configured yet. Click Add to publish one to Acquisition Call Mode.
          </div>
        ) : (
          items.map((item, idx) => (
            <div
              key={item.id}
              className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                item.isActive ? 'hover:bg-muted/25' : 'bg-muted/30 opacity-70'
              }`}
            >
              <div className="min-w-0 space-y-1 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                    #{idx + 1}
                  </span>
                  {item.badgeTag && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        type === 'USP'
                          ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {item.badgeTag}
                    </span>
                  )}
                  <span className="text-sm font-bold text-foreground">{item.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      item.isActive
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {item.isActive ? 'Active in Dialer' : 'Paused'}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{item.description}</p>
                <p className="text-[11px] font-mono text-foreground/75 bg-muted/50 rounded px-2 py-1 truncate">
                  WhatsApp: {item.whatsappSnippet}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => void reorderPitchAsset(item.id, 'up')}
                  title="Move up"
                  className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => void reorderPitchAsset(item.id, 'down')}
                  title="Move down"
                  className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleActive(item)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    item.isActive
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.isActive ? 'Active' : 'Inactive'}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(item)}
                  title="Edit"
                  className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  title="Delete"
                  className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );

  const activeUsps = usps.filter((u) => u.isActive);
  const activeOffers = offers.filter((o) => o.isActive);

  return (
    <div className="space-y-6">
      {/* Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div>
          <h2 className="text-sm font-bold text-foreground">
            Madrosc Pharma Pitch &amp; Offer Control Center
          </h2>
          <p className="text-xs text-muted-foreground">
            Changes sync live to every inside-sales executive in Acquisition Call Mode &amp; 360° Lead Dossier.
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 p-1 text-xs">
          {[
            { id: 'ALL', label: `All (${companyPitchAssets.length})` },
            { id: 'USP', label: `Company USPs (${usps.length})` },
            { id: 'FRANCHISE_OFFER', label: `Franchise Offers (${offers.length})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSubFilter(f.id as 'ALL' | PitchAssetType)}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                subFilter === f.id
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
          {(subFilter === 'ALL' || subFilter === 'USP') &&
            renderAssetTable(
              usps,
              'USP',
              'Company USPs (Why Madrosc Pharma)',
              'Automatically displayed on every prospect card in Acquisition Call Mode & 360° Dossier',
            )}

          {(subFilter === 'ALL' || subFilter === 'FRANCHISE_OFFER') &&
            renderAssetTable(
              offers,
              'FRANCHISE_OFFER',
              'Current Franchise Offers & Introductory Schemes',
              'Shown alongside live SKU trade schemes (10+1, 10+2) inside the dialer pitch tray',
            )}
        </div>

        {/* Live Dialer Preview Card */}
        <aside className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-4 xl:sticky xl:top-20">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
              <Eye className="h-3.5 w-3.5 text-primary" />
              Live Executive Dialer Preview
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
              {activeUsps.length} USPs · {activeOffers.length} Offers
            </span>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Why Madrosc Pharma (Active USPs)
            </p>
            {activeUsps.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active USPs.</p>
            ) : (
              activeUsps.map((u) => (
                <div
                  key={u.id}
                  className="rounded-lg border border-border bg-muted/30 p-2.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {u.badgeTag && (
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                          {u.badgeTag}
                        </span>
                      )}
                      <span className="text-xs font-semibold text-foreground">{u.title}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">
                      {u.description}
                    </p>
                  </div>
                  <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    + Pitch
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2.5 border-t border-border pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-amber-500" />
              Active Franchise Onboarding Offers
            </p>
            {activeOffers.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active offers.</p>
            ) : (
              activeOffers.map((o) => (
                <div
                  key={o.id}
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                      {o.badgeTag || 'Offer'}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      + Add Offer to Pitch
                    </span>
                  </div>
                  <p className="text-xs font-bold text-foreground">{o.title}</p>
                  <p className="text-[11px] text-muted-foreground">{o.description}</p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h3 className="text-base font-bold text-foreground">
                {editingAsset ? 'Edit Pitch Asset' : 'Create Company USP / Franchise Offer'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Asset Type</label>
                  <select
                    value={assetType}
                    onChange={(e) => setAssetType(e.target.value as PitchAssetType)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  >
                    <option value="USP">Company USP</option>
                    <option value="FRANCHISE_OFFER">Franchise Offer / Scheme</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Badge Tag</label>
                  <input
                    type="text"
                    value={badgeTag}
                    onChange={(e) => setBadgeTag(e.target.value)}
                    placeholder="e.g. 100% Monopoly, WHO-GMP, Intro Offer"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Headline / Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. 100% Written District Monopoly Guarantee"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  Rep Talking Point / Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Concise explanation shown to inside-sales executive during call..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  WhatsApp Pitch Bullet (Inserted on + Pitch click)
                </label>
                <textarea
                  rows={2}
                  value={whatsappSnippet}
                  onChange={(e) => setWhatsappSnippet(e.target.value)}
                  placeholder="• *100% Written District Monopoly Guarantee* — Exclusive territory protection..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span className="font-semibold text-foreground">
                  Active immediately in Acquisition Call Mode
                </span>
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-border px-3.5 py-2 font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  {isSaving ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  {editingAsset ? 'Save Changes' : 'Publish Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
