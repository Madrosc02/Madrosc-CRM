import React, { useEffect, useState } from 'react';
import { Edit3, Save, X } from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import {
  formatBusinessProfileLabel,
  LEAD_BUSINESS_PROFILES,
  LEAD_LICENSE_READINESS,
  LEAD_SEGMENTS,
  LEAD_SOURCES,
} from '../../lib/leadsEngine';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { cleanIndianLeadPhone } from '../../utils/phoneSanitizer';
import type { Lead, LeadBusinessProfile, LeadLicenseReadiness, LeadSource } from '../../types';

interface EditLeadModalProps {
  lead: Lead | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (updated: Lead) => void;
}

export const EditLeadModal: React.FC<EditLeadModalProps> = ({
  lead,
  isOpen,
  onClose,
  onSaved,
}) => {
  const { updateLeadDetails } = useLeads();
  const { addToast } = useToast();

  const [firmName, setFirmName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [cityTown, setCityTown] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [source, setSource] = useState<LeadSource>('Meta Ads');
  const [businessProfile, setBusinessProfile] = useState<LeadBusinessProfile>(
    'Prospect · Wholesale Medical',
  );
  const [licenseReadiness, setLicenseReadiness] = useState<LeadLicenseReadiness>(
    'Applied / Under Process',
  );
  const [expectedFirstOrderValue, setExpectedFirstOrderValue] = useState('0');
  const [interestedSegments, setInterestedSegments] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!lead || !isOpen) return;
    setFirmName(lead.firmName || '');
    setContactPerson(lead.contactPerson || '');
    setPhone(lead.phoneNormalized || '');
    setAlternatePhone(lead.alternatePhone || '');
    setCityTown(lead.cityTown || '');
    setState(lead.state || '');
    setDistrict(lead.district || '');
    setSource(lead.source || 'Meta Ads');
    setBusinessProfile(
      formatBusinessProfileLabel(lead.businessProfile) as LeadBusinessProfile,
    );
    setLicenseReadiness(lead.licenseReadiness || 'Applied / Under Process');
    setExpectedFirstOrderValue(String(lead.expectedFirstOrderValue || 0));
    setInterestedSegments(Array.isArray(lead.interestedSegments) ? lead.interestedSegments : []);
  }, [lead, isOpen]);

  if (!isOpen || !lead) return null;

  const districtOptions = indianStatesAndDistricts[state] || [];

  const toggleSegment = (seg: string) => {
    setInterestedSegments((prev) =>
      prev.includes(seg) ? prev.filter((s) => s !== seg) : [...prev, seg],
    );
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
    if (!firmName.trim() || !contactPerson.trim()) {
      addToast('Firm Name and Contact Person are required.', 'error');
      return;
    }
    const cleanedPrimary = cleanIndianLeadPhone(phone);
    if (!cleanedPrimary.isValid || !cleanedPrimary.primaryPhone) {
      addToast(
        cleanedPrimary.errorReason || 'Enter a valid 10-digit primary phone number.',
        'error',
      );
      return;
    }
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
    const resolvedAlt = cleanedAlt?.primaryPhone || cleanedPrimary.alternatePhone || null;
    setIsSaving(true);
    try {
      const updated = await updateLeadDetails(lead.id, {
        firmName: firmName.trim(),
        contactPerson: contactPerson.trim(),
        phoneNormalized: cleanedPrimary.primaryPhone,
        alternatePhone: resolvedAlt,
        cityTown: cityTown.trim() || null,
        state: state.trim(),
        district: district.trim(),
        source,
        businessProfile,
        licenseReadiness,
        expectedFirstOrderValue: Math.max(0, Number(expectedFirstOrderValue) || 0),
        interestedSegments,
      });
      addToast(`Updated details for ${updated.firmName}`, 'success');
      onSaved?.(updated);
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to save lead edits.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg h-full bg-card border-l border-border shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Edit3 className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground truncate">
                Edit Lead — {lead.leadCode}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Changes save immediately and refresh Call Mode without leaving this call.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable Form Fields */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="font-semibold text-muted-foreground">Firm Name *</label>
              <input
                type="text"
                required
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Contact Person *</label>
              <input
                type="text"
                required
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Prospect Type</label>
              <select
                value={businessProfile}
                onChange={(e) => setBusinessProfile(e.target.value as LeadBusinessProfile)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              >
                {LEAD_BUSINESS_PROFILES.map((bp) => (
                  <option key={bp} value={bp}>
                    {bp}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Primary Phone *</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onPaste={(e) => handlePhonePaste(e, 'primary')}
                onBlur={() => handlePhoneBlur('primary')}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Alternate Phone</label>
              <input
                type="tel"
                value={alternatePhone}
                onChange={(e) => setAlternatePhone(e.target.value)}
                onPaste={(e) => handlePhonePaste(e, 'alternate')}
                onBlur={() => handlePhoneBlur('alternate')}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">City / Town</label>
              <input
                type="text"
                value={cityTown}
                onChange={(e) => setCityTown(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">State</label>
              <select
                value={state}
                onChange={(e) => {
                  const nextState = e.target.value;
                  setState(nextState);
                  const nextDistricts = indianStatesAndDistricts[nextState] || [];
                  if (nextDistricts.length > 0 && !nextDistricts.includes(district)) {
                    setDistrict(nextDistricts[0]);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              >
                <option value="">Select State</option>
                {indianStates.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="font-semibold text-muted-foreground">District</label>
              {districtOptions.length > 0 ? (
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                >
                  {!districtOptions.includes(district) && district && (
                    <option value={district}>{district}</option>
                  )}
                  {districtOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              )}
              <p className="mt-1 text-[10px] text-muted-foreground">
                Note: Saving a district here does not lock or reserve it. Districts lock only after onboarding into Partner CRM with Monopoly rights.
              </p>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">License Readiness</label>
              <select
                value={licenseReadiness}
                onChange={(e) => setLicenseReadiness(e.target.value as LeadLicenseReadiness)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              >
                {LEAD_LICENSE_READINESS.map((lr) => (
                  <option key={lr} value={lr}>
                    {lr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Est. 1st Order (₹)</label>
              <input
                type="number"
                min={0}
                step={5000}
                value={expectedFirstOrderValue}
                onChange={(e) => setExpectedFirstOrderValue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-semibold text-muted-foreground">Lead Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as LeadSource)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              >
                {LEAD_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold text-muted-foreground">Interested Segments</label>
            <div className="flex flex-wrap gap-1.5">
              {LEAD_SEGMENTS.map((seg) => {
                const active = interestedSegments.includes(seg);
                return (
                  <button
                    key={seg}
                    type="button"
                    onClick={() => toggleSegment(seg)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted/50 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {seg}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
          >
            <Save className="size-3.5" />
            {isSaving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};
