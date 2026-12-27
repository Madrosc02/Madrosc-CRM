import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileBadge2,
  FileText,
  ImagePlus,
  Landmark,
  Trash2,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { isValidGstin } from '../../lib/partnerMetadata';
import type { EnterpriseSettings } from '../../lib/workspace';

interface CompanyComplianceTabProps {
  company: EnterpriseSettings['company'];
  onChange: (next: EnterpriseSettings['company']) => void;
}

const GST_STATE_NAMES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
};

function getLicenseExpiryBadge(iso?: string): { label: string; cls: string } {
  if (!iso) {
    return {
      label: 'Expiry unset',
      cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
    };
  }
  const dt = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(dt.getTime())) {
    return { label: 'Invalid date', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' };
  }
  const days = Math.ceil((dt.getTime() - Date.now()) / 86_400_000);
  if (days < 0) {
    return {
      label: `Expired ${Math.abs(days)}d ago`,
      cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  if (days <= 60) {
    return {
      label: `Expiring in ${days}d`,
      cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  return {
    label: `Valid · ${days}d left`,
    cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  };
}

export const CompanyComplianceTab: React.FC<CompanyComplianceTabProps> = ({ company, onChange }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();
  const [uploadError, setUploadError] = useState<string | null>(null);

  const gstTrimmed = company.gstin.trim().toUpperCase();
  const gstValid = isValidGstin(gstTrimmed);
  const gstStateName = gstTrimmed.length >= 2 ? GST_STATE_NAMES[gstTrimmed.slice(0, 2)] || null : null;

  const ifscTrimmed = company.bankIfsc.trim().toUpperCase();
  const ifscValid = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscTrimmed);

  const upiTrimmed = company.upiId.trim();
  const upiValid = /^[\w.\-]+@[\w.\-]+$/.test(upiTrimmed);

  const dl20bBadge = getLicenseExpiryBadge(company.dl20bExpiry);
  const dl21bBadge = getLicenseExpiryBadge(company.dl21bExpiry);

  const update = <K extends keyof EnterpriseSettings['company']>(
    field: K,
    value: EnterpriseSettings['company'][K],
  ) => {
    onChange({ ...company, [field]: value });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      const msg = 'Please select a PNG, JPG, or SVG image file.';
      setUploadError(msg);
      addToast(msg, 'error');
      return;
    }
    if (file.size > 1024 * 1024) {
      const msg = `Logo file is ${(file.size / (1024 * 1024)).toFixed(1)} MB — max allowed size is 1 MB.`;
      setUploadError(msg);
      addToast(msg, 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update('logoDataUrl', reader.result);
        addToast('Logo / stamp attached — click Save Changes to persist.', 'success');
      }
    };
    reader.onerror = () => {
      setUploadError('Could not read image file.');
      addToast('Could not read image file.', 'error');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-500/15';

  return (
    <div className="space-y-5">
      {/* Legal Entity & Headquarters */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex items-center gap-2.5">
          <Building2 className="h-4 w-4 text-[#0F1E3D] dark:text-blue-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Legal Entity &amp; Headquarters</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Powers sidebar identity, branded PDF statements, Proformas &amp; GST headers.
            </p>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Legal Company Name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={company.legalCompanyName}
              onChange={(e) => update('legalCompanyName', e.target.value)}
              placeholder="Enter registered company name"
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Workspace Edition Label
            </label>
            <input
              type="text"
              required
              maxLength={40}
              value={company.editionLabel}
              onChange={(e) => update('editionLabel', e.target.value)}
              placeholder="e.g. Enterprise"
              className={inputCls}
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Registered Office Address
            </label>
            <input
              type="text"
              value={company.officeAddress}
              onChange={(e) => update('officeAddress', e.target.value)}
              placeholder="Enter street address, city, state & PIN code"
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Official Phone
            </label>
            <input
              type="text"
              value={company.officialPhone}
              onChange={(e) => update('officialPhone', e.target.value)}
              placeholder="Enter official contact number"
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Official Email
            </label>
            <input
              type="email"
              value={company.officialEmail}
              onChange={(e) => update('officialEmail', e.target.value)}
              placeholder="Enter official support / billing email"
              className={inputCls}
            />
          </div>
        </div>
      </section>

      {/* Statutory Drug Licenses & GSTIN */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <FileBadge2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Statutory Drug Licenses &amp; GSTIN</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                15-digit GSTIN, Wholesale Drug License Form 20B/21B &amp; FSSAI registration (never printed if left blank).
              </p>
            </div>
          </div>
          {gstValid ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/40 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              GSTIN Valid{gstStateName ? ` · ${gstStateName}` : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-950/40 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              {gstTrimmed ? 'Invalid 15-Digit Format' : 'GSTIN Not Set'}
            </span>
          )}
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                15-Digit GSTIN
              </label>
              {gstStateName && (
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                  State code {gstTrimmed.slice(0, 2)}: {gstStateName}
                </span>
              )}
            </div>
            <input
              type="text"
              maxLength={15}
              value={company.gstin}
              onChange={(e) => update('gstin', e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''))}
              placeholder="Enter 15-character GSTIN"
              className={`${inputCls} font-mono uppercase`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              FSSAI License #
            </label>
            <input
              type="text"
              maxLength={20}
              value={company.fssaiNumber}
              onChange={(e) => update('fssaiNumber', e.target.value)}
              placeholder="Enter 14-digit FSSAI number (optional)"
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Wholesale Drug License Form 20B #
            </label>
            <input
              type="text"
              value={company.dl20bNumber}
              onChange={(e) => update('dl20bNumber', e.target.value)}
              placeholder="Enter Form 20B license number"
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Form 20B Expiry Date
              </label>
              <span className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${dl20bBadge.cls}`}>
                {dl20bBadge.label}
              </span>
            </div>
            <input
              type="date"
              value={company.dl20bExpiry}
              onChange={(e) => update('dl20bExpiry', e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Wholesale Drug License Form 21B #
            </label>
            <input
              type="text"
              value={company.dl21bNumber}
              onChange={(e) => update('dl21bNumber', e.target.value)}
              placeholder="Enter Form 21B license number"
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Form 21B Expiry Date
              </label>
              <span className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${dl21bBadge.cls}`}>
                {dl21bBadge.label}
              </span>
            </div>
            <input
              type="date"
              value={company.dl21bExpiry}
              onChange={(e) => update('dl21bExpiry', e.target.value)}
              className={inputCls}
            />
          </div>
        </div>
      </section>

      {/* Bank Details & Branded Stamp / Logo */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <section className="relative overflow-hidden xl:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-400" />
          <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex items-center gap-2.5">
            <Landmark className="h-4 w-4 text-[#1D4ED8] dark:text-blue-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Bank &amp; Collection Details</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Printed on Proformas, Branded Statements &amp; WhatsApp collection reminders.
              </p>
            </div>
          </div>

          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Bank Name
              </label>
              <input
                type="text"
                value={company.bankName}
                onChange={(e) => update('bankName', e.target.value)}
                placeholder="Enter bank & branch name"
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Account Number
              </label>
              <input
                type="text"
                value={company.bankAccountNumber}
                onChange={(e) => update('bankAccountNumber', e.target.value.replace(/\s+/g, ''))}
                placeholder="Enter current account number"
                className={`${inputCls} font-mono`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  IFSC Code
                </label>
                {ifscTrimmed && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      ifscValid
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {ifscValid ? 'Valid IFSC' : 'Check 11-char IFSC'}
                  </span>
                )}
              </div>
              <input
                type="text"
                maxLength={11}
                value={company.bankIfsc}
                onChange={(e) => update('bankIfsc', e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''))}
                placeholder="Enter 11-character IFSC"
                className={`${inputCls} font-mono uppercase`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Corporate UPI ID
                </label>
                {upiTrimmed && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      upiValid
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {upiValid ? 'Valid UPI' : 'Check handle'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={company.upiId}
                onChange={(e) => update('upiId', e.target.value.trim())}
                placeholder="Enter corporate UPI handle"
                className={`${inputCls} font-mono`}
              />
            </div>
          </div>
        </section>

        <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs flex flex-col">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
          <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex items-center gap-2.5">
            <ImagePlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Company Logo / Stamp</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Used in PDF headers &amp; statements</p>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col items-center justify-center gap-3">
            {company.logoDataUrl ? (
              <div className="relative w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-4 flex flex-col items-center gap-3">
                <img
                  src={company.logoDataUrl}
                  alt="Company logo or stamp preview"
                  className="max-h-24 object-contain rounded"
                />
                <button
                  type="button"
                  onClick={() => update('logoDataUrl', '')}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/40 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Image
                </button>
              </div>
            ) : (
              <div className="w-full rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30 p-5 text-center space-y-1.5">
                <ImagePlus className="h-7 w-7 text-slate-400 mx-auto" />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  PNG/SVG transparent logo or authorized stamp (&lt;1 MB).
                </p>
              </div>
            )}

            {uploadError && (
              <p className="w-full rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/35 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                {uploadError}
              </p>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              {company.logoDataUrl ? 'Replace Logo / Stamp' : 'Upload Logo / Stamp'}
            </button>
          </div>
        </section>
      </div>

      {/* Live Branded Document Letterhead Preview (What Partners Actually See!) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <FileText className="size-3.5 text-[#1D4ED8] dark:text-blue-400" />
            Live PDF / Statement Letterhead Preview
          </span>
          <span className="text-[10.5px] text-slate-400">
            Updates live as you type · Blank fields are omitted automatically
          </span>
        </div>
        <div className="p-5 bg-slate-50/40 dark:bg-slate-950/30">
          <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-xs flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              {company.logoDataUrl ? (
                <img
                  src={company.logoDataUrl}
                  alt="Letterhead logo"
                  className="h-11 w-11 object-contain rounded border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#0F1E3D] text-white font-bold text-sm">
                  {(company.legalCompanyName || 'M').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                  {company.legalCompanyName || 'Legal Company Name Not Set'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {company.officeAddress || (
                    <span className="italic text-amber-600 dark:text-amber-400">Add registered office address above</span>
                  )}
                </p>
                <p className="text-[10.5px] text-slate-600 dark:text-slate-300 font-mono mt-1">
                  {[
                    gstTrimmed ? `GSTIN: ${gstTrimmed}` : null,
                    company.dl20bNumber.trim() ? `DL 20B: ${company.dl20bNumber.trim()}` : null,
                    company.dl21bNumber.trim() ? `DL 21B: ${company.dl21bNumber.trim()}` : null,
                    company.officialPhone.trim() ? `Tel: ${company.officialPhone.trim()}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'No statutory registrations configured yet'}
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right text-[10.5px] font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
              <p className="font-sans font-bold uppercase tracking-wider text-[10px] text-slate-400">
                Remittance / Bank
              </p>
              {company.bankName.trim() ? (
                <>
                  <p className="font-semibold text-slate-800 dark:text-slate-100">{company.bankName.trim()}</p>
                  <p>
                    {[
                      company.bankAccountNumber.trim() ? `A/c ${company.bankAccountNumber.trim()}` : null,
                      ifscTrimmed ? `IFSC ${ifscTrimmed}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {upiTrimmed && <p className="text-indigo-600 dark:text-indigo-400">UPI: {upiTrimmed}</p>}
                </>
              ) : (
                <p className="font-sans italic text-amber-600 dark:text-amber-400">Bank details not set</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
