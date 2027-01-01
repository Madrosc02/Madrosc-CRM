import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertTriangle,
    CheckCircle2,
    CreditCard,
    FilePlus2,
    FileText,
    FlaskConical,
    Layers,
    ListTodo,
    MapPin,
    MessageSquare,
    Pencil,
    Phone,
    Pin,
    PinOff,
    Send,
    ShieldCheck,
    Sparkles,
    Trash2,
    Truck,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import {
    Customer,
    CustomerFormData,
    CustomerTerritory,
    CustomerTier,
    MonopolyStatus,
    Remark,
    Sale,
} from '../types';
import Spinner from './ui/Spinner';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';
import { CustomerInvoicesTab } from './customer/CustomerInvoicesTab';
import { CustomerTasks } from './customer/CustomerTasks';
import ManageTerritoriesModal from './ManageTerritoriesModal';
import { ProductOmniSearchBar } from './products/ProductOmniSearchBar';
import { SmartCrossSellPitchPanel } from './call-mode/SmartCrossSellPitchPanel';
import { TransportDispatchCard } from './customer/TransportDispatchCard';
import { indianStates, indianStatesAndDistricts } from '../data/indianStatesAndDistricts';
import { formatINR } from '../lib/currencyFormat';
import {
    AgreementStatus,
    COMMON_PHARMA_TRANSPORTERS,
    extractPartnerMeta,
    getAvailableExecutives,
    getCustomerDlStatus,
    getCustomerVisibleTags,
    getSanctionedCreditLimit,
    isStructuredPartnerTag,
    isValidGstin,
    isValidIndianPincode,
    MADROSC_DIVISIONS,
    MAX_PINNED_REMARKS,
    MAX_TRANSPORT_REMARK_CHARS,
    MAX_TRANSPORT_REMARK_LINES,
    PreferredPayMode,
    replacePinnedRemarkTags,
    resolvePinnedRemarkIds,
    sanitizeTwoLineRemark,
    togglePinnedRemarkId,
    upsertStructuredTag,
    upsertTransportDispatchTags,
} from '../lib/partnerMetadata';
import { setRemarkPinnedStatus } from '../services/api';
import { computePartnerLedger } from '../lib/partnerLedger';
import {
    buildPartnerCallContext,
    KEY_CROSS_SELL_DIVISIONS,
    mapToCrossSellDivision,
} from '../lib/analyticsHubEngine';
import { findMonopolyDistrictConflict } from '../lib/territoryIntelligence';
import {
    formatActivityRemark,
    parseActivityRemark,
    stripActivityPrefix,
    type ActivityChannel,
} from '../lib/activityTelemetry';
import { buildWhatsAppUrl } from '../utils';
import { generateTaskFromRemark } from '../services/geminiService';

type DossierTab = 'profile' | 'ledger' | 'product-mix' | 'activity';

function mapInitialTab(tab?: string): DossierTab {
    switch (tab) {
        case 'invoices':
        case 'ledger':
            return 'ledger';
        case 'product-mix':
        case 'goals':
        case 'sales':
        case 'cross-sell':
            return 'product-mix';
        case 'activity':
        case 'remarks':
        case 'tasks':
        case 'actions':
            return 'activity';
        default:
            return 'profile';
    }
}

export const CustomerDetailDrawer: React.FC = () => {
    const navigate = useNavigate();
    const {
        detailModalCustomer,
        closeDetailModal,
        getSalesForCustomer,
        getRemarksForCustomer,
        updateCustomer,
        deleteCustomer,
        addRemark,
        addTask,
        openPartnerQuickModal,
        customers,
        invoices,
        allPayments,
        products,
        quotes,
        detailModalInitialTab,
    } = useApp();
    const { addToast } = useToast();

    const [activeTab, setActiveTab] = useState<DossierTab>('profile');
    const [isEditMode, setIsEditMode] = useState(false);
    const [sales, setSales] = useState<Sale[]>([]);
    const [remarks, setRemarks] = useState<Remark[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [territories, setTerritories] = useState<CustomerTerritory[]>([]);
    const [showTerritoriesModal, setShowTerritoriesModal] = useState(false);

    // Quick-add remark state (Tab 4)
    const [remarkText, setRemarkText] = useState('');
    const [remarkChannel, setRemarkChannel] = useState<'Note' | ActivityChannel>('Note');
    const [isSubmittingRemark, setIsSubmittingRemark] = useState(false);

    // Edit Form state (Tab 1)
    const [editFirmName, setEditFirmName] = useState('');
    const [editPersonName, setEditPersonName] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [editContact, setEditContact] = useState('');
    const [editAltContact, setEditAltContact] = useState('');
    const [editState, setEditState] = useState('');
    const [editDistrict, setEditDistrict] = useState('');
    const [editCity, setEditCity] = useState('');
    const [editPincode, setEditPincode] = useState('');
    const [editTier, setEditTier] = useState<CustomerTier>('Bronze');
    const [editMonopoly, setEditMonopoly] = useState<MonopolyStatus>('Non-Monopoly');
    const [editOwner, setEditOwner] = useState('');
    const [editGstin, setEditGstin] = useState('');
    const [editDl20bNo, setEditDl20bNo] = useState('');
    const [editDl20bExpiry, setEditDl20bExpiry] = useState('');
    const [editDl21bNo, setEditDl21bNo] = useState('');
    const [editDl21bExpiry, setEditDl21bExpiry] = useState('');
    const [editAgreement, setEditAgreement] = useState<AgreementStatus>('Signed');
    const [editCreditLimit, setEditCreditLimit] = useState('');
    const [editCreditDays, setEditCreditDays] = useState('30');
    const [editTransport, setEditTransport] = useState('');
    const [editTransportRemark, setEditTransportRemark] = useState('');
    const [editDelivDiff, setEditDelivDiff] = useState(false);
    const [editDelivAddr, setEditDelivAddr] = useState('');
    const [editDelivPin, setEditDelivPin] = useState('');
    const [editPayMode, setEditPayMode] = useState<PreferredPayMode>('NEFT');
    const [editVisibleTags, setEditVisibleTags] = useState('');
    const [isSavingProfile, setIsSavingProfile] = useState(false);

    const customer = useMemo(() => {
        if (!detailModalCustomer) return null;
        return customers.find(c => c.id === detailModalCustomer.id) || detailModalCustomer;
    }, [customers, detailModalCustomer]);

    const customerId = customer?.id;
    const detailModalCustomerId = detailModalCustomer?.id;

    const meta = useMemo(() => (customer ? extractPartnerMeta(customer) : null), [customer]);
    const dlStatus = useMemo(() => (customer ? getCustomerDlStatus(customer) : null), [customer]);
    const sanctionedCreditLimit = useMemo(
        () => (customer ? getSanctionedCreditLimit(customer) : 300000),
        [customer],
    );
    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);

    const customerInvoices = useMemo(
        () => (customer ? invoices.filter(i => i.customerId === customer.id) : []),
        [invoices, customer],
    );
    const customerPayments = useMemo(
        () => (customer ? allPayments.filter(p => p.customerId === customer.id) : []),
        [allPayments, customer],
    );

    const ledger = useMemo(() => {
        if (!customer) return null;
        return computePartnerLedger({
            customer,
            sales,
            invoices: customerInvoices,
            payments: customerPayments,
            products,
            remarks,
            quotes,
        });
    }, [customer, sales, customerInvoices, customerPayments, products, remarks, quotes]);

    const fetchData = useCallback(async () => {
        if (!customerId) return;
        setIsLoading(true);
        try {
            const [salesData, remarksData] = await Promise.all([
                getSalesForCustomer(customerId),
                getRemarksForCustomer(customerId),
            ]);
            setSales(salesData);
            setRemarks(remarksData);
        } catch (error) {
            console.error('Failed to fetch customer details', error);
        } finally {
            setIsLoading(false);
        }
    }, [customerId, getSalesForCustomer, getRemarksForCustomer]);

    useEffect(() => {
        if (detailModalCustomerId) {
            setActiveTab(mapInitialTab(detailModalInitialTab));
            setIsEditMode(false);
            fetchData();
        }
    }, [detailModalCustomerId, detailModalInitialTab, fetchData]);

    useEffect(() => {
        if (!customerId) return;
        let cancelled = false;
        import('../services/api')
            .then(({ fetchTerritoriesForCustomer }) => fetchTerritoriesForCustomer(customerId))
            .then(data => {
                if (!cancelled) setTerritories(data);
            })
            .catch(() => {
                if (!cancelled) setTerritories([]);
            });
        return () => {
            cancelled = true;
        };
    }, [customerId, showTerritoriesModal]);

    // Populate edit state whenever customer changes or entering edit mode
    useEffect(() => {
        if (!customer || !meta) return;
        setEditFirmName(customer.firmName || customer.name || '');
        setEditPersonName(customer.personName || '');
        setEditEmail(customer.email || '');
        setEditContact(customer.contact || '');
        setEditAltContact(customer.alternateContact || '');
        setEditState(customer.state || '');
        setEditDistrict(customer.district || '');
        setEditCity(meta.city || '');
        setEditPincode(meta.pincode || '');
        setEditTier(customer.tier || 'Bronze');
        setEditMonopoly(meta.monopolyStatus);
        setEditOwner(meta.owner || '');
        setEditGstin(meta.gstin || '');
        setEditDl20bNo(meta.dl20bNo || '');
        setEditDl20bExpiry(meta.dl20bExpiry || '');
        setEditDl21bNo(meta.dl21bNo || '');
        setEditDl21bExpiry(meta.dl21bExpiry || '');
        setEditAgreement(meta.agreementStatus);
        setEditCreditLimit(String(meta.creditLimitOverride ?? sanctionedCreditLimit));
        setEditCreditDays(String(meta.creditDays || 30));
        setEditTransport(meta.preferredTransport || '');
        setEditTransportRemark(meta.transportRemark || '');
        setEditDelivDiff(meta.deliveryDiffFromDl);
        setEditDelivAddr(meta.deliveryAddress || '');
        setEditDelivPin(meta.deliveryPincode || '');
        setEditPayMode(meta.preferredPayMode || 'NEFT');
        setEditVisibleTags(getCustomerVisibleTags(customer.tags).join(', '));
    }, [customer, meta, sanctionedCreditLimit, isEditMode]);

    // Duplicate Monopoly District conflict check (against OTHER active partners)
    const monopolyConflictPartner = useMemo(() => {
        if (!customer) return null;
        const targetStatus = isEditMode ? editMonopoly : meta?.monopolyStatus;
        const targetState = isEditMode ? editState : customer.state || '';
        const targetDistrict = isEditMode ? editDistrict : customer.district || '';
        const conflict = findMonopolyDistrictConflict({
            customers,
            targetState,
            targetDistrict,
            targetType: targetStatus,
            excludeCustomerId: customer.id,
        });
        return conflict?.conflictCustomer || null;
    }, [customer, customers, isEditMode, editMonopoly, editState, editDistrict, meta?.monopolyStatus]);

    // Product Mix & Cross-Sell (Tab 3): therapeutic divisions bought vs ₹0 unpenetrated divisions
    const divisionCrossSell = useMemo(() => {
        if (!customer) return { items: [], totalBilled: 0, zeroCount: 0 };

        const productByBrand = new Map<string, (typeof products)[number]>();
        for (const p of products) {
            if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p);
        }

        const totals = new Map<string, number>();
        for (const div of KEY_CROSS_SELL_DIVISIONS) totals.set(div, 0);

        for (const inv of customerInvoices) {
            for (const item of inv.items || []) {
                const prod = productByBrand.get((item.productName || '').trim().toLowerCase());
                const mapped =
                    mapToCrossSellDivision(prod?.segment) ||
                    mapToCrossSellDivision(prod?.composition) ||
                    mapToCrossSellDivision(item.productName);
                const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
                if (mapped && amt > 0) {
                    totals.set(mapped, (totals.get(mapped) ?? 0) + Math.round(amt));
                }
            }
        }

        // Fallback if invoices lack line items: allocate MTD / 6Mo avg across explicitly covered divisions
        const invoiceSum = Array.from(totals.values()).reduce((s, v) => s + v, 0);
        const baselineSales = Math.round(Number(customer.salesThisMonth) || Number(customer.avg6MoSales) || 0);
        if (invoiceSum === 0 && baselineSales > 0) {
            const tagged = Array.from(
                new Set(
                    [...(customer.coveredDivisions || []), ...(customer.tags || [])]
                        .map(raw => mapToCrossSellDivision(raw))
                        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
                ),
            );
            if (tagged.length > 0) {
                const perDiv = Math.round(baselineSales / tagged.length);
                tagged.forEach(d => totals.set(d, perDiv));
            }
        }

        const totalBilled = Array.from(totals.values()).reduce((s, v) => s + v, 0);
        const items = KEY_CROSS_SELL_DIVISIONS.map(division => {
            const amount = totals.get(division) ?? 0;
            const sharePct = totalBilled > 0 ? Math.round((amount / totalBilled) * 1000) / 10 : 0;
            const isContracted = (meta?.coveredDivisions || []).some(
                d => mapToCrossSellDivision(d) === division,
            );
            return { division, amount, sharePct, isContracted };
        }).sort((a, b) => b.amount - a.amount);

        const zeroCount = items.filter(i => i.amount === 0).length;
        return { items, totalBilled, zeroCount };
    }, [customer, customerInvoices, products, meta?.coveredDivisions]);

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!customer || isSavingProfile) return;
        if (!editFirmName.trim() || !editPersonName.trim() || !/^\d{10}$/.test(editContact.trim())) {
            addToast('Firm name, proprietor, and valid 10-digit mobile are required.', 'error');
            return;
        }
        const trimmedGstin = editGstin.trim().toUpperCase();
        if (trimmedGstin && !isValidGstin(trimmedGstin)) {
            addToast('GSTIN must be a valid 15-character GST number.', 'error');
            return;
        }
        if (monopolyConflictPartner && editMonopoly === 'Monopoly') {
            addToast(
                `Blocked: ${monopolyConflictPartner.firmName} already holds Monopoly rights in ${editDistrict}, ${editState}. Switch Territory Type to Non-Monopoly.`,
                'error',
            );
            return;
        }

        setIsSavingProfile(true);
        try {
            // Preserve hidden structured tags (including pinned remarks, buying committee, etc.)
            const existingStructured = (customer.tags || []).filter(t => isStructuredPartnerTag(t));
            const customVisible = editVisibleTags
                .split(',')
                .map(t => t.trim())
                .filter(Boolean);

            let nextTags = Array.from(new Set([...existingStructured, ...customVisible]));
            nextTags = upsertStructuredTag(nextTags, 'Owner:', editOwner.trim() || null);
            nextTags = upsertStructuredTag(nextTags, 'City:', editCity.trim() || null);
            nextTags = upsertStructuredTag(nextTags, 'Pin:', editPincode.trim() || null);
            nextTags = upsertStructuredTag(nextTags, 'GSTIN:', trimmedGstin || null);
            nextTags = upsertStructuredTag(nextTags, 'DL20BNo:', editDl20bNo.trim() || null);
            nextTags = upsertStructuredTag(nextTags, 'DL20B:', editDl20bExpiry || null);
            nextTags = upsertStructuredTag(nextTags, 'DL21BNo:', editDl21bNo.trim() || null);
            nextTags = upsertStructuredTag(nextTags, 'DL21B:', editDl21bExpiry || null);
            nextTags = upsertStructuredTag(nextTags, 'DLExp:', editDl20bExpiry || editDl21bExpiry || null);
            nextTags = upsertStructuredTag(nextTags, 'Agreement:', editAgreement);
            const parsedCreditLimit = Math.round(Number(editCreditLimit) || 0);
            nextTags = upsertStructuredTag(
                nextTags,
                'CreditLimit:',
                parsedCreditLimit > 0 ? String(parsedCreditLimit) : null,
            );
            const parsedCreditDays = Math.round(Number(editCreditDays) || 0);
            nextTags = upsertStructuredTag(
                nextTags,
                'CreditDays:',
                parsedCreditDays > 0 ? String(parsedCreditDays) : null,
            );
            const cleanTransportRemark = sanitizeTwoLineRemark(editTransportRemark).trim();
            const cleanDelivPin = editDelivDiff ? editDelivPin.replace(/\D/g, '').slice(0, 6) : '';
            if (editDelivDiff && cleanDelivPin && !isValidIndianPincode(cleanDelivPin)) {
                addToast('Delivery pincode must be a valid 6-digit Indian pincode.', 'error');
                setIsSavingProfile(false);
                return;
            }
            const cleanDelivAddr = editDelivDiff ? editDelivAddr.replace(/\s+/g, ' ').trim() : '';
            nextTags = upsertTransportDispatchTags(nextTags, {
                preferredTransport: editTransport.trim() || null,
                transportRemark: cleanTransportRemark || null,
                deliveryDiffFromDl: editDelivDiff,
                deliveryAddress: cleanDelivAddr || null,
                deliveryPincode: cleanDelivPin || null,
            });
            nextTags = upsertStructuredTag(nextTags, 'PayMode:', editPayMode);

            const payload: Partial<CustomerFormData> = {
                firmName: editFirmName.trim(),
                personName: editPersonName.trim(),
                email: editEmail.trim() || undefined,
                contact: editContact.trim(),
                alternateContact: editAltContact.trim() || undefined,
                state: editState.trim(),
                district: editDistrict.trim(),
                city: editCity.trim() || undefined,
                pincode: editPincode.trim() || undefined,
                gstin: trimmedGstin || undefined,
                dlExpiryDate: editDl20bExpiry || editDl21bExpiry || undefined,
                dl20bExpiry: editDl20bExpiry || undefined,
                dl21bExpiry: editDl21bExpiry || undefined,
                agreementSigned: editAgreement === 'Signed',
                agreementStatus: editAgreement,
                preferredPaymentMode: editPayMode,
                preferredTransport: editTransport.trim() || undefined,
                transportRemark: cleanTransportRemark || undefined,
                deliveryDiffFromDl: editDelivDiff,
                deliveryAddress: cleanDelivAddr || undefined,
                deliveryPincode: cleanDelivPin || undefined,
                tier: editTier,
                monopolyStatus: editMonopoly,
                tags: nextTags,
            };

            await updateCustomer(customer.id, payload);
            addToast('Partner profile & compliance updated!', 'success');
            setIsEditMode(false);
        } catch (err: any) {
            addToast(err?.message || 'Failed to save partner profile.', 'error');
        } finally {
            setIsSavingProfile(false);
        }
    };

    const handleDelete = async () => {
        if (!customer) return;
        if (window.confirm(`Are you sure you want to delete ${customer.firmName}? This action cannot be undone.`)) {
            try {
                await deleteCustomer(customer.id);
                addToast('Partner deleted.', 'success');
                closeDetailModal();
            } catch {
                addToast('Failed to delete partner.', 'error');
            }
        }
    };

    const handleAddQuickRemark = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!customer || !remarkText.trim() || isSubmittingRemark) return;
        setIsSubmittingRemark(true);
        try {
            const payload =
                remarkChannel === 'Note'
                    ? remarkText.trim()
                    : formatActivityRemark({
                          channel: remarkChannel,
                          outcome: remarkChannel === 'Call' ? 'Connected' : 'Sent',
                          execName: meta?.owner || 'Inside Sales',
                          body: remarkText.trim(),
                      });
            await addRemark(customer.id, payload);
            addToast('Activity remark logged!', 'success');
            const detected = await generateTaskFromRemark(remarkText.trim());
            if (detected?.task && detected?.dueDate) {
                const parsedDue = new Date(detected.dueDate);
                if (!Number.isNaN(parsedDue.getTime())) {
                    await addTask({
                        customerId: customer.id,
                        customerName: customer.firmName || customer.name,
                        task: detected.task,
                        dueDate: parsedDue.toISOString(),
                    });
                    addToast(`Follow-up task created: "${detected.task}"`, 'info');
                }
            }
            setRemarkText('');
            await fetchData();
        } catch {
            addToast('Failed to log remark.', 'error');
        } finally {
            setIsSubmittingRemark(false);
        }
    };

    const handleOpenCallMode = () => {
        if (!customer) return;
        const ctx = buildPartnerCallContext({
            customer,
            invoices,
            payments: allPayments,
            products,
            source: 'Partner Dossier',
        });
        closeDetailModal();
        navigate(ctx.callModeUrl);
    };

    const handleQuickWhatsApp = () => {
        if (!customer) return;
        const msg = `Namaste ${customer.personName || customer.firmName}, touching base from Madrosc Pharma regarding ${customer.firmName}.`;
        const url = buildWhatsAppUrl(customer.contact, msg);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    };

    const TABS: { id: DossierTab; label: string }[] = [
        { id: 'profile', label: 'Profile & Compliance' },
        { id: 'ledger', label: 'Ledger & Invoices' },
        { id: 'product-mix', label: 'Product Mix & Cross-Sell' },
        { id: 'activity', label: 'Activity & Remarks' },
    ];

    const availableEditDistricts = useMemo(
        () => (editState ? indianStatesAndDistricts[editState] || [] : []),
        [editState],
    );

    const sortedRemarks = useMemo(
        () => [...remarks].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
        [remarks],
    );

    const pinnedRemarkIds = useMemo(
        () => (customer ? resolvePinnedRemarkIds(customer, sortedRemarks) : []),
        [customer, sortedRemarks],
    );

    const pinnedRemarkIdSet = useMemo(() => new Set(pinnedRemarkIds), [pinnedRemarkIds]);

    const pinnedRemarks = useMemo(() => {
        if (pinnedRemarkIds.length === 0) return [];
        const byId = new Map(sortedRemarks.map(r => [r.id, r]));
        return pinnedRemarkIds
            .map(id => byId.get(id))
            .filter((r): r is Remark => Boolean(r));
    }, [pinnedRemarkIds, sortedRemarks]);

    const handleTogglePinRemark = async (remarkId: string) => {
        if (!customer) return;
        const { nextIds, action } = togglePinnedRemarkId(pinnedRemarkIds, remarkId, MAX_PINNED_REMARKS);
        if (action === 'limit') {
            addToast(`Maximum ${MAX_PINNED_REMARKS} remarks can be pinned per partner. Unpin one first.`, 'info');
            return;
        }
        const nextTags = replacePinnedRemarkTags(customer.tags, nextIds);
        try {
            await updateCustomer(customer.id, {
                pinnedRemarkIds: nextIds,
                tags: nextTags,
            });
            void setRemarkPinnedStatus(remarkId, action === 'pinned');
            addToast(
                action === 'pinned'
                    ? `Remark pinned to top (${nextIds.length}/${MAX_PINNED_REMARKS})`
                    : 'Remark unpinned',
                'success',
            );
        } catch (err: any) {
            addToast(err?.message || 'Failed to update pinned remarks.', 'error');
        }
    };

    return (
        <Sheet open={!!detailModalCustomer} onOpenChange={open => !open && closeDetailModal()}>
            <SheetContent
                side="right"
                className="w-full sm:max-w-[680px] p-0 flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800"
            >
                <SheetHeader className="p-5 pb-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90">
                    <div className="flex items-start justify-between gap-3 pr-8">
                        <SheetTitle className="flex items-start gap-3.5 text-left">
                            <img
                                src={customer?.avatar}
                                alt={customer?.firmName}
                                className="w-11 h-11 rounded-full border-2 border-white dark:border-slate-800 shadow-sm object-cover shrink-0"
                            />
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                                        {customer?.firmName}
                                    </span>
                                    {customer?.tier && (
                                        <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                                            {customer.tier}
                                        </span>
                                    )}
                                    {dlStatus && (
                                        <span
                                            className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                                                dlStatus.status === 'valid'
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                                                    : dlStatus.status === 'expiring'
                                                      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
                                                      : dlStatus.status === 'missing'
                                                        ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50'
                                            }`}
                                        >
                                            {dlStatus.label}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-normal">
                                    {customer?.personName}
                                    {customer?.district ? ` · ${customer.district}, ${customer.state}` : ''}
                                    {meta?.owner ? ` · Exec: ${meta.owner}` : ''}
                                </p>
                            </div>
                        </SheetTitle>

                        {customer && (
                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={handleOpenCallMode}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                    <Phone className="w-3.5 h-3.5" />
                                    Call Mode
                                </button>
                                <button
                                    type="button"
                                    onClick={handleQuickWhatsApp}
                                    className="inline-flex items-center justify-center p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 cursor-pointer"
                                    title="WhatsApp Partner"
                                >
                                    <MessageSquare className="w-4 h-4" />
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Client Header Quick Action Strip: + Add Bill | + Record Payment | + Add Task | WA Ledger / LR */}
                    {customer && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                            <button
                                type="button"
                                onClick={() => openPartnerQuickModal(customer, 'bill')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 dark:bg-blue-950/40 dark:hover:bg-blue-950/70 dark:text-blue-300 dark:border-blue-800/60 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                                <FilePlus2 className="w-3 h-3" />
                                + Add Bill
                            </button>
                            <button
                                type="button"
                                onClick={() => openPartnerQuickModal(customer, 'payment')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/60 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                                <CreditCard className="w-3 h-3" />
                                + Record Payment
                            </button>
                            <button
                                type="button"
                                onClick={() => openPartnerQuickModal(customer, 'task')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/60 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                                <ListTodo className="w-3 h-3" />
                                + Add Task
                            </button>
                            <button
                                type="button"
                                onClick={() => openPartnerQuickModal(customer, 'special-demand')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200/80 dark:bg-violet-950/40 dark:hover:bg-violet-950/70 dark:text-violet-300 dark:border-violet-800/60 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                                <FlaskConical className="w-3 h-3" />
                                + Record Demand
                            </button>
                            <button
                                type="button"
                                onClick={() => openPartnerQuickModal(customer, 'whatsapp-ledger')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer transition-colors ml-auto"
                            >
                                <MessageSquare className="w-3 h-3" />
                                WA Ledger / LR
                            </button>
                        </div>
                    )}

                    {/* 4 Clean Dossier Tabs */}
                    <div className="flex gap-1.5 mt-3 overflow-x-auto pb-1">
                        {TABS.map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`px-3 py-1.5 rounded-lg font-semibold text-xs transition-all whitespace-nowrap cursor-pointer ${
                                    activeTab === tab.id
                                        ? 'bg-blue-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </SheetHeader>

                {isLoading ? (
                    <div className="flex-1 flex items-center justify-center">
                        <Spinner />
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto p-5 bg-white dark:bg-slate-900 space-y-5">
                        {customer && meta && (
                            <>
                                {/* Instant Product Availability & Rate Quick-Check */}
                                <ProductOmniSearchBar
                                    products={products}
                                    compact
                                    onRecordSpecialDemand={(prefillSalt) =>
                                        openPartnerQuickModal(customer, 'special-demand', prefillSalt)
                                    }
                                />

                                {/* TAB 1: PROFILE & COMPLIANCE */}
                                {activeTab === 'profile' && (
                                    <div className="space-y-5">
                                        {monopolyConflictPartner && (
                                            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
                                                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                                <div>
                                                    <p className="font-bold">Duplicate Monopoly District Warning</p>
                                                    <p className="mt-0.5">
                                                        <strong>{monopolyConflictPartner.firmName}</strong> is already assigned Monopoly rights in{' '}
                                                        <strong>
                                                            {isEditMode ? editDistrict : customer.district},{' '}
                                                            {isEditMode ? editState : customer.state}
                                                        </strong>
                                                        .
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {isEditMode ? (
                                            <form onSubmit={handleSaveProfile} className="space-y-4">
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Firm Name *
                                                        </label>
                                                        <input
                                                            type="text"
                                                            required
                                                            value={editFirmName}
                                                            onChange={e => setEditFirmName(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Proprietor / Contact *
                                                        </label>
                                                        <input
                                                            type="text"
                                                            required
                                                            value={editPersonName}
                                                            onChange={e => setEditPersonName(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Mobile (10-digit) *
                                                        </label>
                                                        <input
                                                            type="tel"
                                                            required
                                                            maxLength={10}
                                                            value={editContact}
                                                            onChange={e => setEditContact(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Alt Mobile
                                                        </label>
                                                        <input
                                                            type="tel"
                                                            maxLength={10}
                                                            value={editAltContact}
                                                            onChange={e => setEditAltContact(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Email
                                                        </label>
                                                        <input
                                                            type="email"
                                                            value={editEmail}
                                                            onChange={e => setEditEmail(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Assigned Executive
                                                        </label>
                                                        <input
                                                            type="text"
                                                            list="dossier-exec-list"
                                                            value={editOwner}
                                                            onChange={e => setEditOwner(e.target.value)}
                                                            placeholder="e.g. Sneha M."
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                        <datalist id="dossier-exec-list">
                                                            {availableOwners.map(o => (
                                                                <option key={o} value={o} />
                                                            ))}
                                                        </datalist>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            State *
                                                        </label>
                                                        <select
                                                            value={editState}
                                                            onChange={e => {
                                                                setEditState(e.target.value);
                                                                setEditDistrict('');
                                                            }}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="">Select State</option>
                                                            {indianStates.map(s => (
                                                                <option key={s} value={s}>{s}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Monopoly / Primary District *
                                                        </label>
                                                        <select
                                                            value={editDistrict}
                                                            onChange={e => setEditDistrict(e.target.value)}
                                                            disabled={!editState}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="">Select District</option>
                                                            {availableEditDistricts.map(d => (
                                                                <option key={d} value={d}>{d}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            City / Town
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={editCity}
                                                            onChange={e => setEditCity(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Pincode
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={editPincode}
                                                            onChange={e => setEditPincode(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Territory Status
                                                        </label>
                                                        <select
                                                            value={editMonopoly}
                                                            onChange={e => setEditMonopoly(e.target.value as MonopolyStatus)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="Non-Monopoly">Non-Monopoly</option>
                                                            <option value="Monopoly">Monopoly</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Tier
                                                        </label>
                                                        <select
                                                            value={editTier}
                                                            onChange={e => setEditTier(e.target.value as CustomerTier)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="Platinum">Platinum</option>
                                                            <option value="Gold">Gold</option>
                                                            <option value="Silver">Silver</option>
                                                            <option value="Bronze">Bronze</option>
                                                            <option value="Dead">Dead</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            GSTIN (15-char)
                                                        </label>
                                                        <input
                                                            type="text"
                                                            maxLength={15}
                                                            value={editGstin}
                                                            onChange={e => setEditGstin(e.target.value.toUpperCase())}
                                                            placeholder="27AABCU9603R1ZM"
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 uppercase font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Agreement Status
                                                        </label>
                                                        <select
                                                            value={editAgreement}
                                                            onChange={e => setEditAgreement(e.target.value as AgreementStatus)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="Signed">Signed</option>
                                                            <option value="Pending Renewal">Pending Renewal</option>
                                                            <option value="Unsigned">Unsigned</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Form 20B License #
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={editDl20bNo}
                                                            onChange={e => setEditDl20bNo(e.target.value)}
                                                            placeholder="MH-MZ4-20B-10421"
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Form 20B Renewal Date
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={editDl20bExpiry}
                                                            onChange={e => setEditDl20bExpiry(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Form 21B License #
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={editDl21bNo}
                                                            onChange={e => setEditDl21bNo(e.target.value)}
                                                            placeholder="MH-MZ4-21B-10422"
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Form 21B Renewal Date
                                                        </label>
                                                        <input
                                                            type="date"
                                                            value={editDl21bExpiry}
                                                            onChange={e => setEditDl21bExpiry(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Sanctioned Credit Limit (₹)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            step={10000}
                                                            value={editCreditLimit}
                                                            onChange={e => setEditCreditLimit(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Credit Days
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={180}
                                                            value={editCreditDays}
                                                            onChange={e => setEditCreditDays(e.target.value)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Preferred Transport
                                                        </label>
                                                        <input
                                                            type="text"
                                                            list="drawer-transport-presets"
                                                            value={editTransport}
                                                            onChange={e => setEditTransport(e.target.value)}
                                                            placeholder="e.g. VRL Logistics / TCI Freight"
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                        <datalist id="drawer-transport-presets">
                                                            {COMMON_PHARMA_TRANSPORTERS.map(opt => (
                                                                <option key={opt} value={opt} />
                                                            ))}
                                                        </datalist>
                                                    </div>
                                                    <div>
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Preferred Payment Mode
                                                        </label>
                                                        <select
                                                            value={editPayMode}
                                                            onChange={e => setEditPayMode(e.target.value as PreferredPayMode)}
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="NEFT">NEFT</option>
                                                            <option value="RTGS">RTGS</option>
                                                            <option value="UPI">UPI</option>
                                                            <option value="PDC">PDC</option>
                                                        </select>
                                                    </div>
                                                    <div className="sm:col-span-2">
                                                        <div className="flex items-center justify-between mb-1">
                                                            <label className="font-semibold text-slate-600 dark:text-slate-300">
                                                                2-Line Dispatch Remark
                                                            </label>
                                                            <span className="text-[10px] text-slate-400 tabular-nums">
                                                                {(editTransportRemark ? editTransportRemark.split('\n').length : 0)}/{MAX_TRANSPORT_REMARK_LINES} lines · {editTransportRemark.length}/{MAX_TRANSPORT_REMARK_CHARS}
                                                            </span>
                                                        </div>
                                                        <textarea
                                                            rows={2}
                                                            value={editTransportRemark}
                                                            onKeyDown={e => {
                                                                if (e.key === 'Enter' && editTransportRemark.split('\n').length >= MAX_TRANSPORT_REMARK_LINES) {
                                                                    e.preventDefault();
                                                                }
                                                            }}
                                                            onChange={e => setEditTransportRemark(sanitizeTwoLineRemark(e.target.value))}
                                                            placeholder="Max 2 short lines (e.g. booking station, to-pay/paid, contact before unloading)"
                                                            className="w-full resize-none px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                                Delivery Address vs DL Address
                                                            </span>
                                                            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10.5px] font-semibold">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditDelivDiff(false)}
                                                                    className={`px-2 py-0.5 rounded cursor-pointer ${!editDelivDiff ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}
                                                                >
                                                                    Same as DL
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditDelivDiff(true)}
                                                                    className={`px-2 py-0.5 rounded cursor-pointer ${editDelivDiff ? 'bg-amber-600 text-white' : 'text-slate-500'}`}
                                                                >
                                                                    Different
                                                                </button>
                                                            </div>
                                                        </div>
                                                        {editDelivDiff && (
                                                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                                                <div className="sm:col-span-3">
                                                                    <input
                                                                        type="text"
                                                                        value={editDelivAddr}
                                                                        onChange={e => setEditDelivAddr(e.target.value.slice(0, 220))}
                                                                        placeholder="Delivery / godown street, locality & landmark"
                                                                        className="w-full px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <input
                                                                        type="text"
                                                                        inputMode="numeric"
                                                                        maxLength={6}
                                                                        value={editDelivPin}
                                                                        onChange={e => setEditDelivPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                                                        placeholder="6-digit PIN"
                                                                        className="w-full px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono text-slate-900 dark:text-slate-100 tabular-nums"
                                                                    />
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="sm:col-span-2">
                                                        <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                            Custom Labels (comma separated)
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={editVisibleTags}
                                                            onChange={e => setEditVisibleTags(e.target.value)}
                                                            placeholder="Key Account, Zero Dues, VIP"
                                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsEditMode(false)}
                                                        className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="submit"
                                                        disabled={isSavingProfile}
                                                        className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                                    >
                                                        {isSavingProfile && <Spinner size="sm" />}
                                                        Save Profile &amp; Compliance
                                                    </button>
                                                </div>
                                            </form>
                                        ) : (
                                            <>
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                                        <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                                        Firm, Compliance &amp; Commercial Terms
                                                    </h4>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowTerritoriesModal(true)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                                        >
                                                            <MapPin className="w-3.5 h-3.5" />
                                                            Territories ({territories.length || 1})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsEditMode(true)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                                        >
                                                            <Pencil className="w-3.5 h-3.5" />
                                                            Edit Profile
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={handleDelete}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                            Delete
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Firm & Contact Grid */}
                                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                                                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Firm Name</p>
                                                        <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">{customer.firmName}</p>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                                                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Proprietor</p>
                                                        <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{customer.personName || '—'}</p>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                                                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Mobile / Alt</p>
                                                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                                                            {customer.contact || '—'}
                                                            {customer.alternateContact && (
                                                                <span className="block text-[11px] font-normal text-slate-500">
                                                                    Alt: {customer.alternateContact}
                                                                </span>
                                                            )}
                                                        </p>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                                                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Assigned Executive</p>
                                                        <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{meta.owner || 'Unassigned'}</p>
                                                    </div>
                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 sm:col-span-2">
                                                        <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Monopoly District Assignment</p>
                                                        <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 flex flex-wrap items-center gap-2">
                                                            <span>
                                                                {customer.district || '—'}, {customer.state || '—'}
                                                                {meta.city ? ` (${meta.city})` : ''}
                                                            </span>
                                                            <span
                                                                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                                                    meta.monopolyStatus === 'Monopoly'
                                                                        ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                                                }`}
                                                            >
                                                                {meta.monopolyStatus}
                                                            </span>
                                                        </p>
                                                    </div>
                                                </div>

                                                {/* Statutory Compliance Section */}
                                                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                                            Drug License &amp; GST Compliance
                                                        </span>
                                                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                            Agreement: {meta.agreementStatus}
                                                        </span>
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                                                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                            <p className="text-[10px] uppercase font-semibold text-slate-400">GSTIN</p>
                                                            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                                                                {meta.gstin || 'Not on file'}
                                                            </p>
                                                            {meta.gstin && (
                                                                <span className={`text-[10px] font-semibold ${isValidGstin(meta.gstin) ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                                    {isValidGstin(meta.gstin) ? 'Format Verified' : 'Invalid Format'}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                            <p className="text-[10px] uppercase font-semibold text-slate-400">Form 20B (Wholesale)</p>
                                                            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                                                                {meta.dl20bNo || 'DL # not entered'}
                                                            </p>
                                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                                Renewal: {meta.dl20bExpiry || '—'}
                                                            </p>
                                                        </div>
                                                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                            <p className="text-[10px] uppercase font-semibold text-slate-400">Form 21B (Sch. C/C1)</p>
                                                            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                                                                {meta.dl21bNo || 'DL # not entered'}
                                                            </p>
                                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                                Renewal: {meta.dl21bExpiry || '—'}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Credit Terms & Smart Transport / Delivery Dispatch */}
                                                <div className="space-y-3 text-xs">
                                                    <div className="grid grid-cols-2 gap-3">
                                                        <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/40">
                                                            <p className="text-[10px] uppercase tracking-wider font-semibold text-blue-700 dark:text-blue-400">
                                                                Sanctioned Credit Limit
                                                            </p>
                                                            <p className="text-base font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                                                                {formatINR(sanctionedCreditLimit)}
                                                            </p>
                                                        </div>
                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                                                            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                                                                Credit Days &amp; Mode
                                                            </p>
                                                            <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                                                                {meta.creditDays} Days
                                                            </p>
                                                            <p className="text-[11px] text-slate-500">Mode: {meta.preferredPayMode || 'NEFT'}</p>
                                                        </div>
                                                    </div>
                                                    <TransportDispatchCard
                                                        customer={customer}
                                                        partnerMeta={meta}
                                                        onSave={updateCustomer}
                                                        variant="drawer"
                                                    />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* TAB 2: LEDGER & INVOICES */}
                                {activeTab === 'ledger' && ledger && (
                                    <div className="space-y-5">
                                        {/* Aging Breakdown & Credit Summary */}
                                        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                                    Receivables Aging &amp; Credit Breakdown
                                                </h4>
                                                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                                    Avg Settlement: {ledger.avgPaymentDaysLabel}
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                                                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                    <p className="text-[10px] text-slate-400 uppercase font-semibold">0–30 Days</p>
                                                    <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                                                        {formatINR(ledger.aging0_30)}
                                                    </p>
                                                </div>
                                                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                    <p className="text-[10px] text-slate-400 uppercase font-semibold">31–60 Days</p>
                                                    <p className="font-mono font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                                                        {formatINR(ledger.aging31_60)}
                                                    </p>
                                                </div>
                                                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                    <p className="text-[10px] text-slate-400 uppercase font-semibold">60+ Days</p>
                                                    <p className="font-mono font-bold text-rose-700 dark:text-rose-400 mt-0.5 tabular-nums">
                                                        {formatINR(ledger.aging60Plus)}
                                                    </p>
                                                </div>
                                                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                                    <p className="text-[10px] text-slate-400 uppercase font-semibold">Available Credit</p>
                                                    <p className="font-mono font-bold text-blue-700 dark:text-blue-400 mt-0.5 tabular-nums">
                                                        {formatINR(ledger.availableCredit)}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>

                                        <CustomerInvoicesTab customer={customer} />
                                    </div>
                                )}

                                {/* TAB 3: PRODUCT MIX & CROSS-SELL */}
                                {activeTab === 'product-mix' && (
                                    <div className="space-y-5">
                                        <div className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/50">
                                            <div>
                                                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                                    <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                                    Therapeutic Division Wallet Share
                                                </h4>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                    Active billed divisions vs. {divisionCrossSell.zeroCount} unpenetrated ₹0 cross-sell opportunities
                                                </p>
                                            </div>
                                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 tabular-nums">
                                                {divisionCrossSell.zeroCount} ₹0 Divisions Open
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {divisionCrossSell.items.map(item => {
                                                const isZero = item.amount === 0;
                                                return (
                                                    <div
                                                        key={item.division}
                                                        className={`p-3.5 rounded-xl border transition-colors ${
                                                            isZero
                                                                ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60'
                                                                : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-800'
                                                        }`}
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                                                {item.division}
                                                            </span>
                                                            {isZero ? (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                                                    Cross-Sell Target (₹0)
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                                                    <CheckCircle2 className="w-3 h-3" />
                                                                    Active ({item.sharePct}%)
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className={`text-base font-mono font-bold mt-2 tabular-nums ${
                                                            isZero ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'
                                                        }`}>
                                                            {formatINR(item.amount)}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Segment-Aware Smart Cross-Sell Summary (Read-Only in Dossier) */}
                                        <SmartCrossSellPitchPanel
                                            customer={customer}
                                            customerInvoices={customerInvoices}
                                            products={products}
                                            readOnly
                                        />

                                        {/* Quick Division Tagging */}
                                        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                                            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                                                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                                                Contracted / Covered Divisions (Click to toggle)
                                            </p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {MADROSC_DIVISIONS.map(div => {
                                                    const active = meta.coveredDivisions.some(
                                                        d => d.toLowerCase() === div.toLowerCase(),
                                                    );
                                                    return (
                                                        <button
                                                            key={div}
                                                            type="button"
                                                            onClick={async () => {
                                                                const nextDivs = active
                                                                    ? meta.coveredDivisions.filter(
                                                                          d => d.toLowerCase() !== div.toLowerCase(),
                                                                      )
                                                                    : [...meta.coveredDivisions, div];
                                                                const nextTags = upsertStructuredTag(
                                                                    customer.tags,
                                                                    'Divs:',
                                                                    nextDivs.join(', '),
                                                                );
                                                                await updateCustomer(customer.id, {
                                                                    coveredDivisions: nextDivs,
                                                                    tags: nextTags,
                                                                });
                                                                addToast(`Updated covered divisions for ${customer.firmName}`, 'success');
                                                            }}
                                                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                                                active
                                                                    ? 'bg-blue-600 text-white border-blue-600'
                                                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                                                            }`}
                                                        >
                                                            {div}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* TAB 4: ACTIVITY & REMARKS */}
                                {activeTab === 'activity' && (
                                    <div className="space-y-5">
                                        {/* Quick-Add Remark Box */}
                                        <form
                                            onSubmit={handleAddQuickRemark}
                                            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                                    Quick-Add Activity / Remark
                                                </h4>
                                                <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700">
                                                    {(['Note', 'Call', 'WhatsApp'] as const).map(ch => (
                                                        <button
                                                            key={ch}
                                                            type="button"
                                                            onClick={() => setRemarkChannel(ch)}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                                                                remarkChannel === ch
                                                                    ? 'bg-blue-600 text-white'
                                                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                                                            }`}
                                                        >
                                                            {ch}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                            <textarea
                                                rows={3}
                                                value={remarkText}
                                                onChange={e => setRemarkText(e.target.value)}
                                                placeholder="Log Call Mode outcome, WhatsApp promise, or compliance note (AI auto-extracts tasks with dates)..."
                                                className="w-full p-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                                            />
                                            <div className="flex justify-end">
                                                <button
                                                    type="submit"
                                                    disabled={isSubmittingRemark || !remarkText.trim()}
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                                >
                                                    {isSubmittingRemark ? <Spinner size="sm" /> : <Send className="w-3.5 h-3.5" />}
                                                    Log {remarkChannel}
                                                </button>
                                            </div>
                                        </form>

                                        {/* Pinned Remarks Banner (Always on Top) */}
                                        {pinnedRemarks.length > 0 && (
                                            <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/30 space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-200 tabular-nums">
                                                        <Pin className="w-3.5 h-3.5" />
                                                        Pinned Remarks ({pinnedRemarks.length}/{MAX_PINNED_REMARKS})
                                                    </span>
                                                </div>
                                                <div className="space-y-2">
                                                    {pinnedRemarks.map(pr => {
                                                        const parsed = parseActivityRemark(pr);
                                                        return (
                                                            <div
                                                                key={`drawer-pin-${pr.id}`}
                                                                className="p-2.5 rounded-lg border border-sky-200/90 dark:border-sky-800 bg-white dark:bg-slate-900 space-y-1"
                                                            >
                                                                <div className="flex items-center justify-between gap-2 text-[10px]">
                                                                    <span className="font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                                                                        {parsed.channel}{parsed.outcome ? ` · ${parsed.outcome}` : ''}
                                                                    </span>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-slate-400 tabular-nums">
                                                                            {new Date(pr.timestamp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => void handleTogglePinRemark(pr.id)}
                                                                            className="inline-flex items-center gap-0.5 rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950 px-1.5 py-0.5 font-semibold text-sky-800 dark:text-sky-200 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                                                                        >
                                                                            <PinOff className="w-2.5 h-2.5" />
                                                                            Unpin
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                                <p className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                                                                    {stripActivityPrefix(pr.remark)}
                                                                </p>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* Activity Timeline */}
                                        <div className="space-y-3">
                                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                                Call Mode, WhatsApp &amp; Remark Timeline ({sortedRemarks.length})
                                            </h4>
                                            {sortedRemarks.length === 0 ? (
                                                <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                                                    No Call Mode logs, WhatsApp dispatches, or remarks recorded yet.
                                                </div>
                                            ) : (
                                                <div className="space-y-2.5">
                                                    {sortedRemarks.map(r => {
                                                        const isPinned = pinnedRemarkIdSet.has(r.id);
                                                        const parsed = parseActivityRemark(r);
                                                        const cleanBody = stripActivityPrefix(r.remark);
                                                        const badgeStyle =
                                                            parsed.channel === 'Call'
                                                                ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/50'
                                                                : parsed.channel === 'WhatsApp'
                                                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                                                                  : parsed.channel === 'Email'
                                                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/50'
                                                                    : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

                                                        return (
                                                            <div
                                                                key={r.id}
                                                                className={`p-3.5 rounded-xl border space-y-1.5 ${
                                                                    isPinned
                                                                        ? 'border-sky-300 dark:border-sky-700 bg-sky-50/45 dark:bg-sky-950/20'
                                                                        : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/40'
                                                                }`}
                                                            >
                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeStyle}`}>
                                                                            {parsed.channel === 'Call' && <Phone className="w-2.5 h-2.5" />}
                                                                            {parsed.channel === 'WhatsApp' && <MessageSquare className="w-2.5 h-2.5" />}
                                                                            {parsed.channel === 'Note' && <FileText className="w-2.5 h-2.5" />}
                                                                            {parsed.channel === 'Call' ? 'Call Mode' : parsed.channel}
                                                                        </span>
                                                                        {parsed.outcome && (
                                                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                                                {parsed.outcome}
                                                                            </span>
                                                                        )}
                                                                        {isPinned && (
                                                                            <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 dark:bg-sky-900/60 px-1.5 py-0.2 text-[9.5px] font-bold text-sky-800 dark:text-sky-200">
                                                                                <Pin className="w-2.5 h-2.5" />
                                                                                Pinned
                                                                            </span>
                                                                        )}
                                                                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                            {parsed.execName || r.user}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-[11px] text-slate-400 tabular-nums">
                                                                            {new Date(r.timestamp).toLocaleString('en-IN', {
                                                                                day: '2-digit',
                                                                                month: 'short',
                                                                                year: 'numeric',
                                                                                hour: '2-digit',
                                                                                minute: '2-digit',
                                                                            })}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => void handleTogglePinRemark(r.id)}
                                                                            title={isPinned ? 'Unpin remark' : `Pin remark to top (max ${MAX_PINNED_REMARKS})`}
                                                                            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                                                                isPinned
                                                                                    ? 'border-sky-300 dark:border-sky-700 bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 hover:text-rose-600'
                                                                                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 hover:border-sky-300 hover:text-sky-700'
                                                                            }`}
                                                                        >
                                                                            {isPinned ? <PinOff className="w-2.5 h-2.5" /> : <Pin className="w-2.5 h-2.5" />}
                                                                            {isPinned ? 'Unpin' : 'Pin'}
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                                <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                                                    {cleanBody}
                                                                </p>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>

                                        {/* Partner Follow-up Tasks */}
                                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                                            <CustomerTasks
                                                customerId={customer.id}
                                                customerName={customer.firmName || customer.name}
                                            />
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}

                {customer && (
                    <ManageTerritoriesModal
                        customer={customer}
                        isOpen={showTerritoriesModal}
                        onClose={() => setShowTerritoriesModal(false)}
                        allCustomers={customers}
                    />
                )}
            </SheetContent>
        </Sheet>
    );
};

export default CustomerDetailDrawer;
