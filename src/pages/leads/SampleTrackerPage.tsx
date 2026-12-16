import React, { useMemo, useState } from 'react';
import { MessageSquare, Package, Plus, Search, Truck, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { buildWhatsAppUrl } from '../../utils';
import type { LeadDeliveryStatus, LeadKitType } from '../../types';
import Spinner from '../../components/ui/Spinner';

const KIT_TYPES: LeadKitType[] = [
  'Product Catalogue & Price List',
  'Visual Aid + Product Samples',
  'Complete PCD Starter Kit',
];

const COURIER_PARTNERS = ['Blue Dart', 'DTDC', 'Delhivery', 'Trackon', 'India Post Speed'] as const;

const STATUS_BADGE: Record<LeadDeliveryStatus, string> = {
  Packed: 'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
  'In Transit': 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200',
  Delivered: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
  RTO: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
};

export const SampleTrackerPage: React.FC = () => {
  const {
    leads,
    sampleDispatches,
    dispatchSampleKit,
    updateSampleDispatchStatus,
    logLeadWhatsApp,
  } = useLeads();
  const { addToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | LeadDeliveryStatus>('All');
  const [isAddOpen, setIsAddOpen] = useState(false);

  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [kitType, setKitType] = useState<LeadKitType>('Visual Aid + Product Samples');
  const [courierPartner, setCourierPartner] = useState<string>('Blue Dart');
  const [awbNumber, setAwbNumber] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const leadsById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);

  const counts = useMemo(() => {
    return {
      total: sampleDispatches.length,
      packed: sampleDispatches.filter((d) => d.deliveryStatus === 'Packed').length,
      inTransit: sampleDispatches.filter((d) => d.deliveryStatus === 'In Transit').length,
      delivered: sampleDispatches.filter((d) => d.deliveryStatus === 'Delivered').length,
      rto: sampleDispatches.filter((d) => d.deliveryStatus === 'RTO').length,
    };
  }, [sampleDispatches]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sampleDispatches.filter((d) => {
      if (statusFilter !== 'All' && d.deliveryStatus !== statusFilter) return false;
      if (q) {
        const lead = leadsById.get(d.leadId);
        const hay = `${d.kitType} ${d.courierPartner} ${d.awbNumber || ''} ${lead?.firmName || ''} ${lead?.district || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sampleDispatches, statusFilter, searchQuery, leadsById]);

  const handleCreateDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadId) {
      addToast('Select a lead to dispatch the sample kit to.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      await dispatchSampleKit({
        leadId: selectedLeadId,
        kitType,
        courierPartner,
        awbNumber: awbNumber.trim() || undefined,
      });
      setAwbNumber('');
      setSelectedLeadId('');
      setIsAddOpen(false);
      addToast(`Sample kit dispatched via ${courierPartner}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to log sample kit dispatch', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleWhatsAppTracking = async (dispatchId: string) => {
    const d = sampleDispatches.find((x) => x.id === dispatchId);
    if (!d) return;
    const lead = leadsById.get(d.leadId);
    if (!lead) return;

    const msg = `Namaste ${lead.contactPerson}, your Madrosc Pharma ${d.kitType} for ${lead.firmName} (${lead.district}) has been dispatched via ${d.courierPartner}. AWB / Tracking #: ${d.awbNumber || 'Updating shortly'} · Status: ${d.deliveryStatus}. — ${lead.assignedTo}, Madrosc Pharma`;
    const url = buildWhatsAppUrl(lead.whatsappNumber || lead.phoneNormalized, msg);
    if (!url) return;

    await logLeadWhatsApp({
      leadId: lead.id,
      templateName: 'Sample Kit Tracking Alert',
      renderedBody: msg,
      activityType: 'WhatsApp Pitch',
      outcome: `Courier Tracking (${d.deliveryStatus})`,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    addToast(`WhatsApp tracking update sent to ${lead.firmName}`, 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Sample Kit &amp; Courier Tracker</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track physical Visual Aids, Product Samples &amp; PCD Starter Kits dispatched to prospective partners
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsAddOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer self-start"
        >
          <Plus className="size-4" />
          Dispatch Sample Kit
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Kits', val: counts.total, filter: 'All' as const },
          { label: 'Packed', val: counts.packed, filter: 'Packed' as const },
          { label: 'In Transit', val: counts.inTransit, filter: 'In Transit' as const },
          { label: 'Delivered', val: counts.delivered, filter: 'Delivered' as const },
          { label: 'RTO', val: counts.rto, filter: 'RTO' as const },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => setStatusFilter(card.filter)}
            className={`card-base p-4 text-left cursor-pointer ${
              statusFilter === card.filter ? 'ring-2 ring-primary' : ''
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {card.label}
            </p>
            <p className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">{card.val}</p>
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="card-base p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search firm, AWB number, courier, kit type..."
            className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground"
          />
        </div>
      </div>

      {/* Table */}
      <div className="card-base overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Prospect Firm &amp; Territory</th>
                <th className="px-4 py-3">Kit Type</th>
                <th className="px-4 py-3">Courier &amp; AWB</th>
                <th className="px-4 py-3">Dispatch Date</th>
                <th className="px-4 py-3">Delivery Status</th>
                <th className="px-4 py-3 text-right">WhatsApp Alert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-muted-foreground">
                    No sample kit dispatches match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const lead = leadsById.get(d.leadId);
                  return (
                    <tr key={d.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <p className="font-bold text-foreground">{lead?.firmName || 'Lead Prospect'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {lead ? `${lead.leadCode} · ${lead.district}, ${lead.state}` : d.leadId}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Package className="size-3.5 text-primary" />
                          {d.kitType}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{d.courierPartner}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {d.awbNumber || 'AWB Pending'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{d.dispatchDate}</td>
                      <td className="px-4 py-3">
                        <select
                          value={d.deliveryStatus}
                          onChange={(e) =>
                            void updateSampleDispatchStatus(d.id, e.target.value as LeadDeliveryStatus)
                          }
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${STATUS_BADGE[d.deliveryStatus]}`}
                        >
                          {(['Packed', 'In Transit', 'Delivered', 'RTO'] as const).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={!lead}
                          onClick={() => void handleWhatsAppTracking(d.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:border-emerald-800 dark:text-emerald-200 cursor-pointer"
                        >
                          <MessageSquare className="size-3.5" />
                          Send Tracking
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dispatch Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setIsAddOpen(false)}>
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <Truck className="size-4 text-primary" /> Dispatch Sample Kit
              </h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDispatch} className="p-5 space-y-4 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Select Prospect Lead *</label>
                <select
                  required
                  value={selectedLeadId}
                  onChange={(e) => setSelectedLeadId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="">Choose lead...</option>
                  {leads
                    .filter((l) => l.stage !== 'Lost')
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.firmName} ({l.leadCode} · {l.district}, {l.state})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Kit Type *</label>
                <select
                  value={kitType}
                  onChange={(e) => setKitType(e.target.value as LeadKitType)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  {KIT_TYPES.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Courier Partner *</label>
                  <select
                    value={courierPartner}
                    onChange={(e) => setCourierPartner(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                  >
                    {COURIER_PARTNERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">AWB / Docket #</label>
                  <input
                    type="text"
                    value={awbNumber}
                    onChange={(e) => setAwbNumber(e.target.value)}
                    placeholder="BD784512094IN"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="rounded-lg border border-border px-3.5 py-2 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  {isSaving ? <Spinner className="size-3.5" /> : null}
                  Confirm Dispatch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SampleTrackerPage;
