import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone, MessageSquare, FileText, Search, Download, X, UserCheck, Award, Layers, FilePlus2, CreditCard, ListTodo, BookOpen } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import TableSkeleton from './skeletons/TableSkeleton';
import { Customer, CustomerTier } from '../types';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import BulkActionModal from './BulkActionModal';
import { buildWhatsAppUrl } from '../utils';
import {
    buildStateFilterOptions,
    indianStatesAndDistricts,
    resolveMasterStateName,
} from '../data/indianStatesAndDistricts';
import { formatINR } from '../lib/currencyFormat';
import { compareRecency, formatOrderRecency } from '../lib/orderRecency';
import {
    extractPartnerMeta,
    getAvailableExecutives,
    getCustomerDlStatus,
    getCustomerVisibleTags,
    getSanctionedCreditLimit,
    MADROSC_DIVISIONS,
    upsertStructuredTag,
} from '../lib/partnerMetadata';
import { buildPartnerCallContext } from '../lib/analyticsHubEngine';

const EXECUTIVE_FILTER_OPTIONS: string[] = [];

const CustomerRow: React.FC<{
    customer: Customer;
    isSelected: boolean;
    onToggleSelect: (id: string) => void;
}> = ({ customer, isSelected, onToggleSelect }) => {
    const navigate = useNavigate();
    const { openDetailModal, openPartnerQuickModal, invoices, allPayments, products } = useApp();

    const meta = useMemo(() => extractPartnerMeta(customer), [customer]);
    const dlStatus = useMemo(() => getCustomerDlStatus(customer), [customer]);
    const visibleTags = useMemo(() => getCustomerVisibleTags(customer.tags), [customer.tags]);
    const creditLimit = useMemo(() => getSanctionedCreditLimit(customer), [customer]);
    const balance = Math.max(0, Number(customer.outstandingBalance) || 0);
    const utilPct = creditLimit > 0 ? Math.min(100, Math.round((balance / creditLimit) * 100)) : 0;

    const utilBarColor =
        utilPct >= 90 ? 'bg-rose-500' : utilPct >= 65 ? 'bg-amber-500' : 'bg-emerald-500';
    const utilTextColor =
        utilPct >= 90
            ? 'text-rose-600 dark:text-rose-400'
            : utilPct >= 65
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-emerald-600 dark:text-emerald-400';

    const TIER_STYLES: { [key in Customer['tier']]: string } = {
        Platinum: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
        Gold: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200',
        Silver: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
        Bronze: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200',
        Dead: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
    };

    const dlBadgeStyle =
        dlStatus.status === 'valid'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
            : dlStatus.status === 'expiring'
              ? 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
              : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50';

    const handleWhatsApp = (e: React.MouseEvent) => {
        e.stopPropagation();
        const greeting = `Hi ${customer.personName || customer.firmName}, this is regarding your Madrosc Pharma account.`;
        const paymentReminder = balance > 0 ? ` Outstanding balance is ${formatINR(balance)}.` : '';
        const url = buildWhatsAppUrl(customer.contact, greeting + paymentReminder);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleCallMode = (e: React.MouseEvent) => {
        e.stopPropagation();
        const ctx = buildPartnerCallContext({
            customer,
            invoices,
            payments: allPayments,
            products,
            source: 'Clients',
        });
        navigate(ctx.callModeUrl);
    };

    const sparklineData = useMemo(() => {
        const avg = customer.avg6MoSales || 0;
        const cur = customer.salesThisMonth || 0;
        return [
            { value: avg * 0.9 },
            { value: avg },
            { value: avg * 1.1 },
            { value: (avg + cur) / 2 },
            { value: cur },
        ];
    }, [customer.avg6MoSales, customer.salesThisMonth]);

    const isTrendingUp = (customer.salesThisMonth || 0) >= (customer.avg6MoSales || 0);
    const sparklineColor = isTrendingUp ? '#10b981' : '#ef4444';
    const locationText = [customer.district, customer.state].filter(Boolean).join(', ');

    return (
        <tr
            className={`group border-b border-slate-200 dark:border-slate-800 transition-colors duration-150 cursor-pointer ${
                isSelected ? 'bg-indigo-50/50 dark:bg-indigo-900/20' : 'hover:bg-slate-50 dark:hover:bg-white/5'
            }`}
            onClick={() => openDetailModal(customer, 'profile')}
        >
            <td className="p-3.5 w-11" onClick={(e) => e.stopPropagation()}>
                <input
                    type="checkbox"
                    aria-label={`Select ${customer.firmName}`}
                    checked={isSelected}
                    onChange={() => onToggleSelect(customer.id)}
                    className="w-4 h-4 text-primary bg-white border-slate-300 rounded focus:ring-primary dark:focus:ring-offset-slate-900 focus:ring-2 dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
                />
            </td>
            <td className="p-3.5">
                <div className="flex items-start gap-3">
                    <img
                        className="h-10 w-10 rounded-full object-cover ring-2 ring-white dark:ring-slate-800 shrink-0 mt-0.5"
                        src={customer.avatar}
                        alt={customer.firmName}
                    />
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-slate-900 dark:text-white leading-snug">
                                {customer.firmName}
                            </p>
                            {meta.owner && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                                    {meta.owner}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            {customer.personName}
                            {customer.contact ? ` · ${customer.contact}` : ''}
                        </p>
                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                            {locationText || 'Location unassigned'}
                            {meta.gstin ? ` · GSTIN: ${meta.gstin}` : ''}
                        </p>

                        {/* Compliance & Monopoly Indicators (single compact line) */}
                        <div className="flex items-center gap-1.5 mt-1.5 flex-nowrap overflow-hidden whitespace-nowrap">
                            {meta.monopolyStatus === 'Monopoly' ? (
                                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/50">
                                    <i className="fas fa-shield-alt text-[9px]" />
                                    Monopoly: {customer.district || customer.state}
                                </span>
                            ) : (
                                <span className="inline-flex shrink-0 items-center text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                                    Non-Monopoly
                                </span>
                            )}

                            <span className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${dlBadgeStyle}`}>
                                {dlStatus.label}
                            </span>

                            {visibleTags.slice(0, 2).map(tag => (
                                <span
                                    key={tag}
                                    className="text-[10px] px-1.5 py-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 truncate max-w-[110px]"
                                >
                                    {tag}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>
            </td>
            <td className="p-3.5 text-center">
                <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${TIER_STYLES[customer.tier]}`}>
                    {customer.tier}
                </span>
            </td>
            <td className="p-3.5 text-right">
                <div className="flex flex-col items-end">
                    <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold tabular-nums">
                        {formatINR(customer.salesThisMonth ?? 0)}
                    </span>
                    <div className="h-5 w-16 mt-1 opacity-80">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={sparklineData}>
                                <Line
                                    type="monotone"
                                    dataKey="value"
                                    stroke={sparklineColor}
                                    strokeWidth={2}
                                    dot={false}
                                    isAnimationActive={false}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </td>
            <td className="p-3.5 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {formatINR(customer.avg6MoSales ?? 0)}
            </td>
            <td className="p-3.5 text-right min-w-[180px]">
                <div className="flex flex-col items-end gap-1">
                    <div className="font-mono text-xs tabular-nums">
                        <span className={balance > 0 ? 'font-bold text-slate-900 dark:text-slate-100' : 'font-semibold text-emerald-600 dark:text-emerald-400'}>
                            {formatINR(balance)}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500"> / {formatINR(creditLimit)}</span>
                    </div>
                    <div className="w-full max-w-[155px] flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all ${utilBarColor}`}
                                style={{ width: `${utilPct}%` }}
                            />
                        </div>
                        <span className={`text-[10px] font-semibold tabular-nums ${utilTextColor}`}>
                            {utilPct}%
                        </span>
                    </div>
                </div>
            </td>
            <td className="p-3.5 text-center text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {formatOrderRecency(customer.daysSinceLastOrder, 'plain')}
            </td>
            <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                <div className="flex flex-col items-end gap-1.5">
                    <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                            type="button"
                            onClick={handleCallMode}
                            title="Open in Call Mode"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                            <Phone className="w-3 h-3" />
                            Call Mode
                        </button>
                        <button
                            type="button"
                            onClick={handleWhatsApp}
                            title="Quick WhatsApp Chat"
                            className="inline-flex items-center justify-center p-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:border-emerald-500/45 dark:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/30 transition-colors cursor-pointer"
                        >
                            <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                openDetailModal(customer, 'profile');
                            }}
                            title="Open 360° Partner Dossier"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                            <FileText className="w-3 h-3" />
                            Dossier
                        </button>
                    </div>
                    <div className="inline-flex items-center justify-end gap-1">
                        <button
                            type="button"
                            onClick={() => openPartnerQuickModal(customer, 'bill')}
                            title="+ Add Bill (Manual CRM Entry)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                            <FilePlus2 className="w-2.5 h-2.5" />
                            + Bill
                        </button>
                        <button
                            type="button"
                            onClick={() => openPartnerQuickModal(customer, 'payment')}
                            title="+ Record Payment (FIFO)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                            <CreditCard className="w-2.5 h-2.5" />
                            + Pay
                        </button>
                        <button
                            type="button"
                            onClick={() => openPartnerQuickModal(customer, 'task')}
                            title="+ Add Follow-up Task"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                            <ListTodo className="w-2.5 h-2.5" />
                            + Task
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate(`/ledger/${customer.id}`)}
                            title="Open Party Ledger & Marg ERP Reconciliation"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                            <BookOpen className="w-2.5 h-2.5" />
                            Ledger
                        </button>
                    </div>
                </div>
            </td>
        </tr>
    );
};

type SortKey = 'firmName' | 'tier' | 'salesThisMonth' | 'avg6MoSales' | 'outstandingBalance' | 'daysSinceLastOrder';

const CustomerTable: React.FC = () => {
    const {
        filteredCustomers: customers,
        customers: allCustomers,
        loading,
        kpiFilter,
        setKpiFilter,
        openBulkActionModal,
        closeBulkActionModal,
        updateCustomer,
        updateCustomerTags,
    } = useApp();
    const { addToast } = useToast();

    const [sortConfig, setSortConfig] = useState<{ key: SortKey; direction: 'asc' | 'desc' } | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [tableSearch, setTableSearch] = useState('');
    const [execFilter, setExecFilter] = useState<string>('all');
    const [tierFilter, setTierFilter] = useState<string>('all');
    const [stateFilter, setStateFilter] = useState<string>('all');
    const [districtFilter, setDistrictFilter] = useState<string>('all');

    // Floating Bulk Action Bar state
    const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());
    const [activeBulkPopover, setActiveBulkPopover] = useState<'exec' | 'tier' | 'division' | null>(null);
    const [isBulkApplying, setIsBulkApplying] = useState(false);

    const itemsPerPage = 25;

    const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
    const availableDistricts = useMemo(() => {
        if (stateFilter === 'all') return [];
        return indianStatesAndDistricts[stateFilter] || [];
    }, [stateFilter]);

    const executiveOptions = useMemo(() => {
        const dynamic = getAvailableExecutives(allCustomers);
        const merged = new Set<string>([...EXECUTIVE_FILTER_OPTIONS, ...dynamic]);
        return Array.from(merged);
    }, [allCustomers]);

    const handleStateFilterChange = (next: string) => {
        setStateFilter(next);
        setDistrictFilter('all');
    };

    const handleSort = (key: SortKey) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
    };

    // Apply Search + Assigned Executive + Tier + State/District filters
    const baseFilteredCustomers = useMemo(() => {
        const q = tableSearch.trim().toLowerCase();
        return customers.filter(c => {
            const meta = extractPartnerMeta(c);

            if (q) {
                const haystack = [
                    c.firmName,
                    c.name,
                    c.personName,
                    c.contact,
                    c.alternateContact,
                    c.district,
                    c.state,
                    meta.gstin,
                    meta.dl20bNo,
                    meta.dl21bNo,
                    meta.dl20bExpiry,
                    meta.dl21bExpiry,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!haystack.includes(q)) return false;
            }

            if (execFilter !== 'all') {
                if (execFilter === 'Unassigned') {
                    if (meta.owner) return false;
                } else if ((meta.owner || '').toLowerCase() !== execFilter.toLowerCase()) {
                    return false;
                }
            }

            if (tierFilter !== 'all' && c.tier !== tierFilter) return false;
            if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
            if (
                districtFilter !== 'all' &&
                (c.district || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()
            ) {
                return false;
            }
            return true;
        });
    }, [customers, tableSearch, execFilter, tierFilter, stateFilter, districtFilter]);

    const kpiFilteredCustomers = useMemo(() => {
        const base = baseFilteredCustomers;
        if (!kpiFilter || kpiFilter === 'all' || kpiFilter === 'total') return base;

        if (kpiFilter === 'ai-search') {
            const aiResults = sessionStorage.getItem('aiSearchResults');
            if (aiResults) {
                try {
                    const matchingIds = JSON.parse(aiResults) as string[];
                    if (Array.isArray(matchingIds)) {
                        return base.filter(c => matchingIds.includes(c.id));
                    }
                } catch {
                    return base;
                }
            }
            return base;
        }

        switch (kpiFilter) {
            case 'pending':
                return base.filter(c => c.salesThisMonth === 0);
            case 'sales':
                return base.filter(c => c.salesThisMonth > 0);
            case 'outstanding':
                return base.filter(c => c.outstandingBalance > 0);
            case 'high-risk':
                return base.filter(c => c.outstandingBalance > 0 && c.salesThisMonth === 0);
            case 'upsell':
                return base.filter(c => c.outstandingBalance === 0 && c.salesThisMonth === 0);
            case 'platinum':
                return base.filter(c => c.tier === 'Platinum');
            case 'dl-expiring':
                return base.filter(c => {
                    const dl = getCustomerDlStatus(c);
                    return dl.status === 'expiring' || (dl.daysRemaining !== null && dl.daysRemaining < 0);
                });
            case 'zero-dues':
                return base.filter(c => (c.outstandingBalance || 0) <= 0);
            default:
                return base;
        }
    }, [baseFilteredCustomers, kpiFilter]);

    const sortedCustomers = useMemo(() => {
        if (!sortConfig) return kpiFilteredCustomers;
        const TIER_RANK: Record<string, number> = { Platinum: 5, Gold: 4, Silver: 3, Bronze: 2, Dead: 1 };
        return [...kpiFilteredCustomers].sort((a, b) => {
            const { key, direction } = sortConfig;
            let cmp = 0;
            if (key === 'daysSinceLastOrder') {
                return compareRecency(a.daysSinceLastOrder, b.daysSinceLastOrder, direction);
            }
            if (key === 'tier') {
                cmp = (TIER_RANK[a.tier] || 0) - (TIER_RANK[b.tier] || 0);
            } else if (key === 'firmName') {
                cmp = (a.firmName || '').localeCompare(b.firmName || '');
            } else {
                cmp = (Number(a[key]) || 0) - (Number(b[key]) || 0);
            }
            return direction === 'asc' ? cmp : -cmp;
        });
    }, [kpiFilteredCustomers, sortConfig]);

    const SortIcon = ({ columnKey }: { columnKey: SortKey }) => {
        if (sortConfig?.key !== columnKey) return <i className="fas fa-sort text-slate-300 dark:text-slate-600 ml-1"></i>;
        return <i className={`fas fa-sort-${sortConfig.direction === 'asc' ? 'up' : 'down'} text-primary ml-1`}></i>;
    };

    const getFilterLabel = () => {
        switch (kpiFilter) {
            case 'pending': return 'Clients with Pending Orders (₹0 MTD)';
            case 'sales': return 'Active This Month';
            case 'outstanding': return 'Clients with Outstanding Balance';
            case 'high-risk': return 'High Risk Partners (Outstanding + ₹0 MTD)';
            case 'upsell': return 'Upsell Opportunities (Zero Dues + Ready to Pitch)';
            case 'platinum': return 'Platinum Tier Partners';
            case 'dl-expiring': return 'Drug License Expiring / Renewal Due';
            case 'zero-dues': return 'Zero Dues Partners';
            case 'ai-search': return `AI Search Results (${sortedCustomers.length} found)`;
            default: return 'Franchise Client Overview';
        }
    };

    React.useEffect(() => {
        setCurrentPage(1);
        setSelectedCustomerIds(new Set());
        setActiveBulkPopover(null);
    }, [kpiFilter, sortConfig, tableSearch, execFilter, tierFilter, stateFilter, districtFilter]);

    const paginatedCustomers = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return sortedCustomers.slice(start, start + itemsPerPage);
    }, [sortedCustomers, currentPage]);

    const totalPages = Math.ceil(sortedCustomers.length / itemsPerPage);

    const handleExportCSV = () => {
        const headers = [
            'Firm Name',
            'Proprietor',
            'Mobile',
            'GSTIN',
            'DL 20B #',
            'DL 21B #',
            'Assigned Executive',
            'State',
            'District',
            'Monopoly Status',
            'Tier',
            'Month Sales',
            '6Mo Avg Sales',
            'Outstanding Balance',
            'Sanctioned Credit Limit',
            'Days Since Last Order',
        ];
        const dataToExport =
            selectedCustomerIds.size > 0
                ? sortedCustomers.filter(c => selectedCustomerIds.has(c.id))
                : sortedCustomers;

        const csvContent = [
            headers.join(','),
            ...dataToExport.map(c => {
                const meta = extractPartnerMeta(c);
                const creditLimit = getSanctionedCreditLimit(c);
                return [
                    `"${(c.firmName || '').replace(/"/g, '""')}"`,
                    `"${(c.personName || '').replace(/"/g, '""')}"`,
                    `"${(c.contact || '').replace(/"/g, '""')}"`,
                    `"${meta.gstin}"`,
                    `"${meta.dl20bNo}"`,
                    `"${meta.dl21bNo}"`,
                    `"${meta.owner || 'Unassigned'}"`,
                    `"${(c.state || '').replace(/"/g, '""')}"`,
                    `"${(c.district || '').replace(/"/g, '""')}"`,
                    `"${meta.monopolyStatus}"`,
                    `"${c.tier}"`,
                    c.salesThisMonth,
                    c.avg6MoSales,
                    c.outstandingBalance,
                    creditLimit,
                    c.daysSinceLastOrder ?? '',
                ].join(',');
            }),
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `franchise_clients_${new Date().toISOString().split('T')[0]}.csv`;
        link.click();
    };

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            setSelectedCustomerIds(new Set(sortedCustomers.map(c => c.id)));
        } else {
            setSelectedCustomerIds(new Set());
        }
    };

    const handleToggleSelect = (id: string) => {
        setSelectedCustomerIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const selectedCustomersObj = useMemo(
        () => sortedCustomers.filter(c => selectedCustomerIds.has(c.id)),
        [sortedCustomers, selectedCustomerIds],
    );

    const handleBulkReassignExecutive = async (execName: string) => {
        if (selectedCustomersObj.length === 0 || isBulkApplying) return;
        setIsBulkApplying(true);
        try {
            const nextVal = execName === 'Unassigned' ? null : execName;
            await Promise.all(
                selectedCustomersObj.map(c =>
                    updateCustomerTags(c.id, upsertStructuredTag(c.tags, 'Owner:', nextVal)),
                ),
            );
            addToast(
                execName === 'Unassigned'
                    ? `Cleared executive assignment for ${selectedCustomersObj.length} client(s).`
                    : `Reassigned ${selectedCustomersObj.length} client(s) to ${execName}.`,
                'success',
            );
            setActiveBulkPopover(null);
        } catch {
            addToast('Failed to reassign executive.', 'error');
        } finally {
            setIsBulkApplying(false);
        }
    };

    const handleBulkChangeTier = async (nextTier: CustomerTier) => {
        if (selectedCustomersObj.length === 0 || isBulkApplying) return;
        setIsBulkApplying(true);
        try {
            await Promise.all(
                selectedCustomersObj.map(c => updateCustomer(c.id, { tier: nextTier })),
            );
            addToast(`Updated ${selectedCustomersObj.length} client(s) to ${nextTier} tier.`, 'success');
            setActiveBulkPopover(null);
        } catch {
            addToast('Failed to update client tier.', 'error');
        } finally {
            setIsBulkApplying(false);
        }
    };

    const handleBulkTagDivision = async (division: string) => {
        if (selectedCustomersObj.length === 0 || isBulkApplying) return;
        setIsBulkApplying(true);
        try {
            await Promise.all(
                selectedCustomersObj.map(c => {
                    const meta = extractPartnerMeta(c);
                    const nextDivs = Array.from(new Set([...meta.coveredDivisions, division]));
                    const nextTags = upsertStructuredTag(c.tags, 'Divs:', nextDivs.join(', '));
                    return updateCustomer(c.id, { coveredDivisions: nextDivs, tags: nextTags });
                }),
            );
            addToast(`Tagged ${division} on ${selectedCustomersObj.length} client(s).`, 'success');
            setActiveBulkPopover(null);
        } catch {
            addToast('Failed to tag division.', 'error');
        } finally {
            setIsBulkApplying(false);
        }
    };

    const hasActiveFilters =
        Boolean(kpiFilter && kpiFilter !== 'all' && kpiFilter !== 'total') ||
        Boolean(tableSearch.trim()) ||
        execFilter !== 'all' ||
        tierFilter !== 'all' ||
        stateFilter !== 'all' ||
        districtFilter !== 'all';

    const clearAllFilters = () => {
        setKpiFilter(null);
        setTableSearch('');
        setExecFilter('all');
        setTierFilter('all');
        setStateFilter('all');
        setDistrictFilter('all');
    };

    const isAllPillActive = !kpiFilter || kpiFilter === 'all' || kpiFilter === 'total';

    return (
        <div className="card-base p-5 w-full max-w-full min-w-0">
            {/* Title + Action Row */}
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4 px-1">
                <div className="min-w-0">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                        {getFilterLabel()}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        Showing {sortedCustomers.length} of {customers.length} franchise accounts
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearAllFilters}
                            className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer px-2 py-1"
                        >
                            <X className="w-3.5 h-3.5" /> Clear Filters
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={handleExportCSV}
                        className="text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 transition-colors font-semibold cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                    </button>
                </div>
            </div>

            {/* Clean Multi-Filter Bar */}
            <div className="bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 mb-4 flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                        type="text"
                        aria-label="Search franchise clients"
                        value={tableSearch}
                        onChange={(e) => setTableSearch(e.target.value)}
                        placeholder="Search Firm, Proprietor, Mobile, GSTIN, DL #, or District..."
                        className="w-full pl-9 pr-8 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                    {tableSearch && (
                        <button
                            type="button"
                            onClick={() => setTableSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            aria-label="Clear search"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>

                <select
                    aria-label="Filter Clients by Assigned Executive"
                    value={execFilter}
                    onChange={(e) => setExecFilter(e.target.value)}
                    className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                    <option value="all">All Executives</option>
                    {executiveOptions.map(exec => (
                        <option key={exec} value={exec}>{exec}</option>
                    ))}
                    <option value="Unassigned">Unassigned</option>
                </select>

                <select
                    aria-label="Filter Clients by Tier"
                    value={tierFilter}
                    onChange={(e) => setTierFilter(e.target.value)}
                    className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                    <option value="all">All Tiers</option>
                    <option value="Platinum">Platinum</option>
                    <option value="Gold">Gold</option>
                    <option value="Silver">Silver</option>
                    <option value="Bronze">Bronze</option>
                    <option value="Dead">Dead</option>
                </select>

                <select
                    aria-label="Filter Clients by State or Union Territory"
                    value={stateFilter}
                    onChange={(e) => handleStateFilterChange(e.target.value)}
                    className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg font-medium cursor-pointer max-w-[190px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                    <option value="all">All States &amp; UTs (36)</option>
                    {availableStates.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                </select>

                <select
                    aria-label="Filter Clients by District"
                    value={districtFilter}
                    onChange={(e) => setDistrictFilter(e.target.value)}
                    disabled={stateFilter === 'all'}
                    className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg font-medium cursor-pointer max-w-[175px] disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                    <option value="all">
                        {stateFilter === 'all' ? 'All Districts' : `All Districts (${availableDistricts.length})`}
                    </option>
                    {availableDistricts.map(dist => (
                        <option key={dist} value={dist}>{dist}</option>
                    ))}
                </select>
            </div>

            {/* Quick Filter Pills */}
            <div className="flex flex-wrap gap-2 px-1 mb-4">
                <button
                    type="button"
                    onClick={() => setKpiFilter(null)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer tabular-nums ${
                        isAllPillActive
                            ? 'bg-slate-900 border-slate-900 text-white dark:bg-slate-100 dark:border-slate-100 dark:text-slate-900 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    All Clients ({baseFilteredCustomers.length})
                </button>
                <button
                    type="button"
                    onClick={() => setKpiFilter(kpiFilter === 'pending' ? null : 'pending')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        kpiFilter === 'pending'
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    Pending Orders
                </button>
                <button
                    type="button"
                    onClick={() => setKpiFilter(kpiFilter === 'high-risk' ? null : 'high-risk')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        kpiFilter === 'high-risk'
                            ? 'bg-red-600 border-red-600 text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    High Risk
                </button>
                <button
                    type="button"
                    onClick={() => setKpiFilter(kpiFilter === 'upsell' ? null : 'upsell')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        kpiFilter === 'upsell'
                            ? 'bg-[#0F4C81] border-[#0F4C81] dark:bg-blue-600 dark:border-blue-600 text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    Upsell Opportunities
                </button>
                <button
                    type="button"
                    onClick={() => setKpiFilter(kpiFilter === 'dl-expiring' ? null : 'dl-expiring')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        kpiFilter === 'dl-expiring'
                            ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    DL Expiring
                </button>
                <button
                    type="button"
                    onClick={() => setKpiFilter(kpiFilter === 'zero-dues' ? null : 'zero-dues')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        kpiFilter === 'zero-dues'
                            ? 'bg-teal-600 border-teal-600 text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                >
                    Zero Dues
                </button>
            </div>

            <div className="w-full max-w-full overflow-x-auto pr-1 custom-scrollbar">
                <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                    <thead className="text-[11px] font-semibold tracking-wider uppercase bg-slate-50/90 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800">
                        <tr>
                            <th scope="col" className="p-3.5 w-11">
                                <input
                                    type="checkbox"
                                    aria-label="Select all visible franchise clients"
                                    onChange={handleSelectAll}
                                    checked={sortedCustomers.length > 0 && selectedCustomerIds.size === sortedCustomers.length}
                                    className="w-4 h-4 text-primary bg-white border-slate-300 rounded focus:ring-primary dark:focus:ring-offset-slate-900 focus:ring-2 dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
                                />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold min-w-[290px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('firmName')}
                            >
                                Franchise Client <SortIcon columnKey="firmName" />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold text-center min-w-[95px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('tier')}
                            >
                                Tier <SortIcon columnKey="tier" />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold text-right min-w-[125px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('salesThisMonth')}
                            >
                                Month&apos;s Sales <SortIcon columnKey="salesThisMonth" />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold text-right min-w-[115px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('avg6MoSales')}
                            >
                                6-Mo Avg <SortIcon columnKey="avg6MoSales" />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold text-right min-w-[190px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('outstandingBalance')}
                            >
                                Balance / Limit <SortIcon columnKey="outstandingBalance" />
                            </th>
                            <th
                                scope="col"
                                className="p-3.5 font-semibold text-center min-w-[95px] cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => handleSort('daysSinceLastOrder')}
                            >
                                Last Order <SortIcon columnKey="daysSinceLastOrder" />
                            </th>
                            <th scope="col" className="p-3.5 font-semibold text-right min-w-[215px]">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <TableSkeleton rows={5} cols={8} />
                        ) : (
                            paginatedCustomers.map(customer => (
                                <CustomerRow
                                    key={customer.id}
                                    customer={customer}
                                    isSelected={selectedCustomerIds.has(customer.id)}
                                    onToggleSelect={handleToggleSelect}
                                />
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {!loading && sortedCustomers.length > 0 && totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 sm:px-6 mt-4">
                    <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                        <div>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                                Showing <span className="font-medium">{(currentPage - 1) * itemsPerPage + 1}</span> to{' '}
                                <span className="font-medium">{Math.min(currentPage * itemsPerPage, sortedCustomers.length)}</span> of{' '}
                                <span className="font-medium">{sortedCustomers.length}</span> results
                            </p>
                        </div>
                        <div>
                            <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                    disabled={currentPage === 1}
                                    className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                                >
                                    <span className="sr-only">Previous</span>
                                    <i className="fas fa-chevron-left"></i>
                                </button>
                                {[...Array(totalPages)].map((_, i) => (
                                    <button
                                        key={i + 1}
                                        type="button"
                                        onClick={() => setCurrentPage(i + 1)}
                                        className={`relative inline-flex items-center px-4 py-2 border text-sm font-medium ${
                                            currentPage === i + 1
                                                ? 'z-10 bg-indigo-50 dark:bg-indigo-900/30 border-primary text-primary'
                                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                                        }`}
                                    >
                                        {i + 1}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                    disabled={currentPage === totalPages}
                                    className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                                >
                                    <span className="sr-only">Next</span>
                                    <i className="fas fa-chevron-right"></i>
                                </button>
                            </nav>
                        </div>
                    </div>
                </div>
            )}

            {!loading && sortedCustomers.length === 0 && (
                <div className="text-center py-16 text-slate-500 dark:text-slate-400">
                    <i className="fas fa-users-slash text-4xl mb-3"></i>
                    <p className="font-medium">No franchise clients found.</p>
                    <p className="text-sm">Try adjusting your search or filters.</p>
                </div>
            )}

            {/* Floating Bulk Action Bar */}
            {selectedCustomerIds.size > 0 && (
                <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,860px)] bg-slate-900 dark:bg-[#0e1525] text-white border border-slate-700/90 rounded-2xl shadow-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-1 rounded-full bg-blue-600 text-xs font-bold tabular-nums">
                            {selectedCustomerIds.size} Selected
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedCustomerIds(new Set());
                                setActiveBulkPopover(null);
                            }}
                            className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
                        >
                            Clear
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 relative">
                        {/* Reassign Executive */}
                        <div className="relative">
                            <button
                                type="button"
                                disabled={isBulkApplying}
                                onClick={() => setActiveBulkPopover(prev => (prev === 'exec' ? null : 'exec'))}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                                <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                                Reassign Executive
                            </button>
                            {activeBulkPopover === 'exec' && (
                                <div className="absolute bottom-full mb-2 left-0 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                                    {executiveOptions.map(exec => (
                                        <button
                                            key={exec}
                                            type="button"
                                            onClick={() => handleBulkReassignExecutive(exec)}
                                            className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            {exec}
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={() => handleBulkReassignExecutive('Unassigned')}
                                        className="w-full text-left px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer border-t border-slate-100 dark:border-slate-800 mt-1 pt-1.5"
                                    >
                                        Unassigned
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Change Tier */}
                        <div className="relative">
                            <button
                                type="button"
                                disabled={isBulkApplying}
                                onClick={() => setActiveBulkPopover(prev => (prev === 'tier' ? null : 'tier'))}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                                <Award className="w-3.5 h-3.5 text-amber-400" />
                                Change Tier
                            </button>
                            {activeBulkPopover === 'tier' && (
                                <div className="absolute bottom-full mb-2 left-0 w-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                                    {(['Platinum', 'Gold', 'Silver', 'Bronze', 'Dead'] as CustomerTier[]).map(t => (
                                        <button
                                            key={t}
                                            type="button"
                                            onClick={() => handleBulkChangeTier(t)}
                                            className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            {t}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Tag Division */}
                        <div className="relative">
                            <button
                                type="button"
                                disabled={isBulkApplying}
                                onClick={() => setActiveBulkPopover(prev => (prev === 'division' ? null : 'division'))}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                                Tag Division
                            </button>
                            {activeBulkPopover === 'division' && (
                                <div className="absolute bottom-full mb-2 left-0 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                                    {MADROSC_DIVISIONS.map(div => (
                                        <button
                                            key={div}
                                            type="button"
                                            onClick={() => handleBulkTagDivision(div)}
                                            className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            {div}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Export Selected */}
                        <button
                            type="button"
                            onClick={handleExportCSV}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5" />
                            Export Selected
                        </button>

                        {/* Bulk WhatsApp */}
                        <button
                            type="button"
                            onClick={openBulkActionModal}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold cursor-pointer"
                        >
                            <MessageSquare className="w-3.5 h-3.5" />
                            WhatsApp
                        </button>
                    </div>
                </div>
            )}

            <BulkActionModal
                selectedCustomers={selectedCustomersObj}
                onClose={closeBulkActionModal}
            />
        </div>
    );
};

export default CustomerTable;
