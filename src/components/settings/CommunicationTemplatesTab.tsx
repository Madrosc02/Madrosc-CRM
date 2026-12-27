import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Eye, Mail, MessageSquare, MessageSquareText, Plus, Sparkles } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { formatOwnerShortName, formatPartnerDisplayName } from '../../lib/partnerDisplay';
import { buildTemplateContext, renderMergeString } from '../../lib/templateEngine';
import { buildWhatsAppUrl } from '../../utils';
import type { Customer, Invoice, MessageTemplate } from '../../types';

interface CommunicationTemplatesTabProps {
  templates: MessageTemplate[];
  customers?: Customer[];
  sampleCustomer?: Customer;
  sampleInvoices: Invoice[];
  onChange: (next: MessageTemplate[]) => void;
}

const MERGE_CHIPS = [
  '{{Partner_Name}}',
  '{{Overdue_Amount}}',
  '{{LR_Number}}',
  '{{Scheme_Offer}}',
  '{{Contact_Person}}',
  '{{Invoice_No}}',
  '{{Territory}}',
  '{{Owner_Name}}',
];

const PRIORITY_SLUGS = [
  'overdue-reminder',
  'dispatch-lr-alert',
  'live-call-quote',
  'price-list-share',
];

export const CommunicationTemplatesTab: React.FC<CommunicationTemplatesTabProps> = ({
  templates,
  customers = [],
  sampleCustomer,
  sampleInvoices,
  onChange,
}) => {
  const { addToast } = useToast();
  const [copied, setCopied] = useState(false);

  // Pick a real partner WITH an outstanding balance by default so previews never say "₹0 is past due"
  const pool = useMemo(() => (customers.length > 0 ? customers : sampleCustomer ? [sampleCustomer] : []), [customers, sampleCustomer]);
  const defaultPreviewCustId = useMemo(() => {
    const withDue = [...pool]
      .filter((c) => (Number(c.outstandingBalance) || 0) > 0)
      .sort((a, b) => (Number(b.outstandingBalance) || 0) - (Number(a.outstandingBalance) || 0))[0];
    return withDue?.id || pool[0]?.id || '';
  }, [pool]);
  const [previewCustId, setPreviewCustId] = useState<string>('');
  const activePreviewCustomer = useMemo(
    () => pool.find((c) => c.id === (previewCustId || defaultPreviewCustId)) || sampleCustomer,
    [pool, previewCustId, defaultPreviewCustId, sampleCustomer],
  );

  const sortedTemplates = useMemo(() => {
    const rank = (slug: string) => {
      const idx = PRIORITY_SLUGS.indexOf(slug);
      return idx >= 0 ? idx : 99;
    };
    return [...templates].sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
  }, [templates]);

  const [selectedSlug, setSelectedSlug] = useState<string>(
    () => sortedTemplates[0]?.slug || 'overdue-reminder',
  );
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const activeTemplate =
    sortedTemplates.find((t) => t.slug === selectedSlug) || sortedTemplates[0] || null;

  const mergeCtx = useMemo(() => {
    if (activePreviewCustomer) {
      const raw = buildTemplateContext(
        activePreviewCustomer,
        sampleInvoices.filter((i) => i.customerId === activePreviewCustomer.id),
      );
      return {
        ...raw,
        partnerName: formatPartnerDisplayName(raw.partnerName),
        ownerName: formatOwnerShortName(raw.ownerName),
      };
    }
    return {
      partnerName: 'Sample Pharma Partner',
      contactPerson: 'Proprietor',
      overdueAmount: '₹1,45,000',
      invoiceNo: 'INV-2026-0412',
      lrNumber: 'LR-88412',
      territory: 'Mumbai, MH',
      ownerName: 'Mehraj',
      schemeOffer: '10+1 Free Goods',
    };
  }, [activePreviewCustomer, sampleInvoices]);

  const updateActiveTemplate = (patch: Partial<MessageTemplate>) => {
    if (!activeTemplate) return;
    onChange(
      templates.map((t) => (t.slug === activeTemplate.slug ? { ...t, ...patch } : t)),
    );
  };

  const handleInsertMergeTag = (chip: string) => {
    if (!activeTemplate) return;
    const el = bodyRef.current;
    const current = activeTemplate.bodyTemplate || '';
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = `${current.slice(0, start)}${chip}${current.slice(end)}`;
      updateActiveTemplate({ bodyTemplate: next });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + chip.length, start + chip.length);
      });
      return;
    }
    updateActiveTemplate({ bodyTemplate: `${current}${current ? ' ' : ''}${chip}` });
  };

  if (!activeTemplate) return null;

  const renderedSubject = activeTemplate.subjectTemplate
    ? renderMergeString(activeTemplate.subjectTemplate, mergeCtx)
    : '';
  const renderedBody = renderMergeString(activeTemplate.bodyTemplate || '', mergeCtx);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Template Selector */}
        <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
          <div className="border-b border-border bg-muted/40 px-4 py-3 flex items-center gap-2">
            <MessageSquareText className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">
              Templates ({sortedTemplates.length})
            </h3>
          </div>

          <div className="divide-y divide-border">
            {sortedTemplates.map((tpl) => {
              const isSelected = tpl.slug === activeTemplate.slug;
              return (
                <button
                  key={tpl.slug}
                  type="button"
                  onClick={() => setSelectedSlug(tpl.slug)}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-primary/10 border-l-4 border-l-primary'
                      : 'hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground truncate">{tpl.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground shrink-0">
                      {tpl.channel}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                    {tpl.category} · {tpl.slug}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right Editor + Clickable Merge-Tag Chips + Live Preview */}
        <section className="lg:col-span-2 rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
          <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground">{activeTemplate.name}</h3>
              <p className="text-xs text-muted-foreground">
                Synced to Supabase <code className="font-mono">message_templates</code> for Call Mode &amp; Reports.
              </p>
            </div>
            <select
              aria-label="Template Channel"
              value={activeTemplate.channel}
              onChange={(e) =>
                updateActiveTemplate({ channel: e.target.value as MessageTemplate['channel'] })
              }
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground cursor-pointer"
            >
              <option value="Both">WhatsApp &amp; Email</option>
              <option value="WhatsApp">WhatsApp Only</option>
              <option value="Email">Email Only</option>
            </select>
          </div>

          <div className="p-5 space-y-4">
            {/* Clickable Merge-Tag Chips */}
            <div>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                <Sparkles className="h-3 w-3 text-indigo-500" />
                Click to Insert Merge Tag
              </span>
              <div className="flex flex-wrap gap-1.5">
                {MERGE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleInsertMergeTag(chip)}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white transition-colors cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-foreground mb-1.5">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                Email Subject Template
              </label>
              <input
                type="text"
                value={activeTemplate.subjectTemplate || ''}
                onChange={(e) => updateActiveTemplate({ subjectTemplate: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Message Body (WhatsApp &amp; Email)
              </label>
              <textarea
                ref={bodyRef}
                rows={5}
                value={activeTemplate.bodyTemplate}
                onChange={(e) => updateActiveTemplate({ bodyTemplate: e.target.value })}
                className="w-full rounded-lg border border-input bg-background p-3 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            {/* Live Rendered Preview + Partner Switcher + Copy / Test WhatsApp */}
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                  <Eye className="h-3.5 w-3.5" />
                  Live Preview ({mergeCtx.partnerName})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pool.length > 1 && (
                    <select
                      aria-label="Choose partner for template preview"
                      value={previewCustId || defaultPreviewCustId}
                      onChange={(e) => setPreviewCustId(e.target.value)}
                      className="h-7 max-w-[200px] rounded-md border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                    >
                      {pool.map((c) => (
                        <option key={c.id} value={c.id}>
                          {formatPartnerDisplayName(c.firmName || c.name)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(renderedBody).then(() => {
                        setCopied(true);
                        addToast('Preview copied to clipboard', 'success');
                        window.setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                  >
                    {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  {activePreviewCustomer?.contact && (
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildWhatsAppUrl(activePreviewCustomer.contact, renderedBody);
                        if (url) window.open(url, '_blank', 'noopener,noreferrer');
                        else addToast('No valid phone for WhatsApp test', 'error');
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <MessageSquare className="size-3" />
                      Test WA
                    </button>
                  )}
                </div>
              </div>
              {renderedSubject && (
                <p className="text-xs font-bold text-slate-900 dark:text-white">Subject: {renderedSubject}</p>
              )}
              <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
                {renderedBody}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {renderedBody.length} chars · {Math.max(1, Math.ceil(renderedBody.length / 160))} SMS segment{renderedBody.length > 160 ? 's' : ''}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
