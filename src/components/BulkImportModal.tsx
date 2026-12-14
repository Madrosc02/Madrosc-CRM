// components/BulkImportModal.tsx
import React, { useState, useRef } from 'react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { Customer, CustomerTier } from '../types';
import { parseCsvRows } from '../utils';
import { upsertStructuredTag } from '../lib/partnerMetadata';
import Spinner from './ui/Spinner';

type ParsedCustomer = Omit<Customer, 'id' | 'avatar' | 'lastUpdated'>;

interface DuplicateSkipRow {
    rowNumber: number;
    firmName: string;
    mobile: string;
    gstin: string;
    reason: string;
}

function normalizeMobile(raw?: string | null): string {
    const digits = (raw || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeGstin(raw?: string | null): string {
    return (raw || '').trim().toUpperCase();
}

const BulkImportModal: React.FC = () => {
    const { closeBulkImportModal, bulkAddCustomers, customers: existingCustomers } = useApp();
    const { addToast } = useToast();

    const [parsedCustomers, setParsedCustomers] = useState<ParsedCustomer[]>([]);
    const [skippedDuplicates, setSkippedDuplicates] = useState<DuplicateSkipRow[]>([]);
    const [isParsing, setIsParsing] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const TEMPLATE_HEADERS =
        'firmName,personName,contact,alternateContact,email,state,district,monopolyStatus,monopolyDistrict,tier,gstin,dl20bNo,dl20bExpiry,dl21bNo,dl21bExpiry,creditLimit,creditDays,preferredTransport,assignedExecutive,salesThisMonth,avg6MoSales,outstandingBalance,daysSinceLastOrder';
    const TEMPLATE_EXAMPLE =
        'Arogya Pharma Distributors,Amit Kumar,9988776655,8877665544,orders@arogyapharma.in,Maharashtra,Pune,Monopoly,Pune,Silver,27AABCU9603R1ZM,MH-PUN-20B-112,2027-06-30,MH-PUN-21B-113,2027-06-30,400000,30,VRL Logistics,Sneha M.,150000,180000,25000,12';

    const downloadTemplate = () => {
        const csvContent = `${TEMPLATE_HEADERS}\n${TEMPLATE_EXAMPLE}`;
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'madrosc_franchise_import_template.csv';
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
                setParsedCustomers([]);
                setSkippedDuplicates([]);
                return;
            }
            const rawHeaders = rows[0].map(h => h.trim());
            const lowerHeaders = rawHeaders.map(h => h.toLowerCase().replace(/[\s_-]+/g, ''));

            const hasNameHeader = lowerHeaders.some(h => h === 'name' || h === 'firmname' || h === 'businessname');
            const hasContactHeader = lowerHeaders.some(h => h === 'contact' || h === 'mobile' || h === 'phone');
            const hasStateHeader = lowerHeaders.includes('state');
            const hasDistrictHeader = lowerHeaders.includes('district') || lowerHeaders.includes('monopolydistrict');

            if (!hasNameHeader || !hasContactHeader || !hasStateHeader || !hasDistrictHeader) {
                addToast(
                    'CSV headers must include firmName (or name), contact (or mobile), state, and district.',
                    'error',
                );
                setParsedCustomers([]);
                setSkippedDuplicates([]);
                return;
            }

            // Build lookup sets from existing CRM partners for Mobile + GSTIN duplicate detection
            const existingMobileByNum = new Map<string, string>();
            const existingGstinByCode = new Map<string, string>();
            for (const c of existingCustomers) {
                const m = normalizeMobile(c.contact);
                if (m.length === 10) existingMobileByNum.set(m, c.firmName || c.name);
                const gst = normalizeGstin(
                    c.gstin || (c.tags || []).find(t => t.toLowerCase().startsWith('gstin:'))?.slice(6),
                );
                if (gst) existingGstinByCode.set(gst, c.firmName || c.name);
            }

            const seenMobiles = new Map<string, string>();
            const seenGstins = new Map<string, string>();
            const validList: ParsedCustomer[] = [];
            const duplicates: DuplicateSkipRow[] = [];

            for (let i = 1; i < rows.length; i++) {
                const values = rows[i];
                if (values.every(v => !v.trim())) continue;

                const rowMap: Record<string, string> = {};
                lowerHeaders.forEach((key, index) => {
                    rowMap[key] = values[index]?.trim() || '';
                });

                const firmName = rowMap.firmname || rowMap.businessname || rowMap.name || '';
                const personName = rowMap.personname || rowMap.proprietor || rowMap.contactperson || firmName || 'Proprietor';
                const contact = normalizeMobile(rowMap.contact || rowMap.mobile || rowMap.phone);
                const alternateContact = normalizeMobile(rowMap.alternatecontact || rowMap.altmobile);
                const gstin = normalizeGstin(rowMap.gstin);

                if (!firmName && !contact) continue;

                // Duplicate detection by Mobile Number and GSTIN (CRM + within file)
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
                const creditLimit = Math.round(Number(rowMap.creditlimit) || 0);
                const creditDays = Math.round(Number(rowMap.creditdays) || 0);
                const preferredTransport = rowMap.preferredtransport || rowMap.transport || '';
                const assignedExecutive = rowMap.assignedexecutive || rowMap.executive || rowMap.owner || '';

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
                    salesThisMonth: Number(rowMap.salesthismonth) || 0,
                    avg6MoSales: Number(rowMap.avg6mosales) || 0,
                    outstandingBalance: Number(rowMap.outstandingbalance) || 0,
                    daysSinceLastOrder: Number(rowMap.dayssincelastorder) || 0,
                    tags,
                });
            }

            setParsedCustomers(validList);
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
            setParsedCustomers([]);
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
        setParsedCustomers([]);
        setSkippedDuplicates([]);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleImport = async () => {
        if (parsedCustomers.length === 0) {
            addToast('No non-duplicate franchise clients to import.', 'info');
            return;
        }
        setIsImporting(true);
        try {
            await bulkAddCustomers(parsedCustomers);
            addToast(
                `${parsedCustomers.length} franchise client(s) imported${
                    skippedDuplicates.length > 0 ? ` (${skippedDuplicates.length} duplicate(s) skipped)` : ''
                }!`,
                'success',
            );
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
                onClick={e => e.stopPropagation()}
            >
                <div className="p-5 border-b dark:border-gray-700 flex justify-between items-center">
                    <div>
                        <h3 className="text-xl font-semibold">Bulk Import Franchise Clients</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Includes GSTIN, DL 20B/21B, Monopoly District, Credit Limit &amp; Executive with Mobile/GSTIN duplicate checks
                        </p>
                    </div>
                    <button type="button" onClick={closeBulkImportModal} className="cursor-pointer">
                        <i className="fas fa-times"></i>
                    </button>
                </div>

                <div className="p-6 space-y-4 overflow-y-auto">
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                        Upload a CSV file (exported from Excel or Marg ERP) matching our PCD pharma template. Duplicate Mobile Numbers and GSTINs are automatically flagged and skipped.
                    </p>
                    <button type="button" onClick={downloadTemplate} className="btn-secondary cursor-pointer">
                        <i className="fas fa-download mr-2"></i>Download PCD CSV Template
                    </button>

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
                                {skippedDuplicates.map(d => (
                                    <li key={`${d.rowNumber}-${d.mobile}-${d.gstin}`}>
                                        Row {d.rowNumber} ({d.firmName}): {d.reason}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {parsedCustomers.length > 0 && (
                        <div>
                            <h4 className="font-semibold text-sm">
                                Valid &amp; Ready to Import ({parsedCustomers.length} partner{parsedCustomers.length === 1 ? '' : 's'})
                            </h4>
                            <div className="max-h-36 overflow-y-auto text-xs mt-2 p-2.5 bg-gray-50 dark:bg-gray-900 rounded border dark:border-gray-700">
                                <ul className="list-disc pl-5 space-y-1">
                                    {parsedCustomers.slice(0, 6).map((c, i) => (
                                        <li key={i}>
                                            <span className="font-semibold">{c.firmName}</span> — {c.district}, {c.state} · {c.contact}
                                            {c.gstin ? ` · GSTIN: ${c.gstin}` : ''}
                                        </li>
                                    ))}
                                    {parsedCustomers.length > 6 && (
                                        <li>... and {parsedCustomers.length - 6} more.</li>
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
                        disabled={isImporting || parsedCustomers.length === 0}
                        className="btn-primary flex items-center cursor-pointer"
                    >
                        {isImporting && <Spinner size="sm" className="mr-2" />}
                        {isImporting ? 'Importing...' : `Import ${parsedCustomers.length} Valid Clients`}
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
