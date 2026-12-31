import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    BookOpen,
    CheckCircle2,
    CreditCard,
    DollarSign,
    FilePlus2,
    FileSpreadsheet,
    FileText,
    MessageSquare,
    Plus,
    RefreshCw,
    Truck,
    UploadCloud,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
    deduplicateImportedInvoices,
    getInvoiceMeta,
    loadAllInvoiceMetadata,
} from '../../lib/billingMetaStore';
import { formatINR } from '../../lib/currencyFormat';
import { getInvoicePdfUrl } from '../../services/api';
import { parseCsvRows } from '../../utils';
import { Customer, Invoice, Payment } from '../../types';
import { InvoiceUploadModal } from '../call-mode/InvoiceUploadModal';
import { GstInvoiceUploadModal } from '../financial/GstInvoiceUploadModal';
import { PaymentProofModal } from '../financial/PaymentProofModal';
import { BiltyUploadModal } from '../financial/BiltyUploadModal';
import { DocumentPreviewModal } from '../financial/DocumentPreviewModal';
import Spinner from '../ui/Spinner';

interface Props {
    customer: Customer;
}

export const CustomerInvoicesTab: React.FC<Props> = ({ customer }) => {
    const {
        getInvoicesForCustomer,
        getPaymentsForCustomer,
        openPartnerQuickModal,
        addInvoice,
        invoices: contextInvoices,
        allPayments: contextPayments,
    } = useApp();
    const { addToast } = useToast();
    const navigate = useNavigate();

    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [payments, setPayments] = useState<Payment[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [showGstModal, setShowGstModal] = useState(false);
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [showBiltyModal, setShowBiltyModal] = useState(false);
    const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string } | null>(null);
    const margCsvInputRef = useRef<HTMLInputElement>(null);

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const [invs, payms] = await Promise.all([
                getInvoicesForCustomer(customer.id),
                getPaymentsForCustomer(customer.id),
            ]);
            setInvoices(invs);
            setPayments(payms);
        } catch (e) {
            console.error(e);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [customer.id, contextInvoices.length, contextPayments.length]);

    // Compute per-invoice FIFO settlement status (excluding superseded / voided rows)
    const activeInvoices = useMemo(
        () => invoices.filter((i) => !i.isSuperseded && i.reconciliationSource !== 'SUPERSEDED_BY_MARG'),
        [invoices],
    );
    const activePayments = useMemo(
        () => payments.filter((p) => !p.isSuperseded && p.reconciliationSource !== 'SUPERSEDED_BY_MARG'),
        [payments],
    );
    const invoiceSettlementMap = useMemo(() => {
        const sortedInvAsc = [...activeInvoices].sort(
            (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
        );
        const totalPaidPool = activePayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        let remainingPay = totalPaidPool;
        const map = new Map<string, { paid: number; remaining: number; status: 'Settled' | 'Partial' | 'Unpaid' }>();

        for (const inv of sortedInvAsc) {
            const total = Number(inv.totalAmount) || 0;
            const applied = Math.min(total, remainingPay);
            remainingPay = Math.max(0, remainingPay - applied);
            const remaining = Math.max(0, total - applied);
            const status: 'Settled' | 'Partial' | 'Unpaid' =
                remaining <= 0.01 ? 'Settled' : applied > 0 ? 'Partial' : 'Unpaid';
            map.set(inv.id, { paid: Math.round(applied), remaining: Math.round(remaining), status });
        }
        return map;
    }, [activeInvoices, activePayments]);

    const invoiceMetaMap = useMemo(() => loadAllInvoiceMetadata(), [invoices.length]);

    const handleOpenPdf = async (pdfUrlOrPath: string) => {
        try {
            const url = await getInvoicePdfUrl(pdfUrlOrPath);
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch {
            addToast('Failed to open invoice PDF.', 'error');
        }
    };

    const handleMargCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const rows = parseCsvRows(text);
            if (rows.length <= 1) {
                addToast('CSV file contains no invoice rows.', 'info');
                return;
            }
            const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
            const parsedIncoming: Array<Omit<Invoice, 'id' | 'createdAt'>> = [];

            for (let i = 1; i < rows.length; i++) {
                const vals = rows[i];
                if (vals.every((v) => !v.trim())) continue;
                const map: Record<string, string> = {};
                headers.forEach((h, idx) => {
                    map[h] = vals[idx]?.trim() || '';
                });
                const invoiceNo = map.invoiceno || map.invoicenumber || map.billno || map.voucherno || '';
                const totalAmount = Number(map.totalamount || map.amount || map.netamount || 0);
                const date = map.date || map.billdate || new Date().toISOString().slice(0, 10);
                if (!invoiceNo || totalAmount <= 0) continue;

                parsedIncoming.push({
                    customerId: customer.id,
                    invoiceNo,
                    date,
                    totalAmount,
                    taxableAmount: Number(map.taxableamount || 0) || undefined,
                    gstAmount: Number(map.gstamount || 0) || undefined,
                    creditDays: Number(map.creditdays || 30) || 30,
                    dueDate: map.duedate || undefined,
                    division: map.division || map.therapeuticdivision || undefined,
                    transportLr: map.transportlr || map.lrno || map.lr || undefined,
                    sourceTag: 'Marg ERP Import',
                    items: [],
                });
            }

            if (parsedIncoming.length === 0) {
                addToast('No valid invoice rows found (expected invoiceNo, date, totalAmount).', 'error');
                return;
            }

            const { uniqueRows, skippedDuplicates } = deduplicateImportedInvoices(
                [...invoices, ...contextInvoices],
                parsedIncoming,
            );

            for (const row of uniqueRows) {
                await addInvoice(row);
            }

            addToast(
                `Marg ERP Import: ${uniqueRows.length} imported${skippedDuplicates.length > 0 ? `, ${skippedDuplicates.length} duplicate Invoice #(s) deduplicated` : ''}.`,
                uniqueRows.length > 0 ? 'success' : 'info',
            );
            await fetchData();
        } catch (err: any) {
            addToast(err?.message || 'Failed to import Marg ERP CSV.', 'error');
        } finally {
            if (margCsvInputRef.current) margCsvInputRef.current.value = '';
        }
    };

    const timelineItems = useMemo(
        () =>
            [
                ...activeInvoices.map((i) => ({ ...i, itemType: 'invoice' as const })),
                ...activePayments.map((p) => ({ ...p, itemType: 'payment' as const })),
            ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
        [activeInvoices, activePayments],
    );

    return (
        <div className="space-y-6 pb-20">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-red-50 dark:bg-red-900/20 p-4 rounded-xl border border-red-100 dark:border-red-900/30 flex flex-col justify-between">
                    <div>
                        <p className="text-xs text-red-600 dark:text-red-400 font-semibold uppercase tracking-wider">
                            Total Net Outstanding
                        </p>
                        <p className="text-2xl font-bold font-mono text-red-700 dark:text-red-300 mt-1 tabular-nums">
                            {formatINR(customer.outstandingBalance ?? 0)}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => openPartnerQuickModal(customer, 'whatsapp-ledger')}
                        className="mt-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                        <MessageSquare className="w-3.5 h-3.5" />
                        WhatsApp Ledger / LR Reminder
                    </button>
                </div>

                <div className="flex flex-col gap-2">
                    <button
                        type="button"
                        onClick={() => openPartnerQuickModal(customer, 'payment')}
                        className="w-full flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors text-sm font-semibold shadow-sm py-2.5 cursor-pointer"
                    >
                        <DollarSign className="w-4 h-4" /> + Record Payment (FIFO)
                    </button>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => setShowGstModal(true)}
                            className="flex-1 flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 shadow-sm cursor-pointer"
                        >
                            <FilePlus2 className="w-3.5 h-3.5" /> GST Invoice
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowPaymentModal(true)}
                            className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 shadow-sm cursor-pointer"
                        >
                            <CreditCard className="w-3.5 h-3.5" /> Pay Proof
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowBiltyModal(true)}
                            className="flex-1 flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 shadow-sm cursor-pointer"
                        >
                            <Truck className="w-3.5 h-3.5" /> Bilty LR
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate(`/ledger/${customer.id}`)}
                            className="flex-1 flex items-center justify-center gap-1.5 border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 cursor-pointer"
                        >
                            <BookOpen className="w-3.5 h-3.5" /> View Ledger
                        </button>
                        <button
                            type="button"
                            onClick={() => openPartnerQuickModal(customer, 'bill')}
                            className="flex-1 flex items-center justify-center gap-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> Quick Bill
                        </button>
                        <button
                            type="button"
                            onClick={() => margCsvInputRef.current?.click()}
                            title="Import Marg ERP CSV (deduplicates Manual CRM Entry by Invoice #)"
                            className="flex-1 flex items-center justify-center gap-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors text-xs font-semibold py-2 px-2.5 cursor-pointer"
                        >
                            <FileSpreadsheet className="w-3.5 h-3.5" /> Marg CSV
                        </button>
                        <input
                            ref={margCsvInputRef}
                            type="file"
                            accept=".csv"
                            className="hidden"
                            onChange={handleMargCsvUpload}
                        />
                        <button
                            type="button"
                            onClick={fetchData}
                            className="p-2 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                            title="Refresh ledger"
                        >
                            <RefreshCw className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {isLoading ? (
                <div className="flex justify-center p-8">
                    <Spinner />
                </div>
            ) : (
                <div className="space-y-4">
                    <h3 className="font-semibold text-lg text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <FileText className="w-5 h-5 text-blue-500" />
                        Billing &amp; Payment History
                    </h3>

                    <div className="relative border-l-2 border-slate-200 dark:border-slate-700 ml-3 space-y-5">
                        {timelineItems.map((item) => {
                            if (item.itemType === 'invoice') {
                                const invMeta = getInvoiceMeta(item, invoiceMetaMap);
                                const settlement = invoiceSettlementMap.get(item.id);
                                return (
                                    <div key={`inv-${item.id}`} className="relative pl-6">
                                        <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-white dark:border-slate-950 bg-blue-500" />
                                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4 shadow-sm space-y-2">
                                            <div className="flex flex-wrap justify-between items-start gap-2">
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                                                            {invMeta?.sourceTag || 'Billed'}
                                                        </span>
                                                        {settlement && (
                                                            <span
                                                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded ${
                                                                    settlement.status === 'Settled'
                                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                        : settlement.status === 'Partial'
                                                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                                }`}
                                                            >
                                                                {settlement.status === 'Settled' && <CheckCircle2 className="w-2.5 h-2.5" />}
                                                                {settlement.status === 'Settled'
                                                                    ? 'FIFO Settled'
                                                                    : settlement.status === 'Partial'
                                                                      ? `Partial · ${formatINR(settlement.remaining)} due`
                                                                      : `Unpaid · ${formatINR(settlement.remaining)} due`}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <h4 className="font-semibold font-mono text-slate-800 dark:text-slate-200 mt-1">
                                                        Invoice #{item.invoiceNo}
                                                    </h4>
                                                </div>
                                                <p className="font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                                                    {formatINR(item.totalAmount ?? 0)}
                                                </p>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                                                <span>Bill Date: {new Date(item.date).toLocaleDateString('en-IN')}</span>
                                                {invMeta?.dueDate && (
                                                    <span>Due: {invMeta.dueDate} ({invMeta.creditDays || 30}d)</span>
                                                )}
                                                {invMeta?.division && (
                                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium">
                                                        {invMeta.division}
                                                    </span>
                                                )}
                                                {invMeta?.transportLr && (
                                                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium">
                                                        <Truck className="w-3 h-3" /> LR: {invMeta.transportLr}
                                                    </span>
                                                )}
                                            </div>

                                            {(item.gstInvoiceFileUrl || item.pdfUrl || item.biltyFileUrl) && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {(item.gstInvoiceFileUrl || item.pdfUrl) && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setPreviewDoc({
                                                                    title: `GST Invoice #${item.invoiceNo}`,
                                                                    url: (item.gstInvoiceFileUrl || item.pdfUrl)!,
                                                                })
                                                            }
                                                            className="text-blue-600 dark:text-blue-400 hover:underline text-xs inline-flex items-center gap-1 cursor-pointer font-medium"
                                                        >
                                                            <FileText className="w-3.5 h-3.5" /> View GST Bill
                                                        </button>
                                                    )}
                                                    {item.biltyFileUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setPreviewDoc({
                                                                    title: `Bilty / LR ${item.biltyLrNumber || item.transportLr || ''}`,
                                                                    url: item.biltyFileUrl!,
                                                                })
                                                            }
                                                            className="text-amber-700 dark:text-amber-300 hover:underline text-xs inline-flex items-center gap-1 cursor-pointer font-medium"
                                                        >
                                                            <Truck className="w-3.5 h-3.5" /> View Bilty
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            }

                            return (
                                <div key={`pay-${item.id}`} className="relative pl-6">
                                    <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-white dark:border-slate-950 bg-emerald-500" />
                                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4 shadow-sm">
                                        <div className="flex justify-between items-start mb-1.5">
                                            <div>
                                                <span className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                                                    Payment Received
                                                </span>
                                                <h4 className="font-semibold text-slate-800 dark:text-slate-200 mt-1">
                                                    Via {item.paymentMode}
                                                </h4>
                                            </div>
                                            <p className="font-bold font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                                                {formatINR(item.amount ?? 0)}
                                            </p>
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            {new Date(item.date).toLocaleDateString('en-IN')}
                                            {item.referenceNo ? ` · Ref: ${item.referenceNo}` : ''}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}

                        {invoices.length === 0 && payments.length === 0 && (
                            <p className="text-slate-500 text-sm italic pl-6">No billing history found.</p>
                        )}
                    </div>
                </div>
            )}

            <InvoiceUploadModal
                isOpen={isUploadModalOpen}
                onClose={() => {
                    setIsUploadModalOpen(false);
                    fetchData();
                }}
                customerId={customer.id}
            />
            <GstInvoiceUploadModal
                isOpen={showGstModal}
                onClose={() => setShowGstModal(false)}
                customer={customer}
                onSaved={fetchData}
            />
            <PaymentProofModal
                isOpen={showPaymentModal}
                onClose={() => setShowPaymentModal(false)}
                customer={customer}
                onSaved={fetchData}
            />
            <BiltyUploadModal
                isOpen={showBiltyModal}
                onClose={() => setShowBiltyModal(false)}
                customer={customer}
                onSaved={fetchData}
            />
            {previewDoc && (
                <DocumentPreviewModal
                    isOpen={Boolean(previewDoc)}
                    onClose={() => setPreviewDoc(null)}
                    title={previewDoc.title}
                    fileUrlOrPath={previewDoc.url}
                />
            )}
        </div>
    );
};
