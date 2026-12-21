import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  CreditCard,
  FilePlus2,
  FlaskConical,
  ListTodo,
  MessageSquare,
  ReceiptText,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
  addDaysToIsoDate,
  formatWhatsAppLedgerReminder,
  isDuplicateInvoiceNo,
} from '../../lib/billingMetaStore';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { formatINR } from '../../lib/currencyFormat';
import { computePartnerLedger } from '../../lib/partnerLedger';
import {
  extractPartnerMeta,
  getAvailableExecutives,
  getSanctionedCreditLimit,
  MADROSC_DIVISIONS,
} from '../../lib/partnerMetadata';
import {
  encodeTaskPayload,
  PCD_TASK_PRIORITIES,
  PCD_TASK_TYPES,
} from '../../lib/taskMetadata';
import { buildWhatsAppUrl } from '../../utils';
import type { Customer, TaskPriority, TaskType } from '../../types';
import Spinner from '../ui/Spinner';

const toTodayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const toTomorrowIso = () => addDaysToIsoDate(toTodayIso(), 1);

const CREDIT_DAY_OPTIONS = [15, 30, 45] as const;
const PAYMENT_MODES = [
  'NEFT/RTGS',
  'UPI',
  'Cheque',
  'Cash',
  'Credit Note / Expiry Return',
] as const;

export const PartnerQuickActionModals: React.FC = () => {
  const {
    partnerQuickModal,
    closePartnerQuickModal,
    customers,
    invoices,
    allPayments,
    sales,
    products,
    remarks,
    quotes,
    specialDemands,
    addInvoice,
    addPaymentRecord,
    addTask,
    addRemark,
    addSpecialDemand,
  } = useApp();
  const { addToast } = useToast();

  const liveCustomer: Customer | null = useMemo(() => {
    if (!partnerQuickModal?.customer) return null;
    return customers.find((c) => c.id === partnerQuickModal.customer.id) || partnerQuickModal.customer;
  }, [partnerQuickModal, customers]);

  const meta = useMemo(() => (liveCustomer ? extractPartnerMeta(liveCustomer) : null), [liveCustomer]);
  const creditLimit = useMemo(
    () => (liveCustomer ? getSanctionedCreditLimit(liveCustomer) : 300000),
    [liveCustomer],
  );
  const availableExecutives = useMemo(() => getAvailableExecutives(customers), [customers]);

  const customerInvoices = useMemo(
    () => (liveCustomer ? invoices.filter((i) => i.customerId === liveCustomer.id) : []),
    [invoices, liveCustomer],
  );
  const customerPayments = useMemo(
    () => (liveCustomer ? allPayments.filter((p) => p.customerId === liveCustomer.id) : []),
    [allPayments, liveCustomer],
  );
  const customerSales = useMemo(
    () => (liveCustomer ? sales.filter((s) => s.customerId === liveCustomer.id) : []),
    [sales, liveCustomer],
  );
  const customerRemarks = useMemo(
    () => (liveCustomer ? remarks.filter((r) => r.customerId === liveCustomer.id) : []),
    [remarks, liveCustomer],
  );

  const ledger = useMemo(() => {
    if (!liveCustomer) return null;
    return computePartnerLedger({
      customer: liveCustomer,
      sales: customerSales,
      invoices: customerInvoices,
      payments: customerPayments,
      products,
      remarks: customerRemarks,
      quotes,
    });
  }, [liveCustomer, customerSales, customerInvoices, customerPayments, products, customerRemarks, quotes]);

  // ---------------- BILL STATE ----------------
  const [invoiceNo, setInvoiceNo] = useState('');
  const [billDate, setBillDate] = useState(toTodayIso());
  const [taxableAmount, setTaxableAmount] = useState('');
  const [gstAmount, setGstAmount] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [creditDays, setCreditDays] = useState<15 | 30 | 45>(30);
  const [division, setDivision] = useState<string>(MADROSC_DIVISIONS[0]);
  const [transportLr, setTransportLr] = useState('');
  const [isSavingBill, setIsSavingBill] = useState(false);

  // ---------------- PAYMENT STATE ----------------
  const [receiptDate, setReceiptDate] = useState(toTodayIso());
  const [amountReceived, setAmountReceived] = useState('');
  const [paymentMode, setPaymentMode] = useState<string>('NEFT/RTGS');
  const [referenceNo, setReferenceNo] = useState('');
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  // ---------------- TASK STATE ----------------
  const [taskTitle, setTaskTitle] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('Payment Collection');
  const [taskDueDate, setTaskDueDate] = useState(toTomorrowIso());
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('High');
  const [taskExec, setTaskExec] = useState('');
  const [isSavingTask, setIsSavingTask] = useState(false);

  // ---------------- WHATSAPP LEDGER / LR STATE ----------------
  const [waMode, setWaMode] = useState<'overdue' | 'dispatch'>('overdue');
  const [waMessage, setWaMessage] = useState('');
  const [copiedWa, setCopiedWa] = useState(false);

  // ---------------- SPECIAL MOLECULE DEMAND STATE ----------------
  const [demandSalt, setDemandSalt] = useState('');
  const [demandStrength, setDemandStrength] = useState('');
  const [demandDosage, setDemandDosage] = useState('Tablets');
  const [demandPacking, setDemandPacking] = useState('10x10 Alu-Alu');
  const [demandMonthlyBoxes, setDemandMonthlyBoxes] = useState('150');
  const [demandExec, setDemandExec] = useState('');
  const [demandRemark, setDemandRemark] = useState('');
  const [isSavingDemand, setIsSavingDemand] = useState(false);

  const knownSaltSuggestions = useMemo(() => {
    const map = new Map<string, { salt: string; strength: string }>();
    for (const d of specialDemands) {
      const key = `${d.saltComposition}`.trim().toLowerCase();
      if (key && !map.has(key)) {
        map.set(key, { salt: d.saltComposition, strength: d.strength });
      }
    }
    return Array.from(map.values());
  }, [specialDemands]);

  // Initialize modal fields whenever modal opens
  useEffect(() => {
    if (!partnerQuickModal || !liveCustomer || !meta) return;
    const today = toTodayIso();

    if (partnerQuickModal.kind === 'bill') {
      const yr = new Date().getFullYear().toString().slice(-2);
      setInvoiceNo(`MAD-${yr}-${String(customerInvoices.length + 101).padStart(4, '0')}`);
      setBillDate(today);
      setTaxableAmount('');
      setGstAmount('');
      setTotalAmount('');
      const defaultDays = meta.creditDays === 15 || meta.creditDays === 45 ? meta.creditDays : 30;
      setCreditDays(defaultDays);
      setDivision(meta.coveredDivisions[0] || MADROSC_DIVISIONS[0]);
      setTransportLr(meta.preferredTransport ? `${meta.preferredTransport} ` : '');
    } else if (partnerQuickModal.kind === 'payment') {
      setReceiptDate(today);
      const suggested =
        ledger && ledger.overdueTotal > 0
          ? ledger.overdueTotal
          : Math.max(0, Math.round(liveCustomer.outstandingBalance || 0));
      setAmountReceived(suggested > 0 ? String(suggested) : '');
      setPaymentMode('NEFT/RTGS');
      setReferenceNo('');
    } else if (partnerQuickModal.kind === 'task') {
      setTaskType(
        (liveCustomer.outstandingBalance || 0) > 0 ? 'Payment Collection' : 'Repeat Order Call',
      );
      setTaskTitle(
        (liveCustomer.outstandingBalance || 0) > 0
          ? `Follow up for pending payment clearance (${formatINR(liveCustomer.outstandingBalance || 0)})`
          : `Book next monopoly stock order with ${liveCustomer.firmName}`,
      );
      setTaskDueDate(toTomorrowIso());
      setTaskPriority((liveCustomer.outstandingBalance || 0) > 0 ? 'High' : 'Medium');
      setTaskExec(meta.owner || availableExecutives[0] || 'Unassigned');
    } else if (partnerQuickModal.kind === 'whatsapp-ledger') {
      const defaultMode: 'overdue' | 'dispatch' =
        (liveCustomer.outstandingBalance || 0) > 0 ? 'overdue' : 'dispatch';
      setWaMode(defaultMode);
      setWaMessage(
        formatWhatsAppLedgerReminder({
          customer: liveCustomer,
          ledger,
          invoices: customerInvoices,
          mode: defaultMode,
          preferredTransport: meta.preferredTransport,
        }),
      );
      setCopiedWa(false);
    } else if (partnerQuickModal.kind === 'special-demand') {
      setDemandSalt(partnerQuickModal.prefillSalt || '');
      setDemandStrength('');
      setDemandDosage('Tablets');
      setDemandPacking('10x10 Alu-Alu');
      setDemandMonthlyBoxes('150');
      setDemandExec(meta.owner || availableExecutives[0] || 'Unassigned');
      setDemandRemark('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerQuickModal?.kind, liveCustomer?.id]);

  // Update WhatsApp message when mode switches
  useEffect(() => {
    if (partnerQuickModal?.kind !== 'whatsapp-ledger' || !liveCustomer || !meta) return;
    setWaMessage(
      formatWhatsAppLedgerReminder({
        customer: liveCustomer,
        ledger,
        invoices: customerInvoices,
        mode: waMode,
        preferredTransport: meta.preferredTransport,
      }),
    );
  }, [waMode, partnerQuickModal?.kind, liveCustomer, meta, ledger, customerInvoices]);

  if (!partnerQuickModal || !liveCustomer || !meta) return null;

  const currentOutstanding = Math.max(0, Number(liveCustomer.outstandingBalance) || 0);
  const computedDueDate = addDaysToIsoDate(billDate, creditDays);
  const duplicateBillMatch = invoiceNo.trim()
    ? isDuplicateInvoiceNo(invoices, liveCustomer.id, invoiceNo)
    : undefined;

  const handleTaxableOrGstChange = (nextTaxable: string, nextGst: string) => {
    setTaxableAmount(nextTaxable);
    setGstAmount(nextGst);
    const t = Number(nextTaxable) || 0;
    const g = Number(nextGst) || 0;
    if (t > 0 || g > 0) {
      setTotalAmount(String(Math.round((t + g) * 100) / 100));
    } else {
      setTotalAmount('');
    }
  };

  const applyGstRate = (ratePct: number) => {
    const t = Number(taxableAmount) || 0;
    if (t <= 0) return;
    const g = Math.round(t * (ratePct / 100));
    handleTaxableOrGstChange(taxableAmount, String(g));
  };

  const handleBillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingBill) return;
    if (!invoiceNo.trim()) {
      addToast('Invoice Number is required.', 'error');
      return;
    }
    if (duplicateBillMatch) {
      addToast(`Duplicate Invoice #: ${invoiceNo.trim()} is already billed for this partner.`, 'error');
      return;
    }
    const amt = Math.round(Number(totalAmount) || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      addToast('Total Amount must be greater than ₹0.', 'error');
      return;
    }

    setIsSavingBill(true);
    try {
      await addInvoice({
        customerId: liveCustomer.id,
        invoiceNo: invoiceNo.trim(),
        date: billDate,
        totalAmount: amt,
        taxableAmount: Number(taxableAmount) || undefined,
        gstAmount: Number(gstAmount) || undefined,
        creditDays,
        dueDate: computedDueDate || undefined,
        division,
        transportLr: transportLr.trim() || undefined,
        sourceTag: 'Manual CRM Entry',
        items: [],
      });
      addToast(
        `Bill ${invoiceNo.trim()} (${formatINR(amt)}) recorded — Balance updated.`,
        'success',
      );
      closePartnerQuickModal();
    } catch (err: any) {
      addToast(err?.message || 'Failed to record bill.', 'error');
    } finally {
      setIsSavingBill(false);
    }
  };

  // FIFO Settlement Preview Calculation
  const parsedPayAmount = Math.max(0, Number(amountReceived) || 0);
  const fifoPreview = useMemo(() => {
    const bills = ledger?.unpaidBills || [];
    let remainingPayment = parsedPayAmount;
    const allocations = bills.map((bill) => {
      const settled = Math.min(bill.unpaidAmount, remainingPayment);
      remainingPayment = Math.max(0, remainingPayment - settled);
      const balanceAfter = Math.max(0, bill.unpaidAmount - settled);
      const status: 'Settled' | 'Partial' | 'Open' =
        settled <= 0 ? 'Open' : balanceAfter <= 0.01 ? 'Settled' : 'Partial';
      return { ...bill, settled, balanceAfter, status };
    });
    const postOutstanding = Math.max(0, currentOutstanding - parsedPayAmount);
    return { allocations, unallocatedAdvance: remainingPayment, postOutstanding };
  }, [ledger?.unpaidBills, parsedPayAmount, currentOutstanding]);

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPayment) return;
    if (!Number.isFinite(parsedPayAmount) || parsedPayAmount <= 0) {
      addToast('Please enter a valid positive Amount Received.', 'error');
      return;
    }

    const settledSummary = fifoPreview.allocations
      .filter((a) => a.settled > 0)
      .slice(0, 4)
      .map((a) => `${a.invoiceNo}: ${formatINR(a.settled)} (${a.status})`)
      .join(', ');

    setIsSavingPayment(true);
    try {
      await addPaymentRecord({
        customerId: liveCustomer.id,
        amount: parsedPayAmount,
        date: receiptDate,
        paymentMode,
        referenceNo: referenceNo.trim()
          ? `${referenceNo.trim()}${settledSummary ? ` | FIFO: ${settledSummary}` : ''}`
          : settledSummary
            ? `FIFO: ${settledSummary}`
            : undefined,
      });
      addToast(
        `Payment ${formatINR(parsedPayAmount)} via ${paymentMode} settled via FIFO.`,
        'success',
      );
      closePartnerQuickModal();
    } catch (err: any) {
      addToast(err?.message || 'Failed to record payment.', 'error');
    } finally {
      setIsSavingPayment(false);
    }
  };

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingTask) return;
    if (!taskTitle.trim() || !taskDueDate) {
      addToast('Task Title and Due Date are required.', 'error');
      return;
    }

    setIsSavingTask(true);
    try {
      const encoded = encodeTaskPayload({
        title: taskTitle.trim(),
        taskType,
        priority: taskPriority,
        assignedExecutive: taskExec,
      });
      const dueIso = new Date(`${taskDueDate}T10:00:00`).toISOString();
      await addTask({
        customerId: liveCustomer.id,
        customerName: liveCustomer.firmName || liveCustomer.name,
        task: encoded,
        dueDate: dueIso,
        taskType,
        priority: taskPriority,
        assignedExecutive: taskExec || undefined,
      });
      addToast(
        `Task scheduled (${taskType} · ${taskPriority}) — synced to Action Queue & Call Mode.`,
        'success',
      );
      closePartnerQuickModal();
    } catch (err: any) {
      addToast(err?.message || 'Failed to schedule task.', 'error');
    } finally {
      setIsSavingTask(false);
    }
  };

  const handleCopyWa = async () => {
    try {
      await navigator.clipboard.writeText(waMessage);
      setCopiedWa(true);
      addToast('WhatsApp reminder copied to clipboard.', 'success');
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      addToast('Could not copy message.', 'error');
    }
  };

  const handleSendWa = async () => {
    const url = buildWhatsAppUrl(liveCustomer.contact, waMessage);
    if (!url) {
      addToast('Partner mobile number is missing or invalid.', 'error');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    try {
      await addRemark(
        liveCustomer.id,
        formatActivityRemark({
          channel: 'WhatsApp',
          outcome: 'Sent',
          execName: meta.owner || 'Inside Sales',
          body: `[${waMode === 'overdue' ? 'Ledger Reminder' : 'Dispatch/LR Update'}] ${waMessage}`,
        }),
      );
    } catch {
      // Non-blocking activity log
    }
    closePartnerQuickModal();
  };

  const handleSpecialDemandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demandSalt.trim() || !demandStrength.trim()) {
      addToast('Enter both Salt Composition and Strength.', 'error');
      return;
    }
    const boxes = Math.max(10, Math.round(Number(demandMonthlyBoxes) || 0));
    setIsSavingDemand(true);
    try {
      await addSpecialDemand({
        partnerId: liveCustomer.id,
        executiveName: demandExec || meta.owner || 'Inside Sales',
        saltComposition: demandSalt.trim(),
        strength: demandStrength.trim(),
        dosageForm: demandDosage,
        packingType: demandPacking,
        estMonthlyBoxes: boxes,
        remark: demandRemark.trim() || undefined,
        launchStatus: 'Logged',
      });
      await addRemark(
        liveCustomer.id,
        formatActivityRemark({
          channel: 'Call',
          outcome: 'Connected',
          execName: demandExec || meta.owner || 'Inside Sales',
          body: `[Special Molecule Demand Logged] ${demandSalt.trim()} (${demandStrength.trim()}, ${demandDosage}, ${demandPacking}) · Est. ${boxes} boxes/mo${demandRemark.trim() ? ` — ${demandRemark.trim()}` : ''}`,
        }),
      );
      addToast(
        `Special molecule demand (${demandSalt.trim()}) pushed to New Launch Radar!`,
        'success',
      );
      closePartnerQuickModal();
    } catch {
      addToast('Could not log special molecule demand.', 'error');
    } finally {
      setIsSavingDemand(false);
    }
  };

  const projectedBillOutstanding = currentOutstanding + (Math.round(Number(totalAmount) || 0));
  const billUtilPct = creditLimit > 0 ? Math.min(100, Math.round((projectedBillOutstanding / creditLimit) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      onClick={closePartnerQuickModal}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                partnerQuickModal.kind === 'bill'
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : partnerQuickModal.kind === 'payment'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : partnerQuickModal.kind === 'task'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      : partnerQuickModal.kind === 'special-demand'
                        ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              {partnerQuickModal.kind === 'bill' && <FilePlus2 className="w-4.5 h-4.5" />}
              {partnerQuickModal.kind === 'payment' && <CreditCard className="w-4.5 h-4.5" />}
              {partnerQuickModal.kind === 'task' && <ListTodo className="w-4.5 h-4.5" />}
              {partnerQuickModal.kind === 'whatsapp-ledger' && <MessageSquare className="w-4.5 h-4.5" />}
              {partnerQuickModal.kind === 'special-demand' && <FlaskConical className="w-4.5 h-4.5" />}
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                {partnerQuickModal.kind === 'bill' && '+ Add Bill (Manual CRM Entry)'}
                {partnerQuickModal.kind === 'payment' && '+ Record Payment (FIFO Settlement)'}
                {partnerQuickModal.kind === 'task' && '+ Add Inside-Sales Task'}
                {partnerQuickModal.kind === 'whatsapp-ledger' && 'WhatsApp Ledger & LR Reminder'}
                {partnerQuickModal.kind === 'special-demand' && '+ Record Special Molecule Demand'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {liveCustomer.firmName} · O/S: <strong className="font-mono text-slate-800 dark:text-slate-200">{formatINR(currentOutstanding)}</strong> / Credit {formatINR(creditLimit)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closePartnerQuickModal}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer p-1"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {/* MODAL 1: + ADD BILL */}
          {partnerQuickModal.kind === 'bill' && (
            <form id="quick-add-bill-form" onSubmit={handleBillSubmit} className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/60">
                <span className="font-semibold text-blue-800 dark:text-blue-200">
                  Source Tag: <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] ml-1">Manual CRM Entry</span>
                </span>
                <span className="text-[11px] text-blue-700 dark:text-blue-300">
                  Deduplicated by Invoice # vs Marg ERP imports
                </span>
              </div>

              {duplicateBillMatch && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>
                    Invoice <strong>{duplicateBillMatch.invoiceNo}</strong> already exists for {liveCustomer.firmName}. Use a unique invoice number.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Invoice Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value.toUpperCase())}
                    placeholder="MAD-26-0101"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Bill Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      Taxable Amt (₹)
                    </label>
                    <div className="flex gap-1">
                      {[5, 12, 18].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => applyGstRate(r)}
                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                          title={`Calculate ${r}% GST`}
                        >
                          +{r}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={taxableAmount}
                    onChange={(e) => handleTaxableOrGstChange(e.target.value, gstAmount)}
                    placeholder="e.g. 50000"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    GST Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={gstAmount}
                    onChange={(e) => handleTaxableOrGstChange(taxableAmount, e.target.value)}
                    placeholder="e.g. 2500"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Total Amount (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="52500"
                    className="w-full px-3 py-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Credit Days Term
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {CREDIT_DAY_OPTIONS.map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setCreditDays(days)}
                        className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                          creditDays === days
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {days} Days
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Auto-Calculated Due Date
                  </label>
                  <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 font-mono font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-blue-500" />
                    <span>{computedDueDate || '—'}</span>
                    <span className="text-[10px] font-sans text-slate-400">(+{creditDays}d)</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Therapeutic Division
                  </label>
                  <select
                    value={division}
                    onChange={(e) => setDivision(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {MADROSC_DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Transport / LR #
                  </label>
                  <div className="relative">
                    <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={transportLr}
                      onChange={(e) => setTransportLr(e.target.value)}
                      placeholder="e.g. VRL-LR-908412"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              {/* Post-Bill Credit Utilization Preview */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Projected Credit Utilization
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(projectedBillOutstanding)} / {formatINR(creditLimit)} ({billUtilPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      billUtilPct >= 90 ? 'bg-rose-500' : billUtilPct >= 65 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${billUtilPct}%` }}
                  />
                </div>
              </div>
            </form>
          )}

          {/* MODAL 2: + RECORD PAYMENT */}
          {partnerQuickModal.kind === 'payment' && (
            <form id="quick-record-payment-form" onSubmit={handlePaymentSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Receipt Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      Amount Received (₹) *
                    </label>
                    {currentOutstanding > 0 && (
                      <button
                        type="button"
                        onClick={() => setAmountReceived(String(currentOutstanding))}
                        className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Fill Full O/S ({formatINR(currentOutstanding)})
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={amountReceived}
                    onChange={(e) => setAmountReceived(e.target.value)}
                    placeholder="25000"
                    className="w-full px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Payment Mode *
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    UTR / Reference #
                  </label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="e.g. HDFC52490182 / CN-019"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              {/* Automatic FIFO Invoice Settlement Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <ReceiptText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Automatic FIFO Invoice Settlement Preview
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                    Post O/S: <strong className="text-emerald-700 dark:text-emerald-300">{formatINR(fifoPreview.postOutstanding)}</strong>
                  </span>
                </div>

                {fifoPreview.allocations.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No open unpaid invoices found in ledger — payment will reduce aggregate Outstanding Balance directly.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1 custom-scrollbar">
                    {fifoPreview.allocations.map((bill) => (
                      <div
                        key={bill.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                      >
                        <div>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {bill.invoiceNo}
                          </span>
                          <span className="text-slate-400 ml-2">
                            {bill.date} · {bill.ageDays}d old
                          </span>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-slate-500">Due: {formatINR(bill.unpaidAmount)}</span>
                          {bill.settled > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                bill.status === 'Settled'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              }`}
                            >
                              {bill.status === 'Settled' ? 'Settled' : `Part -${formatINR(bill.settled)}`}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* MODAL 3: + ADD TASK */}
          {partnerQuickModal.kind === 'task' && (
            <form id="quick-add-task-form" onSubmit={handleTaskSubmit} className="space-y-4 text-xs">
              <div className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 shrink-0" />
                <span>Syncs directly to Dashboard Action Queue &amp; Call Mode task list.</span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Task Type *
                </label>
                <select
                  value={taskType}
                  onChange={(e) => {
                    const nextType = e.target.value as TaskType;
                    setTaskType(nextType);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                >
                  {PCD_TASK_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Task Title *
                </label>
                <textarea
                  rows={2}
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Describe the follow-up action..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Due Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Priority
                  </label>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {PCD_TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Executive
                  </label>
                  <select
                    value={taskExec}
                    onChange={(e) => setTaskExec(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {availableExecutives.map((exec) => (
                      <option key={exec} value={exec}>
                        {exec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </form>
          )}

          {/* MODAL 4: WHATSAPP LEDGER / LR REMINDER */}
          {partnerQuickModal.kind === 'whatsapp-ledger' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setWaMode('overdue')}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    waMode === 'overdue'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Overdue Ledger Reminder
                </button>
                <button
                  type="button"
                  onClick={() => setWaMode('dispatch')}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    waMode === 'dispatch'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Latest Dispatch &amp; LR Details
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Formatted WhatsApp Message ({liveCustomer.contact || 'No mobile'})
                  </label>
                  <button
                    type="button"
                    onClick={handleCopyWa}
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                  >
                    {copiedWa ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedWa ? 'Copied' : 'Copy Text'}
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* MODAL 5: + RECORD SPECIAL MOLECULE DEMAND */}
          {partnerQuickModal.kind === 'special-demand' && (
            <form id="quick-special-demand-form" onSubmit={handleSpecialDemandSubmit} className="space-y-4 text-xs">
              <div className="px-3 py-2 rounded-lg bg-violet-50/80 dark:bg-violet-950/35 border border-violet-200 dark:border-violet-800 text-violet-800 dark:text-violet-200 flex items-center justify-between gap-2">
                <span className="font-semibold">
                  Feeds directly into Product Catalog &rarr; <strong>New Launch Radar</strong>
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-600 text-white">
                  Auto-Grouped
                </span>
              </div>

              {knownSaltSuggestions.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Previously Requested Salts (click to standardize naming):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {knownSaltSuggestions
                      .filter((s) =>
                        !demandSalt.trim()
                          ? true
                          : s.salt.toLowerCase().includes(demandSalt.trim().toLowerCase()),
                      )
                      .slice(0, 5)
                      .map((s) => (
                        <button
                          key={`${s.salt}-${s.strength}`}
                          type="button"
                          onClick={() => {
                            setDemandSalt(s.salt);
                            setDemandStrength(s.strength);
                          }}
                          className="px-2 py-1 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50/60 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 text-[11px] font-semibold hover:bg-violet-100 dark:hover:bg-violet-900/60 cursor-pointer"
                        >
                          {s.salt} ({s.strength})
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Salt / Generic Composition *
                  </label>
                  <input
                    type="text"
                    required
                    list="special-demand-salt-list"
                    value={demandSalt}
                    onChange={(e) => setDemandSalt(e.target.value)}
                    placeholder="e.g. Dapagliflozin + Metformin SR"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                  <datalist id="special-demand-salt-list">
                    {knownSaltSuggestions.map((s) => (
                      <option key={s.salt} value={s.salt} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Strength *
                  </label>
                  <input
                    type="text"
                    required
                    value={demandStrength}
                    onChange={(e) => setDemandStrength(e.target.value)}
                    placeholder="e.g. 10mg + 500mg"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dosage Form
                  </label>
                  <select
                    value={demandDosage}
                    onChange={(e) => setDemandDosage(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Tablets">Tablets</option>
                    <option value="Capsules">Capsules</option>
                    <option value="Syrups">Syrups</option>
                    <option value="Injectables">Injectables</option>
                    <option value="Ointments">Ointments</option>
                    <option value="Nutraceuticals">Nutraceuticals</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Packing Type
                  </label>
                  <input
                    type="text"
                    value={demandPacking}
                    onChange={(e) => setDemandPacking(e.target.value)}
                    placeholder="10x10 Alu-Alu"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Est. Monthly Boxes *
                  </label>
                  <input
                    type="number"
                    required
                    min={10}
                    value={demandMonthlyBoxes}
                    onChange={(e) => setDemandMonthlyBoxes(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Recorded By (Executive)
                  </label>
                  <select
                    value={demandExec}
                    onChange={(e) => setDemandExec(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {availableExecutives.map((exec) => (
                      <option key={exec} value={exec}>
                        {exec}
                      </option>
                    ))}
                    <option value="Inside Sales">Inside Sales</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Partner / Market Remark
                  </label>
                  <input
                    type="text"
                    value={demandRemark}
                    onChange={(e) => setDemandRemark(e.target.value)}
                    placeholder="e.g. Competing with Sun/Mankind at ₹140 PTR"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={closePartnerQuickModal}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>

          {partnerQuickModal.kind === 'bill' && (
            <button
              type="submit"
              form="quick-add-bill-form"
              disabled={isSavingBill || Boolean(duplicateBillMatch)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSavingBill ? <Spinner size="sm" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Save Bill &amp; Update O/S
            </button>
          )}

          {partnerQuickModal.kind === 'payment' && (
            <button
              type="submit"
              form="quick-record-payment-form"
              disabled={isSavingPayment || parsedPayAmount <= 0}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSavingPayment ? <Spinner size="sm" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Record Payment &amp; Settle FIFO
            </button>
          )}

          {partnerQuickModal.kind === 'task' && (
            <button
              type="submit"
              form="quick-add-task-form"
              disabled={isSavingTask}
              className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSavingTask ? <Spinner size="sm" /> : <ListTodo className="w-3.5 h-3.5" />}
              Save &amp; Sync Task
            </button>
          )}

          {partnerQuickModal.kind === 'whatsapp-ledger' && (
            <button
              type="button"
              onClick={handleSendWa}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Share via WhatsApp
            </button>
          )}

          {partnerQuickModal.kind === 'special-demand' && (
            <button
              type="submit"
              form="quick-special-demand-form"
              disabled={isSavingDemand}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSavingDemand ? <Spinner size="sm" /> : <FlaskConical className="w-3.5 h-3.5" />}
              Log to New Launch Radar
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default PartnerQuickActionModals;
