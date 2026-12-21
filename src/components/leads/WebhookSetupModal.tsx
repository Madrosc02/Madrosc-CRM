import React, { useState } from 'react';
import { Check, Copy, Play, Webhook, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { LEAD_EXECUTIVES, LEAD_SOURCES, matchMasterStateAndDistrict, normalizeIndianPhone } from '../../lib/leadsEngine';
import type { LeadSource } from '../../types';
import Spinner from '../ui/Spinner';

interface WebhookSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const WEBHOOK_URL = 'https://uxstrrdgyqdrcrpqtkwq.supabase.co/functions/v1/meta-lead-webhook';
const VERIFY_TOKEN = 'madrosc_meta_verify_2026';

export const WebhookSetupModal: React.FC<WebhookSetupModalProps> = ({ isOpen, onClose }) => {
  const { leads, checkDuplicate, addLead } = useLeads();
  const { addToast } = useToast();

  const [copiedKey, setCopiedKey] = useState<'url' | 'token' | null>(null);
  const [simFirm, setSimFirm] = useState('Apex Cure Pharma');
  const [simContact, setSimContact] = useState('Manish Verma');
  const [simPhone, setSimPhone] = useState('9811223344');
  const [simState, setSimState] = useState('Haryana');
  const [simDistrict, setSimDistrict] = useState('Panipat');
  const [simSource, setSimSource] = useState<LeadSource>('Meta Ads');
  const [simCampaign, setSimCampaign] = useState('Meta PCD Franchise Q4');
  const [isSimulating, setIsSimulating] = useState(false);

  if (!isOpen) return null;

  const copyText = async (text: string, key: 'url' | 'token') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      addToast('Copy failed — please select and copy manually.', 'error');
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSimulating(true);
    try {
      const phone = normalizeIndianPhone(simPhone);
      if (phone.length < 10) {
        addToast('Enter a valid 10-digit phone number for simulation.', 'error');
        return;
      }

      const dup = await checkDuplicate(phone, undefined);
      if (dup.matchType !== 'NONE') {
        addToast(
          dup.matchType === 'CLIENT'
            ? `Webhook Deduplicated: Matches existing partner ${dup.name}.`
            : `Webhook Deduplicated: Matches existing lead ${dup.leadCode} (${dup.firmName}).`,
          'info',
        );
        return;
      }

      const matched = matchMasterStateAndDistrict(simState, simDistrict);
      const lastExec = leads[0]?.assignedTo;
      const lastIdx = lastExec ? LEAD_EXECUTIVES.indexOf(lastExec as any) : -1;
      const roundRobinExec = LEAD_EXECUTIVES[(lastIdx + 1) % LEAD_EXECUTIVES.length];

      const created = await addLead({
        firmName: simFirm,
        contactPerson: simContact,
        phoneNormalized: phone,
        state: matched.state || simState,
        district: matched.district || simDistrict,
        cityTown: matched.district || simDistrict,
        source: simSource,
        campaignName: simCampaign,
        businessProfile: 'Prospect · Wholesale Medical',
        licenseReadiness: 'Applied / Under Process',
        expectedFirstOrderValue: 120000,
        interestedSegments: ['General', 'Gastro'],
        assignedTo: roundRobinExec || 'Unassigned',
      });

      addToast(
        `Simulated ${simSource} lead ${created.leadCode} ingested & round-robin assigned to ${created.assignedTo} (15m SLA started).`,
        'success',
      );
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Webhook simulation failed', 'error');
    } finally {
      setIsSimulating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-info-soft text-primary">
              <Webhook className="size-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Meta Ads &amp; Portal Webhook Setup</h2>
              <p className="text-xs text-muted-foreground">
                Real-time lead ingestion for Meta Lead Ads, IndiaMART, PharmaHopers &amp; TradeIndia
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-xs">
            <div>
              <span className="font-semibold text-muted-foreground uppercase tracking-wider">
                Supabase Edge Function Callback URL
              </span>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 truncate rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground">
                  {WEBHOOK_URL}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(WEBHOOK_URL, 'url')}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-2 font-semibold hover:bg-muted cursor-pointer"
                >
                  {copiedKey === 'url' ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                  Copy
                </button>
              </div>
            </div>

            <div>
              <span className="font-semibold text-muted-foreground uppercase tracking-wider">
                Meta Webhook Verify Token (`hub.verify_token`)
              </span>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 truncate rounded-md border border-border bg-background px-3 py-2 font-mono text-foreground">
                  {VERIFY_TOKEN}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(VERIFY_TOKEN, 'token')}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-2 font-semibold hover:bg-muted cursor-pointer"
                >
                  {copiedKey === 'token' ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                  Copy
                </button>
              </div>
            </div>
          </div>

          {/* Test Payload Simulator */}
          <form onSubmit={handleSimulate} className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">Test Payload Simulator</h3>
              <span className="text-[11px] text-muted-foreground">
                Runs 10-digit normalization + dedup + round-robin
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Firm Name</label>
                <input
                  type="text"
                  required
                  value={simFirm}
                  onChange={(e) => setSimFirm(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Contact Person</label>
                <input
                  type="text"
                  required
                  value={simContact}
                  onChange={(e) => setSimContact(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Phone (+91 or 10-digit)</label>
                <input
                  type="text"
                  required
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Source</label>
                <select
                  value={simSource}
                  onChange={(e) => setSimSource(e.target.value as LeadSource)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">State</label>
                <input
                  type="text"
                  required
                  value={simState}
                  onChange={(e) => setSimState(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">District</label>
                <input
                  type="text"
                  required
                  value={simDistrict}
                  onChange={(e) => setSimDistrict(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-muted-foreground">Campaign Name</label>
              <input
                type="text"
                value={simCampaign}
                onChange={(e) => setSimCampaign(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSimulating}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
              >
                {isSimulating ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
                Simulate Incoming Webhook Lead
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
