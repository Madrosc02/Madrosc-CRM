import React, { useEffect, useState } from 'react';
import { FlaskConical, Save, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { Manufacturer, ManufacturerApprovalWithVendor } from '../../types/purchase';
import {
  APPROVAL_TYPES,
  buildDedupeFingerprint,
  DOSAGE_FORMS,
  MANUFACTURING_SEGMENTS,
  normalizeComposition,
  REGULATORY_CATEGORIES,
} from '../../utils/purchaseNormalization';

interface SingleApprovalModalProps {
  isOpen: boolean;
  manufacturers: Manufacturer[];
  editing: ManufacturerApprovalWithVendor | null;
  defaultManufacturerId?: string;
  onClose: () => void;
  onSaved: () => void;
}

export const SingleApprovalModal: React.FC<SingleApprovalModalProps> = ({
  isOpen,
  manufacturers,
  editing,
  defaultManufacturerId,
  onClose,
  onSaved,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [manufacturerId, setManufacturerId] = useState('');
  const [rawComposition, setRawComposition] = useState('');
  const [dosageForm, setDosageForm] = useState('Tablet');
  const [segment, setSegment] = useState('General (Tabs/Caps)');
  const [regulatoryCategory, setRegulatoryCategory] = useState('Drug / Pharma');
  const [approvalType, setApprovalType] = useState('State FDA');
  const [packing, setPacking] = useState('');
  const [quotedRate, setQuotedRate] = useState('');
  const [rateUnit, setRateUnit] = useState('Per Strip / Unit');
  const [moq, setMoq] = useState('');
  const [gstPercent, setGstPercent] = useState('12');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editing) {
      setManufacturerId(editing.manufacturer_id);
      setRawComposition(editing.raw_composition || '');
      setDosageForm(editing.dosage_form || 'Tablet');
      setSegment(editing.segment || '');
      setRegulatoryCategory(editing.regulatory_category || 'Drug / Pharma');
      setApprovalType(editing.approval_type || 'State FDA');
      setPacking(editing.packing || '');
      setQuotedRate(editing.quoted_rate !== null && editing.quoted_rate !== undefined ? String(editing.quoted_rate) : '');
      setRateUnit(editing.rate_unit || 'Per Strip / Unit');
      setMoq(editing.moq !== null && editing.moq !== undefined ? String(editing.moq) : '');
      setGstPercent(editing.gst_percent !== null && editing.gst_percent !== undefined ? String(editing.gst_percent) : '12');
      setNotes(editing.notes || '');
    } else {
      setManufacturerId(defaultManufacturerId || manufacturers[0]?.id || '');
      setRawComposition('');
      setDosageForm('Tablet');
      setSegment('General (Tabs/Caps)');
      setRegulatoryCategory('Drug / Pharma');
      setApprovalType('State FDA');
      setPacking('');
      setQuotedRate('');
      setRateUnit('Per Strip / Unit');
      setMoq('');
      setGstPercent('12');
      setNotes('');
    }
  }, [isOpen, editing, defaultManufacturerId, manufacturers]);

  if (!isOpen) return null;

  const normalized = normalizeComposition(rawComposition);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manufacturerId) {
      addToast('Please select a manufacturer.', 'error');
      return;
    }
    if (!rawComposition.trim() || !normalized) {
      addToast('Composition / salt name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const rateVal = quotedRate.trim() !== '' ? Number(quotedRate) : null;
      const moqVal = moq.trim() !== '' ? Math.round(Number(moq)) : null;
      const gstVal = gstPercent.trim() !== '' ? Number(gstPercent) : 12;
      const fingerprint = buildDedupeFingerprint(manufacturerId, normalized, dosageForm, packing);

      const payload: Record<string, any> = {
        manufacturer_id: manufacturerId,
        raw_composition: rawComposition.trim(),
        normalized_composition: normalized,
        dosage_form: dosageForm || null,
        segment: segment || null,
        regulatory_category: regulatoryCategory || 'Drug / Pharma',
        approval_type: approvalType || 'State FDA',
        packing: packing.trim() || null,
        quoted_rate: rateVal !== null && Number.isFinite(rateVal) ? rateVal : null,
        rate_unit: rateUnit.trim() || 'Per Strip / Unit',
        moq: moqVal !== null && Number.isFinite(moqVal) ? moqVal : null,
        gst_percent: Number.isFinite(gstVal) ? gstVal : 12,
        dedupe_fingerprint: fingerprint,
        notes: notes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      if (rateVal !== null && Number.isFinite(rateVal)) {
        payload.rate_updated_at = new Date().toISOString();
      }

      if (editing) {
        const { error } = await supabase
          .from('manufacturer_approvals')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        addToast('Approval updated successfully.', 'success');
      } else {
        const { error } = await supabase
          .from('manufacturer_approvals')
          .upsert(
            { ...payload, created_by: user?.id ?? null, is_active: true },
            { onConflict: 'manufacturer_id,dedupe_fingerprint' },
          );
        if (error) throw error;
        addToast('Approval saved successfully.', 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save approval.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-xl flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FlaskConical className="size-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground">
              {editing ? 'Edit Approved Formulation' : 'Add Single Approval / Quote'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto px-5 py-4 space-y-3.5 text-xs">
          <div>
            <label className="font-semibold text-muted-foreground">Manufacturer *</label>
            <select
              required
              value={manufacturerId}
              onChange={(e) => setManufacturerId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
            >
              <option value="">Select manufacturer...</option>
              {manufacturers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.manufacturer_name} {m.city ? `(${m.city})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-muted-foreground">Raw Composition / Salt *</label>
            <textarea
              required
              rows={2}
              value={rawComposition}
              onChange={(e) => setRawComposition(e.target.value)}
              placeholder="e.g. Aceclofenac IP 100mg + Paracetamol IP 325mg"
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
            />
            {normalized && (
              <p className="mt-1 text-[10px] text-muted-foreground">
                Normalized match key: <span className="font-mono font-semibold text-primary">{normalized}</span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-muted-foreground">Dosage Form</label>
              <select
                value={dosageForm}
                onChange={(e) => setDosageForm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
              >
                {DOSAGE_FORMS.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Segment</label>
              <select
                value={segment}
                onChange={(e) => setSegment(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
              >
                <option value="">Unspecified</option>
                {MANUFACTURING_SEGMENTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Regulatory Category</label>
              <select
                value={regulatoryCategory}
                onChange={(e) => setRegulatoryCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
              >
                {REGULATORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Approval Type</label>
              <select
                value={approvalType}
                onChange={(e) => setApprovalType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
              >
                {APPROVAL_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2">
              <label className="font-semibold text-muted-foreground">Packing</label>
              <input
                type="text"
                value={packing}
                onChange={(e) => setPacking(e.target.value)}
                placeholder="10x10 Alu-Alu"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Quoted Rate (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={quotedRate}
                onChange={(e) => setQuotedRate(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">GST %</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="28"
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-muted-foreground">MOQ</label>
              <input
                type="number"
                min="0"
                value={moq}
                onChange={(e) => setMoq(e.target.value)}
                placeholder="e.g. 50000"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Rate Unit</label>
              <input
                type="text"
                value={rateUnit}
                onChange={(e) => setRateUnit(e.target.value)}
                placeholder="Per Strip / Unit"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-muted-foreground">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Packaging notes, shelf life, artwork..."
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
          >
            <Save className="size-3.5" />
            {saving ? 'Saving...' : 'Save Approval'}
          </button>
        </div>
      </form>
    </div>
  );
};
