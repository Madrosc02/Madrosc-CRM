import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, GitMerge, Upload, X } from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { parseCsvRows } from '../../utils';
import {
  LEAD_EXECUTIVES,
  matchMasterStateAndDistrict,
  normalizeGstinCode,
  normalizeIndianPhone,
} from '../../lib/leadsEngine';
import type { Lead, LeadDuplicateMatch, LeadFormData } from '../../types';
import { DuplicateMergeModal } from './DuplicateMergeModal';
import Spinner from '../ui/Spinner';

interface BulkCsvLeadsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ParsedLeadCsvRow {
  rowNum: number;
  firmName: string;
  firmNameConfirmed: boolean;
  contactPerson: string;
  phone: string;
  email: string;
  state: string;
  district: string;
  rawLocationHint: string;
  stateMatched: boolean;
  districtMatched: boolean;
  source: LeadFormData['source'];
  campaignName: string;
  gstin: string;
  expectedFirstOrderValue: number;
  assignedTo: string;
  duplicate: LeadDuplicateMatch;
  merged?: boolean;
  invalidReason?: string;
}

const STATE_ABBR_MAP: Record<string, string> = {
  ap: 'Andhra Pradesh',
  mp: 'Madhya Pradesh',
  up: 'Uttar Pradesh',
  hp: 'Himachal Pradesh',
  uk: 'Uttarakhand',
  ua: 'Uttarakhand',
  tn: 'Tamil Nadu',
  ka: 'Karnataka',
  mh: 'Maharashtra',
  gj: 'Gujarat',
  rj: 'Rajasthan',
  pb: 'Punjab',
  hr: 'Haryana',
  jk: 'Jammu and Kashmir',
  'j&k': 'Jammu and Kashmir',
  wb: 'West Bengal',
  br: 'Bihar',
  dl: 'Delhi',
  kl: 'Kerala',
  ts: 'Telangana',
  tg: 'Telangana',
  cg: 'Chhattisgarh',
  jh: 'Jharkhand',
  od: 'Odisha',
  or: 'Odisha',
  as: 'Assam',
  ch: 'Chandigarh',
};

const CITY_TYPO_MAP: Record<string, { state: string; district: string }> = {
  vijawada: { state: 'Andhra Pradesh', district: 'NTR' },
  vijayawada: { state: 'Andhra Pradesh', district: 'NTR' },
  vizag: { state: 'Andhra Pradesh', district: 'Visakhapatnam' },
  hyd: { state: 'Telangana', district: 'Hyderabad' },
  blr: { state: 'Karnataka', district: 'Bengaluru Urban' },
  bangalore: { state: 'Karnataka', district: 'Bengaluru Urban' },
  bombay: { state: 'Maharashtra', district: 'Mumbai' },
  calcutta: { state: 'West Bengal', district: 'Kolkata' },
  madras: { state: 'Tamil Nadu', district: 'Chennai' },
  gurgaon: { state: 'Haryana', district: 'Gurugram' },
  cochin: { state: 'Kerala', district: 'Ernakulam' },
};

function smartNormalizeRawLocation(
  rawState: string,
  rawDistrict: string,
): {
  state: string;
  district: string;
  stateMatched: boolean;
  districtMatched: boolean;
  rawHint: string;
} {
  const combinedHint = [rawDistrict, rawState].map((s) => s.trim()).filter(Boolean).join(', ');
  // 1) Direct master match first
  const direct = matchMasterStateAndDistrict(rawState, rawDistrict);
  if (direct.stateMatched && direct.districtMatched) {
    return {
      state: direct.state,
      district: direct.district,
      stateMatched: true,
      districtMatched: true,
      rawHint: combinedHint,
    };
  }

  // 2) Try city typo dictionary across combined hint
  const lowerCombined = combinedHint.toLowerCase();
  for (const [alias, target] of Object.entries(CITY_TYPO_MAP)) {
    const re = new RegExp(`\\b${alias}\\b`, 'i');
    if (re.test(lowerCombined)) {
      const verified = matchMasterStateAndDistrict(target.state, target.district);
      if (verified.stateMatched && verified.districtMatched) {
        return {
          state: verified.state,
          district: verified.district,
          stateMatched: true,
          districtMatched: true,
          rawHint: combinedHint,
        };
      }
    }
  }

  // 3) Try state abbreviation expansion (e.g. "ap" -> "Andhra Pradesh")
  let candidateState = rawState.trim();
  let candidateDistrict = rawDistrict.trim();
  const tokens = lowerCombined.split(/[\s,/-]+/).filter(Boolean);
  for (const tok of tokens) {
    if (STATE_ABBR_MAP[tok]) {
      candidateState = STATE_ABBR_MAP[tok];
      break;
    }
  }
  const cleanedDist = candidateDistrict
    .replace(/\b(ap|mp|up|hp|uk|tn|ka|mh|gj|rj|pb|hr|jk|wb|br|dl|kl|ts|cg|jh|od|as)\b/gi, '')
    .trim();
  if (cleanedDist) candidateDistrict = cleanedDist;

  const secondPass = matchMasterStateAndDistrict(candidateState, candidateDistrict);
  if (secondPass.stateMatched || secondPass.districtMatched) {
    return {
      state: secondPass.stateMatched ? secondPass.state : '',
      district: secondPass.districtMatched ? secondPass.district : '',
      stateMatched: secondPass.stateMatched,
      districtMatched: secondPass.districtMatched,
      rawHint: combinedHint,
    };
  }

  return {
    state: '',
    district: '',
    stateMatched: false,
    districtMatched: false,
    rawHint: combinedHint,
  };
}

const SAMPLE_CSV = [
  'firm_name,contact_person,phone,email,state,district,source,campaign_name,gstin,expected_order,assigned_to',
  'Narmada Health Agencies,Ritesh Patel,9826012345,ritesh@narmadahealth.in,Madhya Pradesh,Indore,Meta Ads,MP Expansion Q4,23AAACN4412M1Z5,140000,Sneha M.',
  'Kaveri Meditech,Suresh Nair,9847011223,suresh@kaverimed.in,Kerala,Ernakulam,IndiaMART,South Gastro,32AAACK8821B1Z2,115000,Arjun V.',
  ',Alok Mishra,9839011229,alok@gangapharma.in,,vijawada ap,PharmaHopers,AP Expansion,,95000,Rajesh K.',
].join('\n');

export const BulkCsvLeadsModal: React.FC<BulkCsvLeadsModalProps> = ({ isOpen, onClose }) => {
  const { leads, checkDuplicate, bulkImportLeads } = useLeads();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<ParsedLeadCsvRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [completeOnly, setCompleteOnly] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<{
    rowNum: number;
    existingLead: Lead;
    row: ParsedLeadCsvRow;
  } | null>(null);

  const completeRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.duplicate.matchType === 'NONE' &&
          !r.invalidReason &&
          !r.merged &&
          r.firmNameConfirmed &&
          r.stateMatched &&
          r.districtMatched,
      ),
    [rows],
  );

  const pendingConfirmRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.duplicate.matchType === 'NONE' &&
          !r.invalidReason &&
          !r.merged &&
          (!r.firmNameConfirmed || !r.stateMatched || !r.districtMatched),
      ),
    [rows],
  );

  const skippedRowsCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          !r.merged &&
          (r.duplicate.matchType !== 'NONE' || Boolean(r.invalidReason)),
      ).length,
    [rows],
  );

  const importableRows = completeOnly ? completeRows : [...completeRows, ...pendingConfirmRows];

  if (!isOpen) return null;

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'madrosc_leads_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const processCsvText = async (text: string) => {
    setIsParsing(true);
    try {
      const matrix = parseCsvRows(text);
      if (matrix.length <= 1) {
        addToast('CSV file is empty or contains only headers.', 'info');
        setRows([]);
        return;
      }

      const headers = matrix[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
      const seenPhones = new Set<string>();
      const seenGstins = new Set<string>();
      const parsed: ParsedLeadCsvRow[] = [];

      for (let i = 1; i < matrix.length; i++) {
        const vals = matrix[i];
        if (vals.every((v) => !v.trim())) continue;

        const map: Record<string, string> = {};
        headers.forEach((h, idx) => {
          map[h] = (vals[idx] || '').trim();
        });

        const phone = normalizeIndianPhone(map.phone || map.mobile || map.contact || map.phonenumber);
        const gstin = normalizeGstinCode(map.gstin);

        const rawFirm = map.firmname || map.companyname || map.businessname || map.name || '';
        const rawContact = map.contactperson || map.proprietor || map.fullname || '';

        let firmName = rawFirm;
        let firmNameConfirmed = Boolean(rawFirm);
        if (!firmName) {
          if (rawContact) {
            firmName = rawContact;
          } else if (/^\d{10}$/.test(phone)) {
            firmName = `Pending Firm (${phone.slice(-4)})`;
          } else {
            firmName = 'Pending Firm';
          }
          firmNameConfirmed = false;
        }
        const contactPerson = rawContact || rawFirm || 'Proprietor';

        const rawState = map.state || '';
        const rawDistrict = map.district || map.city || map.location || '';
        const loc = smartNormalizeRawLocation(rawState, rawDistrict);

        // STRICTLY skip only missing/invalid phones or duplicates!
        let invalidReason: string | undefined;
        if (!/^\d{10}$/.test(phone)) invalidReason = 'Invalid / missing 10-digit phone';
        else if (seenPhones.has(phone)) invalidReason = 'Duplicate mobile in CSV';
        else if (gstin && seenGstins.has(gstin)) invalidReason = 'Duplicate GSTIN in CSV';

        if (/^\d{10}$/.test(phone)) seenPhones.add(phone);
        if (gstin) seenGstins.add(gstin);

        const duplicate =
          !invalidReason
            ? await checkDuplicate(phone, gstin)
            : ({ matchType: 'NONE' } as LeadDuplicateMatch);

        const execCandidate = map.assignedto || map.executive || '';
        const assignedTo =
          LEAD_EXECUTIVES.find((e) => e.toLowerCase() === execCandidate.toLowerCase()) ||
          LEAD_EXECUTIVES[(i - 1) % LEAD_EXECUTIVES.length];

        parsed.push({
          rowNum: i + 1,
          firmName,
          firmNameConfirmed,
          contactPerson,
          phone,
          email: map.email || '',
          state: loc.state,
          district: loc.district,
          rawLocationHint: loc.rawHint,
          stateMatched: loc.stateMatched,
          districtMatched: loc.districtMatched,
          source: 'Bulk CSV',
          campaignName: map.campaignname || map.campaign || 'Bulk CSV Import',
          gstin,
          expectedFirstOrderValue: Number(map.expectedorder || map.expectedfirstordervalue || 90000) || 90000,
          assignedTo,
          duplicate,
          invalidReason,
        });
      }

      setRows(parsed);
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = (file?: File | null) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      void processCsvText(String(ev.target?.result || ''));
    };
    reader.readAsText(file);
  };

  const handleFixLocation = (rowNum: number, nextState: string, nextDistrict: string) => {
    const matched = matchMasterStateAndDistrict(nextState, nextDistrict);
    setRows((prev) =>
      prev.map((r) =>
        r.rowNum === rowNum
          ? {
              ...r,
              state: matched.state || nextState,
              district: matched.district || nextDistrict,
              stateMatched: matched.stateMatched,
              districtMatched: matched.districtMatched,
            }
          : r,
      ),
    );
  };

  const handleImportValid = async () => {
    if (importableRows.length === 0) return;
    setIsImporting(true);
    try {
      const payload: LeadFormData[] = importableRows.map((r) => {
        const locConfirmed = Boolean(r.stateMatched && r.districtMatched && r.state && r.district);
        return {
          firmName: r.firmName,
          firmNameConfirmed: r.firmNameConfirmed,
          contactPerson: r.contactPerson,
          phoneNormalized: r.phone,
          email: r.email || undefined,
          state: locConfirmed ? r.state : null,
          district: locConfirmed ? r.district : null,
          cityTown: locConfirmed ? r.district : undefined,
          locationConfirmed: locConfirmed,
          rawLocationHint: !locConfirmed && r.rawLocationHint ? r.rawLocationHint : null,
          source: 'Bulk CSV',
          campaignName: r.campaignName,
          businessProfile: 'Prospect · Wholesale Medical',
          licenseReadiness: r.gstin ? 'Verified 20B/21B + GST' : 'Applied / Under Process',
          gstin: r.gstin || undefined,
          expectedFirstOrderValue: r.expectedFirstOrderValue,
          interestedSegments: ['General'],
          assignedTo: r.assignedTo,
        };
      });
      const imported = await bulkImportLeads(payload);
      addToast(`Imported ${imported.length} lead(s) into Acquisition pipeline!`, 'success');
      setRows([]);
      setFileName('');
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Bulk CSV import failed', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">Bulk CSV Lead Import (Frictionless Progressive Profiling)</h2>
            <p className="text-xs text-muted-foreground">
              Only invalid/missing phones and duplicates are skipped — unconfirmed location or firm name leads import immediately to confirm on call.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Download className="size-3.5" />
              Sample CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div
            onClick={() => fileRef.current?.click()}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/30 p-6 text-center hover:border-primary/60 transition-colors cursor-pointer"
          >
            <Upload className="size-6 text-primary" />
            <p className="text-sm font-semibold text-foreground">
              {fileName ? `Loaded: ${fileName}` : 'Click to upload .csv file of PCD franchise inquiries'}
            </p>
            <p className="text-xs text-muted-foreground">
              Expected columns: firm_name, contact_person, phone, state, district, source, campaign_name, gstin
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
          </div>

          {isParsing && (
            <div className="flex items-center justify-center py-8 gap-2 text-sm text-muted-foreground">
              <Spinner className="size-5" /> Validating phones, GSTINs, and normalizing location hints...
            </div>
          )}

          {!isParsing && rows.length > 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-emerald-300/70 bg-emerald-50/70 p-3 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">Ready — Complete</p>
                  <p className="text-xl font-bold text-emerald-900 dark:text-emerald-200 tabular-nums">{completeRows.length}</p>
                  <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">Phone, firm &amp; district confirmed</p>
                </div>
                <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Ready — Confirm on Call</p>
                  <p className="text-xl font-bold text-amber-900 dark:text-amber-200 tabular-nums">{pendingConfirmRows.length}</p>
                  <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">Will import as Details Pending</p>
                </div>
                <div className="rounded-lg border border-rose-300/70 bg-rose-50/70 p-3 dark:border-rose-800/60 dark:bg-rose-950/30">
                  <p className="font-semibold text-rose-800 dark:text-rose-300">Duplicates / Invalid Phone Skipped</p>
                  <p className="text-xl font-bold text-rose-900 dark:text-rose-200 tabular-nums">{skippedRowsCount}</p>
                  <p className="text-[10px] text-rose-700/80 dark:text-rose-300/80">Strictly bad phone or duplicate only</p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Row</th>
                      <th className="px-3 py-2.5">Firm &amp; Contact</th>
                      <th className="px-3 py-2.5">Phone</th>
                      <th className="px-3 py-2.5">State / District (Optional Quick-Fix)</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => {
                      const stateDists = indianStatesAndDistricts[r.state] || [];
                      const hasDup = r.duplicate.matchType !== 'NONE';
                      const hasError = Boolean(r.invalidReason);
                      const needsLocFix = !hasDup && !hasError && (!r.stateMatched || !r.districtMatched);
                      const needsFirmFix = !hasDup && !hasError && !r.firmNameConfirmed;

                      return (
                        <tr key={r.rowNum} className="hover:bg-muted/30">
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">#{r.rowNum}</td>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-foreground">{r.firmName || '—'}</p>
                            <p className="text-[11px] text-muted-foreground">{r.contactPerson}</p>
                            {needsFirmFix && (
                              <span className="mt-0.5 inline-flex items-center rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                Confirm Firm on Call
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{r.phone || '—'}</td>
                          <td className="px-3 py-2.5">
                            {needsLocFix ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap gap-1.5">
                                  <select
                                    value={r.stateMatched ? r.state : ''}
                                    onChange={(e) => handleFixLocation(r.rowNum, e.target.value, '')}
                                    className="rounded border border-amber-400 bg-background px-2 py-1 text-[11px]"
                                  >
                                    <option value="">State (optional)</option>
                                    {indianStates.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={r.districtMatched ? r.district : ''}
                                    onChange={(e) => handleFixLocation(r.rowNum, r.state, e.target.value)}
                                    className="rounded border border-amber-400 bg-background px-2 py-1 text-[11px]"
                                  >
                                    <option value="">District (optional)</option>
                                    {stateDists.map((d) => (
                                      <option key={d} value={d}>
                                        {d}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {r.rawLocationHint && (
                                  <p className="text-[10px] text-amber-700 dark:text-amber-300">
                                    Clue saved: &ldquo;{r.rawLocationHint}&rdquo;
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span>
                                {[r.district, r.state].filter(Boolean).join(', ') || '—'}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {hasError ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                                <AlertTriangle className="size-3" /> {r.invalidReason}
                              </span>
                            ) : r.merged ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Merged &amp; SLA Reset
                              </span>
                            ) : hasDup ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                                  <AlertTriangle className="size-3" />
                                  {r.duplicate.matchType === 'CLIENT'
                                    ? `Client Blocked (${r.duplicate.name})`
                                    : `Lead Match (${r.duplicate.leadCode})`}
                                </span>
                                {r.duplicate.matchType === 'LEAD' && r.duplicate.id && (() => {
                                  const existing = leads.find((l) => l.id === r.duplicate.id);
                                  if (!existing) return null;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMergeTarget({ rowNum: r.rowNum, existingLead: existing, row: r })
                                      }
                                      className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700 cursor-pointer"
                                    >
                                      <GitMerge className="size-2.5" />
                                      Merge
                                    </button>
                                  );
                                })()}
                              </div>
                            ) : needsLocFix || needsFirmFix ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                                Confirm on Call
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Complete
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/40 px-6 py-4">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-foreground">
              <input
                type="checkbox"
                checked={completeOnly}
                onChange={(e) => setCompleteOnly(e.target.checked)}
                className="rounded border-input text-primary"
              />
              Import only Complete rows
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importableRows.length === 0 || isImporting}
              onClick={handleImportValid}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
            >
              {isImporting ? <Spinner className="size-4" /> : null}
              {completeOnly
                ? `Import ${completeRows.length} Complete Leads`
                : `Import All Valid Leads (${completeRows.length} Complete + ${pendingConfirmRows.length} Pending Details)`}
            </button>
          </div>
        </div>
      </div>

      {mergeTarget && (
        <DuplicateMergeModal
          isOpen
          onClose={() => setMergeTarget(null)}
          existingLead={mergeTarget.existingLead}
          newInquiry={{
            firmName: mergeTarget.row.firmName,
            contactPerson: mergeTarget.row.contactPerson,
            phone: mergeTarget.row.phone,
            source: mergeTarget.row.source,
            district: mergeTarget.row.district || undefined,
            state: mergeTarget.row.state || undefined,
            notes: `CSV Re-Inquiry (${mergeTarget.row.campaignName || 'Bulk CSV'})`,
          }}
          onMerged={() => {
            setRows((prev) =>
              prev.map((row) =>
                row.rowNum === mergeTarget.rowNum ? { ...row, merged: true } : row,
              ),
            );
            setMergeTarget(null);
          }}
        />
      )}
    </div>
  );
};
