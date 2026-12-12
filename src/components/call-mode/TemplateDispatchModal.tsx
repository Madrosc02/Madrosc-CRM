import React, { useEffect, useMemo, useState } from 'react';
import { Mail, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
    buildTemplateContext,
    DEFAULT_MESSAGE_TEMPLATES,
    renderMergeString,
} from '../../lib/templateEngine';
import { buildWhatsAppUrl } from '../../utils';
import type { Customer, Invoice, MessageTemplate } from '../../types';

interface TemplateDispatchModalProps {
    isOpen: boolean;
    channel: 'WhatsApp' | 'Email';
    customer: Customer;
    customerInvoices: Invoice[];
    onClose: () => void;
}

export const TemplateDispatchModal: React.FC<TemplateDispatchModalProps> = ({
    isOpen,
    channel,
    customer,
    customerInvoices,
    onClose,
}) => {
    const { messageTemplates, sendTemplateMessage } = useApp();
    const { addToast } = useToast();

    const availableTemplates = useMemo(() => {
        const source = messageTemplates.length > 0 ? messageTemplates : DEFAULT_MESSAGE_TEMPLATES;
        return source.filter((t) => t.isActive && (t.channel === 'Both' || t.channel === channel));
    }, [messageTemplates, channel]);

    const mergeCtx = useMemo(
        () => buildTemplateContext(customer, customerInvoices),
        [customer, customerInvoices],
    );

    const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [isSending, setIsSending] = useState(false);

    // Pick smartest initial template when opening or switching partner/channel
    useEffect(() => {
        if (!isOpen || availableTemplates.length === 0) return;
        const preferredSlug =
            (customer.outstandingBalance || 0) > 0
                ? 'overdue-reminder'
                : (customer.tags || []).some((t) => /(dl|kyc|expiry)/i.test(t))
                  ? 'dl-renewal'
                  : 'scheme-offer';

        const initial =
            availableTemplates.find((t) => t.slug === preferredSlug) || availableTemplates[0];
        setSelectedTemplateId(initial.id);
        setSubject(initial.subjectTemplate ? renderMergeString(initial.subjectTemplate, mergeCtx) : '');
        setBody(renderMergeString(initial.bodyTemplate, mergeCtx));
    }, [isOpen, channel, customer.id, customer.outstandingBalance, customer.tags, availableTemplates, mergeCtx]);

    if (!isOpen) return null;

    const selectedTemplate: MessageTemplate | null =
        availableTemplates.find((t) => t.id === selectedTemplateId) || null;

    const handleSelectTemplate = (tpl: MessageTemplate) => {
        setSelectedTemplateId(tpl.id);
        setSubject(tpl.subjectTemplate ? renderMergeString(tpl.subjectTemplate, mergeCtx) : '');
        setBody(renderMergeString(tpl.bodyTemplate, mergeCtx));
    };

    const handleSend = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!body.trim() || isSending) return;

        const recipient =
            channel === 'WhatsApp' ? customer.contact || customer.phone || '' : customer.email || '';

        if (!recipient) {
            addToast(
                channel === 'WhatsApp'
                    ? 'No phone number available for WhatsApp dispatch.'
                    : 'No email address available for Email dispatch.',
                'error',
            );
            return;
        }

        setIsSending(true);
        try {
            await sendTemplateMessage({
                customerId: customer.id,
                template: selectedTemplate,
                channel,
                recipient,
                renderedSubject: channel === 'Email' ? subject : null,
                renderedBody: body.trim(),
                outcomeTag: selectedTemplate?.outcomeTag || 'Sent',
                executedBy: mergeCtx.ownerName,
            });

            if (channel === 'WhatsApp') {
                const url = buildWhatsAppUrl(recipient, body.trim());
                if (url) window.open(url, '_blank', 'noopener,noreferrer');
            } else {
                const encodedSubject = encodeURIComponent(subject || `Follow-up — ${mergeCtx.partnerName}`);
                const encodedBody = encodeURIComponent(body.trim());
                window.location.href = `mailto:${recipient}?subject=${encodedSubject}&body=${encodedBody}`;
            }

            addToast(`${channel} template logged & launched`, 'success');
            onClose();
        } catch (err: any) {
            addToast(err?.message || `Failed to dispatch ${channel} template`, 'error');
        } finally {
            setIsSending(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                className="w-full max-w-xl rounded-2xl border border-slate-800 bg-[#0e1525] text-slate-100 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-slate-800 bg-[#0b1220] px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                        <div
                            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                                channel === 'WhatsApp'
                                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                    : 'border-blue-500/35 bg-blue-500/15 text-blue-300'
                            }`}
                        >
                            {channel === 'WhatsApp' ? (
                                <MessageCircle className="h-4 w-4" />
                            ) : (
                                <Mail className="h-4 w-4" />
                            )}
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-white">
                                Send {channel} Template · {customer.firmName || customer.name}
                            </h2>
                            <p className="text-[11px] text-slate-400">
                                Dynamic tags merged &amp; auto-logged to Interaction History
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close template modal"
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <form onSubmit={handleSend} className="space-y-4 p-5">
                    <div>
                        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Select PCD Pharma Template
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {availableTemplates.map((tpl) => {
                                const active = tpl.id === selectedTemplateId;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        onClick={() => handleSelectTemplate(tpl)}
                                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                            active
                                                ? 'border-blue-500 bg-blue-600 text-white'
                                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                                        }`}
                                    >
                                        {tpl.category}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-400">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-400 mt-0.5" />
                        <span>
                            Merged: <strong className="text-slate-200">{mergeCtx.partnerName}</strong> · Due{' '}
                            <strong className="text-amber-300">{mergeCtx.overdueAmount}</strong> · Inv{' '}
                            <strong className="text-slate-200">{mergeCtx.invoiceNo}</strong>
                        </span>
                    </div>

                    {channel === 'Email' && (
                        <div>
                            <label
                                htmlFor="tpl-subject"
                                className="mb-1 block text-xs font-semibold text-slate-300"
                            >
                                Email Subject
                            </label>
                            <input
                                id="tpl-subject"
                                type="text"
                                value={subject}
                                onChange={(e) => setSubject(e.target.value)}
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                            />
                        </div>
                    )}

                    <div>
                        <label
                            htmlFor="tpl-body"
                            className="mb-1 block text-xs font-semibold text-slate-300"
                        >
                            Message Preview (editable before dispatch)
                        </label>
                        <textarea
                            id="tpl-body"
                            rows={5}
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-xs leading-relaxed text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-[11px] text-slate-400 truncate">
                            To:{' '}
                            <strong className="text-slate-200">
                                {channel === 'WhatsApp'
                                    ? customer.contact || customer.phone || 'Missing phone'
                                    : customer.email || 'Missing email'}
                            </strong>
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSending || !body.trim()}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer ${
                                    channel === 'WhatsApp'
                                        ? 'bg-emerald-600 hover:bg-emerald-500'
                                        : 'bg-blue-600 hover:bg-blue-500'
                                }`}
                            >
                                <Send className="h-3.5 w-3.5" />
                                {isSending ? 'Logging…' : `Log & Send ${channel}`}
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
};
