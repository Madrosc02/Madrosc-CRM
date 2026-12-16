import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  FolderKanban,
  Plus,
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

export const CollateralVaultManagerTab: React.FC<CollateralVaultManagerTabProps> = ({
  onAuditLog,
}) => {
  const { collaterals, createCollateral, updateCollateral, deleteCollateral } = useLeads();
  const { addToast } = useToast();

  const [typeFilter, setTypeFilter] = useState<'All' | CollateralType>('All');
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

  const filtered = useMemo(
    () =>
      collaterals.filter((c) => typeFilter === 'All' || c.collateralType === typeFilter),
    [collaterals, typeFilter],
  );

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

  const handleDelete = async (item: AcquisitionCollateral) => {
    if (!window.confirm(`Delete collateral "${item.title}"?`)) return;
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <FolderKanban className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">Brand &amp; Collateral Vault Manager</h2>
            <p className="text-xs text-muted-foreground">
              Manage Visual Aids, WHO-GMP/ISO certificates, Sample Box galleries &amp; Price Lists with tracked WhatsApp links.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'All' | CollateralType)}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          >
            <option value="All">All Types ({collaterals.length})</option>
            {COLLATERAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Collateral
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((item) => (
          <div
            key={item.id}
            className={`rounded-xl border border-border bg-card p-4 shadow-sm flex flex-col justify-between gap-3 ${
              item.isActive ? '' : 'opacity-65 bg-muted/30'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                  {item.collateralType}
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
                  {item.segment}
                </span>
              </div>
              <h3 className="text-sm font-bold text-foreground leading-snug">{item.title}</h3>
              <p className="text-xs text-muted-foreground">{item.summaryNote}</p>
              <a
                href={item.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono text-primary hover:underline break-all"
              >
                <ExternalLink className="h-3 w-3 shrink-0" />
                {item.fileUrl}
              </a>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-2.5 text-xs">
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
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditModal(item)}
                  className="rounded border border-border p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  className="rounded border border-border p-1 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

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

            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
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
                  placeholder="e.g. Madrosc Ortho & Pain Visual Aid (2026 Edition)"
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

              <label className="inline-flex items-center gap-2 cursor-pointer">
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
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
