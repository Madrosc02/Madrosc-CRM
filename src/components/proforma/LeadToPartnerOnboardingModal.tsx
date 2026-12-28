import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  FileCheck2,
  MapPin,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Lead,
  LeadProforma,
  OnboardLeadAndConvertPayload,
  OnboardLeadAndConvertResult,
} from '../../types';
import { formatINR } from '../../lib/currencyFormat';
import {
  indianStates,
  indianStatesAndDistricts,
  resolveMasterStateName,
} from '../../data/indianStatesAndDistricts';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useAuth } from '../../contexts/AuthContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import { normalizeGstinCode } from '../../lib/leadsEngine';
import {
  canConvertProformaRecord,
  checkDistrictMonopolyConflicts,
  getIstTodayYmd,
} from '../../lib/proformaConversion';

interface LeadToPartnerOnboardingModalProps {
  isOpen: boolean;
  lead: Lead | null;
  availableProformas?: LeadProforma[];
  initialProforma?: LeadProforma | null;
  onClose: () => void;
  onConfirm: (payload: OnboardLeadAndConvertPayload) => Promise<OnboardLeadAndConvertResult>;
  onOpenNewPartnerInCrm?: (customerId: string) => void;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const LeadToPartnerOnboardingModal: React.FC<LeadToPartnerOnboardingModalProps> = ({
  isOpen,
  lead,
  availableProformas = [],
  initialProforma = null,
  onClose,
  onConfirm,
  onOpenNewPartnerInCrm,
}) => {
  const { customers, isDemoMode } = useApp();
  const { leads } = useLeads();
  const { user, userDisplayName, workspaceAccess } = useAuth();
  const { isSuperAdmin, isAdmin } = useUserPermissions();
  const { members: partnerExecs } = useTeamMembers({
    workspace: 'partner_crm',
    isDemoMode,
  });

  const convertibleProformas = useMemo(
    () => (availableProformas || []).filter((p) => canConvertProformaRecord(p)),
    [availableProformas],
  );

  // Section 0: Optional linked LPI Quote selection
  const [selectedProformaId, setSelectedProformaId] = useState<string>('');

  // Section A: Franchise Partner & Statutory KYC
  const [firmName, setFirmName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dl20bNumber, setDl20bNumber] = useState('');
  const [dl21bNumber, setDl21bNumber] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState] = useState('Uttar Pradesh');
  const [city, setCity] = useState('');

  // Section B: Monopoly Territory & Partner CRM Ownership
  const [isMonopoly, setIsMonopoly] = useState(true);
  const [pickerState, setPickerState] = useState('Uttar Pradesh');
  const [pickerDistrict, setPickerDistrict] = useState('');
  const [monopolyDistricts, setMonopolyDistricts] = useState<Array<{ state: string; district: string }>>([]);
  const [assignedExecutiveId, setAssignedExecutiveId] = useState('');
  const [assignedExecutiveName, setAssignedExecutiveName] = useState('');
  const [overrideConflict, setOverrideConflict] = useState(false);

  // Section C: First Order / Proforma Sale Booking
  const [saleDate, setSaleDate] = useState(getIstTodayYmd());
  const [margBillNo, setMargBillNo] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<OnboardLeadAndConvertResult | null>(null);

  useEffect(() => {
    if (!isOpen || !lead) return;

    const initialPf =
      (initialProforma && canConvertProformaRecord(initialProforma) ? initialProforma : null) ||
      convertibleProformas[0] ||
      null;
    setSelectedProformaId(initialPf ? initialPf.id : '');

    const resolvedSt = resolveMasterStateName(lead.state) || 'Uttar Pradesh';
    const districtList = indianStatesAndDistricts[resolvedSt] || [];
    const matchedDistrict =
      districtList.find(
        (d) =>
          lead.district &&
          d.toLowerCase().replace(/[^a-z0-9]/g, '') ===
            lead.district.toLowerCase().replace(/[^a-z0-9]/g, ''),
      ) ||
      districtList.find(
        (d) =>
          lead.district && d.toLowerCase().includes(lead.district.toLowerCase().trim()),
      ) ||
      '';

    setFirmName(initialPf?.billToFirm || lead.firmName || '');
    setContactName(lead.contactPerson || '');
    setPhone(lead.phoneNormalized || '');
    setEmail(lead.email || '');
    setDl20bNumber(lead.dl20bNumber || '');
    setDl21bNumber(lead.dl21bNumber || '');
    setGstin(initialPf?.billToGstin || lead.gstin || '');
    setAddress(initialPf?.billToAddress || '');
    setState(resolvedSt);
    setCity(lead.cityTown || lead.district || matchedDistrict || '');

    setIsMonopoly(lead.territoryLockType !== 'Open');
    setPickerState(resolvedSt);
    setPickerDistrict(matchedDistrict || districtList[0] || '');
    setMonopolyDistricts(
      matchedDistrict
        ? [{ state: resolvedSt, district: matchedDistrict }]
        : lead.district
          ? [{ state: resolvedSt, district: lead.district }]
          : [],
    );

    const defaultExec =
      partnerExecs.find(
        (m) =>
          m.displayName.toLowerCase() === (lead.assignedTo || '').toLowerCase() ||
          m.email.toLowerCase() === (user?.email || '').toLowerCase(),
      ) ||
      partnerExecs[0] ||
      null;
    setAssignedExecutiveId(defaultExec?.userId || user?.id || '');
    setAssignedExecutiveName(
      defaultExec?.displayName ||
        lead.allocatedCrmExecutive ||
        lead.assignedTo ||
        userDisplayName ||
        user?.email?.split('@')[0] ||
        'Partner Executive',
    );
    setOverrideConflict(false);
    setSaleDate(getIstTodayYmd());
    setMargBillNo('');
    setSubmitting(false);
    setError('');
    setResult(null);
  }, [isOpen, lead, initialProforma, convertibleProformas, partnerExecs, user, userDisplayName]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!submitting) onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, submitting, onClose]);

  const activeProforma = useMemo(() => {
    if (!selectedProformaId) return null;
    if (initialProforma && initialProforma.id === selectedProformaId) return initialProforma;
    return convertibleProformas.find((p) => p.id === selectedProformaId) || null;
  }, [selectedProformaId, initialProforma, convertibleProformas]);

  const pickerDistrictOptions = useMemo(
    () => indianStatesAndDistricts[pickerState] || [],
    [pickerState],
  );

  const conflictSummary = useMemo(
    () =>
      checkDistrictMonopolyConflicts({
        selectedDistricts:
          monopolyDistricts.length > 0
            ? monopolyDistricts
            : city.trim()
              ? [{ state, district: city.trim() }]
              : [],
        isMonopoly,
        customers,
        leads,
        excludeLeadId: lead?.id,
      }),
    [monopolyDistricts, city, state, isMonopoly, customers, leads, lead?.id],
  );

  if (!isOpen || !lead) return null;

  const canOverrideConflict = isSuperAdmin || isAdmin;
  const canSwitchToPartnerCrm = workspaceAccess === 'both' || workspaceAccess === 'partner_crm';
  const normalizedGstin = normalizeGstinCode(gstin);
  const gstinInvalid =
    normalizedGstin.length > 0 && !GSTIN_REGEX.test(normalizedGstin);

  const validProformaItems = activeProforma
    ? (activeProforma.items || []).filter((it) => (Number(it.qty) || 0) > 0)
    : [];

  const handleAddDistrict = () => {
    const cleanDist = pickerDistrict.trim();
    if (!pickerState || !cleanDist) return;
    setMonopolyDistricts((prev) => {
      if (
        prev.some(
          (d) =>
            d.state.toLowerCase() === pickerState.toLowerCase() &&
            d.district.toLowerCase() === cleanDist.toLowerCase(),
        )
      ) {
        return prev;
      }
      return [...prev, { state: pickerState, district: cleanDist }];
    });
  };

  const handleRemoveDistrict = (idx: number) => {
    setMonopolyDistricts((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firmName.trim() || !contactName.trim() || !phone.trim() || !state.trim()) {
      setError('Firm Name, Contact Person, Phone, and State are mandatory.');
      return;
    }
    if (gstinInvalid) {
      setError('Enter a valid 15-character GSTIN or leave it blank.');
      return;
    }
    if (isMonopoly && monopolyDistricts.length === 0 && !city.trim()) {
      setError('Select at least one district for Monopoly Exclusive assignment.');
      return;
    }
    if (conflictSummary.hasConflict && !(canOverrideConflict && overrideConflict)) {
      setError(
        `Monopoly conflict detected on ${conflictSummary.conflicts[0].district}. Resolve the district conflict${canOverrideConflict ? ' or enable Admin Override' : ''}.`,
      );
      return;
    }
    if (!assignedExecutiveName.trim()) {
      setError('Please select a Partner CRM Executive.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const effectiveDistricts =
        monopolyDistricts.length > 0
          ? monopolyDistricts
          : city.trim()
            ? [{ state: state.trim(), district: city.trim() }]
            : [];
      const res = await onConfirm({
        leadId: lead.id,
        proformaId: activeProforma ? activeProforma.id : null,
        firmName: firmName.trim(),
        contactName: contactName.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        address: address.trim() || null,
        city: city.trim() || effectiveDistricts[0]?.district || null,
        state: state.trim(),
        dl20bNumber: dl20bNumber.trim() || null,
        dl21bNumber: dl21bNumber.trim() || null,
        gstin: normalizedGstin || null,
        isMonopoly,
        monopolyDistricts: effectiveDistricts,
        assignedExecutiveId: assignedExecutiveId || null,
        assignedExecutiveName: assignedExecutiveName.trim(),
        saleDate: saleDate || getIstTodayYmd(),
        margBillNo: margBillNo.trim() || null,
        overrideConflict: canOverrideConflict && overrideConflict,
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to onboard Lead into Partner CRM.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-[2px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Executive Header */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0A2E2E] via-[#0F3A3C] to-[#134E4A] px-5 py-4 text-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 border border-emerald-300/40">
              <UserCheck className="size-5 text-emerald-200" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                  {activeProforma ? 'Convert Proforma to Sale & Onboard Partner' : 'Onboard Lead to Partner CRM'}
                </h2>
                <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-emerald-200">
                  {lead.leadCode}
                </span>
                {activeProforma && (
                  <span className="rounded bg-emerald-400/25 border border-emerald-300/40 px-2 py-0.5 font-mono text-[10.5px] font-bold text-emerald-100">
                    {activeProforma.proformaNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-emerald-100/85 truncate">
                Creates Franchise Partner KYC &amp; Territory Lock{activeProforma ? ' + Books First Sale into Ledger & SKU Velocity' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Success View */}
        {result ? (
          <div className="p-6 space-y-4">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/75 dark:bg-emerald-950/35 p-5 flex items-start gap-3">
              <CheckCircle2 className="size-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <div className="text-base font-extrabold text-emerald-950 dark:text-emerald-100">
                  {firmName} Onboarded to Partner CRM ✓
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  Lead <strong>{lead.leadCode}</strong> marked <strong>Converted</strong> and transferred to{' '}
                  <strong>{assignedExecutiveName}</strong> under{' '}
                  <strong>{isMonopoly ? 'Monopoly Exclusive' : 'Non-Monopoly'}</strong> territory rights.
                </p>
                {result.proformaNo && (
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-100">
                    Opening Sale Booked: <strong>{result.proformaNo}</strong> ·{' '}
                    <strong>{formatINR(result.grandTotal)}</strong> ({result.skuCount} SKUs) recorded on Party Ledger &amp; Product Velocity as{' '}
                    <span className="font-mono">{result.invoiceNo}</span>
                    {result.isProvisional ? ' (Provisional CRM Sale)' : ''}.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {canSwitchToPartnerCrm ? 'Stay in Acquisition' : 'Back to Acquisition Call Mode'}
              </button>
              {canSwitchToPartnerCrm && onOpenNewPartnerInCrm && result.customerId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenNewPartnerInCrm(result.customerId);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm cursor-pointer"
                >
                  Open New Partner in CRM
                  <ArrowRight className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5">
            {/* Quote Linkage Switcher */}
            {(convertibleProformas.length > 0 || initialProforma) && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  <FileCheck2 className="size-4 text-emerald-600" />
                  <span>Attach Acquisition Quote (LPI) to Book First Order:</span>
                </div>
                <select
                  value={selectedProformaId}
                  onChange={(e) => setSelectedProformaId(e.target.value)}
                  className="h-8 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
                >
                  <option value="">Onboard Without Proforma (KYC Only)</option>
                  {convertibleProformas.map((pf) => (
                    <option key={pf.id} value={pf.id}>
                      {pf.proformaNumber} · {pf.items.length} SKUs · {formatINR(pf.grandTotal)}
                    </option>
                  ))}
                  {initialProforma &&
                    !convertibleProformas.some((p) => p.id === initialProforma.id) &&
                    canConvertProformaRecord(initialProforma) && (
                      <option value={initialProforma.id}>
                        {initialProforma.proformaNumber} · {initialProforma.items.length} SKUs ·{' '}
                        {formatINR(initialProforma.grandTotal)}
                      </option>
                    )}
                </select>
              </div>
            )}

            {/* SECTION A: Franchise Partner & Statutory KYC */}
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <Building2 className="size-3.5 text-emerald-600" />
                  Section A · Franchise Partner &amp; Statutory KYC
                </h3>
                {(!dl20bNumber.trim() || !dl21bNumber.trim()) && (
                  <span className="rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                    DL 20B / 21B Recommended for PCD Billing
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="sm:col-span-2 lg:col-span-1">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Firm Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={firmName}
                    onChange={(e) => setFirmName(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Contact Person *
                  </label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Phone / WhatsApp *
                  </label>
                  <input
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs font-semibold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Drug License 20B
                  </label>
                  <input
                    type="text"
                    value={dl20bNumber}
                    onChange={(e) => setDl20bNumber(e.target.value)}
                    placeholder="e.g. UP-20B-2024-8841"
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Drug License 21B
                  </label>
                  <input
                    type="text"
                    value={dl21bNumber}
                    onChange={(e) => setDl21bNumber(e.target.value)}
                    placeholder="e.g. UP-21B-2024-8842"
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    GSTIN (Optional · 15 chars)
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="e.g. 09AABCU9603R1ZM"
                    className={`h-9 w-full rounded-xl border px-3 font-mono text-xs uppercase text-slate-900 dark:text-white bg-white dark:bg-slate-950 ${
                      gstinInvalid
                        ? 'border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {gstinInvalid && (
                    <span className="mt-0.5 block text-[10px] font-semibold text-rose-600">
                      Invalid 15-char GSTIN format
                    </span>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    State *
                  </label>
                  <select
                    required
                    value={state}
                    onChange={(e) => {
                      setState(e.target.value);
                      setPickerState(e.target.value);
                    }}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {indianStates.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Primary City / District
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Shahjahanpur"
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="accounts@partner.in"
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Full Billing Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Shop / Godown No., Wholesale Market, Landmark, Pincode"
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* SECTION B: Monopoly Territory & Partner CRM Ownership */}
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <MapPin className="size-3.5 text-emerald-600" />
                  Section B · Monopoly Territory &amp; Partner CRM Ownership
                </h3>
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setIsMonopoly(true)}
                    className={`rounded-lg px-3 py-1 transition-colors cursor-pointer ${
                      isMonopoly
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Monopoly Exclusive
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMonopoly(false)}
                    className={`rounded-lg px-3 py-1 transition-colors cursor-pointer ${
                      !isMonopoly
                        ? 'bg-slate-700 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Non-Monopoly / Shared
                  </button>
                </div>
              </div>

              {/* District Multi-Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    State (District Picker)
                  </label>
                  <select
                    value={pickerState}
                    onChange={(e) => {
                      const nextSt = e.target.value;
                      setPickerState(nextSt);
                      setPickerDistrict((indianStatesAndDistricts[nextSt] || [])[0] || '');
                    }}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {indianStates.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    District (Official 785-District Master)
                  </label>
                  <select
                    value={pickerDistrict}
                    onChange={(e) => setPickerDistrict(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {pickerDistrictOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    onClick={handleAddDistrict}
                    className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-xl border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    Add District
                  </button>
                </div>
              </div>

              {monopolyDistricts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {monopolyDistricts.map((item, idx) => (
                    <span
                      key={`${item.state}-${item.district}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-bold text-emerald-900 dark:text-emerald-100"
                    >
                      <span>
                        {item.district}, {item.state}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDistrict(idx)}
                        className="rounded-full p-0.5 hover:bg-emerald-200 dark:hover:bg-emerald-800 cursor-pointer"
                        aria-label={`Remove ${item.district}`}
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Live Monopoly Conflict Guard */}
              {isMonopoly && conflictSummary.hasConflict ? (
                <div className="rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 p-3 space-y-2">
                  <div className="flex items-start gap-2 text-xs font-bold text-rose-800 dark:text-rose-200">
                    <ShieldAlert className="size-4 shrink-0 mt-0.5 text-rose-600" />
                    <div className="space-y-0.5">
                      {conflictSummary.conflicts.map((c, idx) => (
                        <div key={`${c.district}-${idx}`}>
                          Conflict: <strong>{c.district}, {c.state}</strong> is already locked by{' '}
                          <strong>{c.holderName}</strong>.
                        </div>
                      ))}
                    </div>
                  </div>
                  {canOverrideConflict && (
                    <label className="flex items-center gap-2 text-[11px] font-bold text-rose-900 dark:text-rose-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={overrideConflict}
                        onChange={(e) => setOverrideConflict(e.target.checked)}
                        className="rounded border-rose-400"
                      />
                      Admin Override: Allow appointment despite existing territory holder
                    </label>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="size-3.5 shrink-0" />
                  <span>
                    {isMonopoly
                      ? 'No monopoly conflicts detected on selected territory.'
                      : 'Non-Monopoly / Shared territory selected — no exclusive lock conflicts.'}
                  </span>
                </div>
              )}

              {/* Partner CRM Executive Assignment */}
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Assign Partner CRM Executive *
                </label>
                <select
                  value={assignedExecutiveName}
                  onChange={(e) => {
                    const name = e.target.value;
                    setAssignedExecutiveName(name);
                    const hit = partnerExecs.find((m) => m.displayName === name);
                    setAssignedExecutiveId(hit?.userId || '');
                  }}
                  className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  {partnerExecs.length === 0 && (
                    <option value={assignedExecutiveName}>{assignedExecutiveName || 'Executive'}</option>
                  )}
                  {partnerExecs.map((m) => (
                    <option key={m.userId} value={m.displayName}>
                      {m.displayName} ({m.enterpriseRole.replace(/_/g, ' ')})
                    </option>
                  ))}
                  {assignedExecutiveName &&
                    partnerExecs.length > 0 &&
                    !partnerExecs.some((m) => m.displayName === assignedExecutiveName) && (
                      <option value={assignedExecutiveName}>{assignedExecutiveName}</option>
                    )}
                </select>
              </div>
            </div>

            {/* SECTION C: First Order / Proforma Sale Booking */}
            {activeProforma && (
              <div className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                    <TrendingUp className="size-3.5 text-emerald-600" />
                    Section C · Opening Order / Proforma Sale Booking ({activeProforma.proformaNumber})
                  </h3>
                  <div className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {formatINR(activeProforma.grandTotal)} · {validProformaItems.length} SKUs
                  </div>
                </div>

                <div className="max-h-32 overflow-y-auto rounded-lg border border-emerald-200/80 dark:border-emerald-800/60 bg-white dark:bg-slate-950 divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                  {validProformaItems.map((it, idx) => (
                    <div
                      key={`${it.productId || it.brandName}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {it.brandName}{' '}
                        <span className="font-normal text-slate-500">
                          (MRP ₹{Number(it.mrp || 0).toFixed(2)})
                        </span>
                      </span>
                      <span className="shrink-0 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {it.qty}
                        {Number(it.freeQty) > 0 ? `+${it.freeQty} Free` : ''} @ ₹
                        {Number(it.appliedRate || it.standardRate || 0).toFixed(2)} ={' '}
                        <strong className="text-slate-900 dark:text-white">
                          {formatINR(it.lineTotal)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      <Calendar className="size-3.5 text-emerald-600" />
                      First Sale Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={saleDate}
                      onChange={(e) => setSaleDate(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      <Receipt className="size-3.5 text-emerald-600" />
                      Marg ERP Bill / Invoice No.
                    </label>
                    <input
                      type="text"
                      value={margBillNo}
                      onChange={(e) => setMargBillNo(e.target.value)}
                      placeholder="Optional (leave blank if Provisional)"
                      className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel (Esc)
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  gstinInvalid ||
                  (isMonopoly && conflictSummary.hasConflict && !(canOverrideConflict && overrideConflict))
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-5 text-xs font-extrabold text-white shadow-sm cursor-pointer"
              >
                <UserCheck className="size-3.5" />
                {submitting
                  ? 'Onboarding & Booking...'
                  : activeProforma
                    ? 'Onboard Partner & Book LPI Sale'
                    : 'Confirm Partner Onboarding'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
