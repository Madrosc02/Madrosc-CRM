import React, { useMemo, useState } from 'react';
import { Check, Copy, Info, MessageSquare, Search, Send, Sparkles, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';

export const PitchCatalogPage: React.FC = () => {
  const { pitchCatalogProducts, leads, logLeadWhatsApp } = useLeads();
  const { addToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [newLaunchOnly, setNewLaunchOnly] = useState(false);
  const [selectedSkuIds, setSelectedSkuIds] = useState<Set<string>>(new Set());
  const [usesModalBrand, setUsesModalBrand] = useState<{ brand: string; uses: string[] } | null>(null);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [targetLeadId, setTargetLeadId] = useState('');
  const [copied, setCopied] = useState(false);

  const segments = useMemo(() => {
    const set = new Set<string>();
    pitchCatalogProducts.forEach((p) => {
      if (p.segment) set.add(p.segment);
    });
    return ['All', ...Array.from(set).sort()];
  }, [pitchCatalogProducts]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pitchCatalogProducts.filter((p) => {
      if (segmentFilter !== 'All' && p.segment !== segmentFilter) return false;
      if (newLaunchOnly && p.lifecycleTag !== 'New Launch') return false;
      if (q) {
        const hay = `${p.brandName} ${p.composition} ${p.segment} ${p.packing}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pitchCatalogProducts, searchQuery, segmentFilter, newLaunchOnly]);

  const selectedProducts = useMemo(
    () => pitchCatalogProducts.filter((p) => selectedSkuIds.has(p.id)),
    [pitchCatalogProducts, selectedSkuIds],
  );

  const generatedSheetText = useMemo(() => {
    const list = selectedProducts.length > 0 ? selectedProducts : filtered.slice(0, 10);
    const lines = list.map(
      (p, i) => {
        const rate = Number(p.ptr) > 0 ? Number(p.ptr) : Number(p.pts) > 0 ? Number(p.pts) : Number(p.mrp) || 0;
        return `${i + 1}. *${p.brandName}* (${p.composition}) | Pack: ${p.packing} | Rate: ₹${rate} | MRP: ₹${p.mrp} | Scheme: *${p.schemeLabel}*${
          p.lifecycleTag === 'New Launch' ? ' [NEW LAUNCH]' : ''
        }`;
      },
    );
    return [
      '*Madrosc Pharma — PCD Franchise Rate & Scheme Sheet*',
      'WHO-GMP Certified Formulations · Monopoly & Non-Monopoly Options',
      '',
      ...lines,
      '',
      'Reply with your target district & priority SKUs to dispatch Visual Aid + Sample Kit!',
    ].join('\n');
  }, [selectedProducts, filtered]);

  const toggleSku = (id: string) => {
    setSelectedSkuIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopySheet = async () => {
    try {
      await navigator.clipboard.writeText(generatedSheetText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      addToast('Rate & Scheme Sheet copied to clipboard.', 'success');
    } catch {
      addToast('Copy failed.', 'error');
    }
  };

  const handleSendWhatsAppSheet = async () => {
    const lead = leads.find((l) => l.id === targetLeadId);
    const url = buildWhatsAppUrl(lead?.whatsappNumber || lead?.phoneNormalized || '', generatedSheetText);
    if (lead && url) {
      await logLeadWhatsApp({
        leadId: lead.id,
        templateName: 'Custom Rate & Scheme Sheet',
        renderedBody: generatedSheetText,
        activityType: 'Price List Shared',
        outcome: `${selectedProducts.length} SKU Rate Sheet Sent`,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
      addToast(`Rate Sheet sent to ${lead.firmName} & logged.`, 'success');
      setSheetModalOpen(false);
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(generatedSheetText)}`, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Product Pitch Catalog</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Commercial PCD portfolio (Rate, MRP, Schemes &amp; Clinical Uses) synced live for prospect pitching
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSheetModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer self-start"
        >
          <MessageSquare className="size-4" />
          Generate WhatsApp Rate &amp; Scheme Sheet ({selectedSkuIds.size || 'Top 10'})
        </button>
      </div>

      {/* Filters */}
      <div className="card-base p-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Brand Name, Salt/Composition, Segment..."
            className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground"
          />
        </div>

        <select
          value={segmentFilter}
          onChange={(e) => setSegmentFilter(e.target.value)}
          className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
        >
          {segments.map((s) => (
            <option key={s} value={s}>
              {s === 'All' ? 'All Segments' : s}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setNewLaunchOnly((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
            newLaunchOnly
              ? 'border-primary bg-info-soft text-primary'
              : 'border-border bg-background text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="size-3.5" />
          New Launches Only
        </button>
      </div>

      {/* Cost-Masked Pitch Catalog Table */}
      <div className="card-base overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all SKUs"
                    checked={filtered.length > 0 && filtered.every((p) => selectedSkuIds.has(p.id))}
                    onChange={(e) =>
                      setSelectedSkuIds(
                        e.target.checked ? new Set(filtered.map((p) => p.id)) : new Set(),
                      )
                    }
                  />
                </th>
                <th className="px-4 py-3">Brand &amp; Composition</th>
                <th className="px-4 py-3">Segment</th>
                <th className="px-4 py-3">Packing</th>
                <th className="px-4 py-3 text-right">Rate</th>
                <th className="px-4 py-3 text-right">MRP</th>
                <th className="px-4 py-3">Scheme</th>
                <th className="px-4 py-3 text-center">Medical Uses</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-muted-foreground">
                    No active formulations match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const billingRate =
                    Number(p.ptr) > 0 ? Number(p.ptr) : Number(p.pts) > 0 ? Number(p.pts) : Number(p.mrp) || 0;
                  return (
                  <tr key={p.id} className="hover:bg-muted/30">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedSkuIds.has(p.id)}
                        onChange={() => toggleSku(p.id)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-foreground">{p.brandName}</span>
                        {p.lifecycleTag === 'New Launch' && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            New Launch
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{p.composition}</p>
                    </td>
                    <td className="px-4 py-3 text-foreground font-medium">{p.segment}</td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">{p.packing}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                      {formatINR(billingRate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatINR(p.mrp)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                        {p.schemeLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setUsesModalBrand({
                            brand: p.brandName,
                            uses:
                              p.clinicalUses.length > 0
                                ? p.clinicalUses
                                : [`Therapeutic ${p.segment} formulation (${p.composition})`],
                          })
                        }
                        title="View Medical Uses"
                        className="inline-flex items-center justify-center rounded-full border border-border p-1 text-muted-foreground hover:bg-muted hover:text-primary cursor-pointer"
                      >
                        <Info className="size-3.5" />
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

      {/* Medical Uses Info Modal */}
      {usesModalBrand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setUsesModalBrand(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">{usesModalBrand.brand} — Clinical Indications</h3>
              <button
                type="button"
                onClick={() => setUsesModalBrand(null)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
              {usesModalBrand.uses.map((u) => (
                <li key={u} className="text-foreground">
                  {u}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* WhatsApp Rate & Scheme Sheet Modal */}
      {sheetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setSheetModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-foreground">WhatsApp Rate &amp; Scheme Sheet</h3>
                <p className="text-xs text-muted-foreground">
                  Ready to share with prospective PCD franchise partners
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheetModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Select Target Lead (Auto-Logs Pitch Activity)
                </label>
                <select
                  value={targetLeadId}
                  onChange={(e) => setTargetLeadId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="">Open generic WhatsApp share (or choose a lead)...</option>
                  {leads
                    .filter((l) => l.stage !== 'Lost')
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.firmName} ({l.contactPerson} · {l.district})
                      </option>
                    ))}
                </select>
              </div>

              <textarea
                readOnly
                rows={11}
                value={generatedSheetText}
                className="w-full rounded-xl border border-input bg-muted/30 p-3 font-mono text-xs text-foreground"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopySheet}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
                >
                  {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                  Copy Sheet
                </button>
                <button
                  type="button"
                  onClick={handleSendWhatsAppSheet}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Send className="size-3.5" />
                  Send via WhatsApp
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PitchCatalogPage;
