import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FolderKanban,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { COLLATERAL_TYPES, LEAD_SEGMENTS } from '../../lib/leadsEngine';
import type { AcquisitionCollateral, CollateralType } from '../../types';
import Spinner from '../ui/Spinner';

interface CollateralVaultManagerTabProps {
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => Promise<void>;
}

const HAS_LEGACY_PRICING_TERM = /\b(PTS|PTR)\b/i;

function getShortUrlLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const filename = parsed.pathname.split('/').filter(Boolean).pop();
    return filename ? `${parsed.hostname}/…/${filename}` : rawUrl;
  } catch {
    return rawUrl;
  }
}

export const CollateralVaultManagerTab: React.FC<CollateralVaultManagerTabProps> = ({
  onAuditLog,
}) => {
  const { collaterals, createCollateral, updateCollateral, deleteCollateral } = useLeads();
  const { addToast } = useToast();

  const [typeFilter, setTypeFilter] = useState<'All' | CollateralType>('All');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AcquisitionCollateral | null>(null);
  const [title, setTitle] = useState('');
  const [collateralType, setCollateralType] = useState<CollateralType>(COLLATERAL_TYPES[0]);
  const [segment, setSegment] = useState('All');
  const [fileUrl, setFileUrl] = useState('');
  const [summaryNote, setSummaryNote] = useState('');
  const [whatsappCaption, setWhatsappCaption] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return collaterals.filter((c) => {
      if (typeFilter !== 'All' && c.collateralType !== typeFilter) return false;
      if (!q) return true;
      return [c.title, c.collateralType, c.segment, c.summaryNote, c.fileUrl]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [collaterals, typeFilter, search]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTitle('');
    setCollateralType(COLLATERAL_TYPES[0]);
    setSegment('All');
    setFileUrl('https://madroscpharma.in/vault/');
    setSummaryNote('');
    setWhatsappCaption('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (item: AcquisitionCollateral) => {
    setEditingItem(item);
    setTitle(item.title);
    setCollateralType(item.collateralType);
    setSegment(item.segment);
    setFileUrl(item.fileUrl);
    setSummaryNote(item.summaryNote);
    setWhatsappCaption(item.whatsappCaption);
    setIsActive(item.isActive);
    setModalOpen(true);
  };

  const handleCopy = (id: string, text: string, label: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      addToast(`${label} copied to clipboard.`, 'success');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !fileUrl.trim()) {
      addToast('Title and File/Asset URL are required.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const caption =
        whatsappCaption.trim() || `📄 *${title.trim()}* — View Madrosc Pharma collateral:`;

      if (editingItem) {
        await updateCollateral(editingItem.id, {
          title: title.trim(),
          collateralType,
          segment,
          fileUrl: fileUrl.trim(),
          summaryNote: summaryNote.trim(),
          whatsappCaption: caption,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: 'Updated Brand Collateral',
          targetRecord: title.trim(),
          details: `${collateralType} · Segment: ${segment} · Active: ${isActive ? 'Yes' : 'No'}`,
          severity: 'info',
        });
        addToast('Collateral updated in Brand Vault.', 'success');
      } else {
        await createCollateral({
          title: title.trim(),
          collateralType,
          segment,
          fileUrl: fileUrl.trim(),
          summaryNote: summaryNote.trim(),
          whatsappCaption: caption,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: 'Added Brand Collateral',
          targetRecord: title.trim(),
          details: `${collateralType} (${segment}) added to Brand & Collateral Vault.`,
          severity: 'info',
        });
        addToast('Collateral published to Brand Vault.', 'success');
      }
      setModalOpen(false);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save collateral', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async (item: AcquisitionCollateral) => {
    setConfirmDeleteId(null);
    await deleteCollateral(item.id);
    await onAuditLog?.({
      actionTitle: 'Deleted Brand Collateral',
      targetRecord: item.title,
      details: `Removed ${item.collateralType} from Vault.`,
      severity: 'warning',
    });
    addToast('Collateral removed.', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0F1E3D] dark:bg-slate-800 dark:text-slate-200">
              <FolderKanban className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">Brand &amp; Collateral Vault Manager</h2>
              <p className="text-[11px] text-muted-foreground">
                Visual Aids, WHO-GMP/ISO certificates, sample kits &amp; Rate/MRP price lists with instant copy links.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[190px] flex-1 sm:max-w-[230px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, segment, PDF..."
                className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3.5 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Collateral
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['All', ...COLLATERAL_TYPES] as const).map((t) => {
            const count =
              t === 'All'
                ? collaterals.length
                : collaterals.filter((c) => c.collateralType === t).length;
            const active = typeFilter === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-indigo-600 dark:bg-indigo-600'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span>{t}</span>
                <span className={`tabular-nums text-[10px] ${active ? 'opacity-80' : 'opacity-65'}`}>
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item) => {
          const hasLegacy = HAS_LEGACY_PRICING_TERM.test(
            `${item.title} ${item.summaryNote} ${item.whatsappCaption}`,
          );
          const linkCopied = copiedId === `url-${item.id}`;
          const waCopied = copiedId === `wa-${item.id}`;

          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs ${
                item.isActive ? '' : 'bg-muted/30 opacity-65'
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                    {item.collateralType}
                  </span>
                  <div className="flex items-center gap-1">
                    {hasLegacy && (
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        title="Use Rate & MRP wording only — click to update"
                        className="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        Rate/MRP
                      </button>
                    )}
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
                      {item.segment}
                    </span>
                  </div>
                </div>
                <h3 className="text-sm font-bold leading-snug text-foreground">{item.title}</h3>
                <p className="text-xs text-muted-foreground line-clamp-2">{item.summaryNote}</p>

                {/* Clean Single-Line Truncated URL Chip (No Mid-Word Break!) */}
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={item.fileUrl}
                  className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[11px] font-mono text-[#0F1E3D] hover:bg-muted dark:text-indigo-300"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="truncate">{getShortUrlLabel(item.fileUrl)}</span>
                </a>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void updateCollateral(item.id, { isActive: !item.isActive })}
                    className={`rounded px-2 py-1 text-[10px] font-bold cursor-pointer ${
                      item.isActive
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {item.isActive ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(`url-${item.id}`, item.fileUrl, 'PDF Link')}
                    className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    {linkCopied ? <Check className="h-2.5 w-2.5 text-emerald-500" /> : <Copy className="h-2.5 w-2.5" />}
                    Link
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        `wa-${item.id}`,
                        `${item.whatsappCaption}\n${item.fileUrl}`,
                        'WhatsApp Pitch',
                      )
                    }
                    className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    {waCopied ? <Check className="h-2.5 w-2.5 text-emerald-500" /> : <Copy className="h-2.5 w-2.5" />}
                    WA
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    title="Edit"
                    className="rounded border border-border p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === item.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleConfirmDelete(item)}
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
                      onClick={() => setConfirmDeleteId(item.id)}
                      title="Delete"
                      className="rounded border border-border p-1 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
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
                {editingItem ? 'Edit Brand Collateral' : 'Add Brand Collateral'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Type</label>
                  <select
                    value={collateralType}
                    onChange={(e) => setCollateralType(e.target.value as CollateralType)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  >
                    {COLLATERAL_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Segment</label>
                  <select
                    value={segment}
                    onChange={(e) => setSegment(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                  >
                    <option value="All">All Segments</option>
                    {LEAD_SEGMENTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="Cardiac-Diabetic">Cardiac-Diabetic</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Gastro & PPI Core Range Price List (Rate & MRP)"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  PDF / Document URL *
                </label>
                <input
                  type="url"
                  required
                  value={fileUrl}
                  onChange={(e) => setFileUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  Summary Note
                </label>
                <textarea
                  rows={2}
                  value={summaryNote}
                  onChange={(e) => setSummaryNote(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  WhatsApp Caption
                </label>
                <textarea
                  rows={2}
                  value={whatsappCaption}
                  onChange={(e) => setWhatsappCaption(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span className="font-semibold text-foreground">Active in Collateral Vault</span>
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-border px-3.5 py-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-4 py-2 font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer"
                >
                  {isSaving ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  {editingItem ? 'Save Changes' : 'Publish Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
