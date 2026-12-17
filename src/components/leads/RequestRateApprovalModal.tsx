import React, { useEffect, useState } from 'react';
import { Percent, Send, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { RATE_APPROVAL_REQUEST_TYPES } from '../../lib/leadsEngine';
import type { AcquisitionRateApproval, Lead, RateApprovalRequestType } from '../../types';
import Spinner from '../ui/Spinner';

interface RequestRateApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  proformaId?: string | null;
  initialProductSummary?: string;
  initialStandardOffer?: string;
  initialRequestedOffer?: string;
  initialOrderValue?: number;
  onSubmitted?: (approval: AcquisitionRateApproval) => void;
}

export const RequestRateApprovalModal: React.FC<RequestRateApprovalModalProps> = ({
  isOpen,
  onClose,
  lead,
  proformaId = null,
  initialProductSummary = '',
  initialStandardOffer = '',
  initialRequestedOffer = '',
  initialOrderValue,
  onSubmitted,
}) => {
  const { submitRateApproval } = useLeads();
  const { addToast } = useToast();

  const [requestType, setRequestType] = useState<RateApprovalRequestType>('Special SKU Rate');
  const [productSummary, setProductSummary] = useState(initialProductSummary);
  const [standardOffer, setStandardOffer] = useState(initialStandardOffer);
  const [requestedOffer, setRequestedOffer] = useState(initialRequestedOffer);
  const [expectedOrderValue, setExpectedOrderValue] = useState(
    String(initialOrderValue ?? lead?.expectedFirstOrderValue ?? 100000),
  );
  const [justification, setJustification] = useState('');
  const [routedTo, setRoutedTo] = useState<'Team Lead' | 'Management'>('Team Lead');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setProductSummary(initialProductSummary);
    setStandardOffer(initialStandardOffer);
    setRequestedOffer(initialRequestedOffer);
    setExpectedOrderValue(String(initialOrderValue ?? lead?.expectedFirstOrderValue ?? 100000));
    setJustification('');
  }, [
    isOpen,
    initialProductSummary,
    initialStandardOffer,
    initialRequestedOffer,
    initialOrderValue,
    lead?.expectedFirstOrderValue,
  ]);

  if (!isOpen || !lead) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productSummary.trim() || !requestedOffer.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const created = await submitRateApproval({
        leadId: lead.id,
        proformaId,
        requestType,
        productSummary: productSummary.trim(),
        standardOffer: standardOffer.trim() || 'Standard Company PTR/PTS & 10+1',
        requestedOffer: requestedOffer.trim(),
        expectedOrderValue: Number(expectedOrderValue) || 0,
        justification: justification.trim() || `Exception requested for ${lead.firmName}.`,
        routedTo,
      });
      addToast(`Approval request ${created.requestCode} routed to ${routedTo}.`, 'success');
      onSubmitted?.(created);
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Failed to submit approval request', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <Percent className="size-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-foreground">
                Request Special Rate / Scheme Approval
              </h2>
              <p className="text-xs text-muted-foreground">
                {lead.firmName} ({lead.district}, {lead.state})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-muted-foreground">Request Type *</label>
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as RateApprovalRequestType)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground font-semibold"
              >
                {RATE_APPROVAL_REQUEST_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-muted-foreground">Route Approval To *</label>
              <select
                value={routedTo}
                onChange={(e) => setRoutedTo(e.target.value as 'Team Lead' | 'Management')}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground font-semibold"
              >
                <option value="Team Lead">Team Lead (Sales Manager)</option>
                <option value="Management">Management (Super Admin)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-muted-foreground">
                SKU / Product Summary *
              </label>
              <input
                type="text"
                required
                value={productSummary}
                onChange={(e) => setProductSummary(e.target.value)}
                placeholder="e.g. PANMAD-DSR + MADRO-CEF 200"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-muted-foreground">
                Expected Order Value (₹)
              </label>
              <input
                type="number"
                min={0}
                step={5000}
                value={expectedOrderValue}
                onChange={(e) => setExpectedOrderValue(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-muted-foreground">
                Standard Company Offer
              </label>
              <input
                type="text"
                value={standardOffer}
                onChange={(e) => setStandardOffer(e.target.value)}
                placeholder="e.g. ₹410 PTS · 10+1 Standard"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-muted-foreground">
                Requested Special Rate / Offer *
              </label>
              <input
                type="text"
                required
                value={requestedOffer}
                onChange={(e) => setRequestedOffer(e.target.value)}
                placeholder="e.g. ₹390 PTS · 10+2 Intro Slab"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-muted-foreground">
              Commercial Justification *
            </label>
            <textarea
              rows={3}
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Explain distributor volume potential, competitor quote matched, or monopoly lock commitment..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-background px-4 py-2 font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? <Spinner className="size-3.5" /> : <Send className="size-3.5" />}
              Submit for Approval
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
