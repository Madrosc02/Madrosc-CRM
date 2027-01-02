import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, LayoutGrid, MapPin, Package, PhoneCall, RotateCcw, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { useNotifications } from './notifications/GlobalNotificationCenter';
import { resolveResumeQueueIndex, useCallModeSession } from '../hooks/useCallModeSession';
import {
    clearCallDetourContext,
    emitActiveCallEntity,
    emitCallActiveState,
    readCallDetourContext,
} from '../lib/smartNotificationEngine';
import { AI_ASSISTANT_TOGGLE_EVENT } from './ai/AIChatAssistant';
import { CallModeHeader, type CallTimerState } from './call-mode/CallModeHeader';
import { CallModeHeroBanner } from './call-mode/CallModeHeroBanner';
import { CallModeLeftColumn } from './call-mode/CallModeLeftColumn';
import { LocalAreaPulseCard } from './call-mode/LocalAreaPulseCard';
import { SalesPerformanceChart } from './call-mode/SalesPerformanceChart';
import { AverageSaleMiniChartCard } from './call-mode/AverageSaleMiniChartCard';
import { FyGiftSlabSimulatorCard } from './call-mode/FyGiftSlabSimulatorCard';
import { ProductBillingHistoryTab } from './call-mode/ProductBillingHistoryTab';
import { ProductIntelligenceGrid } from './call-mode/ProductIntelligenceGrid';
import { LiveCallQuoteTray } from './call-mode/LiveCallQuoteTray';
import {
    computeFreeStrips,
    type DrawerQuoteLine,
    InCallQuoteDrawer,
    type SlabRule,
} from './call-mode/InCallQuoteDrawer';
import { CallModeRightColumn } from './call-mode/CallModeRightColumn';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { TemplateDispatchModal } from './call-mode/TemplateDispatchModal';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { computePartnerLedger, type UnpaidBillDetail } from '../lib/partnerLedger';
import { computePartnerTrajectory } from '../lib/partnerTrajectory';
import { exportQuoteForMargErpCsv } from '../lib/templateEngine';
import {
    extractPartnerMeta,
    getAvailableExecutives,
    MAX_PINNED_REMARKS,
    normalizeTerritoryPart,
    replacePinnedRemarkTags,
    resolvePinnedRemarkIds,
    togglePinnedRemarkId,
    upsertStructuredTag,
} from '../lib/partnerMetadata';
import { fetchRemarksByIds, setRemarkPinnedStatus } from '../services/api';
import { logCrmActivity } from '../services/activityLogger';
import { openProformaPrintWindow } from '../lib/proformaPrint';
import { getEnterpriseSettings } from '../lib/workspace';
import {
    buildPartnerWhatsAppText,
    exportPartnerProformaXlsx,
    filterProformasByWorkspace,
} from '../lib/partnerProforma';
import { computeEntityProformaMetrics } from '../lib/callModeProformaHelpers';
import { getProformaTerritoryFromRecord } from '../lib/proformaCommandHub';
import {
    CallModeProformasPanel,
    PendingProformaCalloutBar,
} from './proforma/CallModeProformasPanel';
import {
    ProformaAlterationModal,
    type ProformaAlterationSubPane,
} from './proforma/ProformaAlterationModal';
import { ConvertPiToSaleModal } from './proforma/ConvertPiToSaleModal';
import { buildWhatsAppUrl } from '../utils';
import { formatDisplayDate, formatINR } from './crm-dashboard/format';
import type { LeadProforma, Product, Quote, QuoteItem, Remark } from '../types';
import {
    buildStateFilterOptions,
    indianStatesAndDistricts,
    resolveMasterStateName,
} from '../data/indianStatesAndDistricts';

type CallWorkspaceTab = 'overview' | 'billing-history' | 'activity' | 'proformas' | 'territory';

const QUEUE_LABELS: Record<string, string> = {
    All: 'Overdue & Reorder Queue',
    'High Risk': 'High Risk Queue',
    Upsell: 'Easy Upsell Queue',
    Platinum: 'Platinum Tier',
    Gold: 'Gold Tier',
    Silver: 'Silver Tier',
    Bronze: 'Bronze Tier',
    Dead: 'Dead / Reactivation',
};

const CallMode: React.FC = () => {
    const {
        customers,
        products,
        sales,
        remarks,
        invoices,
        allPayments,
        tasks,
        quotes,
        healthSummaries,
        userSettings,
        isDemoMode,
        loading,
        addRemark,
        updateCustomer,
        saveQuote,
        updateQuoteStatus,
        openAddTaskModal,
        openDetailModal,
        openCommandPalette,
    } = useApp();
    const { user, userRole, userDisplayName } = useAuth();
    const { isSuperAdmin } = useUserPermissions();
    const {
        leadProformas,
        cancelLeadProforma,
        markLeadProformaConverted,
        convertPartnerProformaToSale,
        purgeLeadProforma,
    } = useLeads();
    const { addToast } = useToast();
    const { openSmartTaskModal } = useNotifications();
    const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';
    const company = useMemo(
        () => ({
            ...getEnterpriseSettings().company,
            ...(userSettings?.enterpriseSettings?.company || {}),
        }),
        [userSettings],
    );
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const requestedCustomerId = searchParams.get('customerId');
    const requestedPitchSkus = searchParams.get('pitchSkus');
    const requestedStartFresh = searchParams.get('start') === '1';

    const {
        session: callSession,
        remoteReady: sessionRemoteReady,
        isFromPreviousDay,
        calledTodayCount,
        recordPosition,
        markCalled,
        restartSession,
    } = useCallModeSession('partner_crm');

    const [currentIndex, setCurrentIndex] = useState(0);
    const [activeCustomerId, setActiveCustomerId] = useState<string | null>(
        () => searchParams.get('customerId'),
    );
    const [skipCalledToday, setSkipCalledToday] = useState(true);
    const [resumeBanner, setResumeBanner] = useState<{
        text: string;
        dismissed: boolean;
    } | null>(null);
    const sessionHydratedRef = useRef(false);
    const filtersRestoredRef = useRef(false);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [selectedState, setSelectedState] = useState<string>('All');
    const [selectedDistrict, setSelectedDistrict] = useState<string>('All');
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [templateChannel, setTemplateChannel] = useState<'WhatsApp' | 'Email' | null>(null);
    const [templateSlugOverride, setTemplateSlugOverride] = useState<string | undefined>(undefined);
    const [templateBodyOverride, setTemplateBodyOverride] = useState<string | undefined>(undefined);
    const [remarkText, setRemarkText] = useState('');
    const [activeTab, setActiveTab] = useState<CallWorkspaceTab>('overview');
    const [isHeroCompact, setIsHeroCompact] = useState(false);
    const [quoteLines, setQuoteLines] = useState<DrawerQuoteLine[]>([]);
    const [isQuoteDrawerOpen, setIsQuoteDrawerOpen] = useState(false);
    const [isSavingQuote, setIsSavingQuote] = useState(false);
    const [isSendingQuoteWa, setIsSendingQuoteWa] = useState(false);
    const [extraPinnedRemarks, setExtraPinnedRemarks] = useState<Record<string, Remark>>({});
    const attemptedPinnedIdsRef = useRef<Set<string>>(new Set());
    const [alterationState, setAlterationState] = useState<{
        proforma: LeadProforma;
        subPane: ProformaAlterationSubPane;
    } | null>(null);
    const [convertPiTarget, setConvertPiTarget] = useState<LeadProforma | null>(null);

    const partnerProformasAll = useMemo(
        () => filterProformasByWorkspace(leadProformas, 'partner_crm'),
        [leadProformas],
    );
    const [transportEditTrigger, setTransportEditTrigger] = useState(0);

    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);
    const stateOptions = useMemo(() => buildStateFilterOptions(customers), [customers]);
    const districtOptions = useMemo(
        () => (selectedState === 'All' ? [] : indianStatesAndDistricts[selectedState] || []),
        [selectedState]
    );

    const handleStateFilterChange = (nextState: string) => {
        setSelectedState(nextState);
        setSelectedDistrict('All');
        setActiveCustomerId(null);
        setCurrentIndex(0);
    };

    const handleDistrictFilterChange = (nextDistrict: string) => {
        setSelectedDistrict(nextDistrict);
        setActiveCustomerId(null);
        setCurrentIndex(0);
    };

    const [callState, setCallState] = useState<CallTimerState>('ready');
    const [callDuration, setCallDuration] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);

    const mainScrollRef = useRef<HTMLElement>(null);
    const leftScrollRef = useRef<HTMLDivElement>(null);
    const rightScrollRef = useRef<HTMLDivElement>(null);
    const heroWrapperRef = useRef<HTMLDivElement>(null);
    const heroExpandedHeightRef = useRef(220);
    const heroTransitionLockUntilRef = useRef(0);
    const isHeroCompactRef = useRef(false);
    const scrollPositionsRef = useRef({ left: 0, right: 0, main: 0 });
    const executionRowRef = useRef<HTMLDivElement>(null);
    const remarkTextareaRef = useRef<HTMLTextAreaElement>(null);
    const navTimerRef = useRef<number | null>(null);
    const hydratedCustomerParamRef = useRef<string | null>(null);
    const filteredCustomersRef = useRef<typeof customers>([]);

    const filteredCustomers = useMemo(() => {
        let base = customers;
        if (selectedState !== 'All') {
            base = base.filter((c) => resolveMasterStateName(c.state) === selectedState);
        }
        if (selectedDistrict !== 'All') {
            const targetDist = selectedDistrict.trim().toLowerCase();
            base = base.filter((c) => (c.district || '').trim().toLowerCase() === targetDist);
        }
        if (selectedTier === 'All') return base;
        if (selectedTier === 'High Risk') {
            return base.filter(
                (c) => (c.outstandingBalance || 0) > (c.avg6MoSales || 1) || (c.daysSinceLastOrder || 0) > 30,
            );
        }
        if (selectedTier === 'Upsell') {
            return base.filter((c) => (c.outstandingBalance || 0) <= 0 && (c.daysSinceLastOrder || 0) > 20);
        }
        return base.filter((c) => c.tier === selectedTier);
    }, [customers, selectedTier, selectedState, selectedDistrict]);

    filteredCustomersRef.current = filteredCustomers;

    useEffect(() => {
        return () => {
            if (navTimerRef.current !== null) {
                window.clearTimeout(navTimerRef.current);
            }
        };
    }, []);

    // Hydrate ?customerId= only ONCE per distinct deep-link parameter so saving remarks,
    // changing owner, or background re-fetches never snap the user back to the initial partner.
    // Also supports opening a detoured partner hidden by active Tier/State/District filters.
    useEffect(() => {
        if (!requestedCustomerId) {
            hydratedCustomerParamRef.current = null;
            return;
        }
        if (hydratedCustomerParamRef.current === requestedCustomerId) return;
        if (customers.length === 0) return;

        const existsInAll = customers.some((c) => c.id === requestedCustomerId);
        if (!existsInAll) return;
        hydratedCustomerParamRef.current = requestedCustomerId;
        setActiveCustomerId(requestedCustomerId);

        const idx = filteredCustomers.findIndex((c) => c.id === requestedCustomerId);
        if (idx >= 0) {
            setCurrentIndex(idx);
        }
    }, [requestedCustomerId, customers, filteredCustomers]);

    useEffect(() => {
        if (!requestedPitchSkus || products.length === 0) return;
        const ids = requestedPitchSkus.split(',').map((s) => s.trim()).filter(Boolean);
        if (ids.length === 0) return;
        const brands = ids
            .map((id) => products.find((p) => p.id === id)?.brandName)
            .filter(Boolean);
        if (brands.length > 0) {
            setRemarkText(`Therapeutic Combo Cross-Sell Pitch (${brands.join(' + ')}): `);
            addToast(`Combo Basket queued: ${brands.join(' + ')}`, 'info');
        }
    }, [requestedPitchSkus, products, addToast]);

    const resolvedIndex = useMemo(() => {
        if (filteredCustomers.length === 0) return 0;
        if (activeCustomerId) {
            const foundIdx = filteredCustomers.findIndex((c) => c.id === activeCustomerId);
            if (foundIdx >= 0) return foundIdx;
        }
        return Math.min(Math.max(0, currentIndex), filteredCustomers.length - 1);
    }, [filteredCustomers, activeCustomerId, currentIndex]);

    useEffect(() => {
        if (filteredCustomers.length === 0) return;
        if (currentIndex !== resolvedIndex) {
            setCurrentIndex(resolvedIndex);
        }
    }, [filteredCustomers.length, resolvedIndex, currentIndex]);

    // Restore saved filters once when entering without an explicit customerId or start=1
    useEffect(() => {
        if (filtersRestoredRef.current) return;
        if (requestedCustomerId || requestedStartFresh) {
            filtersRestoredRef.current = true;
            if (requestedStartFresh) {
                restartSession({ tier: 'All', state: 'All', district: 'All' });
                setSearchParams({}, { replace: true });
            }
            return;
        }
        if (!sessionRemoteReady && !callSession) return;
        filtersRestoredRef.current = true;
        if (callSession?.activeFilters) {
            const f = callSession.activeFilters;
            if (f.tier && f.tier !== 'All') setSelectedTier(f.tier);
            if (f.state && f.state !== 'All') setSelectedState(f.state);
            if (f.district && f.district !== 'All') setSelectedDistrict(f.district);
        }
    }, [requestedCustomerId, requestedStartFresh, sessionRemoteReady, callSession, restartSession, setSearchParams]);

    // Smart Resume: jump to SAME customer (left midway) or NEXT uncalled customer (completed)
    useEffect(() => {
        if (sessionHydratedRef.current) return;
        if (requestedCustomerId || requestedStartFresh) {
            sessionHydratedRef.current = true;
            return;
        }
        if (filteredCustomers.length === 0) return;
        if (!sessionRemoteReady && !callSession) return;

        sessionHydratedRef.current = true;
        if (!callSession?.lastEntityId) return;

        const target = resolveResumeQueueIndex(filteredCustomers, callSession, skipCalledToday);
        if (!target.entity) return;

        setActiveCustomerId(target.entity.id);
        setCurrentIndex(target.index);

        const calledCount = callSession.calledTodayIds.length;
        const lastLabel = callSession.lastEntityName || 'previous partner';
        const prefix = isFromPreviousDay ? 'Yesterday checkpoint' : 'Resumed';
        const detail =
            target.reason === 'next'
                ? `${prefix} at #${target.index + 1} of ${filteredCustomers.length} (after ${lastLabel})`
                : `${prefix} at #${target.index + 1} of ${filteredCustomers.length} (${target.entity.firmName || target.entity.name})`;
        setResumeBanner({
            text: `${detail}${calledCount > 0 ? ` · ${calledCount} called today` : ''}`,
            dismissed: false,
        });
    }, [
        filteredCustomers,
        requestedCustomerId,
        requestedStartFresh,
        sessionRemoteReady,
        callSession,
        skipCalledToday,
        isFromPreviousDay,
    ]);

    const directDetourCustomer = useMemo(() => {
        if (!activeCustomerId) return null;
        if (filteredCustomers.some((c) => c.id === activeCustomerId)) return null;
        return customers.find((c) => c.id === activeCustomerId) || null;
    }, [activeCustomerId, filteredCustomers, customers]);

    const currentCustomer = directDetourCustomer || filteredCustomers[resolvedIndex];

    const customerProformas = useMemo(
        () =>
            currentCustomer
                ? partnerProformasAll
                      .filter((p) => p.customerId === currentCustomer.id)
                      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                : [],
        [partnerProformasAll, currentCustomer],
    );

    const customerProformaMetrics = useMemo(
        () => computeEntityProformaMetrics(customerProformas),
        [customerProformas],
    );

    const handleDownloadProformaPdf = useCallback(
        (pf: LeadProforma) => {
            const opened = openProformaPrintWindow({
                proforma: pf,
                company,
                isPendingApprovalWatermark: pf.status === 'Pending Approval',
                generatedBy: actorName,
                generatedByEmail: user?.email || '',
                generatedByRole: userRole || 'executive',
            });
            if (!opened) {
                addToast('Popup blocked — allow popups for this site to download PDF.', 'error');
            }
        },
        [company, actorName, user?.email, userRole, addToast],
    );

    const handleModifyProforma = useCallback(
        (pf: LeadProforma) => {
            setAlterationState(null);
            navigate(`/proforma?customerId=${pf.customerId || currentCustomer?.id || ''}&proformaId=${pf.id}`);
        },
        [navigate, currentCustomer?.id],
    );
    const activeDetour = useMemo(() => {
        const ctx = readCallDetourContext();
        if (!ctx || ctx.targetEntityType !== 'customer') return null;
        if (!currentCustomer || ctx.targetEntityId !== currentCustomer.id) return null;
        return ctx;
    }, [currentCustomer?.id, requestedCustomerId]);

    const partnerMeta = useMemo(
        () => (currentCustomer ? extractPartnerMeta(currentCustomer) : null),
        [currentCustomer],
    );

    // Broadcast active partner & live timer state to GlobalNotificationCenter
    useEffect(() => {
        emitActiveCallEntity({
            entityType: currentCustomer ? 'customer' : null,
            entityId: currentCustomer?.id || null,
            entityName: currentCustomer?.firmName || currentCustomer?.name || null,
            index: resolvedIndex,
        });
        return () => {
            emitActiveCallEntity({ entityType: null, entityId: null });
        };
    }, [currentCustomer?.id, currentCustomer?.firmName, currentCustomer?.name, resolvedIndex]);

    useEffect(() => {
        emitCallActiveState(callState === 'live');
        return () => {
            emitCallActiveState(false);
        };
    }, [callState]);

    // Record current position checkpoint whenever active partner or filters change
    // NEVER overwrite saved checkpoint while on a reminder detour!
    useEffect(() => {
        if (!currentCustomer || !sessionHydratedRef.current) return;
        if (activeDetour || directDetourCustomer) return;
        recordPosition({
            entityId: currentCustomer.id,
            entityName: currentCustomer.firmName || currentCustomer.name,
            index: resolvedIndex,
            activeFilters: {
                tier: selectedTier,
                state: selectedState,
                district: selectedDistrict,
            },
        });
    }, [currentCustomer?.id, resolvedIndex, selectedTier, selectedState, selectedDistrict, recordPosition, activeDetour, directDetourCustomer]);

    // Reset timer, live quote tray & independent scroll panes when active partner switches
    useEffect(() => {
        setCallState('ready');
        setCallDuration(0);
        setQuoteLines([]);
        setIsQuoteDrawerOpen(false);
        scrollPositionsRef.current = { left: 0, right: 0, main: 0 };
        heroTransitionLockUntilRef.current = 0;
        isHeroCompactRef.current = false;
        setIsHeroCompact(false);
        mainScrollRef.current?.scrollTo({ top: 0 });
        leftScrollRef.current?.scrollTo({ top: 0 });
        rightScrollRef.current?.scrollTo({ top: 0 });
    }, [currentCustomer?.id]);

    // Reset scroll position & hero banner state when switching workspace tabs so
    // short tabs (e.g., Territory context) start cleanly expanded with no scroll jump.
    useEffect(() => {
        scrollPositionsRef.current = { left: 0, right: 0, main: 0 };
        heroTransitionLockUntilRef.current = 0;
        isHeroCompactRef.current = false;
        setIsHeroCompact(false);
        mainScrollRef.current?.scrollTo({ top: 0 });
    }, [activeTab]);

    const handlePaneScroll = useCallback((pane: 'left' | 'right' | 'main', top: number) => {
        scrollPositionsRef.current[pane] = top;
        const maxTop = Math.max(
            scrollPositionsRef.current.left,
            scrollPositionsRef.current.right,
            scrollPositionsRef.current.main,
        );

        // Ignore scroll-clamping events fired during the hero's 200ms CSS height transition
        if (Date.now() < heroTransitionLockUntilRef.current) return;

        const isCompactNow = isHeroCompactRef.current;
        if (!isCompactNow && maxTop > 96) {
            const mainEl = mainScrollRef.current;
            if (mainEl) {
                const measuredExpanded = heroWrapperRef.current?.offsetHeight || heroExpandedHeightRef.current;
                heroExpandedHeightRef.current = Math.max(measuredExpanded, 180);
                // Guard against scroll-height feedback loop on short tabs (e.g., Territory context):
                // collapsing shrinks scrollHeight by ~110–140px; if remaining scroll range would drop
                // near/below the expand threshold (24px), browser scroll clamping bounces it right back.
                const estimatedShrink = Math.max(120, heroExpandedHeightRef.current - 90);
                const availableScroll = mainEl.scrollHeight - mainEl.clientHeight;
                if (availableScroll < estimatedShrink + 120) {
                    return;
                }
            }
            heroTransitionLockUntilRef.current = Date.now() + 320;
            isHeroCompactRef.current = true;
            setIsHeroCompact(true);
        } else if (isCompactNow && maxTop <= 24) {
            heroTransitionLockUntilRef.current = Date.now() + 320;
            isHeroCompactRef.current = false;
            setIsHeroCompact(false);
        }
    }, []);

    useEffect(() => {
        if (callState !== 'live') return;
        const timer = setInterval(() => {
            setCallDuration((prev) => prev + 1);
        }, 1000);
        return () => clearInterval(timer);
    }, [callState]);

    const customerSales = useMemo(
        () => (currentCustomer ? sales.filter((s) => s.customerId === currentCustomer.id) : []),
        [sales, currentCustomer],
    );

    const customerInvoices = useMemo(
        () => (currentCustomer ? invoices.filter((inv) => inv.customerId === currentCustomer.id) : []),
        [invoices, currentCustomer],
    );

    const customerPayments = useMemo(
        () => (currentCustomer ? allPayments.filter((p) => p.customerId === currentCustomer.id) : []),
        [allPayments, currentCustomer],
    );

    const customerRemarks = useMemo(() => {
        if (!currentCustomer) return [];
        return remarks
            .filter((r) => r.customerId === currentCustomer.id)
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }, [remarks, currentCustomer]);

    const pinnedRemarkIds = useMemo(
        () => (currentCustomer ? resolvePinnedRemarkIds(currentCustomer, customerRemarks) : []),
        [currentCustomer, customerRemarks],
    );

    // Fetch any older pinned remarks outside the global 500-remark context window
    useEffect(() => {
        if (!currentCustomer || pinnedRemarkIds.length === 0) return;
        const present = new Set<string>([
            ...customerRemarks.map((r) => r.id),
            ...Object.keys(extraPinnedRemarks),
        ]);
        const missing = pinnedRemarkIds.filter(
            (id) => !present.has(id) && !id.startsWith('demo-') && !attemptedPinnedIdsRef.current.has(id),
        );
        if (missing.length === 0) return;
        for (const id of missing) attemptedPinnedIdsRef.current.add(id);
        let cancelled = false;
        void fetchRemarksByIds(missing)
            .then((rows) => {
                if (cancelled || rows.length === 0) return;
                setExtraPinnedRemarks((prev) => {
                    const next = { ...prev };
                    for (const row of rows) next[row.id] = row;
                    return next;
                });
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [currentCustomer?.id, pinnedRemarkIds, customerRemarks, extraPinnedRemarks]);

    const pinnedRemarks = useMemo(() => {
        if (pinnedRemarkIds.length === 0) return [];
        const byId = new Map<string, Remark>();
        for (const r of customerRemarks) byId.set(r.id, r);
        for (const [id, r] of Object.entries(extraPinnedRemarks)) {
            if (!byId.has(id)) byId.set(id, r);
        }
        return pinnedRemarkIds
            .map((id) => byId.get(id))
            .filter((r): r is Remark => Boolean(r));
    }, [pinnedRemarkIds, customerRemarks, extraPinnedRemarks]);

    const handleTogglePinRemark = useCallback(
        async (remarkId: string) => {
            if (!currentCustomer) return;
            const { nextIds, action } = togglePinnedRemarkId(
                pinnedRemarkIds,
                remarkId,
                MAX_PINNED_REMARKS,
            );
            if (action === 'limit') {
                addToast(
                    `Maximum ${MAX_PINNED_REMARKS} remarks can be pinned per partner. Unpin one first.`,
                    'info',
                );
                return;
            }
            const nextTags = replacePinnedRemarkTags(currentCustomer.tags, nextIds);
            try {
                await updateCustomer(currentCustomer.id, {
                    pinnedRemarkIds: nextIds,
                    tags: nextTags,
                });
                void setRemarkPinnedStatus(
                    remarkId,
                    action === 'pinned',
                    user?.email?.split('@')[0] || 'Sales Team',
                );
                addToast(
                    action === 'pinned'
                        ? `Remark pinned to top (${nextIds.length}/${MAX_PINNED_REMARKS})`
                        : 'Remark unpinned',
                    'success',
                );
            } catch (err: any) {
                addToast(err?.message || 'Failed to update pinned remarks', 'error');
            }
        },
        [currentCustomer, pinnedRemarkIds, updateCustomer, addToast, user?.email],
    );

    const handleOpenTransportEditor = useCallback(() => {
        setActiveTab('overview');
        setTransportEditTrigger((n) => n + 1);
        setTimeout(() => {
            document
                .getElementById('call-mode-transport-card')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
    }, []);

    const customerTasks = useMemo(
        () => (currentCustomer ? tasks.filter((t) => t.customerId === currentCustomer.id) : []),
        [tasks, currentCustomer],
    );

    const partnerLedger = useMemo(
        () =>
            currentCustomer
                ? computePartnerLedger({
                      customer: currentCustomer,
                      sales: customerSales,
                      invoices: customerInvoices,
                      payments: customerPayments,
                      products,
                      remarks: customerRemarks,
                      quotes,
                  })
                : null,
        [currentCustomer, customerSales, customerInvoices, customerPayments, products, customerRemarks, quotes],
    );

    const partnerTrajectory = useMemo(
        () =>
            currentCustomer
                ? computePartnerTrajectory(currentCustomer, customerSales, new Date())
                : null,
        [currentCustomer, customerSales],
    );

    const hasCreditHold = currentCustomer
        ? Boolean(
              healthSummaries[currentCustomer.id]?.hasCreditHold ||
                  currentCustomer.flag === 'Red' ||
                  (currentCustomer.tags || []).some((t) => t.toLowerCase().includes('credit hold')),
          )
        : false;

    const jumpToCallLog = useCallback((prefillText?: string) => {
        if (prefillText) {
            setRemarkText((prev) =>
                prev.trim() ? `${prev.trim()}\n${prefillText}` : prefillText,
            );
        }
        setActiveTab((prev) => (prev === 'territory' ? 'overview' : prev));
        setTimeout(() => {
            executionRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            remarkTextareaRef.current?.focus();
        }, 120);
    }, []);

    const navigateToQueueIndex = useCallback(
        (targetIndex: number) => {
            const list = filteredCustomersRef.current;
            if (list.length === 0) return;
            const bounded = Math.min(Math.max(0, targetIndex), list.length - 1);
            const target = list[bounded];
            if (!target) return;

            if (navTimerRef.current !== null) {
                window.clearTimeout(navTimerRef.current);
            }
            setIsAnimating(true);
            navTimerRef.current = window.setTimeout(() => {
                setActiveCustomerId(target.id);
                setCurrentIndex(bounded);
                if (requestedCustomerId && requestedCustomerId !== target.id) {
                    const nextParams = new URLSearchParams(searchParams);
                    nextParams.set('customerId', target.id);
                    hydratedCustomerParamRef.current = target.id;
                    setSearchParams(nextParams, { replace: true });
                }
                setIsAnimating(false);
                navTimerRef.current = null;
            }, 150);
        },
        [requestedCustomerId, searchParams, setSearchParams],
    );

    const handleNext = useCallback(() => {
        if (resolvedIndex >= filteredCustomers.length - 1) return;
        let nextIdx = resolvedIndex + 1;
        if (skipCalledToday && callSession?.calledTodayIds.length) {
            const calledSet = new Set(callSession.calledTodayIds);
            while (nextIdx < filteredCustomers.length && calledSet.has(filteredCustomers[nextIdx].id)) {
                nextIdx += 1;
            }
            if (nextIdx >= filteredCustomers.length) {
                addToast('All remaining partners in this queue are already called today.', 'info');
                nextIdx = filteredCustomers.length - 1;
            }
        }
        navigateToQueueIndex(nextIdx);
    }, [filteredCustomers, resolvedIndex, skipCalledToday, callSession, addToast, navigateToQueueIndex]);

    const handlePrevious = useCallback(() => {
        if (resolvedIndex <= 0) return;
        navigateToQueueIndex(resolvedIndex - 1);
    }, [resolvedIndex, navigateToQueueIndex]);

    const handleBackToFirst = useCallback(() => {
        restartSession({
            tier: selectedTier,
            state: selectedState,
            district: selectedDistrict,
        });
        setResumeBanner(null);
        navigateToQueueIndex(0);
    }, [navigateToQueueIndex, restartSession, selectedTier, selectedState, selectedDistrict]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLTextAreaElement ||
                e.target instanceof HTMLSelectElement
            ) {
                return;
            }
            if (e.key === 'ArrowRight') handleNext();
            else if (e.key === 'ArrowLeft') handlePrevious();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleNext, handlePrevious]);

    const handleExit = () => navigate('/dashboard');

    const handleTierChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedTier(e.target.value);
        setActiveCustomerId(null);
        setCurrentIndex(0);
    };

    const handleCreateTask = () => {
        if (!currentCustomer) return;
        openSmartTaskModal({
            linkType: 'customer',
            customerId: currentCustomer.id,
            customerName: currentCustomer.firmName || currentCustomer.name,
            workspace: 'partner_crm',
        });
    };

    const handleWhatsApp = () => {
        if (!currentCustomer) return;
        setTemplateSlugOverride(undefined);
        setTemplateBodyOverride(undefined);
        setTemplateChannel('WhatsApp');
    };

    const handleEmail = () => {
        if (!currentCustomer) return;
        setTemplateSlugOverride(undefined);
        setTemplateBodyOverride(undefined);
        setTemplateChannel('Email');
    };

    const handleRemindUnpaidBill = (bill: UnpaidBillDetail) => {
        if (!currentCustomer) return;
        const owner = extractOwnerTag(currentCustomer.tags) || 'Madrosc Team';
        setTemplateSlugOverride('overdue-reminder');
        setTemplateBodyOverride(
            `Namaste ${currentCustomer.personName || currentCustomer.firmName}, this is ${owner} from Madrosc Pharma. Gentle reminder for overdue Invoice ${bill.invoiceNo} dated ${formatDisplayDate(bill.date)} (${bill.ageDays} days old) with open balance ${formatINR(bill.unpaidAmount)}. Please share NEFT/UPI UTR details today.`,
        );
        setTemplateChannel('WhatsApp');
    };

    const handleCallNow = () => {
        const phoneToUse = currentCustomer?.contact || currentCustomer?.phone;
        if (phoneToUse) {
            if (callState === 'ready') {
                setCallState('live');
            }
            if (currentCustomer) {
                void addRemark(
                    currentCustomer.id,
                    formatActivityRemark({
                        channel: 'Call',
                        outcome: 'Sent',
                        execName: extractOwnerTag(currentCustomer.tags),
                        body: `Dialed ${phoneToUse} from Call Mode`,
                    }),
                ).catch(() => {});
            }
            window.location.href = `tel:${phoneToUse}`;
        } else {
            addToast('No phone number available for this customer.', 'error');
        }
    };

    const handleWrapUpCall = () => {
        setCallState('wrapup');
        remarkTextareaRef.current?.focus();
    };

    const handleResetTimer = () => {
        setCallState('ready');
        setCallDuration(0);
    };

    const handleChangeOwner = async (nextOwner: string | null) => {
        if (!currentCustomer) return;
        try {
            const nextTags = upsertStructuredTag(currentCustomer.tags, 'Owner:', nextOwner);
            await updateCustomer(currentCustomer.id, { tags: nextTags });
            addToast(
                nextOwner
                    ? `Assigned ${currentCustomer.firmName || currentCustomer.name} to ${nextOwner}`
                    : `Moved ${currentCustomer.firmName || currentCustomer.name} to Unassigned`,
                'success',
            );
        } catch (err: any) {
            addToast(err?.message || 'Failed to update executive owner', 'error');
        }
    };

    const handleReturnFromDetour = useCallback(() => {
        const ctx = readCallDetourContext();
        clearCallDetourContext();
        if (ctx?.returnUrl) {
            navigate(ctx.returnUrl);
        }
    }, [navigate]);

    const handleNoteSaved = () => {
        setCallState('ready');
        setCallDuration(0);
        if (activeDetour) {
            const returnLabel = activeDetour.returnLabel;
            const returnUrl = activeDetour.returnUrl;
            clearCallDetourContext();
            addToast(`Callback saved · Back to ${returnLabel}`, 'success');
            navigate(returnUrl);
            return;
        }
        if (currentCustomer) {
            markCalled({
                entityId: currentCustomer.id,
                entityName: currentCustomer.firmName || currentCustomer.name,
                index: resolvedIndex,
                activeFilters: {
                    tier: selectedTier,
                    state: selectedState,
                    district: selectedDistrict,
                },
            });
        }
        if (autoAdvance && resolvedIndex < filteredCustomers.length - 1) {
            handleNext();
        }
    };

    const customerQuotes = useMemo(
        () => (currentCustomer ? quotes.filter((q) => q.customerId === currentCustomer.id) : []),
        [quotes, currentCustomer],
    );

    const handleAddToQuote = useCallback(
        (product: Product, slab: SlabRule) => {
            setQuoteLines((prev) => {
                const existing = prev.find((l) => l.product.id === product.id);
                if (existing) {
                    return prev.map((l) =>
                        l.product.id === product.id ? { ...l, qty: l.qty + 10 } : l,
                    );
                }
                return [...prev, { product, qty: 20, slab }];
            });
            addToast(`Added ${product.brandName} to Live Call Quote Tray`, 'info');
        },
        [addToast],
    );

    const buildQuoteItems = (): QuoteItem[] =>
        quoteLines.map((line) => {
            const ptr = Number(line.product.purchaseRate) || 0;
            const gstPct = Number(line.product.gstPercentage ?? 12);
            const sub = line.qty * ptr;
            const gstAmount = Math.round(sub * (gstPct / 100) * 100) / 100;
            return {
                productId: line.product.id.startsWith('virt-') ? null : line.product.id,
                brandName: line.product.brandName,
                packing: line.product.packing,
                quantity: line.qty,
                freeSchemeUnits: computeFreeStrips(line.qty, line.slab),
                ptrRate: ptr,
                gstPercentage: gstPct,
                gstAmount,
                lineTotal: Math.round((sub + gstAmount) * 100) / 100,
            };
        });

    const handleSendQuoteWhatsApp = async () => {
        if (!currentCustomer || quoteLines.length === 0 || isSendingQuoteWa) return;
        setIsSendingQuoteWa(true);
        const owner = extractOwnerTag(currentCustomer.tags);
        let subtotal = 0;
        let gst = 0;

        const linesText = quoteLines
            .map((l) => {
                const ptr = Number(l.product.purchaseRate) || 0;
                const gstPct = Number(l.product.gstPercentage ?? 12);
                const free = computeFreeStrips(l.qty, l.slab);
                const sub = l.qty * ptr;
                subtotal += sub;
                gst += sub * (gstPct / 100);
                return `• ${l.product.brandName} (${l.product.packing || '10x10'}): ${l.qty} Boxes${
                    free > 0 ? ` + ${free} Free` : ''
                } @ Rate ₹${ptr} [${l.slab}] = ${formatINR(Math.round(sub))}`;
            })
            .join('\n');

        const netTotal = Math.round(subtotal + gst);
        const msg = `*MADROSC PHARMA QUOTATION*\nParty: ${
            currentCustomer.firmName || currentCustomer.name
        }\n\n${linesText}\n\nSubtotal: ${formatINR(Math.round(subtotal))}\nGST: ${formatINR(
            Math.round(gst),
        )}\n*Net Payable: ${formatINR(netTotal)}*\n\nReply OK to confirm dispatch.`;

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(msg).catch(() => {});
            }

            const phone = currentCustomer.contact || currentCustomer.phone || '';
            const waUrl = phone ? buildWhatsAppUrl(phone, msg) : null;
            if (waUrl) {
                window.open(waUrl, '_blank', 'noopener,noreferrer');
            }

            const skuSummary = quoteLines
                .map((l) => `${l.product.brandName} x${l.qty} (${l.slab})`)
                .join(', ');
            await addRemark(
                currentCustomer.id,
                formatActivityRemark({
                    channel: 'WhatsApp',
                    outcome: 'QuoteSent',
                    execName: owner,
                    body: `Sent WhatsApp quote (${quoteLines.length} SKUs: ${skuSummary} · Net ${formatINR(netTotal)})`,
                }),
            );

            addToast(
                waUrl
                    ? 'WhatsApp quote opened, copied & logged to Interaction History!'
                    : 'WhatsApp quote copied & logged to Interaction History!',
                'success',
            );
        } catch (err: any) {
            addToast(err?.message || 'Failed to send WhatsApp quote', 'error');
        } finally {
            setIsSendingQuoteWa(false);
        }
    };

    const handleSaveDraftOrder = async () => {
        if (!currentCustomer || quoteLines.length === 0 || isSavingQuote) return;
        setIsSavingQuote(true);
        const owner = extractOwnerTag(currentCustomer.tags);
        try {
            const saved = await saveQuote({
                customerId: currentCustomer.id,
                createdByExec: owner,
                status: 'Draft',
                notes: 'In-call quote punched via Call Mode Live Quote Tray',
                items: buildQuoteItems(),
            });
            setQuoteLines([]);
            addToast(`Saved Draft Order ${saved.quoteNo} (${formatINR(saved.totalAmount)})`, 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to save draft order', 'error');
        } finally {
            setIsSavingQuote(false);
        }
    };

    const handleMargExport = async (quoteObj: Quote) => {
        if (!currentCustomer) return;
        exportQuoteForMargErpCsv(quoteObj, currentCustomer);
        if (quoteObj.status !== 'Exported' && quoteObj.status !== 'Cancelled') {
            try {
                await updateQuoteStatus(quoteObj.id, 'Exported');
            } catch {
                // Non-blocking export status update
            }
        }
        addToast(`Exported ${quoteObj.quoteNo} for Marg ERP`, 'success');
    };

    if ((loading && customers.length === 0) || (!currentCustomer && filteredCustomers.length > 0)) {
        return (
            <div className="fixed inset-0 lg:left-[var(--crm-sidebar-w,15rem)] z-40 flex items-center justify-center bg-background text-muted-foreground">
                Loading Call Mode cockpit…
            </div>
        );
    }

    if (filteredCustomers.length === 0) {
        return (
            <div className="fixed inset-0 lg:left-[var(--crm-sidebar-w,15rem)] z-40 flex items-center justify-center bg-background text-foreground p-6">
                <div className="rounded-xl border border-border bg-card p-8 text-center max-w-md shadow-xl">
                    <h2 className="text-xl font-bold text-foreground mb-2">No Partners in Queue</h2>
                    <p className="text-sm text-muted-foreground mb-5">
                        No franchise partners match the selected filter ({QUEUE_LABELS[selectedTier] || selectedTier}).
                    </p>
                    <button
                        type="button"
                        onClick={() => setSelectedTier('All')}
                        className="rounded-lg bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 cursor-pointer"
                    >
                        Reset to Overdue &amp; Reorder Queue
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 lg:left-[var(--crm-sidebar-w,15rem)] z-40 flex flex-col overflow-hidden bg-background text-foreground font-sans transition-[left] duration-200">
            <CallModeHeader
                currentIndex={resolvedIndex}
                totalCustomers={filteredCustomers.length}
                currentCustomer={currentCustomer}
                selectedTier={selectedTier}
                queueLabel={QUEUE_LABELS[selectedTier] || selectedTier}
                availableOwners={availableOwners}
                onChangeOwner={handleChangeOwner}
                callDuration={callDuration}
                callState={callState}
                onStartCall={() => setCallState('live')}
                onWrapUpCall={handleWrapUpCall}
                onResetTimer={handleResetTimer}
                handleExit={handleExit}
                handlePrevious={handlePrevious}
                handleNext={handleNext}
                handleTierChange={handleTierChange}
                selectedState={selectedState}
                selectedDistrict={selectedDistrict}
                stateOptions={stateOptions}
                districtOptions={districtOptions}
                onStateChange={handleStateFilterChange}
                onDistrictChange={handleDistrictFilterChange}
                handleCreateTask={handleCreateTask}
                onOpenSearch={openCommandPalette}
                onOpenTasks={() => currentCustomer && openDetailModal(currentCustomer, 'tasks')}
                onToggleAiAssistant={() =>
                    window.dispatchEvent(new CustomEvent(AI_ASSISTANT_TOGGLE_EVENT))
                }
            />

            {/* Single Smooth Scroll Canvas (Eliminates Cramped Inner Mini-Scrollbars on 1366×768) */}
            <main
                ref={mainScrollRef}
                onScroll={(e) => handlePaneScroll('main', e.currentTarget.scrollTop)}
                className="flex-1 flex flex-col gap-2.5 overflow-y-auto px-3.5 py-2.5 md:px-5"
            >
                {activeDetour && (
                    <div className="mx-auto flex w-full max-w-[1680px] shrink-0 items-center justify-between gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-[#FEF3C7] dark:bg-amber-950/45 px-3 py-1.5 text-[11.5px] font-medium text-[#78350F] dark:text-amber-200 shadow-xs">
                        <span className="truncate">
                            <strong>Callback Detour:</strong> Saving this remark will automatically return you to{' '}
                            <strong>{activeDetour.returnLabel}</strong> (your previous position is protected).
                        </span>
                        <button
                            type="button"
                            onClick={handleReturnFromDetour}
                            className="shrink-0 rounded-md border border-amber-400/80 dark:border-amber-600 bg-white dark:bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-[#78350F] dark:text-amber-200 hover:bg-amber-50 cursor-pointer whitespace-nowrap"
                        >
                            ← Return Now
                        </button>
                    </div>
                )}

                {resumeBanner && !resumeBanner.dismissed && !activeDetour && (
                    <div className="mx-auto flex w-full max-w-[1680px] shrink-0 items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-border bg-white/95 dark:bg-card px-3 py-1 text-[11px] text-slate-700 dark:text-slate-200 shadow-xs">
                        <span className="truncate font-medium">
                            <span className="mr-1.5 inline-block size-1.5 rounded-full bg-emerald-500 align-middle" />
                            {resumeBanner.text}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                            <label className="inline-flex items-center gap-1 font-medium cursor-pointer select-none whitespace-nowrap">
                                <input
                                    type="checkbox"
                                    checked={skipCalledToday}
                                    onChange={(e) => setSkipCalledToday(e.target.checked)}
                                    className="size-3 rounded border-slate-300 text-emerald-600"
                                />
                                Skip ({calledTodayCount})
                            </label>
                            <button
                                type="button"
                                onClick={handleBackToFirst}
                                title="Restart from #1"
                                className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10.5px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                            >
                                <RotateCcw className="h-2.5 w-2.5" />
                                #1
                            </button>
                            <button
                                type="button"
                                aria-label="Dismiss resume chip"
                                onClick={() => setResumeBanner((prev) => (prev ? { ...prev, dismissed: true } : null))}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted cursor-pointer"
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </div>
                    </div>
                )}

                {currentCustomer && partnerMeta && partnerLedger && partnerTrajectory && (
                    <div
                        ref={heroWrapperRef}
                        className={`sticky top-0 z-20 -mx-1 px-1 transition-all duration-200 shrink-0 ${
                            isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                        }`}
                    >
                        <CallModeHeroBanner
                            currentIndex={resolvedIndex}
                            totalCustomers={filteredCustomers.length}
                            customer={currentCustomer}
                            partnerMeta={partnerMeta}
                            partnerLedger={partnerLedger}
                            customerRemarks={customerRemarks}
                            pinnedRemarks={pinnedRemarks}
                            onUnpinRemark={(id) => void handleTogglePinRemark(id)}
                            onJumpToActivity={() => setActiveTab('activity')}
                            onOpenTransportEditor={handleOpenTransportEditor}
                            cohort={partnerTrajectory.cohort}
                            hasCreditHold={hasCreditHold}
                            isCompact={isHeroCompact}
                            onEmail={handleEmail}
                            onWhatsApp={handleWhatsApp}
                            onCallNow={handleCallNow}
                            onGenerateProforma={() =>
                                navigate(`/proforma?customerId=${currentCustomer.id}`)
                            }
                            pendingProformaCount={customerProformaMetrics.openCount}
                            onOpenLedger={() =>
                                navigate(`/ledger/${currentCustomer.id}`)
                            }
                        />
                    </div>
                )}

                {/* 3-Tab Workspace Switcher */}
                <div className="mx-auto w-full max-w-[1680px] shrink-0">
                    <div
                        role="tablist"
                        aria-label="Call Mode workspace sections"
                        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card/90 p-1 shadow-xs"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'overview'}
                            onClick={() => setActiveTab('overview')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'overview'
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                        >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            Account overview
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'billing-history'}
                            onClick={() => setActiveTab('billing-history')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'billing-history'
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                        >
                            <Package className="h-3.5 w-3.5" />
                            Product Billing History
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'activity'}
                            onClick={() => setActiveTab('activity')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'activity'
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                        >
                            <PhoneCall className="h-3.5 w-3.5" />
                            Activity &amp; call log
                            <span
                                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                                    activeTab === 'activity'
                                        ? 'bg-white/20 text-white'
                                        : 'bg-muted text-foreground'
                                }`}
                            >
                                {customerRemarks.length + customerInvoices.length + customerPayments.length}
                            </span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'proformas'}
                            onClick={() => setActiveTab('proformas')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'proformas'
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            Proformas
                            {(customerProformaMetrics.openCount > 0 || customerProformas.length > 0) && (
                                <span
                                    title={
                                        customerProformaMetrics.openCount > 0
                                            ? `${customerProformaMetrics.openCount} pending proforma(s)`
                                            : `${customerProformas.length} proforma(s)`
                                    }
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                                        customerProformaMetrics.openCount > 0
                                            ? activeTab === 'proformas'
                                                ? 'bg-amber-400 text-slate-950'
                                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                            : activeTab === 'proformas'
                                                ? 'bg-white/20 text-white'
                                                : 'bg-muted text-foreground'
                                    }`}
                                >
                                    {customerProformaMetrics.openCount > 0
                                        ? `${customerProformaMetrics.openCount} pending`
                                        : customerProformas.length}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'territory'}
                            onClick={() => setActiveTab('territory')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'territory'
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                        >
                            <MapPin className="h-3.5 w-3.5" />
                            Territory context
                            <span
                                className={`hidden sm:inline rounded-full px-1.5 py-0.2 text-[10px] font-medium ${
                                    activeTab === 'territory'
                                        ? 'bg-white/20 text-white'
                                        : 'bg-muted text-muted-foreground'
                                }`}
                            >
                                {normalizeTerritoryPart(currentCustomer.district) ||
                                    normalizeTerritoryPart(currentCustomer.state) ||
                                    'India'}
                            </span>
                        </button>
                    </div>
                </div>

                {activeTab === 'overview' && (
                    <div className="mx-auto w-full max-w-[1680px] space-y-3.5 pb-6">
                        {currentCustomer && customerProformaMetrics.openCount > 0 && (
                            <PendingProformaCalloutBar
                                workspaceMode="partner_crm"
                                proformas={customerProformas}
                                onView={(pf) => setAlterationState({ proforma: pf, subPane: 'preview' })}
                                onModify={handleModifyProforma}
                                onDownloadPdf={handleDownloadProformaPdf}
                                onCancel={(pf) => setAlterationState({ proforma: pf, subPane: 'cancel' })}
                                onOpenAllTab={() => setActiveTab('proformas')}
                            />
                        )}
                        <div
                            className={`grid w-full grid-cols-1 gap-4 xl:grid-cols-[minmax(310px,31%)_minmax(0,1fr)] items-start transition-all duration-200 ${
                                isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                            }`}
                        >
                        {/* Left Column (31%): Natural Flowing Dossier (No Trapped Inner Scrollbars) */}
                        <div ref={leftScrollRef} className="min-w-0">
                            <CallModeLeftColumn
                                customer={currentCustomer}
                                customerSales={customerSales}
                                customerInvoices={customerInvoices}
                                customerPayments={customerPayments}
                                customerRemarks={customerRemarks}
                                customerTasks={customerTasks}
                                onOpenFullProfile={() => openDetailModal(currentCustomer, 'overview')}
                                onOpenInvoiceScan={() => setIsInvoiceModalOpen(true)}
                                onQuickPitchDivision={(division) =>
                                    jumpToCallLog(`Untapped Division Cross-Sell Pitch (${division}): `)
                                }
                                onRemindUnpaidBill={handleRemindUnpaidBill}
                                transportEditTrigger={transportEditTrigger}
                            />
                        </div>

                        {/* Right-Center Wide Stage (69%): Responsive Grid Without Cramping */}
                        <div ref={rightScrollRef} className="flex min-w-0 flex-col gap-3.5">
                            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                                <AverageSaleMiniChartCard
                                    customerSales={customerSales}
                                    customerInvoices={customerInvoices}
                                />
                                <FyGiftSlabSimulatorCard
                                    customer={currentCustomer}
                                    customerSales={customerSales}
                                    customerInvoices={customerInvoices}
                                />
                            </div>

                            <SalesPerformanceChart
                                customer={currentCustomer}
                                customerSales={customerSales}
                                customerPayments={customerPayments}
                                onLogZeroOrderGap={(periodLabel) =>
                                    jumpToCallLog(`Zero-Order Gap Review (${periodLabel}): `)
                                }
                            />

                            <ProductIntelligenceGrid
                                customer={currentCustomer}
                                customerInvoices={customerInvoices}
                                customerSales={customerSales}
                                quoteLines={quoteLines}
                                savedQuoteCount={customerQuotes.length}
                                onAddToQuote={handleAddToQuote}
                                onOpenQuoteDrawer={() => setIsQuoteDrawerOpen(true)}
                            />

                            <div id="call-mode-execution-row" ref={executionRowRef}>
                                <CallModeRightColumn
                                    customer={currentCustomer}
                                    customerRemarks={customerRemarks}
                                    pinnedRemarkIds={pinnedRemarkIds}
                                    pinnedRemarks={pinnedRemarks}
                                    onTogglePinRemark={(id) => void handleTogglePinRemark(id)}
                                    customerInvoices={customerInvoices}
                                    customerPayments={customerPayments}
                                    remarkText={remarkText}
                                    setRemarkText={setRemarkText}
                                    callDuration={callDuration}
                                    textareaRef={remarkTextareaRef}
                                    onNoteSaved={handleNoteSaved}
                                    variant="compact"
                                    onOpenFullActivityTab={() => setActiveTab('activity')}
                                />
                            </div>
                        </div>
                    </div>
                    </div>
                )}

                {activeTab === 'proformas' && currentCustomer && (
                    <div className="mx-auto w-full max-w-[1680px] pb-6">
                        <CallModeProformasPanel
                            workspaceMode="partner_crm"
                            entityName={currentCustomer.firmName || currentCustomer.name}
                            proformas={customerProformas}
                            onCreateNew={() => navigate(`/proforma?customerId=${currentCustomer.id}`)}
                            onView={(pf) => setAlterationState({ proforma: pf, subPane: 'preview' })}
                            onModify={handleModifyProforma}
                            onDownloadPdf={handleDownloadProformaPdf}
                            onCancel={(pf) => setAlterationState({ proforma: pf, subPane: 'cancel' })}
                            onOpenHub={(pf) => setAlterationState({ proforma: pf, subPane: 'hub' })}
                        />
                    </div>
                )}

                {activeTab === 'billing-history' && (
                    <div className="pb-6">
                        <ProductBillingHistoryTab
                            customer={currentCustomer}
                            customerInvoices={customerInvoices}
                        />
                    </div>
                )}

                {activeTab === 'activity' && (
                    <div ref={executionRowRef} className="pb-6">
                        <CallModeRightColumn
                            customer={currentCustomer}
                            customerRemarks={customerRemarks}
                            pinnedRemarkIds={pinnedRemarkIds}
                            pinnedRemarks={pinnedRemarks}
                            onTogglePinRemark={(id) => void handleTogglePinRemark(id)}
                            customerInvoices={customerInvoices}
                            customerPayments={customerPayments}
                            remarkText={remarkText}
                            setRemarkText={setRemarkText}
                            callDuration={callDuration}
                            textareaRef={remarkTextareaRef}
                            onNoteSaved={handleNoteSaved}
                            variant="full"
                        />
                    </div>
                )}

                {activeTab === 'territory' && (
                    <div className="mx-auto w-full max-w-[1680px] pb-6">
                        <LocalAreaPulseCard
                            customerId={currentCustomer.id}
                            city={partnerMeta?.city}
                            district={normalizeTerritoryPart(currentCustomer.district)}
                            state={normalizeTerritoryPart(currentCustomer.state)}
                            pincode={partnerMeta?.pincode}
                            latitude={currentCustomer.latitude}
                            longitude={currentCustomer.longitude}
                        />
                    </div>
                )}
            </main>

            <LiveCallQuoteTray
                quoteLines={quoteLines}
                savedQuoteCount={customerQuotes.length}
                isSending={isSendingQuoteWa}
                onChangeQty={(productId, qty) =>
                    setQuoteLines((prev) =>
                        prev.map((l) => (l.product.id === productId ? { ...l, qty } : l)),
                    )
                }
                onChangeSlab={(productId, slab) =>
                    setQuoteLines((prev) =>
                        prev.map((l) => (l.product.id === productId ? { ...l, slab } : l)),
                    )
                }
                onRemoveLine={(productId) =>
                    setQuoteLines((prev) => prev.filter((l) => l.product.id !== productId))
                }
                onClearQuote={() => setQuoteLines([])}
                onSendQuoteWhatsApp={handleSendQuoteWhatsApp}
                onOpenFullDrawer={() => setIsQuoteDrawerOpen(true)}
            />

            <CustomerNavigator
                currentIndex={resolvedIndex}
                totalCustomers={filteredCustomers.length}
                autoAdvance={autoAdvance}
                onToggleAutoAdvance={() => setAutoAdvance((prev) => !prev)}
                handlePrevious={handlePrevious}
                handleNext={handleNext}
                onBackToFirst={handleBackToFirst}
                onReturnToDashboard={handleExit}
            />

            {/* Slide-Over In-Call Quote & Marg ERP Drawer */}
            {currentCustomer && (
                <InCallQuoteDrawer
                    isOpen={isQuoteDrawerOpen}
                    onClose={() => setIsQuoteDrawerOpen(false)}
                    customer={currentCustomer}
                    quoteLines={quoteLines}
                    customerQuotes={customerQuotes}
                    userRole={userRole}
                    userEmail={user?.email}
                    isSaving={isSavingQuote}
                    onChangeQty={(productId, qty) =>
                        setQuoteLines((prev) =>
                            prev.map((l) => (l.product.id === productId ? { ...l, qty } : l)),
                        )
                    }
                    onChangeSlab={(productId, slab) =>
                        setQuoteLines((prev) =>
                            prev.map((l) => (l.product.id === productId ? { ...l, slab } : l)),
                        )
                    }
                    onRemoveLine={(productId) =>
                        setQuoteLines((prev) => prev.filter((l) => l.product.id !== productId))
                    }
                    onCopyWhatsAppQuote={handleSendQuoteWhatsApp}
                    onSaveDraftOrder={handleSaveDraftOrder}
                    onApproveQuote={(quoteId) =>
                        void updateQuoteStatus(quoteId, 'Approved', user?.email || 'Admin').then(() =>
                            addToast('Quote approved', 'success'),
                        )
                    }
                    onExportMargCsv={handleMargExport}
                />
            )}

            {/* AI Invoice Scanner Modal */}
            <InvoiceUploadModal
                isOpen={isInvoiceModalOpen}
                onClose={() => setIsInvoiceModalOpen(false)}
                customerId={currentCustomer?.id || ''}
            />

            {/* Pre-Built WhatsApp & Email Template Dispatch Modal */}
            {currentCustomer && (
                <TemplateDispatchModal
                    isOpen={templateChannel !== null}
                    channel={templateChannel || 'WhatsApp'}
                    customer={currentCustomer}
                    customerInvoices={customerInvoices}
                    initialTemplateSlug={templateSlugOverride}
                    initialBodyOverride={templateBodyOverride}
                    onClose={() => {
                        setTemplateChannel(null);
                        setTemplateSlugOverride(undefined);
                        setTemplateBodyOverride(undefined);
                    }}
                />
            )}

            {/* Proforma View / Modify / Export / Cancel / Convert Hub */}
            <ProformaAlterationModal
                workspaceMode="partner_crm"
                proforma={alterationState?.proforma || null}
                initialSubPane={alterationState?.subPane || 'hub'}
                company={company}
                isSuperAdmin={isSuperAdmin}
                onClose={() => setAlterationState(null)}
                onModify={handleModifyProforma}
                onDuplicateSameParty={(pf) => {
                    setAlterationState(null);
                    navigate(
                        `/proforma?customerId=${pf.customerId || currentCustomer?.id || ''}&proformaId=${pf.id}&clone=1`,
                    );
                }}
                onDuplicateDifferentParty={(pf) => {
                    setAlterationState(null);
                    navigate(`/proforma?proformaId=${pf.id}&clone=1`);
                    addToast('Proforma cloned — click the party header to pick a different client.', 'info');
                }}
                onDownloadPdf={handleDownloadProformaPdf}
                onExportExcel={async (pf) => {
                    try {
                        await exportPartnerProformaXlsx(pf, company);
                        addToast('Excel proforma downloaded.', 'success');
                    } catch {
                        addToast('Could not generate Excel file.', 'error');
                    }
                }}
                onShareWhatsApp={async (pf) => {
                    try {
                        const text = buildPartnerWhatsAppText(pf, company);
                        await navigator.clipboard.writeText(text);
                        addToast('WhatsApp quote copied (Rate & MRP only).', 'success');
                    } catch {
                        addToast('Clipboard permission denied.', 'error');
                    }
                }}
                onOpenConvertToSale={(pf) => {
                    setAlterationState(null);
                    setConvertPiTarget(pf);
                }}
                onOpenPartyLedger={(customerId) => {
                    setAlterationState(null);
                    navigate(`/ledger/${customerId}`);
                }}
                onMarkConverted={async (pf, billNo) => {
                    const updated = await markLeadProformaConverted(pf.id, billNo);
                    setAlterationState({ proforma: updated, subPane: 'hub' });
                    if (!isDemoMode) {
                        void logCrmActivity({
                            workspace: 'partner_crm',
                            actionType: 'proforma_generated',
                            entityType: 'proforma',
                            entityId: updated.id,
                            entityName: updated.billToFirm,
                            districtState: getProformaTerritoryFromRecord(updated),
                            outcome: `Converted (${billNo})`,
                            summaryText: `${updated.proformaNumber} converted to Marg Bill ${billNo}`,
                            metadata: { amount_inr: updated.grandTotal, marg_bill_no: billNo },
                        }).catch(() => {});
                    }
                    addToast(`Marked ${updated.proformaNumber} converted (#${billNo})`, 'success');
                }}
                onCancelProforma={async (pf, reason) => {
                    const updated = await cancelLeadProforma(pf.id, reason);
                    setAlterationState({ proforma: updated, subPane: 'hub' });
                    addToast(`Cancelled ${updated.proformaNumber} (number preserved for audit)`, 'info');
                }}
                onDeletePermanent={async (pf) => {
                    await purgeLeadProforma(pf.id);
                    setAlterationState(null);
                    addToast(`Permanently deleted ${pf.proformaNumber}`, 'success');
                }}
            />

            <ConvertPiToSaleModal
                isOpen={Boolean(convertPiTarget)}
                proforma={convertPiTarget}
                onClose={() => setConvertPiTarget(null)}
                onConfirm={async (params) => {
                    const res = await convertPartnerProformaToSale(params);
                    addToast(
                        `Converted ${res.proformaNo || 'PI'} to Sale · Booked to Party Ledger`,
                        'success',
                    );
                    return res;
                }}
                onOpenPartyLedger={(customerId) => {
                    setConvertPiTarget(null);
                    navigate(`/ledger/${customerId}`);
                }}
            />
        </div>
    );
};

export default CallMode;
