import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Plus,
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
    return [...battlecards]
      .filter((b) => categoryFilter === 'All' || b.category === categoryFilter)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [battlecards, categoryFilter]);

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

  const handleDelete = async (card: AcquisitionBattlecard) => {
    if (!window.confirm(`Delete battlecard "${card.objectionTrigger}"?`)) return;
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
            <Swords className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">
              Competitor &amp; Objection Battlecards
            </h2>
            <p className="text-xs text-muted-foreground">
              Structured counter-pitch talking points, commercial proofs &amp; WhatsApp proof snippets (no rigid scripts).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | BattlecardCategory)}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          >
            <option value="All">All Categories ({battlecards.length})</option>
            {BATTLECARD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Battlecard
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {sortedCards.map((card, idx) => (
          <div
            key={card.id}
            className={`rounded-xl border border-border bg-card p-4 shadow-sm space-y-3 ${
              card.isActive ? '' : 'opacity-65 bg-muted/30'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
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
                </div>
                <h3 className="text-sm font-bold text-foreground flex items-start gap-1.5">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <span>{card.objectionTrigger}</span>
                </h3>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => void reorderBattlecard(card.id, 'up')}
                  className="rounded border border-border p-1 text-muted-foreground hover:bg-muted disabled:opacity-35 cursor-pointer"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === sortedCards.length - 1}
                  onClick={() => void reorderBattlecard(card.id, 'down')}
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
                  className="rounded border border-border p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(card)}
                  className="rounded border border-border p-1 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <ul className="list-disc pl-5 space-y-1 text-xs text-foreground/90">
              {card.counterTalkingPoints.map((pt, i) => (
                <li key={i}>{pt}</li>
              ))}
            </ul>

            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              <strong>Commercial Proof:</strong> {card.commercialProof}
            </div>

            <p className="rounded bg-muted/50 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
              WhatsApp Snippet: {card.whatsappProofSnippet}
            </p>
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

            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs max-h-[82vh] overflow-y-auto">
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
                  placeholder='e.g. "Competitor X is offering 30 days credit on 1st order"'
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>

              <div className="space-y-2">
                <label className="block font-semibold text-muted-foreground">
                  Counter Talking Points (3 Concise Bullets)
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
                  placeholder="e.g. 10+2 scheme net landing cost advantage + zero dead-stock replacement"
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

              <label className="inline-flex items-center gap-2 cursor-pointer">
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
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
