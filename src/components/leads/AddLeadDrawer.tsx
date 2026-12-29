import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, GitMerge, ShieldAlert, X } from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { useLeads } from '../../contexts/LeadsContext';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import {
  LEAD_BUSINESS_PROFILES,
  LEAD_LICENSE_READINESS,
  LEAD_SEGMENTS,
  normalizeGstinCode,
  normalizeIndianPhone,
} from '../../lib/leadsEngine';
import { SmartLeadSourcePicker } from './SmartLeadSourcePicker';
import { isValidGstin } from '../../lib/partnerMetadata';
import { cleanIndianLeadPhone } from '../../utils/phoneSanitizer';
import type {
  LeadBusinessProfile,
  LeadDuplicateMatch,
  LeadLicenseReadiness,
  LeadSource,
} from '../../types';
import { TerritoryStatusPill } from './TerritoryStatusPill';
import { DuplicateMergeModal } from './DuplicateMergeModal';
import Spinner from '../ui/Spinner';

interface AddLeadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenExistingLead?: (leadId: string) => void;
}

export const AddLeadDrawer: React.FC<AddLeadDrawerProps> = ({
  isOpen,
  onClose,
  onOpenExistingLead,
}) => {
  const { leads, addLead, checkDuplicate, getDistrictAvailability } = useLeads();
  const { isDemoMode } = useApp();
  const { userDisplayName } = useAuth();
  const { addToast } = useToast();
  const { memberNames } = useTeamMembers({ workspace: 'leads_acquisition', isDemoMode });

  const [firmName, setFirmName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [cityTown, setCityTown] = useState('');
  const [source, setSource] = useState<LeadSource>('Meta Ads');
  const [campaignName, setCampaignName] = useState('');
  const [businessProfile, setBusinessProfile] = useState<LeadBusinessProfile>('Prospect · Wholesale Medical');
  const [licenseReadiness, setLicenseReadiness] = useState<LeadLicenseReadiness>('Applied / Under Process');
  const [gstin, setGstin] = useState('');
  const [expectedOrder, setExpectedOrder] = useState('100000');
  const [segments, setSegments] = useState<string[]>(['General', 'Gastro']);
  const [assignedTo, setAssignedTo] = useState<string>('');
  const execChoices = useMemo(
    () => Array.from(new Set([...memberNames, userDisplayName, 'Unassigned'].filter(Boolean) as string[])),
    [memberNames, userDisplayName],
  );
  useEffect(() => {
    if (!assignedTo && execChoices.length > 0) {
      setAssignedTo(userDisplayName || execChoices[0]);
    }
  }, [assignedTo, execChoices, userDisplayName]);

  const [dupMatch, setDupMatch] = useState<LeadDuplicateMatch>({ matchType: 'NONE' });
  const [isCheckingDup, setIsCheckingDup] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);

  const matchedExistingLead = useMemo(
    () =>
      dupMatch.matchType === 'LEAD' && dupMatch.id
        ? leads.find((l) => l.id === dupMatch.id) || null
        : null,
    [dupMatch, leads],
  );

  const districts = useMemo(
    () => (state && indianStatesAndDistricts[state] ? [...indianStatesAndDistricts[state]].sort() : []),
    [state],
  );

  const availability = useMemo(
    () => (state && district ? getDistrictAvailability(state, district) : null),
    [getDistrictAvailability, state, district],
  );

  // Live cross-table deduplication as user types Phone or GSTIN
  useEffect(() => {
    if (!isOpen) return;
    const normPhone = normalizeIndianPhone(phone);
    const normGstin = normalizeGstinCode(gstin);
    if (normPhone.length < 10 && normGstin.length < 15) {
      setDupMatch({ matchType: 'NONE' });
      return;
    }

    let cancelled = false;
    setIsCheckingDup(true);
    const timer = setTimeout(() => {
      checkDuplicate(normPhone, normGstin)
        .then((res) => {
          if (!cancelled) setDupMatch(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsCheckingDup(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, phone, gstin, checkDuplicate]);

  if (!isOpen) return null;

  const toggleSegment = (seg: string) => {
    setSegments((prev) => (prev.includes(seg) ? prev.filter((s) => s !== seg) : [...prev, seg]));
  };

  const resetForm = () => {
    setFirmName('');
    setContactPerson('');
    setPhone('');
    setAlternatePhone('');
    setEmail('');
    setState('');
    setDistrict('');
    setCityTown('');
    setCampaignName('');
    setGstin('');
    setExpectedOrder('100000');
    setSegments(['General', 'Gastro']);
    setDupMatch({ matchType: 'NONE' });
  };

  const handlePhonePaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    field: 'primary' | 'alternate',
  ) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;
    const cleaned = cleanIndianLeadPhone(pasted);
    if (cleaned.isValid && cleaned.primaryPhone) {
      e.preventDefault();
      if (field === 'primary') {
        setPhone(cleaned.primaryPhone);
        if (cleaned.alternatePhone && !alternatePhone.trim()) {
          setAlternatePhone(cleaned.alternatePhone);
        }
      } else {
        setAlternatePhone(cleaned.primaryPhone);
      }
    }
  };

  const handlePhoneBlur = (field: 'primary' | 'alternate') => {
    const raw = field === 'primary' ? phone : alternatePhone;
    if (!raw.trim()) return;
    const cleaned = cleanIndianLeadPhone(raw);
    if (cleaned.isValid && cleaned.primaryPhone && cleaned.wasAutoCleaned) {
      if (field === 'primary') {
        setPhone(cleaned.primaryPhone);
        if (cleaned.alternatePhone && !alternatePhone.trim()) {
          setAlternatePhone(cleaned.alternatePhone);
        }
      } else {
        setAlternatePhone(cleaned.primaryPhone);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPrimary = cleanIndianLeadPhone(phone);
    if (!firmName.trim() || !contactPerson.trim()) {
      addToast('Firm Name and Contact Person are required.', 'error');
      return;
    }
    if (!cleanedPrimary.isValid || !cleanedPrimary.primaryPhone) {
      addToast(
        cleanedPrimary.errorReason || 'Please enter a valid 10-digit Indian mobile number.',
        'error',
      );
      return;
    }
    const normPhone = cleanedPrimary.primaryPhone;
    const cleanedAlt = alternatePhone.trim()
      ? cleanIndianLeadPhone(alternatePhone)
      : null;
    if (cleanedAlt && !cleanedAlt.isValid) {
      addToast(
        cleanedAlt.errorReason || 'Alternate phone must be a valid 10-digit Indian mobile number.',
        'error',
      );
      return;
    }
    const normAlt = cleanedAlt?.primaryPhone || cleanedPrimary.alternatePhone || undefined;
    if (!state || !district) {
      addToast('Please select State and District.', 'error');
      return;
    }
    const cleanGstin = normalizeGstinCode(gstin);
    if (cleanGstin && !isValidGstin(cleanGstin)) {
      addToast('Entered GSTIN must be a valid 15-character GST code.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const latestDup = await checkDuplicate(normPhone, cleanGstin);
      setDupMatch(latestDup);
      if (latestDup.matchType !== 'NONE') {
        addToast(
          latestDup.matchType === 'CLIENT'
            ? `Blocked: Already an active partner (${latestDup.name}).`
            : `Blocked: Duplicate lead ${latestDup.leadCode} (${latestDup.firmName}) already exists.`,
          'error',
        );
        return;
      }

      const created = await addLead({
        firmName,
        contactPerson,
        phoneNormalized: normPhone,
        alternatePhone: normAlt,
        email: email || undefined,
        state,
        district,
        cityTown: cityTown || district,
        source,
        campaignName: campaignName || undefined,
        businessProfile,
        licenseReadiness,
        gstin: cleanGstin || undefined,
        expectedFirstOrderValue: Number(expectedOrder) || 0,
        interestedSegments: segments,
        assignedTo,
        whatsappOptIn,
        consentSource: source,
      });

      addToast(`Lead ${created.leadCode} created & assigned to ${created.assignedTo}`, 'success');
      resetForm();
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Failed to add lead', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isDuplicateBlocked = dupMatch.matchType !== 'NONE';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">Add Franchise Lead</h2>
            <p className="text-xs text-muted-foreground">
              Auto-runs cross-table deduplication against Clients &amp; Leads + live district check
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto">
          <div className="flex-1 space-y-4 p-6">
            {/* Live Cross-Table Deduplication Alert */}
            {dupMatch.matchType === 'CLIENT' && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 flex items-start gap-2.5">
                <ShieldAlert className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div className="flex-1">
                  <p className="font-bold">Existing Partner Collision — Creation Blocked</p>
                  <p className="mt-0.5">
                    <strong>{dupMatch.name}</strong> ({dupMatch.district}, {dupMatch.state} · {dupMatch.status}) is already an active Madrosc Franchise Partner. Duplicate lead creation is disabled.
                  </p>
                </div>
              </div>
            )}

            {dupMatch.matchType === 'LEAD' && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/75 p-3.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/35 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <p className="font-bold">Duplicate Lead Detected ({dupMatch.leadCode})</p>
                    <p className="mt-0.5">
                      <strong>{dupMatch.firmName}</strong> ({dupMatch.stage}) is already assigned to {dupMatch.assignedTo}.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {matchedExistingLead && (
                    <button
                      type="button"
                      onClick={() => setIsMergeOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 cursor-pointer"
                    >
                      <GitMerge className="size-3" />
                      Compare &amp; Merge
                    </button>
                  )}
                  {dupMatch.id && onOpenExistingLead && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenExistingLead(dupMatch.id!);
                      }}
                      className="rounded-md border border-amber-500/40 bg-background/80 px-2.5 py-1 font-semibold text-foreground hover:bg-background cursor-pointer"
                    >
                      Open Dossier
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Firm / Agency Name *
                </label>
                <input
                  type="text"
                  required
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  placeholder="e.g., Shree Balaji Pharma"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Contact Person *
                </label>
                <input
                  type="text"
                  required
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="e.g., Vikas Garg"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>10-Digit Mobile *</span>
                  {isCheckingDup && <span className="text-[10px] text-primary">Checking...</span>}
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onPaste={(e) => handlePhonePaste(e, 'primary')}
                  onBlur={() => handlePhoneBlur('primary')}
                  placeholder="98XXXXXXXX or paste wa.me / +91"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Alternate Mobile
                </label>
                <input
                  type="tel"
                  value={alternatePhone}
                  onChange={(e) => setAlternatePhone(e.target.value)}
                  onPaste={(e) => handlePhonePaste(e, 'alternate')}
                  onBlur={() => handlePhoneBlur('alternate')}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="orders@firm.in"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">State / UT *</label>
                <select
                  required
                  value={state}
                  onChange={(e) => {
                    setState(e.target.value);
                    setDistrict('');
                  }}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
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
                  required
                  disabled={!state}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Select District</option>
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">City / Town</label>
                <input
                  type="text"
                  value={cityTown}
                  onChange={(e) => setCityTown(e.target.value)}
                  placeholder="Market / Locality"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            {availability && (
              <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  <Building2 className="size-3.5 text-primary" />
                  Live District Status ({district}, {state}):
                </span>
                <TerritoryStatusPill availability={availability} />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <SmartLeadSourcePicker
                value={source}
                onChange={setSource}
                label="Lead Source *"
              />
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Campaign Name
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g., North Monopoly Q4"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Assign Executive *
                </label>
                <select
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {execChoices.map((exec) => (
                    <option key={exec} value={exec}>
                      {exec}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Business Profile
                </label>
                <select
                  value={businessProfile}
                  onChange={(e) => setBusinessProfile(e.target.value as LeadBusinessProfile)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {LEAD_BUSINESS_PROFILES.map((bp) => (
                    <option key={bp} value={bp}>
                      {bp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  License Readiness
                </label>
                <select
                  value={licenseReadiness}
                  onChange={(e) => setLicenseReadiness(e.target.value as LeadLicenseReadiness)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {LEAD_LICENSE_READINESS.map((lr) => (
                    <option key={lr} value={lr}>
                      {lr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  GSTIN (Optional Pre-Conversion)
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="06AABCB4512K1Z9"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono uppercase text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Expected First Order (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={expectedOrder}
                  onChange={(e) => setExpectedOrder(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Interested Therapeutic Segments
              </label>
              <div className="flex flex-wrap gap-1.5">
                {LEAD_SEGMENTS.map((seg) => {
                  const active = segments.includes(seg);
                  return (
                    <button
                      key={seg}
                      type="button"
                      onClick={() => toggleSegment(seg)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-primary bg-info-soft text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {seg}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(e) => setWhatsappOptIn(e.target.checked)}
              />
              <span>
                <strong>DPDP WhatsApp Opt-In Verified</strong> (Consent source recorded as {source})
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-border bg-muted/40 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isDuplicateBlocked}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? <Spinner className="size-4" /> : null}
              Create Lead
            </button>
          </div>
        </form>
      </div>

      <DuplicateMergeModal
        isOpen={isMergeOpen}
        onClose={() => setIsMergeOpen(false)}
        existingLead={matchedExistingLead}
        newInquiry={{
          firmName,
          contactPerson,
          phone,
          source,
          district,
          state,
          segments,
          notes: campaignName ? `Campaign: ${campaignName}` : undefined,
        }}
        onMerged={() => {
          resetForm();
          onClose();
        }}
      />
    </div>
  );
};
