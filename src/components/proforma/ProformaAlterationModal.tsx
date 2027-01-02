import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  MessageCircle,
  Printer,
  Receipt,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { formatPartnerDisplayName } from '../../lib/partnerDisplay';
import { formatShortDateIN, type ProformaWorkspaceMode } from '../../lib/partnerProforma';
import {
  canDeleteProformaPerm,
  getProformaTerritoryFromRecord,
  validateCancellationReason,
} from '../../lib/proformaCommandHub';
import { canConvertProformaRecord } from '../../lib/proformaConversion';
import type { EnterpriseSettings } from '../../lib/workspace';
import type { Lead, LeadProforma, ProformaStatus } from '../../types';

const STATUS_BADGE_MAP: Record<ProformaStatus, string> = {
  Draft:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
  'Pending Approval':
    'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  Sent:
    'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Accepted:
    'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Approved:
    'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Shared:
    'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Converted:
    'bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-700',
  Expired:
    'bg-orange-50 text-orange-800 border-orange-300 dark:bg-orange-950/50 dark:text-orange-200 dark:border-orange-700',
  Cancelled:
    'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
};

export type AcquisitionLeadAdvanceStage = 'Price List / Sample Kit Sent' | 'Pitching & Negotiation';

export type ProformaAlterationSubPane =
  | 'hub'
  | 'preview'
  | 'duplicate'
  | 'convert'
  | 'sent_accepted'
  | 'cancel'
  | 'delete';

interface ProformaAlterationModalProps {
  workspaceMode: ProformaWorkspaceMode;
  proforma: LeadProforma | null;
  initialSubPane?: ProformaAlterationSubPane;
  linkedLead?: Lead | null;
  company: EnterpriseSettings['company'];
  isSuperAdmin: boolean;
  onClose: () => void;
  onModify: (proforma: LeadProforma) => void;
  onDuplicateSameParty: (proforma: LeadProforma) => void;
  onDuplicateDifferentParty: (proforma: LeadProforma) => void;
  onDownloadPdf: (proforma: LeadProforma) => void;
  onExportExcel: (proforma: LeadProforma) => Promise<void> | void;
  onShareWhatsApp: (proforma: LeadProforma) => Promise<void> | void;
  onMarkConverted: (proforma: LeadProforma, margBillNo: string) => Promise<void>;
  onOpenConvertToSale?: (proforma: LeadProforma) => void;
  onOpenPartyLedger?: (customerId: string) => void;
  onOpenOnboardAndConvert?: (proforma: LeadProforma) => void;
  onMarkSentAccepted?: (
    proforma: LeadProforma,
    nextStatus: 'Sent' | 'Accepted',
    advanceLeadStage?: AcquisitionLeadAdvanceStage | null,
  ) => Promise<void>;
  onCancelProforma: (proforma: LeadProforma, reason: string) => Promise<void>;
  onDeletePermanent: (proforma: LeadProforma) => Promise<void>;
}

type ActiveSubPane = ProformaAlterationSubPane;

export const ProformaAlterationModal: React.FC<ProformaAlterationModalProps> = ({
  workspaceMode,
  proforma,
  initialSubPane = 'hub',
  linkedLead,
  company,
  isSuperAdmin,
  onClose,
  onModify,
  onDuplicateSameParty,
  onDuplicateDifferentParty,
  onDownloadPdf,
  onExportExcel,
  onShareWhatsApp,
  onMarkConverted,
  onOpenConvertToSale,
  onOpenPartyLedger,
  onOpenOnboardAndConvert,
  onMarkSentAccepted,
  onCancelProforma,
  onDeletePermanent,
}) => {
  const isAcquisition = workspaceMode === 'acquisition';
  const [subPane, setSubPane] = useState<ActiveSubPane>('hub');
  const [margBillNo, setMargBillNo] = useState('');
  const [advanceStage, setAdvanceStage] = useState<AcquisitionLeadAdvanceStage | ''>('');
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!proforma) return;
    setSubPane(initialSubPane || 'hub');
    setMargBillNo(proforma.margBillNo || '');
    setAdvanceStage('');
    setCancelReason('');
    setActionError('');
    setBusy(false);
  }, [proforma, initialSubPane]);

  // Esc closes modal cleanly; Ctrl+T jumps to Duplicate / Re-Quote choice
  useEffect(() => {
    if (!proforma) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (subPane !== 'hub') {
          setSubPane('hub');
          setActionError('');
        } else {
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        e.stopPropagation();
        setSubPane('duplicate');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [proforma, subPane, onClose]);

  if (!proforma || typeof document === 'undefined') return null;

  const territory = getProformaTerritoryFromRecord(proforma);
  const totalQty = (proforma.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
  const gstTotal =
    proforma.taxType === 'CGST_SGST'
      ? (proforma.cgstAmount || 0) + (proforma.sgstAmount || 0)
      : proforma.igstAmount || 0;
  const allowDelete = canDeleteProformaPerm(isSuperAdmin);

  const handleConfirmConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = margBillNo.trim();
    if (cleaned.length < 2) {
      setActionError('Enter a valid Marg ERP GST Invoice / Bill No. (e.g. INV-2026-0842).');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      await onMarkConverted(proforma, cleaned);
      setSubPane('hub');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to mark proforma as converted.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCancellationReason(cancelReason);
    if (!check.valid) {
      setActionError(check.error || 'Cancellation reason required.');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      await onCancelProforma(proforma, check.cleaned);
      setSubPane('hub');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to cancel proforma.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!allowDelete) return;
    setBusy(true);
    setActionError('');
    try {
      await onDeletePermanent(proforma);
      onClose();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to permanently delete proforma.');
      setBusy(false);
    }
  };

  const handleConfirmSentAccepted = async (nextStatus: 'Sent' | 'Accepted') => {
    if (!onMarkSentAccepted) return;
    setBusy(true);
    setActionError('');
    try {
      await onMarkSentAccepted(proforma, nextStatus, advanceStage || null);
      setSubPane('hub');
    } catch (err: any) {
      setActionError(err?.message || `Failed to mark quote as ${nextStatus}.`);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Alteration Hub for ${proforma.proformaNumber}`}
    >
      <div className="flex h-full w-full max-w-2xl flex-col bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 shadow-2xl border-l border-slate-200 dark:border-slate-800">
        {/* Crisp Summary Header */}
        <div
          className={`border-b border-slate-200 dark:border-slate-800 px-5 py-4 text-white ${
            isAcquisition
              ? 'bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E]'
              : 'bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-black tracking-tight tabular-nums">
                  {proforma.proformaNumber}
                </span>
                <span className="rounded bg-sky-500/25 border border-sky-300/40 px-2 py-0.5 text-[10.5px] font-bold text-sky-100 tabular-nums">
                  Rev {proforma.revisionNo || 1}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${STATUS_BADGE_MAP[proforma.status]}`}
                >
                  {proforma.status}
                </span>
                <span className="text-[11px] text-slate-300 tabular-nums">
                  {formatShortDateIN(proforma.createdAt)}
                </span>
              </div>

              <div className="truncate text-sm font-extrabold">
                {formatPartnerDisplayName(proforma.billToFirm)}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                <span>{territory}</span>
                {proforma.billToPhone && <span>· {proforma.billToPhone}</span>}
                <span>
                  · {(proforma.items || []).length} SKUs / {totalQty} qty
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Close Alteration Hub"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Commercial Totals Strip */}
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-[11px] tabular-nums">
            <div>
              <div className="text-[10px] uppercase text-slate-300">Taxable</div>
              <div className="font-mono font-bold">{formatINR(proforma.taxableAmount)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-300">
                {proforma.taxType === 'CGST_SGST' ? 'C+S GST' : 'IGST'}
              </div>
              <div className="font-mono font-bold">{formatINR(gstTotal)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-300">Freight</div>
              <div className="font-mono font-bold">{formatINR(proforma.freightAmount || 0)}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase text-sky-200">Grand Total</div>
              <div className="font-mono text-sm font-black text-white">
                {formatINR(proforma.grandTotal)}
              </div>
            </div>
          </div>

          {proforma.status === 'Converted' && proforma.margBillNo && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-300/40 px-2.5 py-1 text-[11px] font-bold text-emerald-100">
              <CheckCircle2 className="size-3.5" /> Linked Marg Bill No.: {proforma.margBillNo}
            </div>
          )}

          {proforma.status === 'Cancelled' && proforma.cancelReason && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-300/40 px-2.5 py-1 text-[11px] font-semibold text-rose-100">
              <XCircle className="size-3.5 shrink-0" /> Cancelled Reason: {proforma.cancelReason}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {actionError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/50 dark:border-rose-800 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
              {actionError}
            </div>
          )}

          {subPane === 'hub' && (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSubPane('preview')}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900 hover:border-blue-400 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 p-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Eye className="size-4 text-blue-600" />
                    <div>
                      <div className="text-xs font-extrabold">View / Print Preview</div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        In-app A4 check (Rate &amp; MRP only)
                      </div>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onModify(proforma)}
                  className="flex items-center justify-between rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/35 hover:bg-blue-100 dark:hover:bg-blue-950/60 p-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Edit3 className="size-4 text-blue-700 dark:text-blue-300" />
                    <div>
                      <div className="text-xs font-extrabold text-blue-900 dark:text-blue-100">
                        Modify Proforma
                      </div>
                      <div className="text-[10.5px] text-blue-700/80 dark:text-blue-300">
                        Edit items · Auto-saves Rev {(proforma.revisionNo || 1) + 1}
                      </div>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSubPane('duplicate')}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900 hover:border-blue-400 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 p-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Copy className="size-4 text-indigo-600" />
                    <div>
                      <div className="text-xs font-extrabold">Duplicate / Re-Quote</div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        {isAcquisition ? 'Same or different lead' : 'Same or different party'}
                      </div>
                    </div>
                  </div>
                  <kbd className="rounded border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 font-mono text-[10px]">
                    Ctrl+T
                  </kbd>
                </button>

                {isAcquisition ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSubPane('sent_accepted')}
                      disabled={proforma.status === 'Cancelled' || proforma.status === 'Converted'}
                      className="flex items-center justify-between rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-950/50 disabled:opacity-45 p-3.5 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="size-4 text-sky-700 dark:text-sky-300" />
                        <div>
                          <div className="text-xs font-extrabold text-sky-900 dark:text-sky-100">
                            Mark Sent / Accepted
                          </div>
                          <div className="text-[10.5px] text-sky-700/80 dark:text-sky-300">
                            Update quote status &amp; advance lead stage
                          </div>
                        </div>
                      </div>
                    </button>

                    {proforma.status === 'Converted' || linkedLead?.stage === 'Converted' ? (
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div>
                            <div className="text-xs font-extrabold text-emerald-900 dark:text-emerald-100">
                              {proforma.finalizedByMarg || Boolean(proforma.margBillNo)
                                ? `Finalized in Marg ✓ (${linkedLead?.firmName || proforma.billToFirm})`
                                : `Converted · Temporary → ${linkedLead?.firmName || proforma.billToFirm}`}
                            </div>
                            <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">
                              {proforma.margBillNo
                                ? `Marg Bill #${proforma.margBillNo} · Authoritative Marg ERP Ledger`
                                : proforma.finalizedByMarg
                                  ? 'Authoritative Marg ERP upload finalized this temporary booking'
                                  : 'Temporary CRM Sale · Will auto-finalize on next Marg ERP upload covering this date'}
                            </div>
                          </div>
                        </div>
                        {onOpenPartyLedger && (proforma.convertedCustomerId || linkedLead?.convertedCustomerId || linkedLead?.convertedClientId) && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPartyLedger(
                                (proforma.convertedCustomerId ||
                                  linkedLead?.convertedCustomerId ||
                                  linkedLead?.convertedClientId)!,
                              )
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 text-[11px] font-bold text-white cursor-pointer"
                          >
                            Open Party Ledger <ArrowRight className="size-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenOnboardAndConvert?.(proforma)}
                        disabled={!proforma.leadId || !canConvertProformaRecord(proforma) || !onOpenOnboardAndConvert}
                        className="sm:col-span-2 flex items-center justify-between rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 disabled:opacity-45 p-3.5 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <UserCheck className="size-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                          <div>
                            <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100">
                              Convert Proforma to Sale &amp; Onboard
                            </div>
                            <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">
                              {proforma.leadId
                                ? 'Onboard Lead to Partner CRM (KYC + Monopoly Guard) & book LPI into Party Ledger + SKU Velocity'
                                : 'Save with an Acquisition Lead (rather than walk-in prospect) to onboard & book sale'}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="size-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                      </button>
                    )}
                  </>
                ) : proforma.status === 'Converted' ? (
                  <div className="flex flex-col justify-between gap-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 p-3.5">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100">
                          {proforma.finalizedByMarg || Boolean(proforma.margBillNo)
                            ? 'Finalized in Marg ✓'
                            : 'Converted · Temporary'}
                        </div>
                        <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300 truncate">
                          {proforma.margBillNo
                            ? `Marg Bill #${proforma.margBillNo}`
                            : proforma.finalizedByMarg
                              ? 'Replaced by authoritative Marg ERP upload'
                              : 'Provisional CRM Sale · Awaits Marg upload'}
                        </div>
                      </div>
                    </div>
                    {onOpenPartyLedger && (proforma.convertedCustomerId || proforma.customerId) && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPartyLedger((proforma.convertedCustomerId || proforma.customerId)!)
                        }
                        className="inline-flex h-7 items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Open Party Ledger <ArrowRight className="size-3" />
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenConvertToSale ? onOpenConvertToSale(proforma) : setSubPane('convert')
                    }
                    disabled={!canConvertProformaRecord(proforma)}
                    className="flex items-center justify-between rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-950/55 disabled:opacity-45 p-3.5 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <FileCheck2 className="size-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                      <div>
                        <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100">
                          Convert PI to Sale
                        </div>
                        <div className="text-[10.5px] text-emerald-700/85 dark:text-emerald-300">
                          Books Party Ledger, SKU Velocity &amp; optional Marg Bill #
                        </div>
                      </div>
                    </div>
                    <Receipt className="size-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
                  </button>
                )}
              </div>

              {/* Direct 1-Click Output Actions */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 p-3.5 space-y-2.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Direct Export &amp; Share
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => onDownloadPdf(proforma)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 text-xs font-bold text-white cursor-pointer"
                  >
                    <Printer className="size-3.5" /> Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void onExportExcel(proforma)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 text-xs font-bold cursor-pointer"
                  >
                    <Download className="size-3.5 text-emerald-600" /> Export Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => void onShareWhatsApp(proforma)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 px-3 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  >
                    <MessageCircle className="size-3.5" /> Share on WhatsApp
                  </button>
                </div>
              </div>

              {/* Audit-Safe Cancel + Super-Admin Only Delete */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                {proforma.status !== 'Cancelled' ? (
                  <button
                    type="button"
                    onClick={() => setSubPane('cancel')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 px-3.5 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer"
                  >
                    <XCircle className="size-3.5" /> Cancel Proforma (Audit-Safe)
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    Cancelled · {isAcquisition ? 'LPI No.' : 'PI No.'} preserved in Register
                  </span>
                )}

                {allowDelete && (
                  <button
                    type="button"
                    onClick={() => setSubPane('delete')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 px-3.5 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" /> Delete Proforma
                  </button>
                )}
              </div>
            </>
          )}

          {/* In-App Clean A4 Preview Pane (Rate & MRP only) */}
          {subPane === 'preview' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  <ArrowLeft className="size-3.5" /> Back to Actions
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadPdf(proforma)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Printer className="size-3.5" /> Open Full Print / PDF
                </button>
              </div>

              <div className="rounded-xl border border-slate-300 bg-white p-5 text-slate-900 shadow-sm text-[11px]">
                <div className="border-b-2 border-slate-900 pb-2 text-center">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-600">
                    PROFORMA INVOICE / ESTIMATE — NOT A TAX INVOICE
                  </div>
                  <div className="mt-1 text-sm font-black text-slate-900">{company.legalCompanyName}</div>
                  <div className="text-[10px] text-slate-600">
                    {company.officeAddress} {company.gstin ? `· GSTIN: ${company.gstin}` : ''}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-[9.5px] font-bold uppercase text-slate-500">Bill To</div>
                    <div className="font-bold">{formatPartnerDisplayName(proforma.billToFirm)}</div>
                    <div className="text-slate-600">{territory}</div>
                    {proforma.billToGstin && <div className="font-mono">GSTIN: {proforma.billToGstin}</div>}
                  </div>
                  <div className="text-right tabular-nums">
                    <div>
                      <span className="text-slate-500">{isAcquisition ? 'LPI No.: ' : 'PI No.: '}</span>
                      <strong className="font-mono">{proforma.proformaNumber}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Date: </span>
                      <strong>{formatShortDateIN(proforma.createdAt)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Revision: </span>
                      <strong>Rev {proforma.revisionNo || 1}</strong>
                    </div>
                  </div>
                </div>

                <table className="mt-3 w-full border-collapse text-[10.5px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-100 text-left text-[9.5px] uppercase text-slate-700">
                      <th className="py-1.5 px-1.5">#</th>
                      <th className="py-1.5 px-1.5">Product</th>
                      <th className="py-1.5 px-1.5 text-right">Qty</th>
                      <th className="py-1.5 px-1.5 text-right">Free</th>
                      <th className="py-1.5 px-1.5 text-right">MRP (₹)</th>
                      <th className="py-1.5 px-1.5 text-right">Rate (₹)</th>
                      <th className="py-1.5 px-1.5 text-right">Disc%</th>
                      <th className="py-1.5 px-1.5 text-right">Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(proforma.items || []).map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-1 px-1.5">{idx + 1}</td>
                        <td className="py-1 px-1.5">
                          <div className="font-semibold">{it.brandName}</div>
                          <div className="text-[9.5px] text-slate-500">{it.packing}</div>
                        </td>
                        <td className="py-1 px-1.5 text-right font-mono">{it.qty}</td>
                        <td className="py-1 px-1.5 text-right font-mono">{it.freeQty || 0}</td>
                        <td className="py-1 px-1.5 text-right font-mono">
                          {it.mrp && it.mrp > 0 ? formatINR(it.mrp) : '—'}
                        </td>
                        <td className="py-1 px-1.5 text-right font-mono font-bold">
                          {formatINR(it.appliedRate)}
                        </td>
                        <td className="py-1 px-1.5 text-right font-mono">{it.discountPct || 0}%</td>
                        <td className="py-1 px-1.5 text-right font-mono font-bold">
                          {formatINR(it.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="mt-3 flex justify-end border-t border-slate-300 pt-2">
                  <div className="w-56 space-y-1 tabular-nums">
                    <div className="flex justify-between">
                      <span>Taxable Value</span>
                      <span className="font-mono">{formatINR(proforma.taxableAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST Total</span>
                      <span className="font-mono">{formatINR(gstTotal)}</span>
                    </div>
                    {Number(proforma.freightAmount) > 0 && (
                      <div className="flex justify-between">
                        <span>Freight</span>
                        <span className="font-mono">{formatINR(proforma.freightAmount || 0)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-1 text-xs font-black">
                      <span>GRAND TOTAL</span>
                      <span className="font-mono">{formatINR(proforma.grandTotal)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Duplicate / Re-Quote Choice */}
          {subPane === 'duplicate' && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold">Duplicate / Re-Quote {proforma.proformaNumber}</h3>
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clones all {(proforma.items || []).length} product lines, quantities, free goods, and discounts into a brand-new Draft {isAcquisition ? 'LPI' : 'PI'} number.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onDuplicateSameParty(proforma)}
                  className={`rounded-xl p-3 text-left text-white cursor-pointer ${
                    isAcquisition ? 'bg-[#0F3A3C] hover:bg-[#134B4E]' : 'bg-[#0F1E3D] hover:bg-[#1B3A6B]'
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    {isAcquisition ? 'Same Lead / Prospect' : 'Same Party'}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-slate-300 truncate">
                    {formatPartnerDisplayName(proforma.billToFirm)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateDifferentParty(proforma)}
                  className="rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 p-3 text-left text-blue-900 dark:text-blue-100 cursor-pointer"
                >
                  <div className="text-xs font-extrabold">
                    {isAcquisition ? 'Pick Different Lead' : 'Pick Different Party'}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-blue-700 dark:text-blue-300">
                    {isAcquisition
                      ? 'Opens Acquisition Lead Gate & keeps items'
                      : 'Opens Ledgers Party Gate & keeps items'}
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Acquisition Mark Sent / Accepted */}
          {subPane === 'sent_accepted' && isAcquisition && (
            <div className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                  Mark Lead Quote Sent or Accepted
                </h3>
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Back
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Update <strong>{proforma.proformaNumber}</strong> status and optionally advance{' '}
                <strong>{proforma.billToFirm}</strong> in the Acquisition Pipeline.
              </p>

              {proforma.leadId && linkedLead && linkedLead.stage !== 'Converted' && linkedLead.stage !== 'Lost' && (
                <div>
                  <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Optional: Advance Lead Stage (Currently: {linkedLead.stage})
                  </label>
                  <select
                    value={advanceStage}
                    onChange={(e) => setAdvanceStage(e.target.value as AcquisitionLeadAdvanceStage | '')}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">Keep current stage ({linkedLead.stage})</option>
                    <option value="Price List / Sample Kit Sent">Advance → Quote / Price List Sent</option>
                    <option value="Pitching & Negotiation">Advance → Pitching &amp; Negotiation</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmSentAccepted('Sent')}
                  className="h-10 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 px-4 text-xs font-extrabold text-sky-800 dark:text-sky-200 cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Updating...' : 'Mark as Sent'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmSentAccepted('Accepted')}
                  className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Updating...' : 'Mark as Accepted'}
                </button>
              </div>
            </div>
          )}

          {/* Mark Converted / Link Marg Bill No. */}
          {subPane === 'convert' && (
            <form onSubmit={handleConfirmConvert} className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
              <h3 className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                Link Final Marg ERP Bill &amp; Mark Converted
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Enter the generated Marg GST Invoice Number for <strong>{proforma.proformaNumber}</strong>.
              </p>
              <input
                autoFocus
                type="text"
                value={margBillNo}
                onChange={(e) => setMargBillNo(e.target.value)}
                placeholder="e.g., INV-2026-0842"
                className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm font-bold focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 text-xs font-bold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 text-xs font-extrabold text-white cursor-pointer"
                >
                  {busy ? 'Saving...' : 'Mark Converted'}
                </button>
              </div>
            </form>
          )}

          {/* Cancel Proforma (Audit-Safe Mandatory Reason) */}
          {subPane === 'cancel' && (
            <form onSubmit={handleConfirmCancel} className="space-y-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-4">
              <h3 className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                Cancel {proforma.proformaNumber} (Audit-Safe)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                The sequential {isAcquisition ? 'LPI' : 'PI'} number stays permanently in the Register for audit traceability. Please record why this quote is cancelled (minimum 5 characters).
              </p>
              <textarea
                autoFocus
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g., Rate revised / party delayed order"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs focus:border-amber-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 text-xs font-bold cursor-pointer"
                >
                  Keep Active
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-4 text-xs font-extrabold text-white cursor-pointer"
                >
                  {busy ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </form>
          )}

          {/* Super Admin Permanent Delete Confirmation */}
          {subPane === 'delete' && allowDelete && (
            <div className="space-y-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 p-4">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="size-5 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <h3 className="text-sm font-extrabold text-rose-900 dark:text-rose-200">
                    Permanent Delete Confirmation
                  </h3>
                  <p className="mt-1 text-xs text-rose-800 dark:text-rose-300">
                    Be careful! Permanently delete <strong>{proforma.proformaNumber}</strong>? This cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubPane('hub')}
                  className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-bold cursor-pointer"
                >
                  No, Keep It
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDelete()}
                  className="h-9 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-4 text-xs font-extrabold text-white cursor-pointer"
                >
                  {busy ? 'Deleting...' : 'Yes, Delete Permanently'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
