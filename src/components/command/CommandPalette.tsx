import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../contexts/AppContext';
import { useNotifications } from '../notifications/GlobalNotificationCenter';
import { Customer } from '../../types';
import { interpretNaturalLanguageSearch } from '../../services/geminiService';
import { fetchGlobalCrmSearch, type GlobalSearchResultsPayload } from '../../services/workingCapitalApi';
import { formatINR } from '../../lib/currencyFormat';
import debounce from 'lodash.debounce';
import Spinner from '../ui/Spinner';

const CommandPalette: React.FC = () => {
    const navigate = useNavigate();
    const {
        customers,
        products = [],
        invoices = [],
        isDemoMode,
        isCommandPaletteOpen,
        closeCommandPalette,
        openDetailModal,
        openAddCustomerModal,
    } = useApp();
    const { openSmartTaskModal } = useNotifications();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);

    const [isAiSearching, setIsAiSearching] = useState(false);
    const [aiSearchResults, setAiSearchResults] = useState<string[] | null>(null);
    const [remoteSearch, setRemoteSearch] = useState<GlobalSearchResultsPayload | null>(null);

    // General command actions
    const actions = useMemo(() => [
        {
            id: 'action-add-customer',
            name: 'Add New Customer',
            icon: 'fa-user-plus',
            action: () => {
                closeCommandPalette();
                openAddCustomerModal();
            }
        },
        {
            id: 'action-add-task',
            name: 'Add New Smart Task',
            icon: 'fa-tasks',
            action: () => {
                closeCommandPalette();
                openSmartTaskModal();
            }
        },
    ], [closeCommandPalette, openAddCustomerModal, openSmartTaskModal]);

    const runAiSearch = useMemo(
        () =>
            debounce(async (query: string, customerList: Customer[]) => {
                if (query.trim().split(/\s+/).length < 3) {
                    setAiSearchResults(null);
                    return;
                }
                setIsAiSearching(true);
                try {
                    const resultIds = await interpretNaturalLanguageSearch(query, customerList);
                    setAiSearchResults(resultIds.length > 0 ? resultIds : null);
                } finally {
                    setIsAiSearching(false);
                }
            }, 1000),
        []
    );

    const runRemotePgTrgmSearch = useMemo(
        () =>
            debounce(async (query: string, demo: boolean) => {
                if (query.trim().length < 2) {
                    setRemoteSearch(null);
                    return;
                }
                const payload = await fetchGlobalCrmSearch(query.trim(), 'partner_crm', demo);
                setRemoteSearch(payload);
            }, 250),
        [],
    );

    useEffect(() => {
        if (isCommandPaletteOpen && searchTerm.trim()) {
            runAiSearch(searchTerm, customers);
            runRemotePgTrgmSearch(searchTerm, isDemoMode);
        } else {
            runAiSearch.cancel();
            runRemotePgTrgmSearch.cancel();
            setAiSearchResults(null);
            setRemoteSearch(null);
            setIsAiSearching(false);
        }
        return () => {
            runAiSearch.cancel();
            runRemotePgTrgmSearch.cancel();
        };
    }, [isCommandPaletteOpen, searchTerm, customers, isDemoMode, runAiSearch, runRemotePgTrgmSearch]);

    const filteredItems = useMemo(() => {
        const searchLower = searchTerm.trim().toLowerCase();

        if (!searchLower) {
            return [...actions];
        }

        const filteredActions = actions.filter((a) => a.name.toLowerCase().includes(searchLower));

        // 1. Partners (AI NLP or local match + remote pg_trgm fallback)
        const customerEntries: Array<{ id: string; name: string; description: string; icon: string; action: () => void }> = [];
        const seenCustomerIds = new Set<string>();
        const customerMap = new Map(customers.map((c) => [c.id, c]));

        if (aiSearchResults && aiSearchResults.length > 0) {
            aiSearchResults.forEach((id) => {
                const c = customerMap.get(id);
                if (!c) return;
                seenCustomerIds.add(c.id);
                customerEntries.push({
                    id: `cust-${c.id}`,
                    name: c.firmName || c.name,
                    description: `Partner · ${c.district}, ${c.state} · Balance ${formatINR(Number(c.outstandingBalance) || 0)}`,
                    icon: 'fa-user',
                    action: () => {
                        closeCommandPalette();
                        openDetailModal(c);
                    },
                });
            });
        }

        customers
            .filter(
                (c) =>
                    !seenCustomerIds.has(c.id) &&
                    ((c.firmName || c.name || '').toLowerCase().includes(searchLower) ||
                        (c.contact || '').includes(searchLower) ||
                        (c.district || '').toLowerCase().includes(searchLower)),
            )
            .slice(0, 6)
            .forEach((c) => {
                seenCustomerIds.add(c.id);
                customerEntries.push({
                    id: `cust-${c.id}`,
                    name: c.firmName || c.name,
                    description: `Partner · ${c.district}, ${c.state} · Ledger`,
                    icon: 'fa-user',
                    action: () => {
                        closeCommandPalette();
                        navigate(`/ledger/${c.id}`);
                    },
                });
            });

        (remoteSearch?.customers || []).forEach((rc) => {
            if (seenCustomerIds.has(rc.id)) return;
            seenCustomerIds.add(rc.id);
            customerEntries.push({
                id: `rcust-${rc.id}`,
                name: rc.firmName,
                description: `Partner · ${rc.district}, ${rc.state} · Due ${formatINR(rc.outstandingBalance)}`,
                icon: 'fa-user',
                action: () => {
                    closeCommandPalette();
                    navigate(`/ledger/${rc.id}`);
                },
            });
        });

        // 2. Catalog Products (STRICTLY Rate & MRP ONLY — never purchaseCost or manufacturer)
        const productEntries: typeof customerEntries = [];
        const seenProdIds = new Set<string>();
        products
            .filter(
                (p) =>
                    p.status !== 'Inactive' &&
                    ((p.brandName || '').toLowerCase().includes(searchLower) ||
                        (p.composition || '').toLowerCase().includes(searchLower) ||
                        (p.segment || '').toLowerCase().includes(searchLower)),
            )
            .slice(0, 5)
            .forEach((p) => {
                seenProdIds.add(p.id);
                const rate = Number(p.sellingRate) || 0;
                const mrp = Number(p.mrp) || 0;
                productEntries.push({
                    id: `prod-${p.id}`,
                    name: `${p.brandName} (${p.packing || '10x10'})`,
                    description: `SKU · ${p.composition || p.segment} · Rate ${formatINR(rate)} · MRP ${formatINR(mrp)}`,
                    icon: 'fa-capsules',
                    action: () => {
                        closeCommandPalette();
                        navigate('/products');
                    },
                });
            });
        (remoteSearch?.products || []).forEach((rp) => {
            if (seenProdIds.has(rp.id)) return;
            seenProdIds.add(rp.id);
            productEntries.push({
                id: `rprod-${rp.id}`,
                name: `${rp.brandName} (${rp.packing || '10x10'})`,
                description: `SKU · ${rp.composition || rp.segment} · Rate ${formatINR(rp.rate)} · MRP ${formatINR(rp.mrp)}`,
                icon: 'fa-capsules',
                action: () => {
                    closeCommandPalette();
                    navigate('/products');
                },
            });
        });

        // 3. Proformas (Partner PI- only via pg_trgm remote search)
        const proformaEntries = (remoteSearch?.proformas || []).map((pf) => ({
            id: `pi-${pf.id}`,
            name: `${pf.proformaNumber} · ${pf.billToFirm}`,
            description: `Proforma (${pf.status}) · ${formatINR(pf.grandTotal)}`,
            icon: 'fa-file-invoice',
            action: () => {
                closeCommandPalette();
                navigate(pf.customerId ? `/proforma?customerId=${encodeURIComponent(pf.customerId)}` : '/proforma');
            },
        }));

        // 4. Invoices (Local active + pg_trgm remote)
        const seenInvIds = new Set<string>();
        const invoiceEntries: typeof customerEntries = [];
        invoices
            .filter(
                (inv) =>
                    !inv.isSuperseded &&
                    (inv.invoiceNo || '').toLowerCase().includes(searchLower),
            )
            .slice(0, 4)
            .forEach((inv) => {
                seenInvIds.add(inv.id);
                invoiceEntries.push({
                    id: `inv-${inv.id}`,
                    name: `Bill ${inv.invoiceNo}`,
                    description: `Invoice · ${inv.date} · ${formatINR(Number(inv.totalAmount) || 0)}`,
                    icon: 'fa-receipt',
                    action: () => {
                        closeCommandPalette();
                        navigate(`/ledger/${inv.customerId}`);
                    },
                });
            });
        (remoteSearch?.invoices || []).forEach((ri) => {
            if (seenInvIds.has(ri.id)) return;
            invoiceEntries.push({
                id: `rinv-${ri.id}`,
                name: `Bill ${ri.invoiceNo}`,
                description: `Invoice · ${ri.date} · ${formatINR(ri.totalAmount)}`,
                icon: 'fa-receipt',
                action: () => {
                    closeCommandPalette();
                    navigate(`/ledger/${ri.customerId}`);
                },
            });
        });

        return [
            ...filteredActions,
            ...customerEntries.slice(0, 7),
            ...productEntries.slice(0, 5),
            ...proformaEntries.slice(0, 4),
            ...invoiceEntries.slice(0, 4),
        ];
    }, [
        searchTerm,
        customers,
        products,
        invoices,
        actions,
        closeCommandPalette,
        openDetailModal,
        navigate,
        aiSearchResults,
        remoteSearch,
    ]);

    useEffect(() => {
        if (!isCommandPaletteOpen) {
            setSearchTerm('');
            setSelectedIndex(0);
            setIsAiSearching(false);
            setAiSearchResults(null);
            setRemoteSearch(null);
        }
    }, [isCommandPaletteOpen]);
    
    useEffect(() => {
        setSelectedIndex(0);
    }, [searchTerm, aiSearchResults]);

    // Keyboard navigation
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (!isCommandPaletteOpen) return;

            if (e.key === 'Escape') {
                closeCommandPalette();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (filteredItems.length === 0) return;
                setSelectedIndex(prev => (prev > 0 ? prev - 1 : filteredItems.length - 1));
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (filteredItems.length === 0) return;
                setSelectedIndex(prev => (prev < filteredItems.length - 1 ? prev + 1 : 0));
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (filteredItems[selectedIndex]) {
                    filteredItems[selectedIndex].action();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isCommandPaletteOpen, selectedIndex, filteredItems, closeCommandPalette]);


    if (!isCommandPaletteOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black bg-opacity-60 backdrop-blur-sm" onClick={closeCommandPalette}>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="relative flex items-center">
                    <i className="fas fa-search absolute left-4 text-gray-400"></i>
                    <input
                        type="text"
                        placeholder="Search partners, products/salts, PI- or invoice #..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 border-b dark:border-gray-700 bg-transparent focus:outline-none"
                        autoFocus
                    />
                    {isAiSearching && <Spinner size="sm" className="mr-4" />}
                </div>
                <ul className="max-h-96 overflow-y-auto p-2">
                    {filteredItems.length > 0 ? (
                        filteredItems.map((item, index) => (
                            <li
                                key={item.id}
                                onClick={item.action}
                                className={`flex items-center gap-4 p-3 rounded-md cursor-pointer ${selectedIndex === index ? 'bg-blue-500 text-white' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                            >
                                <i className={`fas ${item.icon} w-5 text-center ${selectedIndex === index ? 'text-white' : 'text-gray-500'}`}></i>
                                <div>
                                    <p className="font-medium">{item.name}</p>
                                    { (item as any).description && <p className={`text-xs ${selectedIndex === index ? 'text-blue-200' : 'text-gray-500'}`}>{(item as any).description}</p> }
                                </div>
                            </li>
                        ))
                    ) : (
                        <div className="text-center p-6 text-gray-500">
                            <p>No results found.</p>
                        </div>
                    )}
                </ul>
            </div>
        </div>
    );
};

export default CommandPalette;
