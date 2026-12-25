import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Lock,
  MessageSquare,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import type { ProductMetrics } from '../../utils/productAnalytics';
import type { Product } from '../../types';

interface PriceListExporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  metricsMap: Map<string, ProductMetrics>;
  preselectedIds?: Set<string>;
}

const SCHEME_OPTIONS = ['SKU Default', 'Net Rate', '10+1', '10+2', '5+1'] as const;

export const PriceListExporterModal: React.FC<PriceListExporterModalProps> = ({
  isOpen,
  onClose,
  products,
  metricsMap,
  preselectedIds,
}) => {
  const { addToast } = useToast();
  const { user, enterpriseRole } = useAuth();
  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';

  const allSegments = useMemo(
    () =>
      Array.from(new Set(products.map((p) => p.segment || 'General'))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [products],
  );

  const [selectedSegments, setSelectedSegments] = useState<Set<string>>(new Set());
  const [schemeOverride, setSchemeOverride] = useState<(typeof SCHEME_OPTIONS)[number]>('SKU Default');
  const [hideConfidential, setHideConfidential] = useState<boolean>(true);
  const effectiveHideConfidential = isSuperAdmin ? hideConfidential : true;
  const [onlySelectedRows, setOnlySelectedRows] = useState<boolean>(
    Boolean(preselectedIds && preselectedIds.size > 0),
  );
  const [copiedWa, setCopiedWa] = useState(false);

  const targetProducts = useMemo(() => {
    let base = products.filter((p) => p.status !== 'Inactive');
    if (onlySelectedRows && preselectedIds && preselectedIds.size > 0) {
      base = base.filter((p) => preselectedIds.has(p.id));
    }
    if (selectedSegments.size > 0) {
      base = base.filter((p) => selectedSegments.has(p.segment || 'General'));
    }
    return base;
  }, [products, onlySelectedRows, preselectedIds, selectedSegments]);

  const toggleSegment = (seg: string) => {
    setSelectedSegments((prev) => {
      const next = new Set(prev);
      if (next.has(seg)) next.delete(seg);
      else next.add(seg);
      return next;
    });
  };

  const whatsappRateCardText = useMemo(() => {
    const header = [
      `*MADROSC PHARMA — PCD FRANCHISE PRICE LIST*`,
      `Scheme Policy: ${schemeOverride === 'SKU Default' ? 'Standard SKU Schemes' : `${schemeOverride} Offer`}`,
      `GST: 5% Pharma (HSN 3004) / 18% Nutra (HSN 2106)`,
      `----------------------------------------`,
    ];

    const lines = targetProducts.slice(0, 40).map((p, idx) => {
      const m = metricsMap.get(p.id);
      const econ = m?.economics;
      const scheme = schemeOverride === 'SKU Default' ? econ?.schemeLabel || 'Net Rate' : schemeOverride;
      return [
        `${idx + 1}. *${p.brandName}* (${p.packing})`,
        `   ${p.composition}`,
        `   *Rate: ${formatINR(econ?.netPcdRate ?? p.purchaseRate)}* | MRP: ${formatINR(econ?.mrp ?? p.mrp)} | Scheme: *${scheme}*`,
      ].join('\n');
    });

    const footer =
      targetProducts.length > 40
        ? [`...and ${targetProducts.length - 40} more SKUs in full CSV/PDF sheet.`]
        : [];

    return [...header, ...lines, ...footer, ``, `Reply with brand quantities for dispatch via VRL/TCI Transport.`].join('\n');
  }, [targetProducts, metricsMap, schemeOverride]);

  if (!isOpen) return null;

  const handleExportCsv = () => {
    if (targetProducts.length === 0) {
      addToast('No SKUs match the selected segments.', 'info');
      return;
    }

    const baseHeaders = [
      'Brand Name',
      'Generic Salt / Composition',
      'Therapeutic Segment',
      'Dosage Form',
      'Pack Size',
      'HSN Code',
      'GST %',
      'Rate (INR)',
      'MRP (INR)',
      'Trade Scheme',
      'Packaging Status',
    ];
    const headers = effectiveHideConfidential
      ? baseHeaders
      : [...baseHeaders, 'Landing Cost (INR)', 'Net Margin %'];

    const rows = targetProducts.map((p) => {
      const m = metricsMap.get(p.id);
      const econ = m?.economics;
      const scheme = schemeOverride === 'SKU Default' ? econ?.schemeLabel || 'Net Rate' : schemeOverride;
      const baseCols = [
        `"${(p.brandName || '').replace(/"/g, '""')}"`,
        `"${(p.composition || '').replace(/"/g, '""')}"`,
        `"${(p.segment || 'General').replace(/"/g, '""')}"`,
        `"${econ?.dosageForm || 'Tablets'}"`,
        `"${(p.packing || '').replace(/"/g, '""')}"`,
        `"${p.hsnCode || '30049099'}"`,
        econ?.gstPercentage ?? p.gstPercentage ?? 5,
        econ?.netPcdRate ?? p.purchaseRate,
        econ?.mrp ?? p.mrp,
        `"${scheme}"`,
        `"${econ?.artworkStatus || 'Market Ready'}"`,
      ];
      if (!effectiveHideConfidential) {
        baseCols.push(econ?.landingCost ?? 0, (m?.averageMarginPercent ?? 0).toFixed(1));
      }
      return baseCols.join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `madrosc_pcd_price_list_${effectiveHideConfidential ? 'partner_safe' : 'internal'}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast(`Exported ${targetProducts.length} SKU(s) CSV (${effectiveHideConfidential ? 'Partner-Safe' : 'Internal'}).`, 'success');
  };

  const handlePrintPdf = () => {
    if (targetProducts.length === 0) {
      addToast('No SKUs match the selected segments.', 'info');
      return;
    }

    const win = window.open('', '_blank', 'width=1024,height=760');
    if (!win) {
      addToast('Please allow pop-ups to open the printable PDF Price List.', 'info');
      return;
    }

    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rowsHtml = targetProducts
      .map((p, idx) => {
        const m = metricsMap.get(p.id);
        const econ = m?.economics;
        const scheme = schemeOverride === 'SKU Default' ? econ?.schemeLabel || 'Net Rate' : schemeOverride;
        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${esc(p.brandName)}</strong><br/><small style="color:#64748b">${esc(p.segment || 'General')}</small></td>
            <td>${esc(p.composition)}</td>
            <td>${esc(p.packing)}</td>
            <td style="font-family:monospace">${esc(p.hsnCode || '30049099')} (${econ?.gstPercentage ?? 5}%)</td>
            <td style="text-align:right;font-family:monospace;font-weight:700;color:#1d4ed8">${formatINR(econ?.netPcdRate ?? p.purchaseRate)}</td>
            <td style="text-align:right;font-family:monospace">${formatINR(econ?.mrp ?? p.mrp)}</td>
            <td style="text-align:center"><strong>${esc(scheme)}</strong></td>
            ${
              effectiveHideConfidential
                ? ''
                : `<td style="text-align:right;font-family:monospace">${formatINR(econ?.landingCost ?? 0)}</td><td style="text-align:right;font-weight:700">${(m?.averageMarginPercent ?? 0).toFixed(1)}%</td>`
            }
          </tr>
        `;
      })
      .join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Madrosc Pharma — PCD Price List</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 24px; }
            .hdr { display:flex; justify-content:space-between; align-items:flex-end; border-bottom: 2px solid #0f4c81; padding-bottom: 10px; margin-bottom: 16px; }
            table { width:100%; border-collapse:collapse; font-size: 11px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
            th { background: #f1f5f9; text-transform: uppercase; font-size: 10px; text-align: left; }
          </style>
        </head>
        <body>
          <div class="hdr">
            <div>
              <h1 style="margin:0;font-size:18px;color:#0f4c81;">MADROSC PHARMA — PCD FRANCHISE PRICE LIST</h1>
              <p style="margin:4px 0 0;font-size:11px;color:#475569;">${targetProducts.length} Active SKUs · Scheme: ${esc(schemeOverride)}</p>
            </div>
            <div style="text-align:right;font-size:11px;color:#475569;">
              Generated: ${new Date().toLocaleDateString('en-IN')}<br/>
              ${effectiveHideConfidential ? 'Partner-Safe Edition (Costs Hidden)' : 'Internal Admin Edition'}
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th><th>Brand &amp; Segment</th><th>Composition / Salt</th><th>Pack</th><th>HSN / GST</th>
                <th style="text-align:right">Rate</th><th style="text-align:right">MRP</th><th style="text-align:center">Scheme</th>
                ${effectiveHideConfidential ? '' : '<th style="text-align:right">Cost</th><th style="text-align:right">Margin %</th>'}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappRateCardText);
      setCopiedWa(true);
      addToast('WhatsApp Rate Card copied to clipboard!', 'success');
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      addToast('Could not copy rate card.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#141e33] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center">
              <FileSpreadsheet className="w-4.5 h-4.5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Export PCD Price List &amp; WhatsApp Rate Card
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {targetProducts.length} SKU{targetProducts.length === 1 ? '' : 's'} ready for partner sharing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1 custom-scrollbar">
          {/* Confidentiality Guardrail (toggle only for Super Admin; forced ON for all other users) */}
          {isSuperAdmin ? (
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/25 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    Hide Confidential Landing Cost &amp; Net Margin Columns
                  </p>
                  <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 mt-0.5">
                    Recommended before emailing or WhatsApp-ing rate cards to franchise partners.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={hideConfidential}
                onChange={(e) => setHideConfidential(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-emerald-600 cursor-pointer"
              />
            </label>
          ) : (
            <div className="flex items-start gap-2.5 p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/25">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                Partner-Safe Export: Shows only Rate, MRP, Packing, Composition, HSN, GST &amp; Scheme.
              </p>
            </div>
          )}

          {preselectedIds && preselectedIds.size > 0 && (
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlySelectedRows}
                onChange={(e) => setOnlySelectedRows(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-600"
              />
              Export only the {preselectedIds.size} selected catalog row(s)
            </label>
          )}

          {/* Segment Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Filter by Therapeutic Segment
              </span>
              {selectedSegments.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSegments(new Set())}
                  className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                >
                  Select All Segments
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allSegments.map((seg) => {
                const active = selectedSegments.size === 0 || selectedSegments.has(seg);
                const explicitlyChecked = selectedSegments.has(seg);
                return (
                  <button
                    key={seg}
                    type="button"
                    onClick={() => toggleSegment(seg)}
                    className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                      explicitlyChecked
                        ? 'bg-blue-600 text-white border-blue-600'
                        : active
                          ? 'bg-slate-100 dark:bg-[#141e33] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          : 'bg-white dark:bg-slate-900 text-slate-400 border-slate-200 dark:border-slate-800 opacity-60'
                    }`}
                  >
                    {seg}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scheme Offer Selector */}
          <div>
            <span className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Trade Scheme Column Mode
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SCHEME_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSchemeOverride(opt)}
                  className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                    schemeOverride === opt
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-slate-50 dark:bg-[#141e33] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* WhatsApp Rate Card Preview */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                WhatsApp Rate Card Preview
              </span>
              {!hideConfidential && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600">
                  <Lock className="w-3 h-3" /> Costs still omitted from WhatsApp card
                </span>
              )}
            </div>
            <textarea
              readOnly
              rows={7}
              value={whatsappRateCardText}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141e33] text-slate-800 dark:text-slate-200 font-mono text-[11px] leading-relaxed"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              {copiedWa ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedWa ? 'Copied!' : 'Copy WhatsApp Rate Card'}
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PriceListExporterModal;
