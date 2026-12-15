import React, { useRef } from 'react';
import { Building2, CheckCircle2, FileBadge2, ImagePlus, Landmark, Trash2, AlertTriangle } from 'lucide-react';
import { isValidGstin } from '../../lib/partnerMetadata';
import type { EnterpriseSettings } from '../../lib/workspace';

interface CompanyComplianceTabProps {
  company: EnterpriseSettings['company'];
  onChange: (next: EnterpriseSettings['company']) => void;
}

export const CompanyComplianceTab: React.FC<CompanyComplianceTabProps> = ({ company, onChange }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const gstValid = isValidGstin(company.gstin);

  const update = <K extends keyof EnterpriseSettings['company']>(
    field: K,
    value: EnterpriseSettings['company'][K],
  ) => {
    onChange({ ...company, [field]: value });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update('logoDataUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      {/* Legal Entity & Chandigarh HQ */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
          <Building2 className="h-4 w-4 text-primary" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Legal Entity &amp; Chandigarh HQ</h3>
            <p className="text-xs text-muted-foreground">
              Powers sidebar workspace identity, branded PDF statements, and GST invoices.
            </p>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Legal Company Name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={company.legalCompanyName}
              onChange={(e) => update('legalCompanyName', e.target.value)}
              placeholder="Madrosc Pharma"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Workspace Edition Label
            </label>
            <input
              type="text"
              required
              maxLength={40}
              value={company.editionLabel}
              onChange={(e) => update('editionLabel', e.target.value)}
              placeholder="Enterprise"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Chandigarh Office Address
            </label>
            <input
              type="text"
              value={company.officeAddress}
              onChange={(e) => update('officeAddress', e.target.value)}
              placeholder="Plot 142, Industrial Area Phase II, Chandigarh - 160002"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Official Phone
            </label>
            <input
              type="text"
              value={company.officialPhone}
              onChange={(e) => update('officialPhone', e.target.value)}
              placeholder="+91 172 400 8899"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Official Email
            </label>
            <input
              type="email"
              value={company.officialEmail}
              onChange={(e) => update('officialEmail', e.target.value)}
              placeholder="care@madroscpharma.in"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
        </div>
      </section>

      {/* Statutory Pharma Registrations */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <FileBadge2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Statutory Drug Licenses &amp; GSTIN</h3>
              <p className="text-xs text-muted-foreground">
                15-digit GSTIN, Wholesale Drug License Form 20B/21B numbers &amp; expiries, and FSSAI registration.
              </p>
            </div>
          </div>
          {gstValid ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              GSTIN Verified Format
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Check 15-Digit GSTIN
            </span>
          )}
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              15-Digit GSTIN
            </label>
            <input
              type="text"
              maxLength={15}
              value={company.gstin}
              onChange={(e) => update('gstin', e.target.value.toUpperCase())}
              placeholder="04AABCM1234K1Z5"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono uppercase text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              FSSAI License #
            </label>
            <input
              type="text"
              value={company.fssaiNumber}
              onChange={(e) => update('fssaiNumber', e.target.value)}
              placeholder="10824005000319"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Wholesale Drug License Form 20B #
            </label>
            <input
              type="text"
              value={company.dl20bNumber}
              onChange={(e) => update('dl20bNumber', e.target.value)}
              placeholder="CHD-20B-2024-1182"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Form 20B Expiry Date
            </label>
            <input
              type="date"
              value={company.dl20bExpiry}
              onChange={(e) => update('dl20bExpiry', e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Wholesale Drug License Form 21B #
            </label>
            <input
              type="text"
              value={company.dl21bNumber}
              onChange={(e) => update('dl21bNumber', e.target.value)}
              placeholder="CHD-21B-2024-1183"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Form 21B Expiry Date
            </label>
            <input
              type="date"
              value={company.dl21bExpiry}
              onChange={(e) => update('dl21bExpiry', e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
        </div>
      </section>

      {/* Bank Details & Branded Stamp / Logo */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
          <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
            <Landmark className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Bank &amp; Collection Details</h3>
              <p className="text-xs text-muted-foreground">
                Printed on Branded Party Statements of Account and WhatsApp collection reminders.
              </p>
            </div>
          </div>

          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">Bank Name</label>
              <input
                type="text"
                value={company.bankName}
                onChange={(e) => update('bankName', e.target.value)}
                placeholder="HDFC Bank Ltd."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">Account Number</label>
              <input
                type="text"
                value={company.bankAccountNumber}
                onChange={(e) => update('bankAccountNumber', e.target.value)}
                placeholder="50200048192011"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">IFSC Code</label>
              <input
                type="text"
                value={company.bankIfsc}
                onChange={(e) => update('bankIfsc', e.target.value.toUpperCase())}
                placeholder="HDFC0000104"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono uppercase text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">Corporate UPI ID</label>
              <input
                type="text"
                value={company.upiId}
                onChange={(e) => update('upiId', e.target.value)}
                placeholder="madroscpharma@hdfcbank"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden flex flex-col">
          <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
            <ImagePlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Company Logo / Stamp</h3>
              <p className="text-xs text-muted-foreground">Used in PDF headers &amp; statements</p>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col items-center justify-center gap-3">
            {company.logoDataUrl ? (
              <div className="relative w-full rounded-xl border border-border bg-muted/30 p-4 flex flex-col items-center gap-3">
                <img
                  src={company.logoDataUrl}
                  alt="Company logo or stamp preview"
                  className="max-h-24 object-contain rounded"
                />
                <button
                  type="button"
                  onClick={() => update('logoDataUrl', '')}
                  className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1 text-xs font-semibold text-destructive hover:opacity-90 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Image
                </button>
              </div>
            ) : (
              <div className="w-full rounded-xl border-2 border-dashed border-border bg-muted/20 p-6 text-center space-y-2">
                <ImagePlus className="h-8 w-8 text-muted-foreground mx-auto" />
                <p className="text-xs text-muted-foreground">
                  Upload transparent PNG/SVG logo or authorized signatory stamp (&lt;1 MB).
                </p>
              </div>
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
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              {company.logoDataUrl ? 'Replace Logo / Stamp' : 'Upload Logo / Stamp'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
