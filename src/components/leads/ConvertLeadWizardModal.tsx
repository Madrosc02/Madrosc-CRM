import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { LEAD_EXECUTIVES, normalizeGstinCode } from '../../lib/leadsEngine';
import { isValidGstin } from '../../lib/partnerMetadata';
import { formatINR } from '../../lib/currencyFormat';
import type { Lead, MonopolyStatus } from '../../types';
import { TerritoryStatusPill } from './TerritoryStatusPill';
import Spinner from '../ui/Spinner';

interface ConvertLeadWizardModalProps {
  lead: Lead | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ConvertLeadWizardModal: React.FC<ConvertLeadWizardModalProps> = ({
  lead,
  isOpen,
  onClose,
}) => {
  const navigate = useNavigate();
  const { enterpriseRole, workspaceAccess, selectWorkspace } = useAuth();
  const { getDistrictAvailability, convertLeadToClient } = useLeads();
  const { addToast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [gstin, setGstin] = useState('');
  const [dl20bNumber, setDl20bNumber] = useState('');
  const [dl20bExpiry, setDl20bExpiry] = useState('');
  const [dl21bNumber, setDl21bNumber] = useState('');
  const [dl21bExpiry, setDl21bExpiry] = useState('');
  const [adminOverride, setAdminOverride] = useState(false);

  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [territoryLockType, setTerritoryLockType] = useState<MonopolyStatus>('Monopoly');
  const [creditLimit, setCreditLimit] = useState('300000');
  const [creditDays, setCreditDays] = useState('30');
  const [paymentTerms, setPaymentTerms] = useState('NEFT');
  const [allocatedExec, setAllocatedExec] = useState<string>(LEAD_EXECUTIVES[0]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [conversionSuccess, setConversionSuccess] = useState<{
    clientId: string;
    allocatedCrmExecutive: string;
  } | null>(null);

  const isSuperAdmin = enterpriseRole === 'super_admin';

  useEffect(() => {
    if (lead && isOpen) {
      setStep(1);
      setGstin(lead.gstin || '');
      setDl20bNumber(lead.dl20bNumber || '');
      setDl20bExpiry(lead.dl20bExpiry || '');
      setDl21bNumber(lead.dl21bNumber || '');
      setDl21bExpiry(lead.dl21bExpiry || '');
      setAdminOverride(false);
      setState(lead.state || '');
      setDistrict(lead.district || '');
      setTerritoryLockType(lead.territoryLockType || 'Monopoly');
      setCreditLimit('300000');
      setCreditDays('30');
      setPaymentTerms('NEFT');
      setAllocatedExec(
        LEAD_EXECUTIVES.includes(lead.assignedTo as any) ? lead.assignedTo : LEAD_EXECUTIVES[0],
      );
      setConversionSuccess(null);
    }
  }, [lead, isOpen]);

  const districts = useMemo(
    () => (state && indianStatesAndDistricts[state] ? [...indianStatesAndDistricts[state]].sort() : []),
    [state],
  );

  const availability = useMemo(
    () => (state && district ? getDistrictAvailability(state, district) : null),
    [getDistrictAvailability, state, district],
  );

  // Blocked from Monopoly ONLY if an active Client holds Monopoly OR another Lead (not this lead) holds Monopoly Reserved
  const monopolyBlockedReason = useMemo(() => {
    if (!availability || territoryLockType !== 'Monopoly') return null;
    if (availability.availabilityStatus === 'Locked') {
      return `Blocked: ${availability.lockedByName} already holds active Monopoly rights in ${district}, ${state}. Switch to Non-Monopoly.`;
    }
    if (
      availability.availabilityStatus === 'Monopoly Reserved' &&
      lead &&
      availability.lockedByName !== lead.firmName
    ) {
      return `Blocked: Another lead (${availability.lockedByName} · ${availability.assignedTo}) holds an active Monopoly reservation in ${district}, ${state}.`;
    }
    return null;
  }, [availability, territoryLockType, district, state, lead]);

  if (!isOpen || !lead) return null;

  const cleanGstin = normalizeGstinCode(gstin);
  const step1Valid =
    adminOverride ||
    (lead.firmNameConfirmed !== false &&
      isValidGstin(cleanGstin) &&
      dl20bNumber.trim().length > 0 &&
      dl21bNumber.trim().length > 0);

  const step2Valid =
    lead.firmNameConfirmed !== false &&
    Boolean(state && district && allocatedExec) &&
    !monopolyBlockedReason;

  const handlePromote = async () => {
    if (!step2Valid || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await convertLeadToClient({
        leadId: lead.id,
        gstin: cleanGstin,
        dl20bNumber: dl20bNumber.trim(),
        dl20bExpiry: dl20bExpiry || '2028-03-31',
        dl21bNumber: dl21bNumber.trim(),
        dl21bExpiry: dl21bExpiry || '2028-03-31',
        state,
        district,
        territoryLockType,
        creditLimit: Number(creditLimit) || 300000,
        creditDays: Number(creditDays) || 30,
        paymentTerms,
        allocatedCrmExecutive: allocatedExec,
        adminOverride,
      });
      setConversionSuccess({
        clientId: res.clientId,
        allocatedCrmExecutive: res.allocatedCrmExecutive,
      });
      addToast(
        `${lead.firmName} promoted to Franchise Partner & handed over to ${res.allocatedCrmExecutive}!`,
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Conversion failed', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">Convert &amp; Onboard Franchise Partner</h2>
            <p className="text-xs text-muted-foreground">
              {lead.firmName} ({lead.leadCode}) · Atomic Handover to Partner CRM
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {(lead.firmNameConfirmed === false || !lead.state || !lead.district || lead.locationConfirmed === false) && !conversionSuccess && (
          <div className="mx-6 mt-4 flex items-start gap-2 rounded-xl border border-amber-400/60 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-bold">Complete unconfirmed lead details before converting</p>
              <p className="mt-0.5">
                {lead.firmNameConfirmed === false
                  ? 'Confirm the real Firm Name in Acquisition Call Mode / Edit Lead before creating a Partner CRM account. '
                  : ''}
                {!state || !district
                  ? 'Select a valid State and District in Step 2 before promoting this lead.'
                  : ''}
              </p>
            </div>
          </div>
        )}

        {conversionSuccess ? (
          <div className="p-8 text-center space-y-5">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xl font-bold text-foreground">Franchise Partner Onboarded!</h3>
              <p className="text-sm text-muted-foreground">
                <strong>{lead.firmName}</strong> has been promoted to Partner CRM ({territoryLockType} · {district}, {state}) and handed over to{' '}
                <strong>{conversionSuccess.allocatedCrmExecutive}</strong> with a welcome follow-up task.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {workspaceAccess === 'both' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    selectWorkspace('partner_crm');
                    navigate('/clients');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  <ArrowLeftRight className="size-4" />
                  Open in Partner CRM
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                Close &amp; Return to Acquisition
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Stepper */}
            <div className="grid grid-cols-3 border-b border-border bg-muted/20 text-xs font-semibold">
              {[
                { num: 1, label: '1. Compliance & DL Gate' },
                { num: 2, label: '2. Territory & Handover' },
                { num: 3, label: '3. Review & Promote' },
              ].map((s) => (
                <div
                  key={s.num}
                  className={`px-4 py-2.5 text-center border-b-2 transition-colors ${
                    step === s.num
                      ? 'border-primary text-primary bg-info-soft/40'
                      : step > s.num
                      ? 'border-emerald-500 text-emerald-700 dark:text-emerald-400'
                      : 'border-transparent text-muted-foreground'
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>

            <div className="p-6 space-y-4 max-h-[68vh] overflow-y-auto">
              {step === 1 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground">
                    Statutory GSTIN (15-char) and Drug License Form 20B &amp; 21B are mandatory before activating partner billing.
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                      GSTIN (15-Character) *
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="06AABCB4512K1Z9"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono uppercase text-foreground"
                    />
                    {cleanGstin && !isValidGstin(cleanGstin) && (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                        Enter a valid 15-character Indian GSTIN (e.g., 06AABCB4512K1Z9).
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        DL Form 20B Number *
                      </label>
                      <input
                        type="text"
                        value={dl20bNumber}
                        onChange={(e) => setDl20bNumber(e.target.value)}
                        placeholder="HR-KNL-20B-4412"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Form 20B Expiry Date
                      </label>
                      <input
                        type="date"
                        value={dl20bExpiry}
                        onChange={(e) => setDl20bExpiry(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        DL Form 21B Number *
                      </label>
                      <input
                        type="text"
                        value={dl21bNumber}
                        onChange={(e) => setDl21bNumber(e.target.value)}
                        placeholder="HR-KNL-21B-4413"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Form 21B Expiry Date
                      </label>
                      <input
                        type="date"
                        value={dl21bExpiry}
                        onChange={(e) => setDl21bExpiry(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                      />
                    </div>
                  </div>

                  {isSuperAdmin && (
                    <label className="flex items-center gap-2 rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={adminOverride}
                        onChange={(e) => setAdminOverride(e.target.checked)}
                        className="rounded"
                      />
                      <span>
                        <strong>Super Admin Compliance Override:</strong> Allow onboarding with pending GSTIN / DL documents (logged in Audit Trail).
                      </span>
                    </label>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">State / UT *</label>
                      <select
                        value={state}
                        onChange={(e) => {
                          setState(e.target.value);
                          setDistrict('');
                        }}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                      >
                        <option value="">Select State</option>
                        {indianStates.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">District *</label>
                      <select
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                      >
                        <option value="">Select District</option>
                        {districts.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {availability && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
                      <span className="font-medium text-foreground">Live District Status:</span>
                      <TerritoryStatusPill availability={availability} />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Territory Lock Type *
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['Monopoly', 'Non-Monopoly'] as const).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setTerritoryLockType(type)}
                          className={`rounded-lg border px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                            territoryLockType === type
                              ? type === 'Monopoly'
                                ? 'border-purple-600 bg-purple-600 text-white'
                                : 'border-teal-600 bg-teal-600 text-white'
                              : 'border-border bg-background text-foreground hover:bg-muted'
                          }`}
                        >
                          {type}
                        </button>
                      ))}
                    </div>
                  </div>

                  {monopolyBlockedReason && (
                    <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 flex items-start gap-2">
                      <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{monopolyBlockedReason}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Opening Credit Limit (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={25000}
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Credit Days
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={90}
                        value={creditDays}
                        onChange={(e) => setCreditDays(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Payment Terms
                      </label>
                      <select
                        value={paymentTerms}
                        onChange={(e) => setPaymentTerms(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                      >
                        <option value="NEFT">NEFT / RTGS</option>
                        <option value="Advance">100% Advance</option>
                        <option value="UPI">UPI</option>
                        <option value="PDC">Post-Dated Cheque (PDC)</option>
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-primary/30 bg-info-soft/40 p-3.5">
                    <label className="mb-1.5 block text-xs font-bold text-foreground">
                      Allocate to Partner CRM Executive *
                    </label>
                    <select
                      required
                      value={allocatedExec}
                      onChange={(e) => setAllocatedExec(e.target.value)}
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-semibold text-foreground"
                    >
                      {LEAD_EXECUTIVES.map((exec) => (
                        <option key={exec} value={exec}>
                          {exec}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Creates a high-priority &ldquo;New Partner Onboarded — Welcome Call &amp; First Order Setup&rdquo; alert in {allocatedExec}&apos;s Partner CRM Dashboard.
                    </p>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4 text-xs">
                  <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-foreground">{lead.firmName}</span>
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        {territoryLockType}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 text-muted-foreground">
                      <div>
                        <strong className="text-foreground">Territory:</strong> {district}, {state}
                      </div>
                      <div>
                        <strong className="text-foreground">GSTIN:</strong> {cleanGstin || 'Admin Override'}
                      </div>
                      <div>
                        <strong className="text-foreground">DL 20B / 21B:</strong> {dl20bNumber || 'Override'} / {dl21bNumber || 'Override'}
                      </div>
                      <div>
                        <strong className="text-foreground">Credit Limit:</strong> {formatINR(Number(creditLimit) || 0)} ({creditDays}d {paymentTerms})
                      </div>
                      <div>
                        <strong className="text-foreground">Converted By:</strong> {lead.assignedTo}
                      </div>
                      <div>
                        <strong className="text-foreground">Partner CRM Exec:</strong> {allocatedExec}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 rounded-lg border border-border px-3.5 py-2.5 text-muted-foreground">
                    <Lock className="size-4 shrink-0 text-primary" />
                    <span>
                      Promoting locks <strong>{lead.leadCode}</strong> as read-only (<code>Converted</code>), copies activity history to Partner CRM, and logs an immutable Audit entry.
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border bg-muted/40 px-6 py-4">
              <button
                type="button"
                onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2) : onClose())}
                className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                {step > 1 ? 'Back' : 'Cancel'}
              </button>

              {step < 3 ? (
                <button
                  type="button"
                  disabled={step === 1 ? !step1Valid : !step2Valid}
                  onClick={() => setStep((s) => (s + 1) as 2 | 3)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
                >
                  Next
                  <ArrowRight className="size-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handlePromote}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? <Spinner className="size-4" /> : <ShieldCheck className="size-4" />}
                  Confirm &amp; Promote Partner
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
