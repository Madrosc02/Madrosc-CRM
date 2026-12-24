import React, { useEffect, useState } from 'react';
import { Building2, Plus, Save, Trash2, Users, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { Manufacturer, VendorDepartmentContact } from '../../types/purchase';
import { cleanIndianLeadPhone } from '../../utils/phoneSanitizer';
import {
  CERTIFICATIONS_LIST,
  getGstStateCode,
  INDIAN_STATE_GST_CODES,
  MANUFACTURING_SEGMENTS,
  SCHEDULE_M_STATUSES,
  VENDOR_DEPARTMENTS,
} from '../../utils/purchaseNormalization';

interface ManufacturerModalProps {
  isOpen: boolean;
  editing: Manufacturer | null;
  onClose: () => void;
  onSaved: (saved: Manufacturer) => void;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ManufacturerModal: React.FC<ManufacturerModalProps> = ({
  isOpen,
  editing,
  onClose,
  onSaved,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [manufacturerName, setManufacturerName] = useState('');
  const [plantAddress, setPlantAddress] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [secondaryContact, setSecondaryContact] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [mfgLicenseNo, setMfgLicenseNo] = useState('');
  const [mfgLicenseExpiry, setMfgLicenseExpiry] = useState('');
  const [certifications, setCertifications] = useState<string[]>([]);
  const [certificationExpiry, setCertificationExpiry] = useState('');
  const [segments, setSegments] = useState<string[]>([]);
  const [paymentTerms, setPaymentTerms] = useState('30% Advance, 70% Against Dispatch / Bilty');
  const [leadTimeNewDays, setLeadTimeNewDays] = useState('45');
  const [leadTimeRepeatDays, setLeadTimeRepeatDays] = useState('25');
  const [scheduleMStatus, setScheduleMStatus] = useState('Audit Pending');
  const [lastAuditDate, setLastAuditDate] = useState('');
  const [otifScore, setOtifScore] = useState('');
  const [fssaiLicenseNo, setFssaiLicenseNo] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [deptContacts, setDeptContacts] = useState<VendorDepartmentContact[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editing) {
      setManufacturerName(editing.manufacturer_name || '');
      setPlantAddress(editing.plant_address || '');
      setOfficeAddress(editing.office_address || '');
      setCity(editing.city || '');
      setState(editing.state || '');
      setStateCode(editing.state_code || getGstStateCode(editing.state));
      setContactPerson(editing.contact_person || '');
      setSecondaryContact(editing.secondary_contact || '');
      setPhone(editing.phone || '');
      setWhatsapp(editing.whatsapp || '');
      setEmail(editing.email || '');
      setGstin(editing.gstin || '');
      setMfgLicenseNo(editing.mfg_license_no || '');
      setMfgLicenseExpiry(editing.mfg_license_expiry || '');
      setCertifications(Array.isArray(editing.certifications) ? editing.certifications : []);
      setCertificationExpiry(editing.certification_expiry || '');
      setSegments(Array.isArray(editing.segments) ? editing.segments : []);
      setPaymentTerms(editing.payment_terms || '');
      setLeadTimeNewDays(String(editing.lead_time_new_days ?? 45));
      setLeadTimeRepeatDays(String(editing.lead_time_repeat_days ?? 25));
      setScheduleMStatus(editing.schedule_m_status || 'Audit Pending');
      setLastAuditDate(editing.last_audit_date || '');
      setOtifScore(editing.otif_score !== null && editing.otif_score !== undefined ? String(editing.otif_score) : '');
      setFssaiLicenseNo(editing.fssai_license_no || '');
      setIsActive(editing.is_active ?? true);
      setNotes(editing.notes || '');
      setDeptContacts(
        Array.isArray(editing.department_contacts) ? editing.department_contacts : [],
      );
    } else {
      setManufacturerName('');
      setPlantAddress('');
      setOfficeAddress('');
      setCity('');
      setState('Himachal Pradesh');
      setStateCode('02');
      setContactPerson('');
      setSecondaryContact('');
      setPhone('');
      setWhatsapp('');
      setEmail('');
      setGstin('');
      setMfgLicenseNo('');
      setMfgLicenseExpiry('');
      setCertifications(['WHO-GMP']);
      setCertificationExpiry('');
      setSegments([]);
      setPaymentTerms('30% Advance, 70% Against Dispatch / Bilty');
      setLeadTimeNewDays('45');
      setLeadTimeRepeatDays('25');
      setScheduleMStatus('Audit Pending');
      setLastAuditDate('');
      setOtifScore('');
      setFssaiLicenseNo('');
      setIsActive(true);
      setNotes('');
      setDeptContacts([]);
    }
  }, [isOpen, editing]);

  if (!isOpen) return null;

  const toggleItem = (list: string[], setList: (v: string[]) => void, item: string) => {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const handleStateChange = (newState: string) => {
    setState(newState);
    setStateCode(getGstStateCode(newState));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = manufacturerName.trim();
    if (!trimmedName) {
      addToast('Manufacturer name is required.', 'error');
      return;
    }
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      addToast('Invalid GSTIN format (expected 15-character alphanumeric GSTIN).', 'error');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      addToast('Invalid email address format.', 'error');
      return;
    }

    setSaving(true);
    try {
      const cleanedDeptContacts = deptContacts
        .filter((c) => c.name.trim() && c.phone.trim())
        .map((c) => {
          const ph = cleanIndianLeadPhone(c.phone);
          const wa = c.whatsapp ? cleanIndianLeadPhone(c.whatsapp) : null;
          const finalPhone = ph.primaryPhone || c.phone.trim();
          return {
            ...c,
            name: c.name.trim(),
            phone: finalPhone,
            whatsapp: wa?.primaryPhone || c.whatsapp?.trim() || finalPhone,
            email: c.email?.trim() || undefined,
            notes: c.notes?.trim() || undefined,
          };
        });

      const basePayload = {
        manufacturer_name: trimmedName,
        plant_address: plantAddress.trim() || null,
        office_address: officeAddress.trim() || null,
        city: city.trim() || null,
        state: state.trim() || null,
        state_code: stateCode.trim() || null,
        contact_person: contactPerson.trim() || null,
        secondary_contact: secondaryContact.trim() || null,
        phone: phone.trim() || null,
        whatsapp: (whatsapp.trim() || phone.trim()) || null,
        email: cleanEmail || null,
        gstin: cleanGstin || null,
        mfg_license_no: mfgLicenseNo.trim() || null,
        mfg_license_expiry: mfgLicenseExpiry || null,
        certifications,
        certification_expiry: certificationExpiry || null,
        segments,
        payment_terms: paymentTerms.trim() || null,
        lead_time_new_days: Math.max(0, Number(leadTimeNewDays) || 45),
        lead_time_repeat_days: Math.max(0, Number(leadTimeRepeatDays) || 25),
        schedule_m_status: scheduleMStatus || 'Audit Pending',
        last_audit_date: lastAuditDate || null,
        otif_score: otifScore.trim() ? Math.min(100, Math.max(0, Number(otifScore))) : null,
        fssai_license_no: fssaiLicenseNo.trim() || null,
        is_active: isActive,
        notes: notes.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const extPayload = {
        ...basePayload,
        department_contacts: cleanedDeptContacts,
      };

      if (editing) {
        let { data, error } = await supabase
          .from('manufacturers')
          .update(extPayload)
          .eq('id', editing.id)
          .select('*')
          .single();
        if (error && /department_contacts|column .* does not exist|PGRST204/i.test(error.message || '')) {
          const retry = await supabase
            .from('manufacturers')
            .update(basePayload)
            .eq('id', editing.id)
            .select('*')
            .single();
          data = retry.data;
          error = retry.error;
        }
        if (error) throw error;
        addToast(`Updated ${trimmedName}`, 'success');
        onSaved(data as Manufacturer);
      } else {
        let { data, error } = await supabase
          .from('manufacturers')
          .insert({ ...extPayload, created_by: user?.id ?? null })
          .select('*')
          .single();
        if (error && /department_contacts|column .* does not exist|PGRST204/i.test(error.message || '')) {
          const retry = await supabase
            .from('manufacturers')
            .insert({ ...basePayload, created_by: user?.id ?? null })
            .select('*')
            .single();
          data = retry.data;
          error = retry.error;
        }
        if (error) throw error;
        addToast(`Added manufacturer: ${trimmedName}`, 'success');
        onSaved(data as Manufacturer);
      }
      onClose();
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save manufacturer. Ensure Phase 7A SQL migration is applied.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]">
      <form
        onSubmit={handleSubmit}
        className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="size-4 text-primary" />
            <div>
              <h2 className="text-sm font-bold text-foreground">
                {editing ? `Edit Manufacturer — ${editing.manufacturer_name}` : 'Add Third-Party Manufacturer'}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Trade-secret vault record · Visible only to authorized Purchase users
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* Core Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="font-semibold text-muted-foreground">Manufacturer / Plant Name *</label>
              <input
                type="text"
                required
                value={manufacturerName}
                onChange={(e) => setManufacturerName(e.target.value)}
                placeholder="e.g. Baddi Formulations Pvt. Ltd."
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Baddi / Haridwar / Ahmedabad"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="font-semibold text-muted-foreground">State / UT</label>
                <select
                  value={state}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                >
                  <option value="">Select state...</option>
                  {INDIAN_STATE_GST_CODES.map((s) => (
                    <option key={s.code} value={s.name}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">GST Code</label>
                <input
                  type="text"
                  readOnly
                  value={stateCode}
                  placeholder="--"
                  className="mt-1 w-full rounded-lg border border-input bg-muted/50 px-2.5 py-2 text-foreground font-mono"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Plant Address</label>
              <textarea
                rows={2}
                value={plantAddress}
                onChange={(e) => setPlantAddress(e.target.value)}
                placeholder="Industrial Area / Plot No."
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Office Address</label>
              <textarea
                rows={2}
                value={officeAddress}
                onChange={(e) => setOfficeAddress(e.target.value)}
                placeholder="Corporate / Dispatch office"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
          </div>

          {/* Contacts */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Contacts &amp; Communication
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground">Primary Contact Person</label>
                <input
                  type="text"
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Name / Designation"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Secondary Contact</label>
                <input
                  type="text"
                  value={secondaryContact}
                  onChange={(e) => setSecondaryContact(e.target.value)}
                  placeholder="Backup coordinator"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">WhatsApp (auto-defaults to Phone)</label>
                <input
                  type="tel"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-muted-foreground">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="quotes@manufacturer.com"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
            </div>

            {/* Department Contacts (Rates, Follow-Up & More) */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                  <Users className="size-3.5 text-blue-600" />
                  <span>Department Contacts ({deptContacts.length})</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['Rates & Quotation', 'Order Follow-Up'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setDeptContacts((prev) => [
                          ...prev,
                          {
                            id: `dc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            department: preset,
                            name: '',
                            phone: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer dark:border-blue-700 dark:bg-slate-900 dark:text-blue-300"
                    >
                      <Plus className="size-2.5" /> {preset === 'Rates & Quotation' ? 'Rates' : 'Follow-Up'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDeptContacts((prev) => [
                        ...prev,
                        {
                          id: `dc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          department: 'Dispatch & Logistics',
                          name: '',
                          phone: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Plus className="size-2.5" /> Other Dept
                  </button>
                </div>
              </div>

              {deptContacts.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Optional: add separate <strong>Rates &amp; Quotation</strong> and <strong>Order Follow-Up</strong> phone numbers for 1-click access.
                </p>
              ) : (
                <div className="space-y-2">
                  {deptContacts.map((dc, idx) => (
                    <div
                      key={dc.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <select
                        value={dc.department}
                        onChange={(e) =>
                          setDeptContacts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, department: e.target.value } : x)),
                          )
                        }
                        className="sm:col-span-4 rounded border border-input bg-background px-2 py-1 text-[11px]"
                      >
                        {VENDOR_DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={dc.name}
                        onChange={(e) =>
                          setDeptContacts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                          )
                        }
                        placeholder="Person Name"
                        className="sm:col-span-4 rounded border border-input bg-background px-2 py-1 text-[11px]"
                      />
                      <div className="sm:col-span-4 flex items-center gap-1">
                        <input
                          type="tel"
                          value={dc.phone}
                          onChange={(e) =>
                            setDeptContacts((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, phone: e.target.value } : x)),
                            )
                          }
                          placeholder="Mobile"
                          className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDeptContacts((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer shrink-0"
                          title="Remove contact"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Compliance & Licensing */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Compliance, GST &amp; Licenses
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground">GSTIN</label>
                <input
                  type="text"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="02AAAAA0000A1Z5"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Mfg License No.</label>
                <input
                  type="text"
                  value={mfgLicenseNo}
                  onChange={(e) => setMfgLicenseNo(e.target.value)}
                  placeholder="MNB/05/123"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Mfg License Expiry</label>
                <input
                  type="date"
                  value={mfgLicenseExpiry}
                  onChange={(e) => setMfgLicenseExpiry(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Certification Expiry</label>
                <input
                  type="date"
                  value={certificationExpiry}
                  onChange={(e) => setCertificationExpiry(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Revised Schedule M Status</label>
                <select
                  value={scheduleMStatus}
                  onChange={(e) => setScheduleMStatus(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                >
                  {SCHEDULE_M_STATUSES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Last Audit Date</label>
                <input
                  type="date"
                  value={lastAuditDate}
                  onChange={(e) => setLastAuditDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">OTIF Score (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={otifScore}
                  onChange={(e) => setOtifScore(e.target.value)}
                  placeholder="e.g. 94.5"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">FSSAI License No. (if Nutra)</label>
                <input
                  type="text"
                  value={fssaiLicenseNo}
                  onChange={(e) => setFssaiLicenseNo(e.target.value)}
                  placeholder="100XXXXXXXXXXX"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
            </div>

            <div className="pt-1">
              <label className="font-semibold text-muted-foreground">Certifications</label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CERTIFICATIONS_LIST.map((cert) => {
                  const selected = certifications.includes(cert);
                  return (
                    <button
                      key={cert}
                      type="button"
                      onClick={() => toggleItem(certifications, setCertifications, cert)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      {cert}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Manufacturing Segments */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Manufacturing Segments ({segments.length} selected)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {MANUFACTURING_SEGMENTS.map((seg) => {
                const selected = segments.includes(seg);
                return (
                  <button
                    key={seg}
                    type="button"
                    onClick={() => toggleItem(segments, setSegments, seg)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-primary/60 bg-primary/15 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {seg}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Commercial Terms & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3">
              <label className="font-semibold text-muted-foreground">Payment Terms</label>
              <input
                type="text"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="30% Advance, 70% Against Dispatch / Bilty"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Lead Time — New (days)</label>
              <input
                type="number"
                min={0}
                value={leadTimeNewDays}
                onChange={(e) => setLeadTimeNewDays(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Lead Time — Repeat (days)</label>
              <input
                type="number"
                min={0}
                value={leadTimeRepeatDays}
                onChange={(e) => setLeadTimeRepeatDays(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-input text-primary"
                />
                <span className="font-semibold text-foreground">Active Vendor</span>
              </label>
            </div>
          </div>

          <div>
            <label className="font-semibold text-muted-foreground">Internal Procurement Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Quality track record, artwork timelines, cylinder charges, freight hub..."
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
          >
            <Save className="size-3.5" />
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Manufacturer'}
          </button>
        </div>
      </form>
    </div>
  );
};
