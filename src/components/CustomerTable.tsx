import React, { useState, useMemo } from 'react';
import { useApp } from '../contexts/AppContext';
import TableSkeleton from './skeletons/TableSkeleton';
import { Customer } from '../types';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import BulkActionModal from './BulkActionModal';
import { buildWhatsAppUrl } from '../utils';
import {
    buildStateFilterOptions,
    indianStatesAndDistricts,
    resolveMasterStateName,
} from '../data/indianStatesAndDistricts';

const CustomerRow: React.FC<{ 
    customer: Customer;
    isSelected: boolean;
    onToggleSelect: (id: string) => void;
}> = ({ customer, isSelected, onToggleSelect }) => {
    const { openDetailModal } = useApp();
    const TIER_STYLES: { [key in Customer['tier']]: string } = {
        Platinum: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
        Gold: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200',
        Silver: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
        Bronze: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200',
        Dead: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
    };

    const handleWhatsApp = (e: React.MouseEvent) => {
        e.stopPropagation();
        const balance = customer.outstandingBalance || 0;
        const greeting = `Hi ${customer.personName || customer.firmName}, this is regarding your account.`;
        const paymentReminder = balance > 0 ? ` We noticed an outstanding balance of ₹${balance.toLocaleString('en-IN')}.` : '';
        const message = greeting + paymentReminder;
        const url = buildWhatsAppUrl(customer.contact, message);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleCall = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (customer.contact) {
            window.location.href = `tel:${customer.contact}`;
        }
    };

    const sparklineData = useMemo(() => {
        const avg = customer.avg6MoSales || 0;
        const cur = customer.salesThisMonth || 0;
        return [
            { value: avg * 0.9 },
            { value: avg },
            { value: avg * 1.1 },
            { value: (avg + cur) / 2 },
            { value: cur }
        ];
    }, [customer.avg6MoSales, customer.salesThisMonth]);

    const isTrendingUp = (customer.salesThisMonth || 0) >= (customer.avg6MoSales || 0);
    const sparklineColor = isTrendingUp ? '#10b981' : '#ef4444';

    return (
        <tr
            className={`group border-b border-slate-200 dark:border-slate-800 transition-colors duration-150 cursor-pointer ${isSelected ? 'bg-indigo-50/50 dark:bg-indigo-900/20' : 'hover:bg-slate-50 dark:hover:bg-white/5'}`}
            onClick={() => openDetailModal(customer)}
        >
            <td className="p-4 w-12" onClick={(e) => e.stopPropagation()}>
                <input 
                    type="checkbox" 
                    checked={isSelected}
                    onChange={() => onToggleSelect(customer.id)}
                    className="w-4 h-4 text-primary bg-white border-slate-300 rounded focus:ring-primary dark:focus:ring-offset-slate-900 focus:ring-2 dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
                />
            </td>
            <td className="p-4">
                <div className="flex items-center">
                    <img className="h-10 w-10 rounded-full object-cover ring-2 ring-white dark:ring-slate-800" src={customer.avatar} alt={customer.firmName} />
                    <div className="ml-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{customer.firmName}</p>
                        <div className="flex items-center gap-2">
                            <p className="text-sm text-slate-500 dark:text-slate-400">{customer.personName}</p>
                            <div className="hidden group-hover:flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                                <button onClick={handleCall} className="p-1 text-blue-600 hover:bg-blue-100 rounded-full" title="Call">
                                    <i className="fas fa-phone text-xs"></i>
                                </button>
                                <button onClick={handleWhatsApp} className="p-1 text-green-600 hover:bg-green-100 rounded-full" title="WhatsApp">
                                    <i className="fab fa-whatsapp text-xs"></i>
                                </button>
                            </div>
                        </div>
                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{customer.contact} • {customer.district}, {customer.state}</p>
                        {customer.tags && customer.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                                {customer.tags.map(tag => (
                                    <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                        {tag}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </td>
            <td className="p-4 text-center">
                <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${TIER_STYLES[customer.tier]}`}>
                    {customer.tier}
                </span>
            </td>
            <td className="p-4 text-right">
                <div className="flex flex-col items-end">
                    <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
                        ₹{(customer.salesThisMonth ?? 0).toLocaleString('en-IN')}
                    </span>
                    <div className="h-6 w-16 mt-1 opacity-80">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={sparklineData}>
                                <Line type="monotone" dataKey="value" stroke={sparklineColor} strokeWidth={2} dot={false} isAnimationActive={false} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </td>
            <td className="p-4 text-right font-mono text-slate-500 dark:text-slate-400">
                ₹{(customer.avg6MoSales ?? 0).toLocaleString('en-IN')}
            </td>
            <td className="p-4 text-right font-mono text-red-600 dark:text-red-400 font-medium">
                ₹{(customer.outstandingBalance ?? 0).toLocaleString('en-IN')}
            </td>
            <td className="p-4 text-center text-slate-500 dark:text-slate-400">
                {customer.daysSinceLastOrder ?? 0} days
            </td>
            <td className="p-4 text-center">
                <button
                    onClick={(e) => { e.stopPropagation(); openDetailModal(customer); }}
                    className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                    View Details
                </button>
            </td>
        </tr>
    );
};

type SortKey = 'firmName' | 'tier' | 'salesThisMonth' | 'avg6MoSales' | 'outstandingBalance' | 'daysSinceLastOrder';

const CustomerTable: React.FC = () => {
    const { filteredCustomers: customers, loading, kpiFilter, setKpiFilter, openBulkActionModal, closeBulkActionModal } = useApp();
    const [sortConfig, setSortConfig] = useState<{ key: SortKey; direction: 'asc' | 'desc' } | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [stateFilter, setStateFilter] = useState<string>('all');
    const [districtFilter, setDistrictFilter] = useState<string>('all');
    const itemsPerPage = 25;

    const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
    const availableDistricts = useMemo(() => {
        if (stateFilter === 'all') return [];
        return indianStatesAndDistricts[stateFilter] || [];
    }, [stateFilter]);

    const handleStateFilterChange = (next: string) => {
        setStateFilter(next);
        setDistrictFilter('all');
    };
    
    // Bulk Selection State
    const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());

    const handleSort = (key: SortKey) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
    };

    // Apply KPI + State/District geography filters
    const geoFilteredCustomers = useMemo(() => {
        if (stateFilter === 'all' && districtFilter === 'all') return customers;
        return customers.filter(c => {
            if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
            if (districtFilter !== 'all' && (c.district || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()) return false;
            return true;
        });
    }, [customers, stateFilter, districtFilter]);

    const kpiFilteredCustomers = useMemo(() => {
        const base = geoFilteredCustomers;
        if (!kpiFilter || kpiFilter === 'all') return base;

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
            case 'total':
                return base;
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
            default:
                return base;
        }
    }, [geoFilteredCustomers, kpiFilter]);

    const sortedCustomers = useMemo(() => {
        if (!sortConfig) return kpiFilteredCustomers;
        const TIER_RANK: Record<string, number> = { Platinum: 5, Gold: 4, Silver: 3, Bronze: 2, Dead: 1 };
        return [...kpiFilteredCustomers].sort((a, b) => {
            const { key, direction } = sortConfig;
            let cmp = 0;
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
            case 'total': return 'All Franchise Clients';
            case 'pending': return 'Clients with Pending Orders (No Sales This Month)';
            case 'sales': return 'Clients with Sales This Month';
            case 'outstanding': return 'Clients with Outstanding Balance';
            case 'high-risk': return 'High Risk (No Orders + High Balance)';
            case 'upsell': return 'Easy Upsell (No Balance + No Orders)';
            case 'platinum': return 'Platinum Tier Clients';
            case 'ai-search': return `AI Search Results (${sortedCustomers.length} found)`;
            default: return 'Franchise Client Overview';
        }
    };

    // Pagination
    React.useEffect(() => {
        setCurrentPage(1);
        setSelectedCustomerIds(new Set()); // Reset selections on filter change
    }, [kpiFilter, sortConfig, stateFilter, districtFilter]);

    const paginatedCustomers = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return sortedCustomers.slice(start, start + itemsPerPage);
    }, [sortedCustomers, currentPage]);

    const totalPages = Math.ceil(sortedCustomers.length / itemsPerPage);

    const handleExportCSV = () => {
        const headers = ['Firm Name', 'Contact Person', 'Contact', 'State', 'District', 'Tier', 'Month Sales', '6Mo Avg Sales', 'Outstanding Balance', 'Days Since Last Order'];
        const dataToExport = selectedCustomerIds.size > 0 
            ? sortedCustomers.filter(c => selectedCustomerIds.has(c.id))
            : sortedCustomers;
            
        const csvContent = [
            headers.join(','),
            ...dataToExport.map(c => [
                `"${c.firmName?.replace(/"/g, '""') || ''}"`,
                `"${c.personName?.replace(/"/g, '""') || ''}"`,
                `"${c.contact?.replace(/"/g, '""') || ''}"`,
                `"${c.state?.replace(/"/g, '""') || ''}"`,
                `"${c.district?.replace(/"/g, '""') || ''}"`,
                `"${c.tier?.replace(/"/g, '""') || ''}"`,
                c.salesThisMonth,
                c.avg6MoSales,
                c.outstandingBalance,
                c.daysSinceLastOrder
            ].join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `customers_export_${new Date().toISOString().split('T')[0]}.csv`;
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
        const newSet = new Set(selectedCustomerIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedCustomerIds(newSet);
    };

    const selectedCustomersObj = useMemo(() => {
        return sortedCustomers.filter(c => selectedCustomerIds.has(c.id));
    }, [sortedCustomers, selectedCustomerIds]);

    return (
        <div className="card-base p-5">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4 px-1 min-h-10">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                        {selectedCustomerIds.size > 0 ? (
                            <span className="text-primary">{selectedCustomerIds.size} Selected</span>
                        ) : (
                            getFilterLabel()
                        )}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        Showing {sortedCustomers.length} franchise accounts
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    {selectedCustomerIds.size > 0 ? (
                        <>
                            <button
                                onClick={() => setSelectedCustomerIds(new Set())}
                                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={openBulkActionModal}
                                className="text-xs bg-[#0F4C81] hover:bg-[#0A3761] dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors font-semibold shadow-sm cursor-pointer"
                            >
                                <i className="fab fa-whatsapp"></i> Bulk Action Hub
                            </button>
                        </>
                    ) : (
                        <>
                            <select
                                aria-label="Filter Clients by State or Union Territory"
                                value={stateFilter}
                                onChange={(e) => handleStateFilterChange(e.target.value)}
                                className="text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-2 rounded-lg font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                                className="text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-2 rounded-lg font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                                <option value="all">{stateFilter === 'all' ? 'All Districts' : `All Districts (${availableDistricts.length})`}</option>
                                {availableDistricts.map(dist => (
                                    <option key={dist} value={dist}>{dist}</option>
                                ))}
                            </select>
                            {((kpiFilter && kpiFilter !== 'all') || stateFilter !== 'all') && (
                                <button
                                    onClick={() => {
                                        setKpiFilter(null);
                                        setStateFilter('all');
                                        setDistrictFilter('all');
                                    }}
                                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                    <i className="fas fa-times"></i> Clear Filter
                                </button>
                            )}
                            <button
                                onClick={handleExportCSV}
                                className="text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2 rounded-lg flex items-center gap-2 transition-colors font-semibold cursor-pointer"
                            >
                                <i className="fas fa-download"></i> Export CSV
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Quick Filter Pills (hide if selecting) */}
            {selectedCustomerIds.size === 0 && (
                <div className="flex flex-wrap gap-2 px-1 mb-4">
                    <button onClick={() => setKpiFilter('pending')} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${kpiFilter === 'pending' ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs' : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'}`}>
                        Pending Orders
                    </button>
                    <button onClick={() => setKpiFilter('high-risk')} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${kpiFilter === 'high-risk' ? 'bg-red-600 border-red-600 text-white shadow-xs' : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'}`}>
                        High Risk
                    </button>
                    <button onClick={() => setKpiFilter('upsell')} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${kpiFilter === 'upsell' ? 'bg-[#0F4C81] border-[#0F4C81] dark:bg-blue-600 dark:border-blue-600 text-white shadow-xs' : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'}`}>
                        Upsell Opportunities
                    </button>
                    <button onClick={() => setKpiFilter('platinum')} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${kpiFilter === 'platinum' ? 'bg-slate-800 border-slate-800 dark:bg-slate-200 dark:border-slate-200 text-white dark:text-slate-900 shadow-xs' : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'}`}>
                        Platinum Tier
                    </button>
                </div>
            )}

            <div className="overflow-x-auto pr-1 custom-scrollbar">
                <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                    <thead className="text-[11px] font-semibold tracking-wider uppercase bg-slate-50/90 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800">
                        <tr>
                            <th scope="col" className="p-4 w-12">
                                <input 
                                    type="checkbox" 
                                    onChange={handleSelectAll}
                                    checked={sortedCustomers.length > 0 && selectedCustomerIds.size === sortedCustomers.length}
                                    className="w-4 h-4 text-primary bg-white border-slate-300 rounded focus:ring-primary dark:focus:ring-offset-slate-900 focus:ring-2 dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
                                />
                            </th>
                            <th scope="col" className="p-4 font-semibold min-w-[280px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('firmName')}>
                                Franchise Client <SortIcon columnKey="firmName" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-center min-w-[100px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('tier')}>
                                Tier <SortIcon columnKey="tier" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-right min-w-[120px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('salesThisMonth')}>
                                Month's Sales <SortIcon columnKey="salesThisMonth" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-right min-w-[120px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('avg6MoSales')}>
                                6-Mo Avg <SortIcon columnKey="avg6MoSales" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-right min-w-[120px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('outstandingBalance')}>
                                Balance <SortIcon columnKey="outstandingBalance" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-center min-w-[100px] cursor-pointer hover:text-blue-600 transition-colors" onClick={() => handleSort('daysSinceLastOrder')}>
                                Last Order <SortIcon columnKey="daysSinceLastOrder" />
                            </th>
                            <th scope="col" className="p-4 font-semibold text-center min-w-[120px]">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? <TableSkeleton rows={5} cols={8} /> : paginatedCustomers.map(customer => (
                            <CustomerRow 
                                key={customer.id} 
                                customer={customer} 
                                isSelected={selectedCustomerIds.has(customer.id)}
                                onToggleSelect={handleToggleSelect}
                            />
                        ))}
                    </tbody>
                </table>
            </div>
            {!loading && sortedCustomers.length > 0 && totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 sm:px-6 mt-4">
                    <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                        <div>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                                Showing <span className="font-medium">{((currentPage - 1) * itemsPerPage) + 1}</span> to <span className="font-medium">{Math.min(currentPage * itemsPerPage, sortedCustomers.length)}</span> of <span className="font-medium">{sortedCustomers.length}</span> results
                            </p>
                        </div>
                        <div>
                            <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                                <button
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
                                        onClick={() => setCurrentPage(i + 1)}
                                        className={`relative inline-flex items-center px-4 py-2 border text-sm font-medium ${currentPage === i + 1 ? 'z-10 bg-indigo-50 dark:bg-indigo-900/30 border-primary text-primary' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                    >
                                        {i + 1}
                                    </button>
                                ))}
                                <button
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
            <BulkActionModal 
                selectedCustomers={selectedCustomersObj} 
                onClose={closeBulkActionModal} 
            />
        </div>
    );
};

export default CustomerTable;
