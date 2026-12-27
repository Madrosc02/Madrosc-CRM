import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Plus,
  Search,
  ShieldAlert,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { BATTLECARD_CATEGORIES } from '../../lib/leadsEngine';
import type { AcquisitionBattlecard, BattlecardCategory } from '../../types';
import Spinner from '../ui/Spinner';

interface BattlecardsManagerTabProps {
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => Promise<void>;
}

const HAS_LEGACY_PRICING_TERM = /\b(PTS|PTR)\b/i;

export const BattlecardsManagerTab: React.FC<BattlecardsManagerTabProps> = ({ onAuditLog }) => {
  const {
    battlecards,
    createBattlecard,
    updateBattlecard,
    reorderBattlecard,
    deleteBattlecard,
  } = useLeads();
  const { addToast } = useToast();

  const [categoryFilter, setCategoryFilter] = useState<'All' | BattlecardCategory>('All');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<AcquisitionBattlecard | null>(null);
  const [category, setCategory] = useState<BattlecardCategory>(BATTLECARD_CATEGORIES[0]);
  const [objectionTrigger, setObjectionTrigger] = useState('');
  const [point1, setPoint1] = useState('');
  const [point2, setPoint2] = useState('');
  const [point3, setPoint3] = useState('');
  const [commercialProof, setCommercialProof] = useState('');
  const [whatsappProofSnippet, setWhatsappProofSnippet] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const sortedCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...battlecards]
      .filter((b) => {
        if (categoryFilter !== 'All' && b.category !== categoryFilter) return false;
        if (!q) return true;
        return [
          b.category,
          b.objectionTrigger,
          b.commercialProof,
          b.whatsappProofSnippet,
          ...b.counterTalkingPoints,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [battlecards, categoryFilter, search]);

  const openCreateModal = () => {
    setEditingCard(null);
    setCategory(BATTLECARD_CATEGORIES[0]);
    setObjectionTrigger('');
    setPoint1('');
    setPoint2('');
    setPoint3('');
    setCommercialProof('');
    setWhatsappProofSnippet('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (card: AcquisitionBattlecard) => {
    setEditingCard(card);
    setCategory(card.category);
    setObjectionTrigger(card.objectionTrigger);
    setPoint1(card.counterTalkingPoints[0] || '');
    setPoint2(card.counterTalkingPoints[1] || '');
    setPoint3(card.counterTalkingPoints[2] || '');
    setCommercialProof(card.commercialProof);
    setWhatsappProofSnippet(card.whatsappProofSnippet);
    setIsActive(card.isActive);
    setModalOpen(true);
  };

  const handleCopySnippet = (card: AcquisitionBattlecard) => {
    void navigator.clipboard.writeText(card.whatsappProofSnippet).then(() => {
      setCopiedId(card.id);
      addToast('Battlecard WhatsApp snippet copied.', 'success');
      setTimeout(() => setCopiedId((prev) => (prev === card.id ? null : prev)), 1600);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const points = [point1, point2, point3].map((p) => p.trim()).filter(Boolean);
    if (!objectionTrigger.trim() || points.length === 0) {
      addToast('Objection trigger and at least 1 counter talking point are required.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const snippet =
        whatsappProofSnippet.trim() ||
        `🛡️ *${category}:* ${commercialProof.trim() || points[0]}`;

      if (editingCard) {
        await updateBattlecard(editingCard.id, {
          category,
          objectionTrigger: objectionTrigger.trim(),
          counterTalkingPoints: points,
          commercialProof: commercialProof.trim(),
          whatsappProofSnippet: snippet,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: 'Updated Objection Battlecard',
          targetRecord: `${category}: ${objectionTrigger.trim().slice(0, 60)}`,
          details: `Talking points: ${points.length} · Active: ${isActive ? 'Yes' : 'No'}`,
          severity: 'info',
        });
        addToast('Battlecard updated in Acquisition Call Mode.', 'success');
      } else {
        await createBattlecard({
          category,
          objectionTrigger: objectionTrigger.trim(),
          counterTalkingPoints: points,
          commercialProof: commercialProof.trim(),
          whatsappProofSnippet: snippet,
          isActive,
        });
        await onAuditLog?.({
          actionTitle: 'Created Objection Battlecard',
          targetRecord: `${category}: ${objectionTrigger.trim().slice(0, 60)}`,
          details: 'Added structured counter-pitch talking points & proof snippet.',
          severity: 'info',
        });
        addToast('Published new Objection Battlecard.', 'success');
      }
      setModalOpen(false);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save battlecard', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async (card: AcquisitionBattlecard) => {
    setConfirmDeleteId(null);
    await deleteBattlecard(card.id);
    await onAuditLog?.({
      actionTitle: 'Deleted Objection Battlecard',
      targetRecord: card.objectionTrigger,
      details: `Removed ${card.category} battlecard.`,
      severity: 'warning',
    });
    addToast('Battlecard deleted.', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0F1E3D] dark:bg-slate-800 dark:text-slate-200">
              <Swords className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">
                Competitor &amp; Objection Battlecards
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Structured counter-pitch points, commercial proofs &amp; WhatsApp snippets.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search objection or proof..."
                className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3.5 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Battlecard
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['All', ...BATTLECARD_CATEGORIES] as const).map((cat) => {
            const count =
              cat === 'All'
                ? battlecards.length
                : battlecards.filter((b) => b.category === cat).length;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-indigo-600 dark:bg-indigo-600'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span>{cat}</span>
                <span className={`tabular-nums text-[10px] ${active ? 'opacity-80' : 'opacity-65'}`}>
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {sortedCards.map((card, idx) => {
          const hasLegacy = HAS_LEGACY_PRICING_TERM.test(
            `${card.objectionTrigger} ${card.commercialProof} ${card.whatsappProofSnippet} ${card.counterTalkingPoints.join(' ')}`,
          );
          return (
            <div
              key={card.id}
              className={`flex flex-col justify-between space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs ${
                card.isActive ? '' : 'bg-muted/30 opacity-65'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                        {card.category}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          card.isActive
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {card.isActive ? 'Active' : 'Paused'}
                      </span>
                      {hasLegacy && (
                        <button
                          type="button"
                          onClick={() => openEditModal(card)}
                          title="Use Rate & MRP wording only — click to update"
                          className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Update to Rate/MRP
                        </button>
                      )}
                    </div>
                    <h3 className="flex items-start gap-1.5 text-sm font-bold text-foreground">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <span>{card.objectionTrigger}</span>
                    </h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void reorderBattlecard(card.id, 'up')}
                      title="Move up"
                      className="rounded border border-border p-1 text-muted-foreground hover:bg-muted disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedCards.length - 1}
                      onClick={() => void reorderBattlecard(card.id, 'down')}
                      title="Move down"
                      className="rounded border border-border p-1 text-muted-foreground hover:bg-muted disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateBattlecard(card.id, { isActive: !card.isActive })}
                      className="rounded border border-border px-2 py-1 text-[10px] font-semibold hover:bg-muted cursor-pointer"
                    >
                      {card.isActive ? 'Pause' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(card)}
                      title="Edit"
                      className="rounded border border-border p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteId === card.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleConfirmDelete(card)}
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
                        onClick={() => setConfirmDeleteId(card.id)}
                        title="Delete"
                        className="rounded border border-border p-1 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <ul className="list-disc space-y-1 pl-5 text-xs text-foreground/90">
                  {card.counterTalkingPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-1">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <strong>Commercial Proof:</strong> {card.commercialProof}
                </div>

                <div className="flex items-start justify-between gap-2 rounded bg-muted/45 px-2.5 py-1.5">
                  <p className="font-mono text-[10.5px] text-muted-foreground line-clamp-2">
                    {card.whatsappProofSnippet}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleCopySnippet(card)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    {copiedId === card.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy WA
                      </>
                    )}
                  </button>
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
                {editingCard ? 'Edit Objection Battlecard' : 'New Objection Battlecard'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="max-h-[82vh] space-y-3.5 overflow-y-auto p-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as BattlecardCategory)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                >
                  {BATTLECARD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  Objection Trigger *
                </label>
                <input
                  type="text"
                  required
                  value={objectionTrigger}
                  onChange={(e) => setObjectionTrigger(e.target.value)}
                  placeholder='e.g. "Competitor X is offering lower net rate on Gastro"'
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div className="space-y-2">
                <label className="block font-semibold text-muted-foreground">
                  Counter Talking Points (up to 3 concise bullets)
                </label>
                <input
                  type="text"
                  required
                  value={point1}
                  onChange={(e) => setPoint1(e.target.value)}
                  placeholder="Talking point 1..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={point2}
                  onChange={(e) => setPoint2(e.target.value)}
                  placeholder="Talking point 2..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={point3}
                  onChange={(e) => setPoint3(e.target.value)}
                  placeholder="Talking point 3..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  Commercial Proof Point
                </label>
                <input
                  type="text"
                  value={commercialProof}
                  onChange={(e) => setCommercialProof(e.target.value)}
                  placeholder="e.g. 10+2 scheme reduces effective net Rate by 16.7%"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  WhatsApp Proof Snippet
                </label>
                <textarea
                  rows={2}
                  value={whatsappProofSnippet}
                  onChange={(e) => setWhatsappProofSnippet(e.target.value)}
                  placeholder="Formatted proof bullet inserted into WhatsApp Pitch Tray..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span className="font-semibold text-foreground">Active in Acquisition Call Mode</span>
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
                  {editingCard ? 'Save Changes' : 'Publish Battlecard'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
