import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  Gift,
  Plus,
  Search,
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

const HAS_LEGACY_PRICING_TERM = /\b(PTS|PTR)\b/i;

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
  const [search, setSearch] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<CompanyPitchAsset | null>(null);
  const [assetType, setAssetType] = useState<PitchAssetType>('USP');
  const [title, setTitle] = useState('');
  const [badgeTag, setBadgeTag] = useState('');
  const [description, setDescription] = useState('');
  const [whatsappSnippet, setWhatsappSnippet] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const matchesFilter = (asset: CompanyPitchAsset) => {
    if (activeOnly && !asset.isActive) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [asset.title, asset.badgeTag, asset.description, asset.whatsappSnippet]
      .join(' ')
      .toLowerCase()
      .includes(q);
  };

  const usps = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'USP' && matchesFilter(a))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets, search, activeOnly],
  );

  const offers = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'FRANCHISE_OFFER' && matchesFilter(a))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets, search, activeOnly],
  );

  const allActiveUsps = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'USP' && a.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const allActiveOffers = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.assetType === 'FRANCHISE_OFFER' && a.isActive)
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

  const handleCopyWa = (asset: CompanyPitchAsset) => {
    void navigator.clipboard.writeText(asset.whatsappSnippet).then(() => {
      setCopiedId(asset.id);
      addToast('WhatsApp pitch bullet copied.', 'success');
      setTimeout(() => setCopiedId((prev) => (prev === asset.id ? null : prev)), 1600);
    });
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

  const handleDeleteConfirmed = async (asset: CompanyPitchAsset) => {
    setConfirmDeleteId(null);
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
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0F1E3D] dark:bg-slate-800 dark:text-slate-200">
            {type === 'USP' ? <ShieldCheck className="h-4 w-4" /> : <Gift className="h-4 w-4" />}
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">{heading}</h3>
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openCreateModal(type)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Add {type === 'USP' ? 'Company USP' : 'Franchise Offer'}
        </button>
      </div>

      <div className="divide-y divide-border">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No matching {type === 'USP' ? 'USPs' : 'offers'} found.
          </div>
        ) : (
          items.map((item, idx) => {
            const hasLegacy = HAS_LEGACY_PRICING_TERM.test(
              `${item.title} ${item.badgeTag} ${item.description} ${item.whatsappSnippet}`,
            );
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 px-4 py-3 transition-colors sm:flex-row sm:items-center ${
                  item.isActive ? 'hover:bg-muted/25' : 'bg-muted/30 opacity-70'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10.5px] font-semibold text-muted-foreground tabular-nums">
                      #{idx + 1}
                    </span>
                    {item.badgeTag && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          type === 'USP'
                            ? 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {item.badgeTag}
                      </span>
                    )}
                    <span className="text-[13px] font-bold text-foreground">{item.title}</span>
                    {hasLegacy && (
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        title="Use Rate & MRP wording only — click to update"
                        className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        Update to Rate/MRP
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{item.description}</p>
                  <div className="flex items-center gap-1.5 rounded bg-muted/45 px-2 py-1 text-[10.5px] font-mono text-foreground/75">
                    <span className="truncate flex-1">WhatsApp: {item.whatsappSnippet}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyWa(item)}
                      title="Copy WhatsApp bullet"
                      className="inline-flex shrink-0 items-center gap-0.5 font-sans text-[10px] font-semibold text-[#0F1E3D] hover:underline dark:text-indigo-300 cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void reorderPitchAsset(item.id, 'up')}
                    title="Move up"
                    className="rounded-md border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => void reorderPitchAsset(item.id, 'down')}
                    title="Move down"
                    className="rounded-md border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(item)}
                    className={`rounded-md border px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                      item.isActive
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.isActive ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    title="Edit"
                    className="rounded-md border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === item.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteConfirmed(item)}
                        className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md border border-border px-1.5 py-1 text-[10px] font-medium text-muted-foreground cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      title="Delete"
                      className="rounded-md border border-border p-1 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      {/* Filter Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-sm font-bold text-foreground">
            Madrosc Pharma Pitch &amp; Offer Control Center
          </h2>
          <p className="text-[11px] text-muted-foreground">
            Changes sync live to every executive in Acquisition Call Mode &amp; 360° Lead Dossier.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] sm:w-[210px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search USPs or offers..."
              className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <button
            type="button"
            onClick={() => setActiveOnly((v) => !v)}
            className={`h-8 rounded-lg border px-2.5 text-xs font-semibold cursor-pointer ${
              activeOnly
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            Active Only
          </button>

          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1 text-xs">
            {[
              { id: 'ALL', label: `All (${companyPitchAssets.length})` },
              { id: 'USP', label: `USPs (${companyPitchAssets.filter((a) => a.assetType === 'USP').length})` },
              {
                id: 'FRANCHISE_OFFER',
                label: `Offers (${companyPitchAssets.filter((a) => a.assetType === 'FRANCHISE_OFFER').length})`,
              },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSubFilter(f.id as 'ALL' | PitchAssetType)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  subFilter === f.id
                    ? 'bg-[#0F1E3D] text-white shadow-xs dark:bg-indigo-600'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {(subFilter === 'ALL' || subFilter === 'USP') &&
            renderAssetTable(
              usps,
              'USP',
              'Company USPs (Why Madrosc Pharma)',
              'Displayed on every prospect card in Acquisition Call Mode & 360° Dossier',
            )}

          {(subFilter === 'ALL' || subFilter === 'FRANCHISE_OFFER') &&
            renderAssetTable(
              offers,
              'FRANCHISE_OFFER',
              'Current Franchise Offers & Introductory Schemes',
              'Shown alongside live SKU trade schemes (10+1, 10+2) inside the dialer pitch tray',
            )}
        </div>

        {/* Sticky Live Dialer Preview Card */}
        <aside className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs xl:sticky xl:top-4">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
              <Eye className="h-3.5 w-3.5 text-[#0F1E3D] dark:text-indigo-400" />
              Live Dialer Preview
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {allActiveUsps.length} USPs · {allActiveOffers.length} Offers
            </span>
          </div>

          <div className="max-h-[440px] space-y-3 overflow-y-auto pr-1">
            <div className="space-y-2">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                Active USPs
              </p>
              {allActiveUsps.length === 0 ? (
                <p className="text-xs text-muted-foreground">No active USPs.</p>
              ) : (
                allActiveUsps.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/25 p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        {u.badgeTag && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300">
                            {u.badgeTag}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-foreground">{u.title}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[10.5px] text-muted-foreground">
                        {u.description}
                      </p>
                    </div>
                    <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                      + Pitch
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="h-3 w-3 text-amber-500" />
                Active Franchise Offers
              </p>
              {allActiveOffers.length === 0 ? (
                <p className="text-xs text-muted-foreground">No active offers.</p>
              ) : (
                allActiveOffers.map((o) => (
                  <div
                    key={o.id}
                    className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                        {o.badgeTag || 'Offer'}
                      </span>
                      <span className="text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                        + Offer
                      </span>
                    </div>
                    <p className="text-xs font-bold text-foreground">{o.title}</p>
                    <p className="text-[10.5px] text-muted-foreground">{o.description}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Add / Edit Modal */}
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

            <form onSubmit={handleSave} className="space-y-3.5 p-5 text-xs">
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
                  placeholder="e.g. Transparent High-Margin Rate & MRP Pricing"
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
                  placeholder="Concise explanation shown during live calls..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  WhatsApp Pitch Bullet
                </label>
                <textarea
                  rows={2}
                  value={whatsappSnippet}
                  onChange={(e) => setWhatsappSnippet(e.target.value)}
                  placeholder="• *100% Written District Monopoly Guarantee* — Exclusive territory protection..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2">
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-4 py-2 font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer"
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
