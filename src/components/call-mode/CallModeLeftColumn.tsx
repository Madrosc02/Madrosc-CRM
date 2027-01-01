import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    Banknote,
    Briefcase,
    CalendarCheck2,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Copy,
    ExternalLink,
    FileCheck2,
    FileUp,
    Lock,
    Mail,
    MessageCircle,
    Pencil,
    Phone,
    Plus,
    ShieldAlert,
    ShieldCheck,
    Target,
    Trash2,
    Users,
    X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { parseActivityRemark } from '../../lib/activityTelemetry';
import { computePartnerLedger, type UnpaidBillDetail } from '../../lib/partnerLedger';
import {
    type AgreementStatus,
    type BuyingContact,
    type BuyingRole,
    extractPartnerMeta,
    isValidGstin,
    MADROSC_DIVISIONS,
    normalizeTerritoryPart,
    type PreferredPayMode,
    reconcilePartnerDivisions,
    replaceBuyingCommitteeTags,
    upsertStructuredTag,
} from '../../lib/partnerMetadata';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import { parseTaskMetadata } from '../../lib/taskMetadata';
import { TransportDispatchCard } from '../customer/TransportDispatchCard';
import { buildWhatsAppUrl } from '../../utils';
import { formatDisplayDate, formatINR, formatLakh } from '../crm-dashboard/format';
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
    onRemindUnpaidBill?: (bill: UnpaidBillDetail) => void;
    transportEditTrigger?: number;
}

type EditSection = 'none' | 'dossier' | 'territory' | 'commercial';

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
    onRemindUnpaidBill,
    transportEditTrigger = 0,
}) => {
    const {
        products,
        quotes,
        getGoalsForCustomer,
        healthSummaries,
        paymentCommitments,
        updateCustomer,
        toggleTaskComplete,
        openPartnerQuickModal,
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
                quotes,
            }),
        [customer, customerSales, customerInvoices, customerPayments, products, customerRemarks, quotes],
    );

    const divisionState = useMemo(
        () =>
            reconcilePartnerDivisions({
                coveredDivisions: partnerMeta.coveredDivisions,
                invoicedSegments: ledger.divisionMix.map((m) => m.segment),
            }),
        [partnerMeta.coveredDivisions, ledger.divisionMix],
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
    const [showUnpaidBills, setShowUnpaidBills] = useState(false);
    const [divisionTooltip, setDivisionTooltip] = useState<{
        group: 'locked' | 'vacant';
        text: string;
    } | null>(null);

    // Buying Committee add state
    const [showAddContact, setShowAddContact] = useState(false);
    const [newContactRole, setNewContactRole] = useState<BuyingRole>('Purchase Manager');
    const [newContactName, setNewContactName] = useState('');
    const [newContactPhone, setNewContactPhone] = useState('');

    // Form fields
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
    const [editPromoSpendYtd, setEditPromoSpendYtd] = useState('0');
    const [editPayMode, setEditPayMode] = useState<PreferredPayMode>('NEFT');
    const [editChequeReturns, setEditChequeReturns] = useState('0');

    useEffect(() => {
        setEditSection('none');
        setShowAddContact(false);
        setShowUnpaidBills(false);
        setDivisionTooltip(null);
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
            nextTags = upsertStructuredTag(nextTags, 'PromoYTD:', editPromoSpendYtd);
            nextTags = upsertStructuredTag(nextTags, 'PayMode:', editPayMode);
            nextTags = upsertStructuredTag(nextTags, 'ChqRet:', editChequeReturns);

            await updateCustomer(customer.id, {
                monthlyPotential: Math.max(0, Number(editDistrictPotential) || 0),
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
            await updateCustomer(customer.id, { tags: nextTags });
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
            await updateCustomer(customer.id, { tags: nextTags });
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
                dbHealth.daysSinceLastOrder === null
                    ? 'No orders yet'
                    : dbHealth.daysSinceLastOrder > 45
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

    // Wallet Share & Auto Promo ROI math
    const avgMonthlyBilled =
        trajectory.rolling3mAvg > 0
            ? trajectory.rolling3mAvg
            : Math.max(customer.salesThisMonth || 0, customer.avg6MoSales || 0);
    const walletSharePct =
        partnerMeta.districtPotential > 0
            ? Math.min(100, Math.round((avgMonthlyBilled / partnerMeta.districtPotential) * 1000) / 10)
            : 0;
    const totalPromoSpendYtd = partnerMeta.promoSpendYtd + ledger.autoFreeGoodsValueYtd;
    const promoPctOfNet =
        ledger.ytdSales > 0
            ? Math.round((totalPromoSpendYtd / ledger.ytdSales) * 1000) / 10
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

    const cleanDistrict = normalizeTerritoryPart(customer.district);
    const cleanState = normalizeTerritoryPart(customer.state);

    const touchpoints30d = useMemo(() => {
        const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
        let calls = 0;
        let whatsapp = 0;
        let emails = 0;
        for (const r of customerRemarks) {
            const ms = new Date(r.timestamp).getTime();
            if (Number.isNaN(ms) || ms < cutoffMs) continue;
            const { channel } = parseActivityRemark(r);
            if (channel === 'Call') calls++;
            else if (channel === 'WhatsApp') whatsapp++;
            else if (channel === 'Email') emails++;
        }
        return { total: calls + whatsapp + emails, calls, whatsapp, emails };
    }, [customerRemarks]);

    const displayGoalTitle = activeGoal
        ? activeGoal.title.replace(
              /^Annual Platinum Volume Milestone$/i,
              'Monthly Platinum Volume Milestone (Dec)',
          )
        : '';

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
        <aside className="flex flex-col gap-3.5 text-foreground">
            {/* 1. Multi-Contact Buying Committee, 4-Point Statutory Gate & Monthly Milestone */}
            <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-slate-50/80 dark:bg-slate-800/40 px-4 py-2.5">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <Users className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="leading-snug">Buying Committee &amp; Statutory Gate</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => setShowAddContact((p) => !p)}
                        className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        <Plus className="h-3 w-3" />
                        {showAddContact ? 'Close' : 'Add Contact'}
                    </button>
                </div>

                <div className="p-4 space-y-3.5">
                {/* Buying Committee */}
                <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            <Users className="h-3 w-3 shrink-0 text-primary" />
                            <span>Buying Committee ({partnerMeta.buyingCommittee.length})</span>
                        </span>
                    </div>

                    {showAddContact && (
                        <form
                            onSubmit={handleAddBuyingContact}
                            className="grid grid-cols-1 gap-1.5 rounded border border-border bg-card p-2 text-xs"
                        >
                            <div className="grid grid-cols-2 gap-1.5">
                                <select
                                    value={newContactRole}
                                    onChange={(e) => setNewContactRole(e.target.value as BuyingRole)}
                                    className="rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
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
                                    className="rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                                />
                            </div>
                            <div className="flex gap-1.5">
                                <input
                                    type="text"
                                    value={newContactName}
                                    onChange={(e) => setNewContactName(e.target.value)}
                                    placeholder="Contact name"
                                    className="flex-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                                />
                                <button
                                    type="submit"
                                    className="rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground cursor-pointer"
                                >
                                    Save
                                </button>
                            </div>
                        </form>
                    )}

                    <ul className="space-y-1.5">
                        {partnerMeta.buyingCommittee.map((person) => {
                            const waUrl = person.phone
                                ? buildWhatsAppUrl(
                                      person.phone,
                                      `Namaste ${person.name} ji, calling from Madrosc Pharma regarding ${customer.firmName || customer.name}.`,
                                  )
                                : null;
                            return (
                                <li
                                    key={person.id}
                                    className="flex items-center justify-between gap-2 rounded border border-border bg-card px-2.5 py-1.5 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="truncate font-semibold text-foreground">
                                                {person.name}
                                            </span>
                                            <span className="rounded bg-secondary px-1.5 py-0.2 text-[9px] font-semibold text-secondary-foreground">
                                                {person.role}
                                            </span>
                                        </div>
                                        {person.phone && (
                                            <span className="font-mono text-[11px] text-muted-foreground block">
                                                {person.phone}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        {person.phone && (
                                            <>
                                                <a
                                                    href={`tel:${person.phone.replace(/[^+\d]/g, '')}`}
                                                    title={`Call ${person.name}`}
                                                    className="rounded border border-primary/35 bg-primary/10 p-1 text-primary hover:bg-primary/20"
                                                >
                                                    <Phone className="h-3 w-3" />
                                                </a>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleCopy(person.phone, `${person.role} Phone`)
                                                    }
                                                    title="Copy phone"
                                                    className="rounded border border-border bg-muted/60 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                                                >
                                                    {copiedValue === `${person.role} Phone` ? (
                                                        <Check className="h-3 w-3 text-emerald-500" />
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
                                                        className="rounded border border-emerald-500/35 bg-emerald-500/15 p-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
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
                                                className="rounded p-1 text-muted-foreground hover:text-destructive cursor-pointer"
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
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
                            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                                <Mail className="h-3 w-3 shrink-0 text-primary" />
                                <span className="truncate">{customer.email}</span>
                            </span>
                            <button
                                type="button"
                                onClick={() => handleCopy(customer.email || '', 'Email')}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted cursor-pointer"
                            >
                                {copiedValue === 'Email' ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    )}
                </div>

                {/* 4-Point Statutory & Dispatch Gate */}
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
                            <span className="leading-snug">4-Point Statutory &amp; Dispatch Gate</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                            {health.hasCreditHold && (
                                <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300">
                                    <ShieldAlert className="h-3 w-3" />
                                    Credit Hold
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={() =>
                                    setEditSection((prev) => (prev === 'dossier' ? 'none' : 'dossier'))
                                }
                                title="Edit Location, GSTIN, Form 20B/21B & Agreement"
                                className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                                    editSection === 'dossier'
                                        ? 'border-primary bg-primary/15 text-primary'
                                        : 'border-border bg-muted/60 text-foreground hover:bg-muted'
                                }`}
                            >
                                {editSection === 'dossier' ? (
                                    <X className="h-2.5 w-2.5" />
                                ) : (
                                    <Pencil className="h-2.5 w-2.5" />
                                )}
                                {editSection === 'dossier' ? 'Close' : 'Edit'}
                            </button>
                        </div>
                    </div>

                    {/* Inline Editor: Location & 4-Point Statutory Gate */}
                    {editSection === 'dossier' && (
                        <form
                            onSubmit={handleSaveIdentityAndGate}
                            className="space-y-2.5 rounded-lg border border-primary/30 bg-muted/40 p-3 text-xs"
                        >
                            <div className="grid grid-cols-3 gap-2">
                                <div className="col-span-2">
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        City / Town
                                    </label>
                                    <input
                                        type="text"
                                        value={editCity}
                                        onChange={(e) => setEditCity(e.target.value)}
                                        className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Pincode
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={6}
                                        value={editPincode}
                                        onChange={(e) => setEditPincode(e.target.value.replace(/\D/g, ''))}
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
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
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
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
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        District
                                    </label>
                                    {stateDistrictOptions.length > 0 ? (
                                        <select
                                            value={
                                                stateDistrictOptions.includes(editDistrict) ? editDistrict : ''
                                            }
                                            onChange={(e) => setEditDistrict(e.target.value)}
                                            className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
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
                                            className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        15-Digit GSTIN
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={15}
                                        value={editGstin}
                                        onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
                                        placeholder="27AABCM1234K1Z5"
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 font-mono text-xs uppercase text-foreground focus:border-primary focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Agreement Status
                                    </label>
                                    <select
                                        value={editAgreement}
                                        onChange={(e) => setEditAgreement(e.target.value as AgreementStatus)}
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                    >
                                        <option value="Signed">Signed</option>
                                        <option value="Pending Renewal">Pending Renewal</option>
                                        <option value="Unsigned">Unsigned</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Form 20B Expiry
                                    </label>
                                    <input
                                        type="date"
                                        value={editDl20b}
                                        onChange={(e) => setEditDl20b(e.target.value)}
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Form 21B Expiry
                                    </label>
                                    <input
                                        type="date"
                                        value={editDl21b}
                                        onChange={(e) => setEditDl21b(e.target.value)}
                                        className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setEditSection('none')}
                                    className="rounded border border-border bg-card px-2.5 py-1 text-[11px] text-foreground hover:bg-muted cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="rounded bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
                                >
                                    {isSaving ? 'Saving…' : 'Save Dossier'}
                                </button>
                            </div>
                        </form>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div
                            className={`rounded-lg border p-2 ${
                                gstValid
                                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
                            }`}
                        >
                            <span className="text-[9px] font-bold uppercase tracking-wider opacity-75 block">
                                15-Digit GSTIN
                            </span>
                            {partnerMeta.gstin ? (
                                <button
                                    type="button"
                                    onClick={() => handleCopy(partnerMeta.gstin, 'GSTIN')}
                                    className="mt-0.5 font-mono font-semibold text-inherit truncate block w-full text-left cursor-pointer hover:underline"
                                >
                                    {partnerMeta.gstin}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setEditSection('dossier')}
                                    className="mt-0.5 font-semibold text-amber-800 dark:text-amber-200 hover:underline cursor-pointer"
                                >
                                    + Add GSTIN
                                </button>
                            )}
                        </div>

                        <div
                            className={`rounded-lg border p-2 ${
                                partnerMeta.agreementStatus === 'Signed'
                                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                                    : partnerMeta.agreementStatus === 'Pending Renewal'
                                      ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
                                      : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200'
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

                {/* Monthly Volume Milestone Bar */}
                {activeGoal && goalPct !== null && (
                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground truncate">
                                <Target className="h-3.5 w-3.5 shrink-0 text-primary" />
                                <span className="truncate">{displayGoalTitle}</span>
                            </span>
                            <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                                {goalPct}%
                            </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                                style={{ width: `${goalPct}%` }}
                            />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] tabular-nums text-muted-foreground">
                            <span>{formatLakh(activeGoal.currentAmount)} achieved</span>
                            <span>Goal {formatLakh(activeGoal.targetAmount)}</span>
                        </div>
                    </div>
                )}
                </div>
            </section>

            {/* 1B. Preferred Transport, 2-Line Dispatch Remark & Smart DL vs Delivery Address */}
            <TransportDispatchCard
                id="call-mode-transport-card"
                customer={customer}
                partnerMeta={partnerMeta}
                onSave={updateCustomer}
                openEditorTrigger={transportEditTrigger}
                variant="call-mode"
            />

            {/* 2. Territory & Division Lock Matrix (Reconciled against Invoice Division Mix!) */}
            <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-emerald-50/40 dark:bg-emerald-950/20 px-4 py-2.5">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span className="leading-snug">Territory &amp; Division Lock Matrix</span>
                    </span>
                    <button
                        type="button"
                        onClick={() =>
                            setEditSection((prev) => (prev === 'territory' ? 'none' : 'territory'))
                        }
                        className="shrink-0 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                    >
                        {editSection === 'territory' ? 'Close' : 'Configure'}
                    </button>
                </div>

                <div className="p-4 space-y-2.5">

                {editSection === 'territory' ? (
                    <form
                        onSubmit={handleSaveTerritoryMatrix}
                        className="space-y-2.5 rounded-lg border border-primary/30 bg-muted/40 p-3 text-xs"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase text-muted-foreground">
                                    Rights Mode
                                </label>
                                <select
                                    value={editMonopoly}
                                    onChange={(e) => setEditMonopoly(e.target.value as MonopolyStatus)}
                                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                                >
                                    <option value="Monopoly">Monopoly</option>
                                    <option value="Non-Monopoly">Non-Monopoly</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase text-muted-foreground">
                                    Monopoly Expiry
                                </label>
                                <input
                                    type="date"
                                    value={editMonoExpiry}
                                    onChange={(e) => setEditMonoExpiry(e.target.value)}
                                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="mb-1 block text-[10px] font-semibold uppercase text-muted-foreground">
                                Locked Pincodes (comma-separated)
                            </label>
                            <input
                                type="text"
                                value={editLockedPins}
                                onChange={(e) => setEditLockedPins(e.target.value)}
                                placeholder="400069, 400059"
                                className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs text-foreground"
                            />
                        </div>
                        <div>
                            <span className="mb-1 block text-[10px] font-semibold uppercase text-muted-foreground">
                                Contracted Monopoly Divisions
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
                                                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                                                    : 'border-border bg-card text-muted-foreground'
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
                                className="rounded border border-border bg-card px-2.5 py-1 text-[11px] text-foreground cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="rounded bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground cursor-pointer"
                            >
                                Save Lock
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-2">
                            <div className="min-w-0">
                                <span className="text-[10px] text-muted-foreground block">
                                    Locked District / Pins
                                </span>
                                <span className="font-semibold text-foreground truncate block">
                                    {cleanDistrict || cleanState || 'Unassigned'}{' '}
                                    {partnerMeta.lockedPincodes.length > 0
                                        ? `(${partnerMeta.lockedPincodes.join(', ')})`
                                        : ''}
                                </span>
                            </div>
                            <div className="text-right shrink-0">
                                <span className="text-[10px] text-muted-foreground block">
                                    Agreement Exp
                                </span>
                                <span className="font-semibold text-foreground tabular-nums">
                                    {partnerMeta.monopolyExpiryDate
                                        ? formatDisplayDate(partnerMeta.monopolyExpiryDate)
                                        : 'Annual Rolling'}
                                </span>
                            </div>
                        </div>

                        <div className="relative">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block mb-1">
                                Contracted ({divisionState.contractedMonopoly.length}) &amp; Active (
                                {divisionState.activeUnlocked.length})
                            </span>
                            <div className="flex flex-wrap gap-1">
                                {divisionState.contractedMonopoly.map((d) => (
                                    <span
                                        key={`con-${d}`}
                                        tabIndex={0}
                                        onMouseEnter={() =>
                                            setDivisionTooltip({
                                                group: 'locked',
                                                text: `${d}: Contracted Monopoly lock — protected territory`,
                                            })
                                        }
                                        onMouseLeave={() => setDivisionTooltip(null)}
                                        onFocus={() =>
                                            setDivisionTooltip({
                                                group: 'locked',
                                                text: `${d}: Contracted Monopoly lock — protected territory`,
                                            })
                                        }
                                        onBlur={() => setDivisionTooltip(null)}
                                        className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 max-w-full cursor-default"
                                    >
                                        <Lock className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">{d}</span>
                                    </span>
                                ))}
                                {divisionState.activeUnlocked.map((d) => (
                                    <span
                                        key={`act-${d}`}
                                        tabIndex={0}
                                        onMouseEnter={() =>
                                            setDivisionTooltip({
                                                group: 'locked',
                                                text: `${d}: Active in invoices (not Monopoly locked)`,
                                            })
                                        }
                                        onMouseLeave={() => setDivisionTooltip(null)}
                                        onFocus={() =>
                                            setDivisionTooltip({
                                                group: 'locked',
                                                text: `${d}: Active in invoices (not Monopoly locked)`,
                                            })
                                        }
                                        onBlur={() => setDivisionTooltip(null)}
                                        className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 max-w-full cursor-default"
                                    >
                                        <Check className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">{d}</span>
                                    </span>
                                ))}
                                {divisionState.contractedMonopoly.length === 0 &&
                                    divisionState.activeUnlocked.length === 0 && (
                                        <span className="text-[11px] text-muted-foreground">
                                            General / Open portfolio
                                        </span>
                                    )}
                            </div>
                            {divisionTooltip?.group === 'locked' && (
                                <div
                                    role="tooltip"
                                    className="pointer-events-none mt-1.5 w-full rounded-lg border border-border bg-popover px-2.5 py-1.5 text-[11px] leading-snug text-popover-foreground shadow-sm whitespace-normal break-words"
                                >
                                    {divisionTooltip.text}
                                </div>
                            )}
                        </div>

                        {divisionState.untappedVacant.length > 0 && (
                            <div className="relative">
                                <span className="text-[10px] uppercase tracking-wider text-muted-foreground block mb-1">
                                    Untapped Vacant Divisions (Cross-Sell Pitch)
                                </span>
                                <div className="flex flex-wrap gap-1">
                                    {divisionState.untappedVacant.slice(0, 4).map((d) => (
                                        <button
                                            key={d}
                                            type="button"
                                            onClick={() => onQuickPitchDivision?.(d)}
                                            onMouseEnter={() =>
                                                setDivisionTooltip({
                                                    group: 'vacant',
                                                    text: `${d}: Untapped division — click to pitch in Call Log`,
                                                })
                                            }
                                            onMouseLeave={() => setDivisionTooltip(null)}
                                            onFocus={() =>
                                                setDivisionTooltip({
                                                    group: 'vacant',
                                                    text: `${d}: Untapped division — click to pitch in Call Log`,
                                                })
                                            }
                                            onBlur={() => setDivisionTooltip(null)}
                                            className="rounded border border-dashed border-amber-500/45 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 max-w-full truncate cursor-pointer"
                                        >
                                            + {d}
                                        </button>
                                    ))}
                                </div>
                                {divisionTooltip?.group === 'vacant' && (
                                    <div
                                        role="tooltip"
                                        className="pointer-events-none mt-1.5 w-full rounded-lg border border-amber-200/80 bg-amber-50/90 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900 shadow-sm whitespace-normal break-words dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-200"
                                    >
                                        {divisionTooltip.text}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
                </div>
            </section>

            {/* 3. Commercial Metrics, Division Mix, Credit & Expandable Unpaid Bills, Wallet Share & Cheque Discipline */}
            <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-teal-50/40 dark:bg-teal-950/25 px-4 py-2.5">
                    <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground leading-snug">
                        Commercial &amp; Credit Dossier
                    </span>
                    <div className="flex items-center gap-1.5">
                        <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                health.status === 'Healthy'
                                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : health.status === 'Watch'
                                      ? 'border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                      : 'border-red-500/35 bg-red-500/15 text-red-700 dark:text-red-300'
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
                            className="rounded border border-border bg-card/80 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Edit Wallet Potential, Promo Spend, Payment Mode & Cheque Returns"
                        >
                            <Pencil className="h-3 w-3" />
                        </button>
                    </div>
                </div>

                <div className="p-4 space-y-3.5">
                {/* Single-Source Ledger Grid (Borderless Soft Fills) */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                            YTD Sales
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-foreground">
                            {formatLakh(ledger.ytdSales)}
                        </span>
                    </div>

                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                            Avg Order Value (AOV)
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-foreground">
                            {formatINR(ledger.avgOrderValue)}
                        </span>
                    </div>

                    <div className="col-span-2 flex items-center justify-between rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-2.5 py-2">
                        <div>
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                                Last Order {ledger.lastOrderInvoiceNo ? `(${ledger.lastOrderInvoiceNo})` : ''}
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                                {ledger.lastOrderDateIso ? formatDisplayDate(ledger.lastOrderDateIso) : '—'}
                            </span>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                            {ledger.lastOrderAmount > 0 ? formatINR(ledger.lastOrderAmount) : '—'}
                        </span>
                    </div>

                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                            Avg Reorder Cycle
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-primary">
                            {ledger.avgReorderCycleDays} Days
                        </span>
                    </div>

                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                            Avg Payment Days
                        </span>
                        <span
                            className={`mt-0.5 block text-sm font-bold tabular-nums ${
                                ledger.avgPaymentDaysTone === 'bad'
                                    ? 'text-red-600 dark:text-red-400'
                                    : ledger.avgPaymentDaysTone === 'warn'
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : ledger.avgPaymentDaysTone === 'good'
                                        ? 'text-emerald-600 dark:text-emerald-300'
                                        : 'text-muted-foreground'
                            }`}
                        >
                            {ledger.avgPaymentDaysLabel}
                        </span>
                    </div>
                </div>

                {/* Product Division Mix */}
                {ledger.divisionMix.length > 0 && (
                    <div className="border-t border-border pt-3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                            Product Division Mix
                        </span>
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                            {ledger.divisionMix.map((slice) => (
                                <div
                                    key={slice.segment}
                                    title={`${slice.segment}: ${slice.sharePct}% (${formatINR(slice.amount)})`}
                                    className={`${slice.colorClass} h-full`}
                                    style={{ width: `${Math.max(4, slice.sharePct)}%` }}
                                />
                            ))}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-foreground">
                            {ledger.divisionMix.map((slice) => (
                                <span key={slice.segment} className="inline-flex items-center gap-1">
                                    <span className={`h-2 w-2 rounded-full ${slice.colorClass}`} />
                                    {slice.segment} <strong>{slice.sharePct}%</strong>
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Credit Limit vs Used + Overdue Aging + Expandable Unpaid Bills */}
                <div className="border-t border-border pt-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                            Credit Limit vs. Used
                        </span>
                        <span className="font-bold tabular-nums text-foreground">
                            {formatLakh(ledger.creditUsed)} / {formatLakh(ledger.creditLimit)}
                        </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-secondary">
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

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground mb-1.5">
                        <span className="font-semibold uppercase tracking-wider">Overdue Aging</span>
                        {ledger.unpaidBills.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowUnpaidBills((p) => !p)}
                                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                            >
                                Unpaid Bills ({ledger.unpaidBills.length})
                                {showUnpaidBills ? (
                                    <ChevronUp className="h-3 w-3" />
                                ) : (
                                    <ChevronDown className="h-3 w-3" />
                                )}
                            </button>
                        )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                        <button
                            type="button"
                            onClick={() => ledger.unpaidBills.length > 0 && setShowUnpaidBills((p) => !p)}
                            className={`rounded-lg border p-2 text-center transition-colors cursor-pointer ${
                                ledger.aging0_30 > 0
                                    ? 'border-sky-200/80 bg-sky-50/70 hover:border-sky-300 dark:border-sky-500/25 dark:bg-sky-500/10 dark:hover:border-sky-400/40'
                                    : 'border-emerald-200/80 bg-emerald-50/60 hover:border-emerald-300 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:hover:border-emerald-400/40'
                            }`}
                        >
                            <span className="text-[10px] text-muted-foreground block">0–30d</span>
                            <span className="text-xs font-semibold text-foreground mt-0.5 block">
                                {ledger.aging0_30 > 0 ? formatLakh(ledger.aging0_30) : '₹0'}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() => ledger.unpaidBills.length > 0 && setShowUnpaidBills((p) => !p)}
                            className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-2 text-center hover:border-amber-300 dark:border-amber-500/25 dark:bg-amber-500/10 dark:hover:border-amber-400/40 transition-colors cursor-pointer"
                        >
                            <span className="text-[10px] text-muted-foreground block">31–60d</span>
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    ledger.aging31_60 > 0
                                        ? 'text-amber-700 dark:text-amber-300'
                                        : 'text-muted-foreground'
                                }`}
                            >
                                {ledger.aging31_60 > 0 ? formatLakh(ledger.aging31_60) : '₹0'}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() => ledger.unpaidBills.length > 0 && setShowUnpaidBills((p) => !p)}
                            className="rounded-lg border border-rose-200/80 bg-rose-50/60 p-2 text-center hover:border-rose-300 dark:border-rose-500/25 dark:bg-rose-500/10 dark:hover:border-rose-400/40 transition-colors cursor-pointer"
                        >
                            <span className="text-[10px] text-muted-foreground block">60d+</span>
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    ledger.aging60Plus > 0
                                        ? 'text-rose-700 dark:text-rose-300'
                                        : 'text-muted-foreground'
                                }`}
                            >
                                {ledger.aging60Plus > 0 ? formatLakh(ledger.aging60Plus) : '₹0'}
                            </span>
                        </button>
                    </div>

                    {/* Expandable Bill-by-Bill Unpaid Invoice Chaser */}
                    {showUnpaidBills && ledger.unpaidBills.length > 0 && (
                        <div className="mt-2.5 space-y-1.5 rounded-lg border border-border bg-muted/40 p-2.5 text-[11px]">
                            {ledger.unpaidBills.map((bill) => (
                                <div
                                    key={bill.id}
                                    className="flex items-center justify-between gap-2 rounded border border-border bg-card px-2 py-1.5"
                                >
                                    <div className="min-w-0">
                                        <span className="font-mono font-bold text-foreground block truncate">
                                            {bill.invoiceNo}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground">
                                            {formatDisplayDate(bill.date)} · {bill.ageDays}d old
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="font-bold tabular-nums text-foreground">
                                            {formatINR(bill.unpaidAmount)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => onRemindUnpaidBill?.(bill)}
                                            className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                        >
                                            Remind Bill
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Inline Commercial Editor */}
                {editSection === 'commercial' && (
                    <form
                        onSubmit={handleSaveCommercialInputs}
                        className="space-y-2.5 rounded-lg border border-primary/30 bg-muted/40 p-3 text-xs"
                    >
                        <div>
                            <label className="mb-1 block text-[10px] uppercase text-muted-foreground">
                                District Potential (₹)
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="50000"
                                value={editDistrictPotential}
                                onChange={(e) => setEditDistrictPotential(e.target.value)}
                                className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                            />
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-muted-foreground">
                                    Manual Promo (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={editPromoSpendYtd}
                                    onChange={(e) => setEditPromoSpendYtd(e.target.value)}
                                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-muted-foreground">
                                    Pay Mode
                                </label>
                                <select
                                    value={editPayMode}
                                    onChange={(e) => setEditPayMode(e.target.value as PreferredPayMode)}
                                    className="w-full rounded border border-border bg-background px-1.5 py-1 text-xs text-foreground"
                                >
                                    <option value="NEFT">NEFT</option>
                                    <option value="RTGS">RTGS</option>
                                    <option value="UPI">UPI</option>
                                    <option value="PDC">PDC</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] uppercase text-muted-foreground">
                                    Chq Returns
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={editChequeReturns}
                                    onChange={(e) => setEditChequeReturns(e.target.value)}
                                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setEditSection('none')}
                                className="rounded border border-border bg-card px-2.5 py-1 text-[11px] text-foreground cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="rounded bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground cursor-pointer"
                            >
                                Save
                            </button>
                        </div>
                    </form>
                )}

                {/* Partner Wallet Share & Promotional ROI (includes Auto Free-Goods YTD) */}
                <div>
                    <div className="-mx-4 mb-2.5 border-y border-border/70 bg-indigo-50/40 dark:bg-indigo-950/25 px-4 py-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-950/80 dark:text-indigo-200 leading-snug">
                            <Briefcase className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />
                            <span>Partner Wallet Share &amp; Promo ROI</span>
                        </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                            <span className="text-[10px] text-muted-foreground block">
                                Dist. Potential / Mo
                            </span>
                            <span className="font-bold tabular-nums text-foreground">
                                {formatLakh(partnerMeta.districtPotential)}
                            </span>
                        </div>
                        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                            <span className="text-[10px] text-muted-foreground block">
                                Madrosc Wallet Share
                            </span>
                            <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                                {walletSharePct}%
                            </span>
                        </div>
                        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 p-2.5">
                            <span className="text-[10px] text-muted-foreground block">
                                30D Inside Sales Touchpoints
                            </span>
                            <span className="font-bold tabular-nums text-foreground block">
                                {touchpoints30d.total}{' '}
                                {touchpoints30d.total === 1 ? 'Touchpoint' : 'Touchpoints'}
                            </span>
                            <span className="mt-0.5 block text-[9px] text-muted-foreground tabular-nums">
                                {touchpoints30d.calls} call{touchpoints30d.calls === 1 ? '' : 's'} ·{' '}
                                {touchpoints30d.whatsapp} WA · {touchpoints30d.emails} email
                            </span>
                        </div>
                        <div
                            className={`rounded-lg p-2.5 ${
                                promoOverThreshold
                                    ? 'bg-rose-50/75 dark:bg-rose-500/10'
                                    : 'bg-slate-50/80 dark:bg-slate-800/60'
                            }`}
                        >
                            <span className="text-[10px] text-muted-foreground block">
                                Promo &amp; Sample YTD
                            </span>
                            <div className="flex items-baseline justify-between gap-1">
                                <span className="font-bold tabular-nums text-foreground">
                                    {formatINR(totalPromoSpendYtd)}
                                </span>
                                <span
                                    className={`text-[10px] font-bold tabular-nums ${
                                        promoOverThreshold
                                            ? 'text-rose-600 dark:text-rose-300'
                                            : 'text-emerald-600 dark:text-emerald-300'
                                    }`}
                                >
                                    {promoPctOfNet}%
                                </span>
                            </div>
                            {ledger.autoFreeGoodsValueYtd > 0 && (
                                <span className="mt-0.5 block text-[9px] text-muted-foreground">
                                    Incl. {formatINR(ledger.autoFreeGoodsValueYtd)} quote free goods
                                </span>
                            )}
                            {promoOverThreshold && (
                                <span className="mt-0.5 block text-[9px] font-semibold text-rose-600 dark:text-rose-300">
                                    ⚠ Exceeds 2.0% ROI cap
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Payment Promise & Cheque Discipline */}
                <div className="space-y-2">
                    <div className="-mx-4 border-y border-border/70 bg-slate-100/70 dark:bg-slate-800/50 px-4 py-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            <Banknote className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            Payment Promise &amp; Cheque Discipline
                        </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-2.5 py-2">
                            <span className="text-[10px] text-muted-foreground block">Preferred Mode</span>
                            <span className="font-bold text-foreground">{preferredPayModeDisplay}</span>
                        </div>
                        <div
                            className={`rounded-lg px-2.5 py-2 ${
                                partnerMeta.chequeReturnCount > 0
                                    ? 'bg-rose-50/75 dark:bg-rose-500/10'
                                    : 'bg-slate-50/80 dark:bg-slate-800/60'
                            }`}
                        >
                            <span className="text-[10px] text-muted-foreground block">Cheque Returns</span>
                            <span
                                className={`font-bold tabular-nums ${
                                    partnerMeta.chequeReturnCount > 0
                                        ? 'text-rose-600 dark:text-rose-300'
                                        : 'text-emerald-600 dark:text-emerald-300'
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
                                    className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 px-2.5 py-1.5 text-[11px]"
                                >
                                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                                        <CalendarCheck2 className="h-3.5 w-3.5" />
                                        {pc.promisedAmount ? formatINR(pc.promisedAmount) : 'Promised'}
                                        {pc.paymentMode ? ` (${pc.paymentMode})` : ''}
                                    </span>
                                    <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                                        UTR Due {formatDisplayDate(pc.promisedDate)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : ledger.latestRemarkPaymentPromise ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 px-2.5 py-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                                <CalendarCheck2 className="h-3.5 w-3.5" />
                                {ledger.latestRemarkPaymentPromise.amount
                                    ? formatINR(ledger.latestRemarkPaymentPromise.amount)
                                    : 'Payment Promised'}
                                {ledger.latestRemarkPaymentPromise.mode
                                    ? ` (${ledger.latestRemarkPaymentPromise.mode})`
                                    : ''}
                            </span>
                            <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                                Logged {formatDisplayDate(ledger.latestRemarkPaymentPromise.date)}
                            </span>
                        </div>
                    ) : (
                        <p className="text-[11px] text-muted-foreground">
                            No active UTR payment commitment pending.
                        </p>
                    )}
                </div>

                {/* Synced Follow-Up Tasks Queue */}
                <div className="border-t border-border pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Open Partner Tasks ({customerTasks.filter((t) => !t.completed).length})
                        </span>
                        <button
                            type="button"
                            onClick={() => openPartnerQuickModal(customer, 'task')}
                            className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                            + Add Task
                        </button>
                    </div>
                    {customerTasks.filter((t) => !t.completed).length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">No pending tasks scheduled.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {customerTasks
                                .filter((t) => !t.completed)
                                .slice(0, 4)
                                .map((t) => {
                                    const metaTask = parseTaskMetadata(t);
                                    return (
                                        <label
                                            key={t.id}
                                            className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-2 cursor-pointer hover:bg-muted/70 transition-colors"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={t.completed}
                                                onChange={() => toggleTaskComplete(t.id)}
                                                className="mt-0.5 h-3.5 w-3.5 rounded accent-primary cursor-pointer"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-bold">
                                                        {metaTask.taskType}
                                                    </span>
                                                    <span
                                                        className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                                            metaTask.priority === 'High'
                                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                                : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {metaTask.priority}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] font-medium text-foreground leading-snug">
                                                    {metaTask.title}
                                                </p>
                                                <p className="text-[10px] text-muted-foreground mt-0.5">
                                                    Due {formatDisplayDate(t.dueDate.slice(0, 10))}
                                                    {metaTask.assignedExecutive ? ` · ${metaTask.assignedExecutive}` : ''}
                                                </p>
                                            </div>
                                        </label>
                                    );
                                })}
                        </div>
                    )}
                </div>

                {/* Health Breakdown & Action Shortcuts */}
                <div className="border-t border-border pt-3 space-y-2 text-xs">
                    <HealthSubBar label="Payment & Overdue" tag={health.paymentLabel} pct={health.paymentScore} />
                    <HealthSubBar label="Order Rhythm" tag={health.orderLabel} pct={health.orderScore} />
                    <HealthSubBar label="Engagement" tag={health.engagementLabel} pct={health.engagementScore} />
                </div>

                <div className="flex gap-2 border-t border-border pt-3">
                    <button
                        type="button"
                        onClick={onOpenFullProfile}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                    >
                        <ExternalLink className="h-3.5 w-3.5 text-primary" />
                        Full Profile
                    </button>
                    <button
                        type="button"
                        onClick={onOpenInvoiceScan}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                    >
                        <FileUp className="h-3.5 w-3.5 text-emerald-500" />
                        Scan Invoice
                    </button>
                </div>
                </div>
            </section>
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
            ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200'
            : state === 'expiring' || state === 'missing'
              ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200';

    return (
        <div className={`rounded-lg border p-2 ${classes}`}>
            <span className="text-[9px] font-bold uppercase tracking-wider opacity-75 block">
                {label}
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-semibold tabular-nums">
                {state === 'valid' ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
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
    const barColor = pct >= 75 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-400' : 'bg-red-500';
    return (
        <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-semibold text-foreground">{tag}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}
