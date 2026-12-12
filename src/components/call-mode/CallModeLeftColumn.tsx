import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    Banknote,
    Briefcase,
    CalendarCheck2,
    Check,
    CheckCircle2,
    Copy,
    ExternalLink,
    FileCheck2,
    FileUp,
    Lock,
    Mail,
    MapPin,
    MessageCircle,
    Pencil,
    Phone,
    Plus,
    ShieldAlert,
    ShieldCheck,
    Target,
    Trash2,
    TrendingUp,
    Unlock,
    Users,
    X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { computePartnerLedger } from '../../lib/partnerLedger';
import {
    type AgreementStatus,
    type BuyingContact,
    type BuyingRole,
    extractPartnerMeta,
    isValidGstin,
    MADROSC_DIVISIONS,
    normalizeTerritoryPart,
    type PreferredPayMode,
    replaceBuyingCommitteeTags,
    upsertStructuredTag,
} from '../../lib/partnerMetadata';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import { buildWhatsAppUrl } from '../../utils';
import { formatDisplayDate, formatINR, formatLakh } from '../crm-dashboard/format';
import { LocalAreaPulseCard } from './LocalAreaPulseCard';
import type {
    Customer,
    Goal,
    Invoice,
    MonopolyStatus,
    Payment,
    Remark,
    Sale,
    Task,
} from '../../types';

interface CallModeLeftColumnProps {
    customer: Customer;
    customerSales: Sale[];
    customerInvoices: Invoice[];
    customerPayments: Payment[];
    customerRemarks: Remark[];
    customerTasks: Task[];
    onOpenFullProfile: () => void;
    onOpenInvoiceScan: () => void;
    onQuickPitchDivision?: (division: string) => void;
}

type EditSection = 'none' | 'dossier' | 'territory' | 'commercial';

const TIER_BADGE_CLASSES: Record<string, string> = {
    Platinum: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
    Gold: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    Silver: 'bg-slate-400/15 text-slate-200 border-slate-400/30',
    Bronze: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
    Dead: 'bg-red-500/15 text-red-300 border-red-400/30',
};

function licenseExpiryState(dateStr: string): 'valid' | 'expiring' | 'expired' | 'missing' {
    if (!dateStr) return 'missing';
    const ms = new Date(`${dateStr}T00:00:00`).getTime();
    if (Number.isNaN(ms)) return 'missing';
    const daysLeft = Math.ceil((ms - Date.now()) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0) return 'expired';
    if (daysLeft <= 45) return 'expiring';
    return 'valid';
}

export const CallModeLeftColumn: React.FC<CallModeLeftColumnProps> = ({
    customer,
    customerSales,
    customerInvoices,
    customerPayments,
    customerRemarks,
    customerTasks,
    onOpenFullProfile,
    onOpenInvoiceScan,
    onQuickPitchDivision,
}) => {
    const {
        products,
        getGoalsForCustomer,
        healthSummaries,
        paymentCommitments,
        updateCustomer,
    } = useApp();
    const { addToast } = useToast();
    const dbHealth = healthSummaries[customer.id];
    const partnerMeta = useMemo(() => extractPartnerMeta(customer), [customer]);

    const ledger = useMemo(
        () =>
            computePartnerLedger({
                customer,
                sales: customerSales,
                invoices: customerInvoices,
                payments: customerPayments,
                products,
                remarks: customerRemarks,
            }),
        [customer, customerSales, customerInvoices, customerPayments, products, customerRemarks],
    );

    const activeCommitments = useMemo(
        () =>
            paymentCommitments.filter(
                (pc) => pc.customerId === customer.id && pc.status === 'Promised',
            ),
        [paymentCommitments, customer.id],
    );

    const [activeGoal, setActiveGoal] = useState<Goal | null>(null);
    const [copiedValue, setCopiedValue] = useState<string | null>(null);
    const [editSection, setEditSection] = useState<EditSection>('none');
    const [isSaving, setIsSaving] = useState(false);

    // Inline Buying Committee add state
    const [showAddContact, setShowAddContact] = useState(false);
    const [newContactRole, setNewContactRole] = useState<BuyingRole>('Purchase Manager');
    const [newContactName, setNewContactName] = useState('');
    const [newContactPhone, setNewContactPhone] = useState('');

    // Form fields across inline editors
    const [editCity, setEditCity] = useState('');
    const [editPincode, setEditPincode] = useState('');
    const [editState, setEditState] = useState('');
    const [editDistrict, setEditDistrict] = useState('');
    const [editMonopoly, setEditMonopoly] = useState<MonopolyStatus>('Non-Monopoly');
    const [editGstin, setEditGstin] = useState('');
    const [editDl20b, setEditDl20b] = useState('');
    const [editDl21b, setEditDl21b] = useState('');
    const [editAgreement, setEditAgreement] = useState<AgreementStatus>('Signed');

    // Territory & Division Lock form state
    const [editLockedPins, setEditLockedPins] = useState('');
    const [editCoveredDivs, setEditCoveredDivs] = useState<string[]>([]);
    const [editMonoExpiry, setEditMonoExpiry] = useState('');

    // Commercial & Wallet Share / Cheque Discipline form state
    const [editDistrictPotential, setEditDistrictPotential] = useState('1200000');
    const [editFieldMrs, setEditFieldMrs] = useState('2');
    const [editPromoSpendYtd, setEditPromoSpendYtd] = useState('0');
    const [editPayMode, setEditPayMode] = useState<PreferredPayMode>('NEFT');
    const [editChequeReturns, setEditChequeReturns] = useState('0');

    useEffect(() => {
        setEditSection('none');
        setShowAddContact(false);
        setEditCity(partnerMeta.city);
        setEditPincode(partnerMeta.pincode);
        setEditState(normalizeTerritoryPart(customer.state));
        setEditDistrict(normalizeTerritoryPart(customer.district));
        setEditMonopoly(partnerMeta.monopolyStatus);
        setEditGstin(partnerMeta.gstin);
        setEditDl20b(partnerMeta.dl20bExpiry);
        setEditDl21b(partnerMeta.dl21bExpiry);
        setEditAgreement(partnerMeta.agreementStatus);
        setEditLockedPins(partnerMeta.lockedPincodes.join(', '));
        setEditCoveredDivs(partnerMeta.coveredDivisions);
        setEditMonoExpiry(partnerMeta.monopolyExpiryDate);
        setEditDistrictPotential(String(partnerMeta.districtPotential));
        setEditFieldMrs(String(partnerMeta.fieldMrsCount));
        setEditPromoSpendYtd(String(partnerMeta.promoSpendYtd));
        setEditPayMode(
            partnerMeta.preferredPayMode ||
                ((ledger.latestPaymentMode?.toUpperCase() as PreferredPayMode) || 'NEFT'),
        );
        setEditChequeReturns(String(partnerMeta.chequeReturnCount));
    }, [customer.id, customer.state, customer.district, partnerMeta, ledger.latestPaymentMode]);

    useEffect(() => {
        let cancelled = false;
        getGoalsForCustomer(customer.id)
            .then(({ goals }) => {
                if (cancelled) return;
                const open = (goals || []).find((g) => g.status === 'InProgress') || goals?.[0] || null;
                setActiveGoal(open);
            })
            .catch(() => {
                if (!cancelled) setActiveGoal(null);
            });
        return () => {
            cancelled = true;
        };
    }, [customer.id, getGoalsForCustomer]);

    const handleCopy = async (text: string, label: string) => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopiedValue(label);
            addToast(`Copied ${label}`, 'success');
            setTimeout(() => setCopiedValue((prev) => (prev === label ? null : prev)), 1800);
        } catch {
            addToast('Copy failed', 'error');
        }
    };

    const handleSaveIdentityAndGate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;
        setIsSaving(true);
        try {
            let nextTags = upsertStructuredTag(customer.tags, 'City:', editCity);
            nextTags = upsertStructuredTag(nextTags, 'Pin:', editPincode);
            nextTags = upsertStructuredTag(nextTags, 'GSTIN:', editGstin.toUpperCase());
            nextTags = upsertStructuredTag(nextTags, 'DL20B:', editDl20b);
            nextTags = upsertStructuredTag(nextTags, 'DL21B:', editDl21b);
            nextTags = upsertStructuredTag(nextTags, 'DLExp:', editDl20b || editDl21b);
            nextTags = upsertStructuredTag(nextTags, 'Agreement:', editAgreement);

            await updateCustomer(customer.id, {
                city: editCity.trim() || undefined,
                pincode: editPincode.trim() || undefined,
                gstin: editGstin.trim().toUpperCase() || undefined,
                dlExpiryDate: editDl20b || editDl21b || undefined,
                dl20bExpiry: editDl20b || undefined,
                dl21bExpiry: editDl21b || undefined,
                agreementSigned: editAgreement === 'Signed',
                agreementStatus: editAgreement,
                state: editState.trim() || customer.state || 'Maharashtra',
                district: editDistrict.trim() || customer.district || '',
                monopolyStatus: editMonopoly,
                tags: nextTags,
            });
            setEditSection('none');
            addToast('Identity & 4-Point Statutory Gate saved', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to update dossier', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveTerritoryMatrix = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;
        setIsSaving(true);
        try {
            let nextTags = upsertStructuredTag(customer.tags, 'LockedPins:', editLockedPins);
            nextTags = upsertStructuredTag(nextTags, 'Divs:', editCoveredDivs.join(', '));
            nextTags = upsertStructuredTag(nextTags, 'MonoExp:', editMonoExpiry);

            const parsedPins = editLockedPins
                .split(/[,;\s]+/)
                .map((s) => s.trim())
                .filter(Boolean);
            const openDivs = MADROSC_DIVISIONS.filter((d) => !editCoveredDivs.includes(d));

            await updateCustomer(customer.id, {
                monopolyStatus: editMonopoly,
                coveredDivisions: editCoveredDivs,
                openDivisions: openDivs,
                lockedPincodes: parsedPins,
                monopolyExpiry: editMonoExpiry || undefined,
                tags: nextTags,
            });
            setEditSection('none');
            addToast('Territory & Division Lock Matrix saved', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to update lock matrix', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveCommercialInputs = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;
        setIsSaving(true);
        try {
            let nextTags = upsertStructuredTag(customer.tags, 'Potential:', editDistrictPotential);
            nextTags = upsertStructuredTag(nextTags, 'FieldMRs:', editFieldMrs);
            nextTags = upsertStructuredTag(nextTags, 'PromoYTD:', editPromoSpendYtd);
            nextTags = upsertStructuredTag(nextTags, 'PayMode:', editPayMode);
            nextTags = upsertStructuredTag(nextTags, 'ChqRet:', editChequeReturns);

            await updateCustomer(customer.id, {
                monthlyPotential: Math.max(0, Number(editDistrictPotential) || 0),
                mrCount: Math.max(0, Math.round(Number(editFieldMrs) || 0)),
                promoSpendYtd: Math.max(0, Number(editPromoSpendYtd) || 0),
                preferredPaymentMode: editPayMode,
                chequeReturnCount: Math.max(0, Math.round(Number(editChequeReturns) || 0)),
                tags: nextTags,
            });
            setEditSection('none');
            addToast('Wallet Share & Cheque Discipline updated', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to save commercial profile', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleAddBuyingContact = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newContactName.trim() || !newContactPhone.trim()) return;
        const nextList: BuyingContact[] = [
            ...partnerMeta.buyingCommittee,
            {
                id: `new-${Date.now()}`,
                role: newContactRole,
                name: newContactName.trim(),
                phone: newContactPhone.trim(),
            },
        ];
        const nextTags = replaceBuyingCommitteeTags(customer.tags, nextList);
        try {
            await updateCustomer(customer.id, {
                monthlyPotential: Math.max(0, Number(editDistrictPotential) || 0),
                mrCount: Math.max(0, Math.round(Number(editFieldMrs) || 0)),
                promoSpendYtd: Math.max(0, Number(editPromoSpendYtd) || 0),
                preferredPaymentMode: editPayMode,
                chequeReturnCount: Math.max(0, Math.round(Number(editChequeReturns) || 0)),
                tags: nextTags,
            });
            setNewContactName('');
            setNewContactPhone('');
            setShowAddContact(false);
            addToast(`Added ${newContactRole} contact`, 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to add contact', 'error');
        }
    };

    const handleRemoveBuyingContact = async (contactId: string) => {
        const nextList = partnerMeta.buyingCommittee.filter((c) => c.id !== contactId);
        const nextTags = replaceBuyingCommitteeTags(customer.tags, nextList);
        try {
            await updateCustomer(customer.id, {
                monthlyPotential: Math.max(0, Number(editDistrictPotential) || 0),
                mrCount: Math.max(0, Math.round(Number(editFieldMrs) || 0)),
                promoSpendYtd: Math.max(0, Number(editPromoSpendYtd) || 0),
                preferredPaymentMode: editPayMode,
                chequeReturnCount: Math.max(0, Math.round(Number(editChequeReturns) || 0)),
                tags: nextTags,
            });
            addToast('Contact removed', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to remove contact', 'error');
        }
    };

    const cutoffEnd = useMemo(() => new Date(), []);
    const trajectory = useMemo(
        () => computePartnerTrajectory(customer, customerSales, cutoffEnd),
        [customer, customerSales, cutoffEnd],
    );

    // Unified Customer Health Score (synced with ledger + overdue risk)
    const health = useMemo(() => {
        if (dbHealth) {
            const paymentLabel =
                ledger.aging60Plus > 0
                    ? '60d+ Overdue'
                    : ledger.aging31_60 > 0
                      ? '31–60d Overdue'
                      : dbHealth.hasCreditHold
                        ? 'Credit Hold'
                        : ledger.creditUsed > 0
                          ? 'Current Dues'
                          : 'Clean';
            const orderLabel =
                dbHealth.daysSinceLastOrder > 45
                    ? `${dbHealth.daysSinceLastOrder}d Idle`
                    : dbHealth.daysSinceLastOrder > 25
                      ? 'Due Soon'
                      : 'Active';
            const engagementLabel =
                dbHealth.engagementScore >= 85
                    ? 'High'
                    : dbHealth.engagementScore >= 55
                      ? 'Moderate'
                      : 'Cold';

            return {
                totalScore: dbHealth.healthScore,
                status: dbHealth.healthStatus,
                hasCreditHold: dbHealth.hasCreditHold,
                paymentScore: dbHealth.paymentScore,
                paymentLabel,
                orderScore: dbHealth.orderScore,
                orderLabel,
                engagementScore: dbHealth.engagementScore,
                engagementLabel,
            };
        }

        const hasCreditHold =
            customer.flag === 'Red' ||
            (customer.tags || []).some((t) => t.toLowerCase().includes('credit hold'));

        let paymentScore = 100;
        let paymentLabel = 'Clean';
        if (hasCreditHold || ledger.aging60Plus > 0) {
            paymentScore = 15;
            paymentLabel = ledger.aging60Plus > 0 ? '60d+ Overdue' : 'Credit Hold';
        } else if (ledger.aging31_60 > 0) {
            paymentScore = 40;
            paymentLabel = '31–60d Overdue';
        } else if (ledger.creditUsed > 0) {
            paymentScore = 78;
            paymentLabel = 'Current Dues';
        }

        const days = customer.daysSinceLastOrder ?? 999;
        let orderScore = 100;
        let orderLabel = 'Active';
        if (days > Math.max(45, ledger.avgReorderCycleDays * 1.5)) {
            orderScore = 20;
            orderLabel = `${days}d Idle`;
        } else if (days > ledger.avgReorderCycleDays) {
            orderScore = 60;
            orderLabel = 'Due Soon';
        }

        let engagementScore = 25;
        let engagementLabel = 'Cold';
        if (customerRemarks.length > 0) {
            const latestMs = customerRemarks.reduce((max, r) => {
                const t = new Date(r.timestamp).getTime();
                return Number.isNaN(t) ? max : Math.max(max, t);
            }, -Infinity);
            const daysSinceChat = Number.isFinite(latestMs)
                ? (Date.now() - latestMs) / (1000 * 3600 * 24)
                : 999;
            if (daysSinceChat <= 14) {
                engagementScore = 100;
                engagementLabel = 'High';
            } else if (daysSinceChat <= 45) {
                engagementScore = 65;
                engagementLabel = 'Moderate';
            }
        }

        const totalScore = Math.round(
            paymentScore * 0.45 + orderScore * 0.35 + engagementScore * 0.2,
        );
        const status = totalScore >= 80 ? 'Healthy' : totalScore >= 55 ? 'Watch' : 'At Risk';

        return {
            totalScore,
            status,
            hasCreditHold,
            paymentScore,
            paymentLabel,
            orderScore,
            orderLabel,
            engagementScore,
            engagementLabel,
        };
    }, [dbHealth, customer.flag, customer.tags, customer.daysSinceLastOrder, ledger, customerRemarks]);

    const dl20bState = licenseExpiryState(partnerMeta.dl20bExpiry);
    const dl21bState = licenseExpiryState(partnerMeta.dl21bExpiry);
    const gstValid = isValidGstin(partnerMeta.gstin);

    // Wallet Share & Promo ROI math
    const avgMonthlyBilled =
        trajectory.rolling3mAvg > 0
            ? trajectory.rolling3mAvg
            : Math.max(customer.salesThisMonth || 0, customer.avg6MoSales || 0);
    const walletSharePct =
        partnerMeta.districtPotential > 0
            ? Math.min(100, Math.round((avgMonthlyBilled / partnerMeta.districtPotential) * 1000) / 10)
            : 0;
    const promoPctOfNet =
        ledger.ytdSales > 0
            ? Math.round((partnerMeta.promoSpendYtd / ledger.ytdSales) * 1000) / 10
            : 0;
    const promoOverThreshold = promoPctOfNet > 2.0;

    const goalPct = activeGoal
        ? Math.min(
              100,
              Math.round(
                  ((Number(activeGoal.currentAmount) || 0) /
                      Math.max(1, Number(activeGoal.targetAmount) || 1)) *
                      100,
              ),
          )
        : null;

    const cleanCity = partnerMeta.city;
    const cleanDistrict = normalizeTerritoryPart(customer.district);
    const cleanState = normalizeTerritoryPart(customer.state);
    const locationParts = Array.from(
        new Set([cleanCity, cleanDistrict, cleanState].filter(Boolean)),
    );
    const locationLine =
        `${locationParts.join(', ') || 'Location unset'}${partnerMeta.pincode ? ` · ${partnerMeta.pincode}` : ''}`;

    const stateDistrictOptions = useMemo(
        () => (editState ? indianStatesAndDistricts[editState] || [] : []),
        [editState],
    );

    const toggleDivision = (div: string) => {
        setEditCoveredDivs((prev) =>
            prev.includes(div) ? prev.filter((d) => d !== div) : [...prev, div],
        );
    };

    const preferredPayModeDisplay =
        partnerMeta.preferredPayMode || ledger.latestPaymentMode || 'NEFT';

    return (
        <aside className="flex flex-col gap-3.5">
            {/* 1. Identity, Multi-Contact Buying Committee & 4-Point Statutory Gate */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                    TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                                }`}
                            >
                                {customer.tier || 'Bronze'}
                            </span>
                            <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                    trajectory.cohort === 'At-Risk'
                                        ? 'bg-red-500/15 text-red-300 border-red-400/30'
                                        : trajectory.cohort === 'Slipping'
                                          ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                                          : 'bg-blue-500/15 text-blue-300 border-blue-400/25'
                                }`}
                            >
                                {trajectory.cohort}
                            </span>
                            <span
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                    partnerMeta.monopolyStatus === 'Monopoly'
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                                        : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                            >
                                {partnerMeta.monopolyStatus === 'Monopoly' ? (
                                    <Lock className="h-2.5 w-2.5" />
                                ) : (
                                    <Unlock className="h-2.5 w-2.5" />
                                )}
                                {partnerMeta.monopolyStatus}
                            </span>
                        </div>

                        <h2 className="text-lg font-bold tracking-tight text-white leading-snug">
                            {customer.firmName || customer.name}
                        </h2>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                            <span className="truncate">{locationLine}</span>
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() =>
                            setEditSection((prev) => (prev === 'dossier' ? 'none' : 'dossier'))
                        }
                        title="Edit Location, GSTIN, Form 20B/21B & Agreement"
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            editSection === 'dossier'
                                ? 'border-blue-500 bg-blue-500/20 text-blue-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                    >
                        {editSection === 'dossier' ? (
                            <X className="h-3 w-3" />
                        ) : (
                            <Pencil className="h-3 w-3" />
                        )}
                        {editSection === 'dossier' ? 'Close' : 'Edit'}
                    </button>
                </div>

                {/* Inline Editor: Location & 4-Point Statutory Gate */}
                {editSection === 'dossier' && (
                    <form
                        onSubmit={handleSaveIdentityAndGate}
                        className="space-y-2.5 rounded-lg border border-blue-500/30 bg-slate-950/90 p-3 text-xs"
                    >
                        <div className="grid grid-cols-3 gap-2">
                            <div className="col-span-2">
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    City / Town
                                </label>
                                <input
                                    type="text"
                                    value={editCity}
                                    onChange={(e) => setEditCity(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Pincode
                                </label>
                                <input
                                    type="text"
                                    maxLength={6}
                                    value={editPincode}
                                    onChange={(e) => setEditPincode(e.target.value.replace(/\D/g, ''))}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    State
                                </label>
                                <select
                                    value={editState}
                                    onChange={(e) => {
                                        const st = e.target.value;
                                        setEditState(st);
                                        const list = indianStatesAndDistricts[st] || [];
                                        if (list.length > 0 && !list.includes(editDistrict)) {
                                            setEditDistrict(list[0]);
                                        }
                                    }}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                >
                                    <option value="">Select state</option>
                                    {indianStates.map((st) => (
                                        <option key={st} value={st}>
                                            {st}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    District
                                </label>
                                {stateDistrictOptions.length > 0 ? (
                                    <select
                                        value={
                                            stateDistrictOptions.includes(editDistrict) ? editDistrict : ''
                                        }
                                        onChange={(e) => setEditDistrict(e.target.value)}
                                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                    >
                                        <option value="">Select district</option>
                                        {stateDistrictOptions.map((d) => (
                                            <option key={d} value={d}>
                                                {d}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        value={editDistrict}
                                        onChange={(e) => setEditDistrict(e.target.value)}
                                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                    />
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    15-Digit GSTIN
                                </label>
                                <input
                                    type="text"
                                    maxLength={15}
                                    value={editGstin}
                                    onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
                                    placeholder="27AABCM1234K1Z5"
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs uppercase text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Agreement Status
                                </label>
                                <select
                                    value={editAgreement}
                                    onChange={(e) => setEditAgreement(e.target.value as AgreementStatus)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                >
                                    <option value="Signed">Signed</option>
                                    <option value="Pending Renewal">Pending Renewal</option>
                                    <option value="Unsigned">Unsigned</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Form 20B Expiry
                                </label>
                                <input
                                    type="date"
                                    value={editDl20b}
                                    onChange={(e) => setEditDl20b(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Form 21B Expiry
                                </label>
                                <input
                                    type="date"
                                    value={editDl21b}
                                    onChange={(e) => setEditDl21b(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setEditSection('none')}
                                className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="rounded bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                            >
                                {isSaving ? 'Saving…' : 'Save Dossier'}
                            </button>
                        </div>
                    </form>
                )}

                {/* Module 2: Multi-Contact Buying Committee */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <Users className="h-3 w-3 text-blue-400" />
                            Buying Committee ({partnerMeta.buyingCommittee.length})
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowAddContact((p) => !p)}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
                        >
                            <Plus className="h-3 w-3" />
                            {showAddContact ? 'Close' : 'Add Contact'}
                        </button>
                    </div>

                    {showAddContact && (
                        <form
                            onSubmit={handleAddBuyingContact}
                            className="grid grid-cols-1 gap-1.5 rounded border border-slate-700 bg-[#0b1220] p-2 text-xs"
                        >
                            <div className="grid grid-cols-2 gap-1.5">
                                <select
                                    value={newContactRole}
                                    onChange={(e) => setNewContactRole(e.target.value as BuyingRole)}
                                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                                >
                                    <option value="Proprietor">Proprietor</option>
                                    <option value="Purchase Manager">Purchase Manager</option>
                                    <option value="Accounts">Accounts</option>
                                    <option value="Store Incharge">Store Incharge</option>
                                </select>
                                <input
                                    type="tel"
                                    value={newContactPhone}
                                    onChange={(e) => setNewContactPhone(e.target.value)}
                                    placeholder="Mobile no."
                                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                                />
                            </div>
                            <div className="flex gap-1.5">
                                <input
                                    type="text"
                                    value={newContactName}
                                    onChange={(e) => setNewContactName(e.target.value)}
                                    placeholder="Contact name"
                                    className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                                />
                                <button
                                    type="submit"
                                    className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 cursor-pointer"
                                >
                                    Save
                                </button>
                            </div>
                        </form>
                    )}

                    <ul className="space-y-1.5">
                        {partnerMeta.buyingCommittee.map((person) => {
                            const waUrl = person.phone ? buildWhatsAppUrl(person.phone, `Namaste ${person.name} ji, calling from Madrosc Pharma regarding ${customer.firmName || customer.name}.`) : null;
                            return (
                                <li
                                    key={person.id}
                                    className="flex items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#0e1525] px-2.5 py-1.5 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="truncate font-semibold text-slate-100">
                                                {person.name}
                                            </span>
                                            <span className="rounded bg-slate-800 px-1.5 py-0.2 text-[9px] font-semibold text-slate-300">
                                                {person.role}
                                            </span>
                                        </div>
                                        {person.phone && (
                                            <span className="font-mono text-[11px] text-slate-400 block">
                                                {person.phone}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        {person.phone && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopy(person.phone, `${person.role} Phone`)}
                                                    title="Copy phone"
                                                    className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:text-white cursor-pointer"
                                                >
                                                    {copiedValue === `${person.role} Phone` ? (
                                                        <Check className="h-3 w-3 text-emerald-400" />
                                                    ) : (
                                                        <Copy className="h-3 w-3" />
                                                    )}
                                                </button>
                                                {waUrl && (
                                                    <a
                                                        href={waUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="Open WhatsApp chat"
                                                        className="rounded border border-emerald-500/35 bg-emerald-500/15 p-1 text-emerald-300 hover:bg-emerald-500/25"
                                                    >
                                                        <MessageCircle className="h-3 w-3" />
                                                    </a>
                                                )}
                                            </>
                                        )}
                                        {!person.isPrimaryFallback && (
                                            <button
                                                type="button"
                                                onClick={() => void handleRemoveBuyingContact(person.id)}
                                                title="Remove contact"
                                                className="rounded p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                                            >
                                                <Trash2 className="h-3 w-3" />
                                            </button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>

                    {customer.email && (
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-300">
                            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                                <Mail className="h-3 w-3 shrink-0 text-blue-400" />
                                <span className="truncate">{customer.email}</span>
                            </span>
                            <button
                                type="button"
                                onClick={() => handleCopy(customer.email || '', 'Email')}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                            >
                                {copiedValue === 'Email' ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    )}
                </div>

                {/* Module 3: 4-Point Statutory & Dispatch Gate */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <ShieldCheck className="h-3 w-3 text-emerald-400" />
                            4-Point Statutory &amp; Dispatch Gate
                        </span>
                        {health.hasCreditHold && (
                            <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                                <ShieldAlert className="h-3 w-3" />
                                Credit Hold
                            </span>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div
                            className={`rounded-lg border p-2 ${
                                gstValid
                                    ? 'border-emerald-500/25 bg-emerald-500/10'
                                    : partnerMeta.gstin
                                      ? 'border-amber-500/30 bg-amber-500/10'
                                      : 'border-slate-800 bg-slate-950/60'
                            }`}
                        >
                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                                15-Digit GSTIN
                            </span>
                            {partnerMeta.gstin ? (
                                <button
                                    type="button"
                                    onClick={() => handleCopy(partnerMeta.gstin, 'GSTIN')}
                                    className="mt-0.5 font-mono font-semibold text-slate-100 truncate block w-full text-left cursor-pointer hover:text-blue-300"
                                >
                                    {partnerMeta.gstin}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setEditSection('dossier')}
                                    className="mt-0.5 font-medium text-blue-400 hover:underline cursor-pointer"
                                >
                                    + Add GSTIN
                                </button>
                            )}
                        </div>

                        <div
                            className={`rounded-lg border p-2 ${
                                partnerMeta.agreementStatus === 'Signed'
                                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                                    : partnerMeta.agreementStatus === 'Pending Renewal'
                                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                      : 'border-red-500/35 bg-red-500/15 text-red-200'
                            }`}
                        >
                            <span className="text-[9px] font-bold uppercase tracking-wider opacity-75 block">
                                Agreement Gate
                            </span>
                            <span className="mt-0.5 font-semibold block">
                                {partnerMeta.agreementStatus}
                            </span>
                        </div>

                        <GateDateBox label="Form 20B Expiry" dateStr={partnerMeta.dl20bExpiry} state={dl20bState} />
                        <GateDateBox label="Form 21B Expiry" dateStr={partnerMeta.dl21bExpiry} state={dl21bState} />
                    </div>
                </div>

                {/* Annual Milestone Bar */}
                {activeGoal && goalPct !== null && (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200 truncate">
                                <Target className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                <span className="truncate">{activeGoal.title}</span>
                            </span>
                            <span className="font-bold tabular-nums text-emerald-400">{goalPct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                                style={{ width: `${goalPct}%` }}
                            />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] tabular-nums text-slate-400">
                            <span>{formatLakh(activeGoal.currentAmount)} achieved</span>
                            <span>Goal {formatLakh(activeGoal.targetAmount)}</span>
                        </div>
                    </div>
                )}
            </section>

            {/* 2. Territory & Division Lock Matrix (Module 1) */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                        Territory &amp; Division Lock Matrix
                    </span>
                    <button
                        type="button"
                        onClick={() =>
                            setEditSection((prev) => (prev === 'territory' ? 'none' : 'territory'))
                        }
                        className="text-[11px] font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                        {editSection === 'territory' ? 'Close' : 'Configure'}
                    </button>
                </div>

                {editSection === 'territory' ? (
                    <form
                        onSubmit={handleSaveTerritoryMatrix}
                        className="space-y-2.5 rounded-lg border border-blue-500/30 bg-slate-950/85 p-3 text-xs"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">
                                    Rights Mode
                                </label>
                                <select
                                    value={editMonopoly}
                                    onChange={(e) => setEditMonopoly(e.target.value as MonopolyStatus)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                >
                                    <option value="Monopoly">Monopoly</option>
                                    <option value="Non-Monopoly">Non-Monopoly</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">
                                    Monopoly Expiry
                                </label>
                                <input
                                    type="date"
                                    value={editMonoExpiry}
                                    onChange={(e) => setEditMonoExpiry(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">
                                Locked Pincodes (comma-separated)
                            </label>
                            <input
                                type="text"
                                value={editLockedPins}
                                onChange={(e) => setEditLockedPins(e.target.value)}
                                placeholder="400069, 400059"
                                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                            />
                        </div>
                        <div>
                            <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">
                                Covered Divisions
                            </span>
                            <div className="flex flex-wrap gap-1">
                                {MADROSC_DIVISIONS.map((div) => {
                                    const active = editCoveredDivs.includes(div);
                                    return (
                                        <button
                                            key={div}
                                            type="button"
                                            onClick={() => toggleDivision(div)}
                                            className={`rounded border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                                                active
                                                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                                                    : 'border-slate-700 bg-slate-900 text-slate-400'
                                            }`}
                                        >
                                            {div}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setEditSection('none')}
                                className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="rounded bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                                Save Lock
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2">
                            <div className="min-w-0">
                                <span className="text-[10px] text-slate-400 block">Locked District / Pins</span>
                                <span className="font-semibold text-slate-100 truncate block">
                                    {cleanDistrict || cleanState || 'Unassigned'}{' '}
                                    {partnerMeta.lockedPincodes.length > 0
                                        ? `(${partnerMeta.lockedPincodes.join(', ')})`
                                        : ''}
                                </span>
                            </div>
                            <div className="text-right shrink-0">
                                <span className="text-[10px] text-slate-400 block">Agreement Exp</span>
                                <span className="font-semibold text-slate-200 tabular-nums">
                                    {partnerMeta.monopolyExpiryDate
                                        ? formatDisplayDate(partnerMeta.monopolyExpiryDate)
                                        : 'Annual Rolling'}
                                </span>
                            </div>
                        </div>

                        <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
                                Covered Divisions ({partnerMeta.coveredDivisions.length})
                            </span>
                            <div className="flex flex-wrap gap-1">
                                {partnerMeta.coveredDivisions.length === 0 ? (
                                    <span className="text-[11px] text-slate-500">General / No division lock tagged</span>
                                ) : (
                                    partnerMeta.coveredDivisions.map((d) => (
                                        <span
                                            key={d}
                                            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300"
                                        >
                                            {d}
                                        </span>
                                    ))
                                )}
                            </div>
                        </div>

                        {partnerMeta.openDivisions.length > 0 && (
                            <div>
                                <span className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
                                    Open / Vacant Divisions (Cross-Sell Pitch)
                                </span>
                                <div className="flex flex-wrap gap-1">
                                    {partnerMeta.openDivisions.slice(0, 4).map((d) => (
                                        <button
                                            key={d}
                                            type="button"
                                            onClick={() => onQuickPitchDivision?.(d)}
                                            className="rounded border border-dashed border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                                        >
                                            + {d}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* 3. Commercial Metrics, Product Division Mix Bar, Wallet Share/ROI & Cheque Discipline */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Commercial &amp; Credit Dossier
                    </span>
                    <div className="flex items-center gap-1.5">
                        <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                health.status === 'Healthy'
                                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                    : health.status === 'Watch'
                                      ? 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                      : 'border-red-500/35 bg-red-500/15 text-red-300'
                            }`}
                        >
                            Health {health.totalScore}/100
                        </span>
                        <button
                            type="button"
                            onClick={() =>
                                setEditSection((prev) =>
                                    prev === 'commercial' ? 'none' : 'commercial',
                                )
                            }
                            className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:text-white cursor-pointer"
                            title="Edit Wallet Potential, MRs, Promo Spend, Payment Mode & Cheque Returns"
                        >
                            <Pencil className="h-3 w-3" />
                        </button>
                    </div>
                </div>

                {/* Single-Source Ledger Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            YTD Sales
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                            {formatLakh(ledger.ytdSales)}
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Order Value (AOV)
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                            {formatINR(ledger.avgOrderValue)}
                        </span>
                    </div>

                    <div className="col-span-2 flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2">
                        <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                                Last Order {ledger.lastOrderInvoiceNo ? `(${ledger.lastOrderInvoiceNo})` : ''}
                            </span>
                            <span className="text-xs font-semibold text-slate-200">
                                {ledger.lastOrderDateIso ? formatDisplayDate(ledger.lastOrderDateIso) : '—'}
                            </span>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-emerald-300">
                            {ledger.lastOrderAmount > 0 ? formatINR(ledger.lastOrderAmount) : '—'}
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Reorder Cycle
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-blue-300">
                            {ledger.avgReorderCycleDays} Days
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Payment Days
                        </span>
                        <span
                            className={`mt-0.5 block text-sm font-bold tabular-nums ${
                                ledger.avgPaymentDaysTone === 'bad'
                                    ? 'text-red-400'
                                    : ledger.avgPaymentDaysTone === 'warn'
                                      ? 'text-amber-300'
                                      : ledger.avgPaymentDaysTone === 'good'
                                        ? 'text-emerald-300'
                                        : 'text-slate-400'
                            }`}
                        >
                            {ledger.avgPaymentDaysLabel}
                        </span>
                    </div>
                </div>

                {/* Module 5: Product Division Mix Horizontal Stacked Bar */}
                {ledger.divisionMix.length > 0 && (
                    <div className="border-t border-slate-800 pt-3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                            Product Division Mix
                        </span>
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                            {ledger.divisionMix.map((slice) => (
                                <div
                                    key={slice.segment}
                                    title={`${slice.segment}: ${slice.sharePct}% (${formatINR(slice.amount)})`}
                                    className={`${slice.colorClass} h-full`}
                                    style={{ width: `${Math.max(4, slice.sharePct)}%` }}
                                />
                            ))}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-300">
                            {ledger.divisionMix.map((slice) => (
                                <span key={slice.segment} className="inline-flex items-center gap-1">
                                    <span className={`h-2 w-2 rounded-full ${slice.colorClass}`} />
                                    {slice.segment} <strong>{slice.sharePct}%</strong>
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Credit Limit vs Used & Overdue Aging */}
                <div className="border-t border-slate-800 pt-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold uppercase tracking-wider text-slate-400">
                            Credit Limit vs. Used
                        </span>
                        <span className="font-bold tabular-nums text-white">
                            {formatLakh(ledger.creditUsed)} / {formatLakh(ledger.creditLimit)}
                        </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                            className={`h-full rounded-full transition-all duration-500 ${
                                ledger.creditPct >= 80 || ledger.overdueTotal > 0
                                    ? 'bg-red-500'
                                    : ledger.creditPct >= 55
                                      ? 'bg-amber-400'
                                      : 'bg-blue-500'
                            }`}
                            style={{ width: `${ledger.creditPct}%` }}
                        />
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 text-center tabular-nums">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">0–30d</span>
                            <span className="text-xs font-semibold text-slate-200 mt-0.5 block">
                                {ledger.aging0_30 > 0 ? formatLakh(ledger.aging0_30) : '₹0'}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">31–60d</span>
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    ledger.aging31_60 > 0 ? 'text-amber-400' : 'text-slate-400'
                                }`}
                            >
                                {ledger.aging31_60 > 0 ? formatLakh(ledger.aging31_60) : '₹0'}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">60d+</span>
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    ledger.aging60Plus > 0 ? 'text-red-400' : 'text-slate-400'
                                }`}
                            >
                                {ledger.aging60Plus > 0 ? formatLakh(ledger.aging60Plus) : '₹0'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Inline Commercial Editor (Wallet Share & Cheque Discipline) */}
                {editSection === 'commercial' && (
                    <form
                        onSubmit={handleSaveCommercialInputs}
                        className="space-y-2.5 rounded-lg border border-blue-500/30 bg-slate-950/85 p-3 text-xs"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                    District Potential (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    step="50000"
                                    value={editDistrictPotential}
                                    onChange={(e) => setEditDistrictPotential(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                    Field MRs Count
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={editFieldMrs}
                                    onChange={(e) => setEditFieldMrs(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                    Promo YTD (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={editPromoSpendYtd}
                                    onChange={(e) => setEditPromoSpendYtd(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                    Pay Mode
                                </label>
                                <select
                                    value={editPayMode}
                                    onChange={(e) => setEditPayMode(e.target.value as PreferredPayMode)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-white"
                                >
                                    <option value="NEFT">NEFT</option>
                                    <option value="RTGS">RTGS</option>
                                    <option value="UPI">UPI</option>
                                    <option value="PDC">PDC</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                    Chq Returns
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={editChequeReturns}
                                    onChange={(e) => setEditChequeReturns(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setEditSection('none')}
                                className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="rounded bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                                Save
                            </button>
                        </div>
                    </form>
                )}

                {/* Module 4: Partner Wallet Share & Promotional ROI */}
                <div className="border-t border-slate-800 pt-3">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                        <Briefcase className="h-3 w-3 text-blue-400" />
                        Partner Wallet Share &amp; Promo ROI
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">Dist. Potential / Mo</span>
                            <span className="font-bold tabular-nums text-white">
                                {formatLakh(partnerMeta.districtPotential)}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">Madrosc Wallet Share</span>
                            <span className="font-bold tabular-nums text-emerald-300">
                                {walletSharePct}%
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">Field MRs Deployed</span>
                            <span className="font-bold tabular-nums text-slate-100">
                                {partnerMeta.fieldMrsCount} MRs
                            </span>
                        </div>
                        <div
                            className={`rounded-lg border p-2 ${
                                promoOverThreshold
                                    ? 'border-red-500/35 bg-red-500/15'
                                    : 'border-slate-800 bg-slate-950/60'
                            }`}
                        >
                            <span className="text-[10px] text-slate-400 block">Promo &amp; Sample YTD</span>
                            <div className="flex items-baseline justify-between gap-1">
                                <span className="font-bold tabular-nums text-white">
                                    {formatINR(partnerMeta.promoSpendYtd)}
                                </span>
                                <span
                                    className={`text-[10px] font-bold tabular-nums ${
                                        promoOverThreshold ? 'text-red-300' : 'text-emerald-300'
                                    }`}
                                >
                                    {promoPctOfNet}%
                                </span>
                            </div>
                            {promoOverThreshold && (
                                <span className="mt-0.5 block text-[9px] font-semibold text-red-300">
                                    ⚠ Exceeds 2.0% ROI cap
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Module 6: Payment Promise & Cheque Discipline */}
                <div className="border-t border-slate-800 pt-3 space-y-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <Banknote className="h-3 w-3 text-emerald-400" />
                        Payment Promise &amp; Cheque Discipline
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2">
                            <span className="text-[10px] text-slate-400 block">Preferred Mode</span>
                            <span className="font-bold text-slate-100">{preferredPayModeDisplay}</span>
                        </div>
                        <div
                            className={`rounded-lg border px-2.5 py-2 ${
                                partnerMeta.chequeReturnCount > 0
                                    ? 'border-red-500/40 bg-red-500/15'
                                    : 'border-slate-800 bg-slate-950/60'
                            }`}
                        >
                            <span className="text-[10px] text-slate-400 block">Cheque Returns</span>
                            <span
                                className={`font-bold tabular-nums ${
                                    partnerMeta.chequeReturnCount > 0
                                        ? 'text-red-300'
                                        : 'text-emerald-300'
                                }`}
                            >
                                {partnerMeta.chequeReturnCount} Returns
                            </span>
                        </div>
                    </div>

                    {activeCommitments.length > 0 ? (
                        <div className="space-y-1.5">
                            {activeCommitments.slice(0, 2).map((pc) => (
                                <div
                                    key={pc.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]"
                                >
                                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-200 tabular-nums">
                                        <CalendarCheck2 className="h-3.5 w-3.5" />
                                        {pc.promisedAmount ? formatINR(pc.promisedAmount) : 'Promised'}
                                        {pc.paymentMode ? ` (${pc.paymentMode})` : ''}
                                    </span>
                                    <span className="text-emerald-300/90 tabular-nums">
                                        UTR Due {formatDisplayDate(pc.promisedDate)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : ledger.latestRemarkPaymentPromise ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-200 tabular-nums">
                                <CalendarCheck2 className="h-3.5 w-3.5" />
                                {ledger.latestRemarkPaymentPromise.amount
                                    ? formatINR(ledger.latestRemarkPaymentPromise.amount)
                                    : 'Payment Promised'}
                                {ledger.latestRemarkPaymentPromise.mode
                                    ? ` (${ledger.latestRemarkPaymentPromise.mode})`
                                    : ''}
                            </span>
                            <span className="text-emerald-300/90 tabular-nums">
                                Logged {formatDisplayDate(ledger.latestRemarkPaymentPromise.date)}
                            </span>
                        </div>
                    ) : (
                        <p className="text-[11px] text-slate-500">
                            No active UTR payment commitment pending.
                        </p>
                    )}
                </div>

                {/* Health Breakdown & Action Shortcuts */}
                <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
                    <HealthSubBar label="Payment & Overdue" tag={health.paymentLabel} pct={health.paymentScore} />
                    <HealthSubBar label="Order Rhythm" tag={health.orderLabel} pct={health.orderScore} />
                    <HealthSubBar label="Engagement" tag={health.engagementLabel} pct={health.engagementScore} />
                </div>

                <div className="flex gap-2 border-t border-slate-800 pt-3">
                    <button
                        type="button"
                        onClick={onOpenFullProfile}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                        <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
                        Full Profile
                    </button>
                    <button
                        type="button"
                        onClick={onOpenInvoiceScan}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                        <FileUp className="h-3.5 w-3.5 text-emerald-400" />
                        Scan Invoice
                    </button>
                </div>
            </section>

            {/* 4. Local Area Weather & Territory Demand Signals */}
            <LocalAreaPulseCard
                customerId={customer.id}
                city={cleanCity}
                district={cleanDistrict}
                state={cleanState}
                pincode={partnerMeta.pincode}
                latitude={customer.latitude}
                longitude={customer.longitude}
            />
        </aside>
    );
};

function GateDateBox({
    label,
    dateStr,
    state,
}: {
    label: string;
    dateStr: string;
    state: 'valid' | 'expiring' | 'expired' | 'missing';
}) {
    const classes =
        state === 'expired'
            ? 'border-red-500/40 bg-red-500/15 text-red-200'
            : state === 'expiring'
              ? 'border-amber-500/35 bg-amber-500/15 text-amber-200'
              : state === 'valid'
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                : 'border-slate-800 bg-slate-950/60 text-slate-400';

    return (
        <div className={`rounded-lg border p-2 ${classes}`}>
            <span className="text-[9px] font-bold uppercase tracking-wider opacity-75 block">
                {label}
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-semibold tabular-nums">
                {state === 'valid' ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                ) : state === 'expired' || state === 'expiring' ? (
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                ) : (
                    <FileCheck2 className="h-3 w-3 shrink-0" />
                )}
                {dateStr ? formatDisplayDate(dateStr) : 'Not on file'}
            </span>
        </div>
    );
}

function HealthSubBar({ label, tag, pct }: { label: string; tag: string; pct: number }) {
    const barColor = pct >= 75 ? 'bg-emerald-400' : pct >= 50 ? 'bg-amber-400' : 'bg-red-500';
    return (
        <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-slate-300">{label}</span>
                <span className="font-semibold text-slate-200">{tag}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}
