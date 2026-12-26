import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  History,
  Loader2,
  MessageCircle,
  PackageCheck,
  Pencil,
  Printer,
  Save,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { resolveFinancialDocumentUrl } from '../../lib/purchaseInvoiceSync';
import { openPurchaseOrderPrintWindow } from '../../lib/purchaseOrderPrint';
import type {
  Manufacturer,
  PurchaseOrder,
  PurchaseOrderStageLog,
  PurchasePaymentStatus,
} from '../../types/purchase';
import {
  computePaymentStatus,
  daysSinceDate,
  formatWhatsAppUrl,
  getPreferredVendorPhone,
  isPoDelivered,
  isPoOverdue,
  PO_PRODUCTION_STAGES,
} from '../../utils/purchaseNormalization';

interface OrderControlDrawerProps {
  po: PurchaseOrder | null;
  liveManufacturer?: Manufacturer | null;
  isSuperAdmin: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onOpenGrnModal: (po: PurchaseOrder) => void;
  onEditPo: (po: PurchaseOrder) => void;
  onOpenDeptContacts?: (mfg: Manufacturer) => void;
}

export const OrderControlDrawer: React.FC<OrderControlDrawerProps> = ({
  po,
  liveManufacturer = null,
  isSuperAdmin,
  onClose,
  onUpdated,
  onOpenGrnModal,
  onEditPo,
  onOpenDeptContacts,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();

  // Payment state
  const [advancePaid, setAdvancePaid] = useState('0');
  const [creditAdjAmount, setCreditAdjAmount] = useState('0');
  const [creditAdjNote, setCreditAdjNote] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PurchasePaymentStatus>('Unpaid');
  const [paymentRef, setPaymentRef] = useState('');
  const [lastPaymentDate, setLastPaymentDate] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Traceability / Dispatch state
  const [mailConfirmed, setMailConfirmed] = useState(false);
  const [artworkApprovedAt, setArtworkApprovedAt] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [coaReceived, setCoaReceived] = useState(false);
  const [dispatchDate, setDispatchDate] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [biltyNumber, setBiltyNumber] = useState('');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [vendorInvoiceNo, setVendorInvoiceNo] = useState('');
  const [vendorInvoiceDate, setVendorInvoiceDate] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [savingOps, setSavingOps] = useState(false);

  // Audit logs
  const [logs, setLogs] = useState<PurchaseOrderStageLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [updatingStage, setUpdatingStage] = useState(false);

  useEffect(() => {
    if (!po) return;
    setAdvancePaid(String(po.advance_paid ?? 0));
    setCreditAdjAmount(String(po.credit_adjustment_amount ?? 0));
    setCreditAdjNote(po.credit_adjustment_note || '');
    setPaymentStatus(
      (po.payment_status as PurchasePaymentStatus) ||
        computePaymentStatus(po.grand_total, Number(po.advance_paid ?? 0)),
    );
    setPaymentRef(po.payment_reference || '');
    setLastPaymentDate(po.last_payment_date || '');

    setMailConfirmed(Boolean(po.mail_confirmed));
    setArtworkApprovedAt(po.artwork_approved_at || '');
    setExpectedDeliveryDate(po.expected_delivery_date || '');
    setNextFollowUpDate(po.next_follow_up_date || '');
    setCoaReceived(Boolean(po.coa_received));
    setDispatchDate(po.dispatch_date || '');
    setTransporterName(po.transporter_name || '');
    setBiltyNumber(po.bilty_number || '');
    setEwayBillNo(po.eway_bill_no || '');
    setVendorInvoiceNo(po.vendor_invoice_no || '');
    setVendorInvoiceDate(po.vendor_invoice_date || '');
    setBatchNumber(po.batch_number || '');
    setMfgDate(po.mfg_date || '');
    setExpiryDate(po.expiry_date || '');

    setLoadingLogs(true);
    supabase
      .from('purchase_order_stage_logs')
      .select('*')
      .eq('purchase_order_id', po.id)
      .order('changed_at', { ascending: false })
      .then(({ data }) => {
        setLogs((data || []) as PurchaseOrderStageLog[]);
        setLoadingLogs(false);
      });
  }, [po]);

  if (!po) return null;

  const grandTotal = Number(po.grand_total) || 0;
  const parsedAdvance = Math.max(0, Number(advancePaid) || 0);
  const parsedCreditAdj = Math.max(0, Number(creditAdjAmount) || 0);
  const balanceDue = Math.max(0, grandTotal - parsedAdvance - parsedCreditAdj);
  const overdueInfo = isPoOverdue(po);
  const delivered = isPoDelivered(po.production_stage);
  const daysElapsed =
    daysSinceDate(po.artwork_approved_at) ?? daysSinceDate(po.po_date) ?? 0;

  const mfg = po.manufacturer_snapshot;
  const preferredFollowUpWa = getPreferredVendorPhone(
    liveManufacturer || {
      phone: mfg?.phone,
      whatsapp: mfg?.phone,
      contact_person: mfg?.contact_person,
    },
    'Order Follow-Up',
    'whatsapp',
  );
  const brandList = (po.items || [])
    .slice(0, 6)
    .map((i) => i.brand_name)
    .join(', ');
  const waText = `Namaste ${preferredFollowUpWa.name ? `${preferredFollowUpWa.name} ji, ` : ''}from Madrosc Pharma! Quick follow-up on PO *${po.po_number}* (${brandList || 'Order items'}). Current stage: *${po.production_stage}* (${daysElapsed}d elapsed). Please share latest production/dispatch & COA update. Thank you!`;
  const waUrl = formatWhatsAppUrl(preferredFollowUpWa.phone || mfg?.phone, waText);

  const handleStageSelect = async (nextStage: string) => {
    if (nextStage === po.production_stage) return;
    // Intercept GRN Received in Marg to open the Purchase PDF -> Products Sync Wizard!
    if (nextStage === 'GRN Received in Marg') {
      onOpenGrnModal(po);
      return;
    }

    setUpdatingStage(true);
    try {
      const payload: Record<string, any> = {
        production_stage: nextStage,
        updated_at: new Date().toISOString(),
      };
      if (nextStage === 'Confirmed on Mail' && !po.mail_confirmed) {
        payload.mail_confirmed = true;
        payload.mail_confirmed_at = new Date().toISOString();
      }
      if (nextStage === 'Artwork Approved' && !po.artwork_approved_at) {
        payload.artwork_approved_at = new Date().toISOString().slice(0, 10);
      }

      const { error } = await supabase
        .from('purchase_orders')
        .update(payload)
        .eq('id', po.id);
      if (error) throw error;

      await supabase.from('purchase_order_stage_logs').insert({
        purchase_order_id: po.id,
        from_stage: po.production_stage,
        to_stage: nextStage,
        note: `Stage updated via Order Control Drawer`,
        changed_by: user?.id ?? null,
        changed_by_email: user?.email ?? null,
      });

      addToast(`PO ${po.po_number} moved to ${nextStage}.`, 'success');
      onUpdated();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update stage.', 'error');
    } finally {
      setUpdatingStage(false);
    }
  };

  const handleSavePayment = async () => {
    setSavingPayment(true);
    try {
      const computedStatus =
        paymentStatus || computePaymentStatus(grandTotal, parsedAdvance + parsedCreditAdj);
      const basePay = {
        advance_paid: parsedAdvance,
        payment_status: computedStatus,
        payment_reference: paymentRef.trim() || null,
        last_payment_date: lastPaymentDate || null,
        updated_at: new Date().toISOString(),
      };
      const extPay = {
        ...basePay,
        credit_adjustment_amount: parsedCreditAdj,
        credit_adjustment_note: creditAdjNote.trim() || null,
      };
      let { error } = await supabase
        .from('purchase_orders')
        .update(extPay)
        .eq('id', po.id);

      if (error && /column .* does not exist/i.test(error.message || '')) {
        const retry = await supabase.from('purchase_orders').update(basePay).eq('id', po.id);
        error = retry.error;
      }

      if (error) throw error;

      addToast(`Payment details saved for ${po.po_number}.`, 'success');
      onUpdated();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save payment details.', 'error');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleSaveOps = async () => {
    setSavingOps(true);
    try {
      const baseUpdates: Record<string, any> = {
        mail_confirmed: mailConfirmed,
        mail_confirmed_at: mailConfirmed ? po.mail_confirmed_at || new Date().toISOString() : null,
        artwork_approved_at: artworkApprovedAt || null,
        expected_delivery_date: expectedDeliveryDate || null,
        coa_received: coaReceived,
        transporter_name: transporterName.trim() || null,
        bilty_number: biltyNumber.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const extendedUpdates: Record<string, any> = {
        ...baseUpdates,
        dispatch_date: dispatchDate || null,
        vendor_invoice_no: vendorInvoiceNo.trim() || null,
        vendor_invoice_date: vendorInvoiceDate || null,
        batch_number: batchNumber.trim() || null,
        mfg_date: mfgDate || null,
        expiry_date: expiryDate || null,
        next_follow_up_date: nextFollowUpDate || null,
        eway_bill_no: ewayBillNo.trim() || null,
      };

      const { error } = await supabase
        .from('purchase_orders')
        .update(extendedUpdates)
        .eq('id', po.id);

      if (error && /column .* does not exist/i.test(error.message || '')) {
        const retry = await supabase
          .from('purchase_orders')
          .update(baseUpdates)
          .eq('id', po.id);
        if (retry.error) throw retry.error;
        addToast('Saved core checkpoints (run Phase 7D SQL migration for batch/dispatch columns).', 'info');
      } else if (error) {
        throw error;
      } else {
        addToast(`Saved checkpoints & traceability for ${po.po_number}.`, 'success');
      }
      onUpdated();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save checkpoints.', 'error');
    } finally {
      setSavingOps(false);
    }
  };

  const handleOpenPdf = async () => {
    if (!po.purchase_invoice_pdf_url) return;
    try {
      const url = await resolveFinancialDocumentUrl(po.purchase_invoice_pdf_url);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to open PDF.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-slate-200 dark:border-border bg-[#F8FAFC] dark:bg-background shadow-2xl overflow-hidden">
        {/* Drawer Header */}
        <div className="border-b border-slate-200 dark:border-border bg-white dark:bg-card px-5 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-foreground tabular-nums">
                  {po.po_number}
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    po.order_type === 'New Order'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                      : 'bg-slate-100 text-slate-700 dark:bg-muted dark:text-muted-foreground'
                  }`}
                >
                  {po.order_type}
                </span>
                {(po.revision_no ?? 1) > 1 && (
                  <span className="rounded-full bg-amber-100 dark:bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    Rev {po.revision_no}
                  </span>
                )}
                {overdueInfo.overdue && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="size-3" /> {overdueInfo.reason || 'Overdue'}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-muted-foreground">
                {mfg?.manufacturer_name} · {[mfg?.city, mfg?.state].filter(Boolean).join(', ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Stage Selector & Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={po.production_stage}
              disabled={updatingStage}
              onChange={(e) => void handleStageSelect(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-background px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-foreground"
            >
              {PO_PRODUCTION_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            {!delivered ? (
              <button
                type="button"
                onClick={() => onOpenGrnModal(po)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer shadow-sm"
              >
                <PackageCheck className="size-3.5" />
                Mark Received &amp; Upload Purchase PDF
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenGrnModal(po)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                <FileText className="size-3.5" />
                {po.purchase_invoice_pdf_url ? 'Re-Sync PDF / Products' : 'Upload Purchase PDF'}
              </button>
            )}

            {po.purchase_invoice_pdf_url && (
              <button
                type="button"
                onClick={() => void handleOpenPdf()}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 cursor-pointer"
              >
                <ExternalLink className="size-3.5" /> Purchase PDF
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {liveManufacturer && onOpenDeptContacts && (
              <button
                type="button"
                onClick={() => onOpenDeptContacts(liveManufacturer)}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200"
              >
                <Users className="size-3.5" /> Dept Contacts
              </button>
            )}
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void supabase
                    .from('purchase_orders')
                    .update({ last_follow_up_at: new Date().toISOString() })
                    .eq('id', po.id)
                    .then(() => onUpdated());
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
              >
                <MessageCircle className="size-3.5" /> WhatsApp Follow-Up
              </a>
            )}
            <button
              type="button"
              onClick={() => openPurchaseOrderPrintWindow({ po })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-100 cursor-pointer"
            >
              <Printer className="size-3.5" /> Download A4 PDF
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => onEditPo(po)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 cursor-pointer"
              >
                <Pencil className="size-3.5" /> Edit PO
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Products Sync Banner */}
          {po.products_synced_at && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-950/30 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-semibold">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>
                  Synced to Products ({po.products_sync_summary?.created_count ?? 0} new,{' '}
                  {po.products_sync_summary?.updated_count ?? 0} updated)
                </span>
              </div>
              <span className="text-[10px] text-emerald-700 tabular-nums">
                {new Date(po.products_synced_at).toLocaleDateString('en-IN')}
              </span>
            </div>
          )}

          {/* 1. Payment & Cash-Flow Card */}
          <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
                <Wallet className="size-4 text-blue-600" /> Payment &amp; Cash-Flow
              </h3>
              <span className="text-xs font-bold text-slate-900 dark:text-foreground tabular-nums">
                PO Total: {formatINR(grandTotal)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Advance Paid (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={advancePaid}
                  onChange={(e) => {
                    setAdvancePaid(e.target.value);
                    setPaymentStatus(computePaymentStatus(grandTotal, Number(e.target.value) || 0));
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Balance Due (₹)
                </label>
                <div className="rounded-lg border border-slate-200 dark:border-border bg-slate-50 dark:bg-muted px-2.5 py-1.5 text-xs font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatINR(balanceDue)}
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PurchasePaymentStatus)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1.5 text-xs font-semibold"
                >
                  <option value="Unpaid">Unpaid</option>
                  <option value="Advance Paid">Advance Paid</option>
                  <option value="Partially Paid">Partially Paid</option>
                  <option value="Fully Paid">Fully Paid</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Last Paid Date
                </label>
                <input
                  type="date"
                  value={lastPaymentDate}
                  onChange={(e) => setLastPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-slate-100 dark:border-border">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Credit Adjustment (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={creditAdjAmount}
                  onChange={(e) => setCreditAdjAmount(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Credit Adjustment Note (e.g., cancelled PO advance transfer)
                </label>
                <input
                  type="text"
                  value={creditAdjNote}
                  onChange={(e) => setCreditAdjNote(e.target.value)}
                  placeholder="e.g., DM Pharma advance adjusted from PO-018"
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  UTR / Cheque / NEFT Reference
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="e.g. HDFC UTR 432198..."
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={savingPayment}
                onClick={() => void handleSavePayment()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {savingPayment ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                Save Payment
              </button>
            </div>
          </div>

          {/* 2. Artwork, Dispatch & Batch Traceability Card */}
          <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
                <Truck className="size-4 text-teal-600" /> Artwork, Dispatch &amp; Batch Traceability
              </h3>
              <button
                type="button"
                disabled={savingOps}
                onClick={() => void handleSaveOps()}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-700 px-3 py-1 text-[11px] font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {savingOps ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
                Save Checkpoints
              </button>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={mailConfirmed}
                  onChange={(e) => setMailConfirmed(e.target.checked)}
                  className="size-4 accent-blue-600"
                />
                Mail Confirmed
              </label>
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={coaReceived}
                  onChange={(e) => setCoaReceived(e.target.checked)}
                  className="size-4 accent-emerald-600"
                />
                COA Verified
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Artwork Approved
                </label>
                <input
                  type="date"
                  value={artworkApprovedAt}
                  onChange={(e) => setArtworkApprovedAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Expected Delivery
                </label>
                <input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Dispatch Date
                </label>
                <input
                  type="date"
                  value={dispatchDate}
                  onChange={(e) => setDispatchDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Transporter
                </label>
                <input
                  type="text"
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Bilty / LR No.
                </label>
                <input
                  type="text"
                  value={biltyNumber}
                  onChange={(e) => setBiltyNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Vendor Inv No.
                </label>
                <input
                  type="text"
                  value={vendorInvoiceNo}
                  onChange={(e) => setVendorInvoiceNo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Vendor Inv Date
                </label>
                <input
                  type="date"
                  value={vendorInvoiceDate}
                  onChange={(e) => setVendorInvoiceDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Batch No.
                </label>
                <input
                  type="text"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Expiry Date
                </label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Next Follow-Up Date
                </label>
                <input
                  type="date"
                  value={nextFollowUpDate}
                  onChange={(e) => setNextFollowUpDate(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50/40 dark:bg-amber-950/20 px-2 py-1 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  E-Way Bill No.
                </label>
                <input
                  type="text"
                  value={ewayBillNo}
                  onChange={(e) => setEwayBillNo(e.target.value)}
                  placeholder="12-digit E-Way No."
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* 3. Line Items Table */}
          <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card overflow-hidden shadow-sm">
            <div className="border-b border-slate-200 dark:border-border px-4 py-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
                <ClipboardCheck className="size-4 text-slate-600" /> Order Line Items ({(po.items || []).length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-muted text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Brand &amp; Composition</th>
                    <th className="px-2 py-2">Packing</th>
                    <th className="px-2 py-2 text-right">Qty</th>
                    <th className="px-2 py-2 text-right">Rate</th>
                    <th className="px-2 py-2 text-right">GST</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-border">
                  {(po.items || []).map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="px-3 py-2">
                        <div className="font-bold text-slate-900 dark:text-foreground">
                          {it.brand_name}
                        </div>
                        <div className="text-[10px] text-slate-500">{it.composition}</div>
                        {it.packaging_notes && (
                          <div className="text-[9.5px] text-blue-700 mt-0.5">{it.packaging_notes}</div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-slate-600">{it.packing}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {Number(it.batch_qty).toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        ₹{Number(it.unit_rate).toFixed(2)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{it.gst_percent}%</td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                        {formatINR(it.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. ALCOA+ Stage Audit Timeline */}
          <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 shadow-sm space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
              <History className="size-4 text-slate-500" /> ALCOA+ Stage Audit Timeline
            </h3>
            {loadingLogs ? (
              <div className="text-xs text-slate-500">Loading audit logs...</div>
            ) : logs.length === 0 ? (
              <div className="text-xs text-slate-500">No stage changes logged yet.</div>
            ) : (
              <div className="space-y-2 border-l-2 border-slate-200 dark:border-border pl-3">
                {logs.map((log) => (
                  <div key={log.id} className="text-[11px]">
                    <div className="font-bold text-slate-900 dark:text-foreground">
                      {log.from_stage ? `${log.from_stage} → ` : ''}
                      <span className="text-blue-700 dark:text-blue-400">{log.to_stage}</span>
                    </div>
                    {log.note && (
                      <div className="text-slate-600 dark:text-muted-foreground">{log.note}</div>
                    )}
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {log.changed_by_email || 'System'} ·{' '}
                      {new Date(log.changed_at).toLocaleString('en-IN')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
