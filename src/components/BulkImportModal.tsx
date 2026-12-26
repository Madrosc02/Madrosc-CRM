// components/BulkImportModal.tsx
import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { Customer, CustomerTier } from '../types';
import { parseCsvRows } from '../utils';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import { upsertStructuredTag } from '../lib/partnerMetadata';
import Spinner from './ui/Spinner';

type ParsedCustomer = Omit<Customer, 'id' | 'avatar' | 'lastUpdated'>;

interface FySaleEntry {
    amount: number;
    date: string;
    label: string;
}

interface ParsedRowWithFy {
    customer: ParsedCustomer;
    fySales: FySaleEntry[];
    fyTotal: number;
}

interface DuplicateSkipRow {
    rowNumber: number;
    firmName: string;
    mobile: string;
    gstin: string;
    reason: string;
}

interface FyMonthSpec {
    shortName: string;
    fullName: string;
    year: number;
    monthIndex0: number;
    headerKey: string;
    label: string;
    isoDate: string;
    isCurrentMonth: boolean;
    isElapsed: boolean;
    aliases: string[];
    exampleAmount: number;
}

const FY_MONTH_DEFS = [
    { shortName: 'Apr', fullName: 'April', monthIndex0: 3, exampleAmount: 110000 },
    { shortName: 'May', fullName: 'May', monthIndex0: 4, exampleAmount: 125000 },
    { shortName: 'Jun', fullName: 'June', monthIndex0: 5, exampleAmount: 135000 },
    { shortName: 'Jul', fullName: 'July', monthIndex0: 6, exampleAmount: 145000 },
    { shortName: 'Aug', fullName: 'August', monthIndex0: 7, exampleAmount: 160000 },
    { shortName: 'Sep', fullName: 'September', monthIndex0: 8, exampleAmount: 155000 },
    { shortName: 'Oct', fullName: 'October', monthIndex0: 9, exampleAmount: 175000 },
    { shortName: 'Nov', fullName: 'November', monthIndex0: 10, exampleAmount: 165000 },
    { shortName: 'Dec', fullName: 'December', monthIndex0: 11, exampleAmount: 150000 },
    { shortName: 'Jan', fullName: 'January', monthIndex0: 0, exampleAmount: 0 },
    { shortName: 'Feb', fullName: 'February', monthIndex0: 1, exampleAmount: 0 },
    { shortName: 'Mar', fullName: 'March', monthIndex0: 2, exampleAmount: 0 },
] as const;

function getCurrentFySpecs(now = new Date()): {
    fyLabel: string;
    fySlug: string;
    months: FyMonthSpec[];
} {
    const curYear = now.getFullYear();
    const curMonth0 = now.getMonth();
    const fyStartYear = curMonth0 >= 3 ? curYear : curYear - 1;
    const fyEndShort = String((fyStartYear + 1) % 100).padStart(2, '0');
    const fyLabel = `FY ${fyStartYear}-${fyEndShort}`;
    const fySlug = `fy${fyStartYear}_${fyEndShort}`;

    const months: FyMonthSpec[] = FY_MONTH_DEFS.map((m) => {
        const year = m.monthIndex0 >= 3 ? fyStartYear : fyStartYear + 1;
        const mm = String(m.monthIndex0 + 1).padStart(2, '0');
        const isCurrentMonth = year === curYear && m.monthIndex0 === curMonth0;
        const isElapsed = year < curYear || (year === curYear && m.monthIndex0 <= curMonth0);
        const day = isCurrentMonth ? Math.max(1, Math.min(now.getDate(), 15)) : 15;
        const dd = String(day).padStart(2, '0');
        const shortLower = m.shortName.toLowerCase();
        const fullLower = m.fullName.toLowerCase();
        const yr2 = String(year).slice(-2);

        return {
            shortName: m.shortName,
            fullName: m.fullName,
            year,
            monthIndex0: m.monthIndex0,
            headerKey: `sale${m.shortName}${year}`,
            label: `${m.shortName} ${year}`,
            isoDate: `${year}-${mm}-${dd}`,
            isCurrentMonth,
            isElapsed,
            exampleAmount: isElapsed ? m.exampleAmount : 0,
            aliases: [
                `sale${shortLower}${year}`,
                `sales${shortLower}${year}`,
                `${shortLower}${year}`,
                `${fullLower}${year}`,
                `sale${shortLower}${yr2}`,
                `sales${shortLower}${yr2}`,
                `${shortLower}${yr2}`,
                `sale${shortLower}`,
                `sales${shortLower}`,
                shortLower,
                fullLower,
            ],
        };
    });

    return { fyLabel, fySlug, months };
}

function normalizeMobile(raw?: string | null): string {
    const digits = (raw || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeGstin(raw?: string | null): string {
    return (raw || '').trim().toUpperCase();
}

function parseCurrencyNumber(raw?: string | null): number {
    if (!raw) return 0;
    const cleaned = String(raw).replace(/[₹,\s]/g, '').trim();
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

const BulkImportModal: React.FC = () => {
    const { closeBulkImportModal, bulkAddCustomers, customers: existingCustomers } = useApp();
    const { addToast } = useToast();

    const fySpecs = useMemo(() => getCurrentFySpecs(), []);

    const [includeFyColumns, setIncludeFyColumns] = useState(true);
    const [parsedRows, setParsedRows] = useState<ParsedRowWithFy[]>([]);
    const [skippedDuplicates, setSkippedDuplicates] = useState<DuplicateSkipRow[]>([]);
    const [isParsing, setIsParsing] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const downloadTemplate = () => {
        const baseLeadCols = [
            'firmName',
            'personName',
            'contact',
            'alternateContact',
            'email',
            'state',
            'district',
            'monopolyStatus',
            'monopolyDistrict',
            'tier',
            'gstin',
            'dl20bNo',
            'dl20bExpiry',
            'dl21bNo',
            'dl21bExpiry',
            'creditLimit',
            'creditDays',
            'preferredTransport',
            'assignedExecutive',
        ];
        const baseLeadExample = [
            'Arogya Pharma Distributors',
            'Amit Kumar',
            '9988776655',
            '8877665544',
            'orders@arogyapharma.in',
            'Maharashtra',
            'Pune',
            'Monopoly',
            'Pune',
            'Silver',
            '27AABCU9603R1ZM',
            'MH-PUN-20B-112',
            '2027-06-30',
            'MH-PUN-21B-113',
            '2027-06-30',
            '400000',
            '30',
            'VRL Logistics',
            'Sneha M.',
        ];

        const fyCols = includeFyColumns ? fySpecs.months.map((m) => m.headerKey) : [];
        const fyExample = includeFyColumns
            ? fySpecs.months.map((m) => String(m.exampleAmount))
            : [];

        const tailCols = [
            'salesThisMonth',
            'avg6MoSales',
            'outstandingBalance',
            'daysSinceLastOrder',
        ];
        const tailExample = ['150000', '160000', '25000', '12'];

        const headers = [...baseLeadCols, ...fyCols, ...tailCols].join(',');
        const exampleRow = [...baseLeadExample, ...fyExample, ...tailExample].join(',');
        const csvContent = `${headers}\n${exampleRow}`;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = includeFyColumns
            ? `madrosc_franchise_import_${fySpecs.fySlug}_monthly_template.csv`
            : 'madrosc_franchise_import_template.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const processCsvData = (data: string) => {
        setIsParsing(true);
        try {
            const rows = parseCsvRows(data);
            if (rows.length <= 1) {
                addToast('CSV file is empty or has no data rows.', 'info');
                setParsedRows([]);
                setSkippedDuplicates([]);
                return;
            }
            const rawHeaders = rows[0].map((h) => h.trim());
            const lowerHeaders = rawHeaders.map((h) => h.toLowerCase().replace(/[\s_-]+/g, ''));

            const hasNameHeader = lowerHeaders.some(
                (h) => h === 'name' || h === 'firmname' || h === 'businessname',
            );
            const hasContactHeader = lowerHeaders.some(
                (h) => h === 'contact' || h === 'mobile' || h === 'phone',
            );
            const hasStateHeader = lowerHeaders.includes('state');
            const hasDistrictHeader =
                lowerHeaders.includes('district') || lowerHeaders.includes('monopolydistrict');

            if (!hasNameHeader || !hasContactHeader || !hasStateHeader || !hasDistrictHeader) {
                addToast(
                    'CSV headers must include firmName (or name), contact (or mobile), state, and district.',
                    'error',
                );
                setParsedRows([]);
                setSkippedDuplicates([]);
                return;
            }

            // Duplicate lookup sets from existing CRM partners (Mobile + GSTIN)
            const existingMobileByNum = new Map<string, string>();
            const existingGstinByCode = new Map<string, string>();
            for (const c of existingCustomers) {
                const m = normalizeMobile(c.contact);
                if (m.length === 10) existingMobileByNum.set(m, c.firmName || c.name);
                const gst = normalizeGstin(
                    c.gstin || (c.tags || []).find((t) => t.toLowerCase().startsWith('gstin:'))?.slice(6),
                );
                if (gst) existingGstinByCode.set(gst, c.firmName || c.name);
            }

            const seenMobiles = new Map<string, string>();
            const seenGstins = new Map<string, string>();
            const validList: ParsedRowWithFy[] = [];
            const duplicates: DuplicateSkipRow[] = [];

            for (let i = 1; i < rows.length; i++) {
                const values = rows[i];
                if (values.every((v) => !v.trim())) continue;

                const rowMap: Record<string, string> = {};
                lowerHeaders.forEach((key, index) => {
                    rowMap[key] = values[index]?.trim() || '';
                });

                const firmName = rowMap.firmname || rowMap.businessname || rowMap.name || '';
                const personName =
                    rowMap.personname || rowMap.proprietor || rowMap.contactperson || firmName || 'Proprietor';
                const contact = normalizeMobile(rowMap.contact || rowMap.mobile || rowMap.phone);
                const alternateContact = normalizeMobile(rowMap.alternatecontact || rowMap.altmobile);
                const gstin = normalizeGstin(rowMap.gstin);

                if (!firmName && !contact) continue;

                let dupReason = '';
                if (contact && contact.length === 10) {
                    const existingOwner = existingMobileByNum.get(contact);
                    const fileOwner = seenMobiles.get(contact);
                    if (existingOwner) {
                        dupReason = `Duplicate Mobile (${contact}) — matches ${existingOwner}`;
                    } else if (fileOwner) {
                        dupReason = `Duplicate Mobile (${contact}) — repeated in CSV (${fileOwner})`;
                    }
                }
                if (!dupReason && gstin) {
                    const existingOwner = existingGstinByCode.get(gstin);
                    const fileOwner = seenGstins.get(gstin);
                    if (existingOwner) {
                        dupReason = `Duplicate GSTIN (${gstin}) — matches ${existingOwner}`;
                    } else if (fileOwner) {
                        dupReason = `Duplicate GSTIN (${gstin}) — repeated in CSV (${fileOwner})`;
                    }
                }

                if (dupReason) {
                    duplicates.push({
                        rowNumber: i + 1,
                        firmName: firmName || 'Unnamed',
                        mobile: contact || '—',
                        gstin: gstin || '—',
                        reason: dupReason,
                    });
                    continue;
                }

                if (contact && contact.length === 10) seenMobiles.set(contact, firmName || 'Row');
                if (gstin) seenGstins.set(gstin, firmName || 'Row');

                const state = rowMap.state || 'Unknown';
                const monopolyDistrict = rowMap.monopolydistrict || rowMap.district || 'Unknown';
                const monopolyRaw = (rowMap.monopolystatus || '').toLowerCase();
                const monopolyStatus = monopolyRaw === 'monopoly' ? 'Monopoly' : 'Non-Monopoly';
                const tierRaw = rowMap.tier || 'Bronze';
                const tier: CustomerTier = ['Platinum', 'Gold', 'Silver', 'Bronze', 'Dead'].includes(tierRaw)
                    ? (tierRaw as CustomerTier)
                    : 'Bronze';

                const dl20bNo = rowMap.dl20bno || rowMap.dl20bnumber || '';
                const dl20bExpiry = rowMap.dl20bexpiry || rowMap.dl20b || '';
                const dl21bNo = rowMap.dl21bno || rowMap.dl21bnumber || '';
                const dl21bExpiry = rowMap.dl21bexpiry || rowMap.dl21b || '';
                const creditLimit = parseCurrencyNumber(rowMap.creditlimit);
                const creditDays = parseCurrencyNumber(rowMap.creditdays);
                const preferredTransport = rowMap.preferredtransport || rowMap.transport || '';
                const assignedExecutive =
                    rowMap.assignedexecutive || rowMap.executive || rowMap.owner || '';

                // Extract Current FY Month-Wise Sales across all 12 months
                const fySales: FySaleEntry[] = [];
                let currentMonthFySale = 0;
                const elapsedMonthAmounts: number[] = [];

                for (const mSpec of fySpecs.months) {
                    let amount = 0;
                    for (const alias of mSpec.aliases) {
                        if (rowMap[alias] !== undefined && rowMap[alias] !== '') {
                            amount = parseCurrencyNumber(rowMap[alias]);
                            break;
                        }
                    }
                    if (mSpec.isElapsed) {
                        elapsedMonthAmounts.push(amount);
                    }
                    if (mSpec.isCurrentMonth && amount > 0) {
                        currentMonthFySale = amount;
                    }
                    if (amount > 0) {
                        fySales.push({
                            amount,
                            date: mSpec.isoDate,
                            label: mSpec.label,
                        });
                    }
                }

                const fyTotal = fySales.reduce((s, item) => s + item.amount, 0);
                const explicitThisMonth = parseCurrencyNumber(rowMap.salesthismonth);
                const salesThisMonth =
                    explicitThisMonth > 0 ? explicitThisMonth : currentMonthFySale;

                const explicitAvg6Mo = parseCurrencyNumber(rowMap.avg6mosales);
                let avg6MoSales = explicitAvg6Mo;
                if (avg6MoSales === 0 && elapsedMonthAmounts.length > 0) {
                    const last6 = elapsedMonthAmounts.slice(-6);
                    const sumLast6 = last6.reduce((s, v) => s + v, 0);
                    if (sumLast6 > 0) {
                        avg6MoSales = Math.round(sumLast6 / last6.length);
                    }
                }

                let tags: string[] = [];
                if (assignedExecutive) tags = upsertStructuredTag(tags, 'Owner:', assignedExecutive);
                if (gstin) tags = upsertStructuredTag(tags, 'GSTIN:', gstin);
                if (dl20bNo) tags = upsertStructuredTag(tags, 'DL20BNo:', dl20bNo);
                if (dl20bExpiry) tags = upsertStructuredTag(tags, 'DL20B:', dl20bExpiry);
                if (dl21bNo) tags = upsertStructuredTag(tags, 'DL21BNo:', dl21bNo);
                if (dl21bExpiry) tags = upsertStructuredTag(tags, 'DL21B:', dl21bExpiry);
                if (dl20bExpiry || dl21bExpiry) {
                    tags = upsertStructuredTag(tags, 'DLExp:', dl20bExpiry || dl21bExpiry);
                }
                if (creditLimit > 0) tags = upsertStructuredTag(tags, 'CreditLimit:', String(creditLimit));
                if (creditDays > 0) tags = upsertStructuredTag(tags, 'CreditDays:', String(creditDays));
                if (preferredTransport) tags = upsertStructuredTag(tags, 'Transport:', preferredTransport);

                validList.push({
                    customer: {
                        name: firmName || 'Unnamed',
                        firmName: firmName || 'Unnamed',
                        personName,
                        email: rowMap.email || undefined,
                        monopolyStatus,
                        contact: contact || '0000000000',
                        alternateContact: alternateContact || undefined,
                        state,
                        district: monopolyDistrict,
                        gstin: gstin || undefined,
                        dl20bExpiry: dl20bExpiry || undefined,
                        dl21bExpiry: dl21bExpiry || undefined,
                        dlExpiryDate: dl20bExpiry || dl21bExpiry || undefined,
                        tier,
                        salesThisMonth,
                        avg6MoSales,
                        outstandingBalance: parseCurrencyNumber(rowMap.outstandingbalance),
                        daysSinceLastOrder: rowMap.dayssincelastorder !== undefined && String(rowMap.dayssincelastorder).trim() !== ''
                            ? parseCurrencyNumber(rowMap.dayssincelastorder)
                            : null,
                        tags,
                    },
                    fySales,
                    fyTotal,
                });
            }

            setParsedRows(validList);
            setSkippedDuplicates(duplicates);

            if (validList.length > 0 || duplicates.length > 0) {
                addToast(
                    `${validList.length} ready to import${duplicates.length > 0 ? `, ${duplicates.length} duplicate(s) skipped` : ''}.`,
                    duplicates.length > 0 ? 'info' : 'success',
                );
            } else {
                addToast('No customer data found in the file.', 'info');
            }
        } catch {
            addToast('Error parsing CSV file. Please check the format.', 'error');
            setParsedRows([]);
            setSkippedDuplicates([]);
        } finally {
            setIsParsing(false);
        }
    };

    const handleFileSelect = (file: File | null) => {
        if (!file) return;

        if (/\.(xlsx|xls)$/i.test(file.name)) {
            addToast('Please save your Excel sheet as CSV (UTF-8) before uploading.', 'error');
            return;
        }
        if (file.type !== 'text/csv' && !/\.(csv|tsv|txt)$/i.test(file.name)) {
            addToast('Invalid file type. Please upload a CSV file.', 'error');
            return;
        }

        setSelectedFile(file);
        const reader = new FileReader();
        reader.onload = (e) => {
            const text = e.target?.result as string;
            processCsvData(text);
        };
        reader.readAsText(file);
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        handleFileSelect(e.target.files ? e.target.files[0] : null);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragOver(true);
    };

    const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragOver(false);
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragOver(false);
        handleFileSelect(e.dataTransfer.files ? e.dataTransfer.files[0] : null);
    };

    const handleRemoveFile = () => {
        setSelectedFile(null);
        setParsedRows([]);
        setSkippedDuplicates([]);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const totalFySalesImported = useMemo(
        () => parsedRows.reduce((s, r) => s + r.fyTotal, 0),
        [parsedRows],
    );
    const totalMonthlyEntries = useMemo(
        () => parsedRows.reduce((s, r) => s + r.fySales.length, 0),
        [parsedRows],
    );

    const handleImport = async () => {
        if (parsedRows.length === 0) {
            addToast('No non-duplicate franchise clients to import.', 'info');
            return;
        }
        setIsImporting(true);
        try {
            const customersPayload = parsedRows.map((r) => r.customer);
            const fySalesPayload = parsedRows.map((r) =>
                r.fySales.map((s) => ({ amount: s.amount, date: s.date })),
            );

            let warningMessage = '';
            await bulkAddCustomers(customersPayload, fySalesPayload, (w) => {
                warningMessage = w;
            });

            if (warningMessage) {
                addToast(warningMessage, 'info');
            } else {
                addToast(
                    `${parsedRows.length} franchise client(s) imported${
                        totalMonthlyEntries > 0
                            ? ` with ${totalMonthlyEntries} ${fySpecs.fyLabel} monthly sale entries (${formatLakhs(totalFySalesImported)})`
                            : ''
                    }${skippedDuplicates.length > 0 ? ` (${skippedDuplicates.length} duplicate(s) skipped)` : ''}!`,
                    'success',
                );
            }
            closeBulkImportModal();
        } catch (e: any) {
            console.error('Bulk Import Exception:', e);
            addToast(`Failed to import customers: ${e.message || 'Check console for details'}`, 'error');
        } finally {
            setIsImporting(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={closeBulkImportModal}
        >
            <div
                className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-2xl modal-content max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-5 border-b dark:border-gray-700 flex justify-between items-center">
                    <div>
                        <h3 className="text-xl font-semibold">Bulk Import Franchise Clients</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Includes {fySpecs.fyLabel} Month-Wise Sales ({fySpecs.months[0].label}–{fySpecs.months[11].label}), GSTIN, DL 20B/21B, Credit &amp; Duplicate checks
                        </p>
                    </div>
                    <button type="button" onClick={closeBulkImportModal} className="cursor-pointer">
                        <i className="fas fa-times"></i>
                    </button>
                </div>

                <div className="p-6 space-y-4 overflow-y-auto">
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                        Upload a CSV file (exported from Excel or Marg ERP) matching our PCD pharma template. Month-wise sales from {fySpecs.fyLabel} automatically sync into Partner Billing Trends &amp; YTD KPIs.
                    </p>

                    {/* Current FY Month-Wise Template Controls */}
                    <div className="rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={includeFyColumns}
                                    onChange={(e) => setIncludeFyColumns(e.target.checked)}
                                    className="rounded border-slate-300 text-blue-600"
                                />
                                Include All 12 {fySpecs.fyLabel} Month-Wise Sales Columns in Template
                            </label>
                            <button
                                type="button"
                                onClick={downloadTemplate}
                                className="btn-secondary text-xs font-semibold cursor-pointer"
                            >
                                <i className="fas fa-download mr-1.5"></i>Download PCD CSV Template
                            </button>
                        </div>

                        {includeFyColumns && (
                            <div className="flex flex-wrap gap-1">
                                {fySpecs.months.map((m) => (
                                    <span
                                        key={m.headerKey}
                                        className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold border ${
                                            m.isCurrentMonth
                                                ? 'border-blue-400 bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200'
                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {m.headerKey}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        accept=".csv,.tsv,.txt"
                        className="hidden"
                    />

                    {!selectedFile ? (
                        <div
                            onDrop={handleDrop}
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            className={`flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${
                                isDragOver
                                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/50'
                                    : 'border-gray-300 dark:border-gray-600 hover:border-blue-400'
                            }`}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <i className="fas fa-upload text-3xl text-gray-400 mb-3"></i>
                            <p className="font-semibold">Drag &amp; drop your CSV file here</p>
                            <p className="text-sm text-gray-500">or click to browse</p>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between p-4 border rounded-lg bg-gray-50 dark:bg-gray-700">
                            <div className="flex items-center gap-3">
                                <i className="fas fa-file-csv text-3xl text-green-500"></i>
                                <div>
                                    <p className="font-semibold">{selectedFile.name}</p>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        {(selectedFile.size / 1024).toFixed(2)} KB
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleRemoveFile}
                                className="text-red-500 hover:text-red-700 text-lg font-bold cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>
                    )}

                    {isParsing && <Spinner />}

                    {skippedDuplicates.length > 0 && (
                        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 mb-2">
                                Duplicates Blocked ({skippedDuplicates.length})
                            </h4>
                            <ul className="max-h-28 overflow-y-auto text-xs space-y-1 text-amber-900 dark:text-amber-200">
                                {skippedDuplicates.map((d) => (
                                    <li key={`${d.rowNumber}-${d.mobile}-${d.gstin}`}>
                                        Row {d.rowNumber} ({d.firmName}): {d.reason}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {parsedRows.length > 0 && (
                        <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="font-semibold text-sm">
                                    Valid &amp; Ready to Import ({parsedRows.length} partner{parsedRows.length === 1 ? '' : 's'})
                                </h4>
                                {totalFySalesImported > 0 && (
                                    <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                        {fySpecs.fyLabel} Sales: {formatLakhs(totalFySalesImported)} ({totalMonthlyEntries} month entries)
                                    </span>
                                )}
                            </div>
                            <div className="max-h-36 overflow-y-auto text-xs mt-2 p-2.5 bg-gray-50 dark:bg-gray-900 rounded border dark:border-gray-700">
                                <ul className="list-disc pl-5 space-y-1">
                                    {parsedRows.slice(0, 6).map(({ customer: c, fySales, fyTotal }, i) => (
                                        <li key={i}>
                                            <span className="font-semibold">{c.firmName}</span> — {c.district}, {c.state} · {c.contact}
                                            {fyTotal > 0 && (
                                                <span className="ml-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                                                    · {fySpecs.fyLabel}: {formatINR(fyTotal)} ({fySales.length} mos)
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                    {parsedRows.length > 6 && (
                                        <li>... and {parsedRows.length - 6} more.</li>
                                    )}
                                </ul>
                            </div>
                        </div>
                    )}
                </div>

                <div className="p-5 border-t dark:border-gray-700 flex justify-end gap-3">
                    <button type="button" onClick={closeBulkImportModal} className="btn-secondary cursor-pointer">
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleImport}
                        disabled={isImporting || parsedRows.length === 0}
                        className="btn-primary flex items-center cursor-pointer"
                    >
                        {isImporting && <Spinner size="sm" className="mr-2" />}
                        {isImporting ? 'Importing...' : `Import ${parsedRows.length} Valid Clients`}
                    </button>
                </div>
                <style>{`
                    .btn-primary { padding: 0.5rem 1rem; font-weight: 500; color: white; background-color: #2563EB; border-radius: 0.375rem; }
                    .btn-primary:hover { background-color: #1D4ED8; }
                    .btn-primary:disabled { background-color: #93C5FD; cursor: not-allowed; }
                    .btn-secondary { padding: 0.5rem 1rem; font-weight: 500; border: 1px solid #D1D5DB; border-radius: 0.375rem; }
                    .dark .btn-secondary { border-color: #4B5563; background-color: #374151; }
                `}</style>
            </div>
        </div>
    );
};

export default BulkImportModal;
