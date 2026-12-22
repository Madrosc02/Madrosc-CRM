import React, { useMemo } from 'react';
import {
  Award,
  Clock,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Scale,
  X,
} from 'lucide-react';
import type { ManufacturerApprovalWithVendor } from '../../types/purchase';
import {
  formatTelUrl,
  formatWhatsAppUrl,
  isQuoteStale,
} from '../../utils/purchaseNormalization';
import { openVendorComparisonPrintWindow } from '../../lib/purchaseOrderPrint';

interface VendorCompareDrawerProps {
  isOpen: boolean;
  normalizedComposition: string;
  items: ManufacturerApprovalWithVendor[];
  stagedIds: Set<string>;
  onStage: (item: ManufacturerApprovalWithVendor) => void;
  onClose: () => void;
}

export const VendorCompareDrawer: React.FC<VendorCompareDrawerProps> = ({
  isOpen,
  normalizedComposition,
  items,
  stagedIds,
  onStage,
  onClose,
}) => {
  const bests = useMemo(() => {
    const rates = items
      .map((i) => i.quoted_rate)
      .filter((r): r is number => r !== null && r !== undefined && Number.isFinite(r) && r > 0);
    const moqs = items
      .map((i) => i.moq)
      .filter((m): m is number => m !== null && m !== undefined && Number.isFinite(m) && m > 0);
    const leads = items
      .map((i) => i.manufacturer?.lead_time_repeat_days ?? i.manufacturer?.lead_time_new_days ?? null)
      .filter((l): l is number => l !== null && l !== undefined && Number.isFinite(l) && l > 0);

    return {
      minRate: rates.length > 0 ? Math.min(...rates) : null,
      minMoq: moqs.length > 0 ? Math.min(...moqs) : null,
      minLead: leads.length > 0 ? Math.min(...leads) : null,
    };
  }, [items]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Scale className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground truncate">
                Multi-Vendor Rate &amp; MOQ Comparison ({items.length} Plants)
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground truncate">
                {normalizedComposition}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openVendorComparisonPrintWindow({ normalizedComposition, items })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
            >
              <Printer className="size-3.5" />
              Print / Export Comparison Sheet
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => {
              const vendor = item.manufacturer;
              const isLowestRate =
                bests.minRate !== null &&
                item.quoted_rate !== null &&
                Number(item.quoted_rate) === bests.minRate;
              const isLowestMoq =
                bests.minMoq !== null &&
                item.moq !== null &&
                Number(item.moq) === bests.minMoq;
              const leadDays = vendor?.lead_time_repeat_days ?? vendor?.lead_time_new_days ?? null;
              const isFastest =
                bests.minLead !== null && leadDays !== null && leadDays === bests.minLead;
              const stale = isQuoteStale(item.rate_updated_at);
              const telUrl = formatTelUrl(vendor?.phone);
              const waUrl = formatWhatsAppUrl(
                vendor?.whatsapp || vendor?.phone,
                `Hi ${vendor?.contact_person || 'Team'}, please share updated quote & availability for ${item.raw_composition} (${item.packing || item.dosage_form || ''}).`,
              );
              const isStaged = stagedIds.has(item.id);

              return (
                <div
                  key={item.id}
                  className={`flex flex-col rounded-xl border p-4 space-y-3 ${
                    isLowestRate
                      ? 'border-emerald-500/60 bg-emerald-50/35 dark:bg-emerald-950/20'
                      : 'border-border bg-background'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {isLowestRate && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Award className="size-2.5" /> Lowest Rate
                        </span>
                      )}
                      {isLowestMoq && (
                        <span className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          Lowest MOQ
                        </span>
                      )}
                      {isFastest && (
                        <span className="inline-flex items-center rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          Shortest Lead
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      {vendor?.manufacturer_name || 'Unknown Manufacturer'}
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      {[vendor?.city, vendor?.state].filter(Boolean).join(', ') || 'Location N/A'}
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-lg border border-border/70 bg-card p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Quoted Rate</span>
                      <span className="font-bold text-foreground">
                        {item.quoted_rate !== null ? `₹${Number(item.quoted_rate).toFixed(2)}` : 'Quote pending'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">MOQ</span>
                      <span className="font-semibold text-foreground">
                        {item.moq !== null ? Number(item.moq).toLocaleString('en-IN') : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">GST</span>
                      <span className="font-semibold text-foreground">{item.gst_percent ?? 12}%</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Packing</span>
                      <span className="font-medium text-foreground">{item.packing || '—'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Approval</span>
                      <span className="font-medium text-foreground">{item.approval_type || 'State FDA'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Lead Time</span>
                      <span className="font-medium text-foreground">
                        {vendor?.lead_time_new_days ?? 45}d / {vendor?.lead_time_repeat_days ?? 25}d
                      </span>
                    </div>
                    {stale && (
                      <div className="flex items-center gap-1 pt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        <Clock className="size-3" /> Quote &gt;90 days old
                      </div>
                    )}
                  </div>

                  {vendor?.certifications && vendor.certifications.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {vendor.certifications.map((c) => (
                        <span
                          key={c}
                          className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-foreground"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto flex items-center gap-2 pt-2">
                    {telUrl && (
                      <a
                        href={telUrl}
                        className="inline-flex items-center justify-center rounded-lg border border-border bg-card p-2 text-foreground hover:bg-muted"
                        title="Call"
                      >
                        <Phone className="size-3.5" />
                      </a>
                    )}
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                        title="WhatsApp"
                      >
                        <MessageCircle className="size-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onStage(item)}
                      disabled={isStaged}
                      className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-bold cursor-pointer ${
                        isStaged
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-primary text-primary-foreground hover:bg-primary-hover'
                      }`}
                    >
                      <Plus className="size-3.5" />
                      {isStaged ? 'Staged' : 'Stage for PO'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
