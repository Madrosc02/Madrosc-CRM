import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { AI_ASSISTANT_TOGGLE_EVENT } from './ai/AIChatAssistant';
import { CallModeHeader, type CallTimerState } from './call-mode/CallModeHeader';
import { CallModeHeroBanner } from './call-mode/CallModeHeroBanner';
import { CallModeLeftColumn } from './call-mode/CallModeLeftColumn';
import { LocalAreaPulseCard } from './call-mode/LocalAreaPulseCard';
import { SalesPerformanceChart } from './call-mode/SalesPerformanceChart';
import { ProductIntelligenceGrid } from './call-mode/ProductIntelligenceGrid';
import { SmartCrossSellPitchPanel } from './call-mode/SmartCrossSellPitchPanel';
import { CallModeRightColumn } from './call-mode/CallModeRightColumn';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { TemplateDispatchModal } from './call-mode/TemplateDispatchModal';
import { ProductOmniSearchBar } from './products/ProductOmniSearchBar';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { computePartnerLedger, type UnpaidBillDetail } from '../lib/partnerLedger';
import { computePartnerTrajectory } from '../lib/partnerTrajectory';
import {
    extractPartnerMeta,
    getAvailableExecutives,
    normalizeTerritoryPart,
    upsertStructuredTag,
} from '../lib/partnerMetadata';
import { formatDisplayDate, formatINR } from './crm-dashboard/format';
import {
    buildStateFilterOptions,
    indianStatesAndDistricts,
    resolveMasterStateName,
} from '../data/indianStatesAndDistricts';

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
        addRemark,
        updateCustomer,
        openAddTaskModal,
        openDetailModal,
        openCommandPalette,
        openPartnerQuickModal,
    } = useApp();
    const { addToast } = useToast();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const requestedCustomerId = searchParams.get('customerId');
    const requestedPitchSkus = searchParams.get('pitchSkus');

    const [currentIndex, setCurrentIndex] = useState(0);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [selectedState, setSelectedState] = useState<string>('All');
    const [selectedDistrict, setSelectedDistrict] = useState<string>('All');
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [templateChannel, setTemplateChannel] = useState<'WhatsApp' | 'Email' | null>(null);
    const [templateSlugOverride, setTemplateSlugOverride] = useState<string | undefined>(undefined);
    const [templateBodyOverride, setTemplateBodyOverride] = useState<string | undefined>(undefined);
    const [remarkText, setRemarkText] = useState('');
    const [isHeroCompact, setIsHeroCompact] = useState(false);

    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);
    const stateOptions = useMemo(() => buildStateFilterOptions(customers), [customers]);
    const districtOptions = useMemo(
        () => (selectedState === 'All' ? [] : indianStatesAndDistricts[selectedState] || []),
        [selectedState]
    );

    const handleStateFilterChange = (nextState: string) => {
        setSelectedState(nextState);
        setSelectedDistrict('All');
        setCurrentIndex(0);
    };

    const handleDistrictFilterChange = (nextDistrict: string) => {
        setSelectedDistrict(nextDistrict);
        setCurrentIndex(0);
    };

    const [callState, setCallState] = useState<CallTimerState>('ready');
    const [callDuration, setCallDuration] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);

    const mainScrollRef = useRef<HTMLElement>(null);
    const leftScrollRef = useRef<HTMLDivElement>(null);
    const rightScrollRef = useRef<HTMLDivElement>(null);
    const scrollPositionsRef = useRef({ left: 0, right: 0, main: 0 });
    const executionRowRef = useRef<HTMLDivElement>(null);
    const remarkTextareaRef = useRef<HTMLTextAreaElement>(null);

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

    useEffect(() => {
        if (requestedCustomerId && filteredCustomers.length > 0) {
            const idx = filteredCustomers.findIndex((c) => c.id === requestedCustomerId);
            if (idx >= 0) {
                setCurrentIndex(idx);
            }
        }
    }, [requestedCustomerId, filteredCustomers]);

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

    useEffect(() => {
        if (filteredCustomers.length > 0 && currentIndex >= filteredCustomers.length) {
            setCurrentIndex(filteredCustomers.length - 1);
        }
    }, [filteredCustomers.length, currentIndex]);

    const currentCustomer = filteredCustomers[currentIndex];
    const partnerMeta = useMemo(
        () => (currentCustomer ? extractPartnerMeta(currentCustomer) : null),
        [currentCustomer],
    );

    // Reset timer & independent scroll panes when active partner switches
    useEffect(() => {
        setCallState('ready');
        setCallDuration(0);
        scrollPositionsRef.current = { left: 0, right: 0, main: 0 };
        setIsHeroCompact(false);
        mainScrollRef.current?.scrollTo({ top: 0 });
        leftScrollRef.current?.scrollTo({ top: 0 });
        rightScrollRef.current?.scrollTo({ top: 0 });
    }, [currentCustomer?.id]);

    const handlePaneScroll = useCallback((pane: 'left' | 'right' | 'main', top: number) => {
        scrollPositionsRef.current[pane] = top;
        const maxTop = Math.max(
            scrollPositionsRef.current.left,
            scrollPositionsRef.current.right,
            scrollPositionsRef.current.main,
        );
        setIsHeroCompact((prev) => {
            if (!prev && maxTop > 72) return true;
            if (prev && maxTop <= 20) return false;
            return prev;
        });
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
        executionRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
            remarkTextareaRef.current?.focus();
        }, 280);
    }, []);

    const handleNext = useCallback(() => {
        if (isAnimating || currentIndex >= filteredCustomers.length - 1) return;
        setIsAnimating(true);
        setTimeout(() => {
            setCurrentIndex((prev) => (prev < filteredCustomers.length - 1 ? prev + 1 : prev));
            setIsAnimating(false);
        }, 200);
    }, [filteredCustomers.length, currentIndex, isAnimating]);

    const handlePrevious = useCallback(() => {
        if (isAnimating || currentIndex <= 0) return;
        setIsAnimating(true);
        setTimeout(() => {
            setCurrentIndex((prev) => (prev > 0 ? prev - 1 : prev));
            setIsAnimating(false);
        }, 200);
    }, [currentIndex, isAnimating]);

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
        setCurrentIndex(0);
    };

    const handleCreateTask = () => {
        if (!currentCustomer) return;
        const now = new Date();
        const localIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        openAddTaskModal({
            customerId: currentCustomer.id,
            task: '',
            dueDate: localIso,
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

    const handleNoteSaved = () => {
        setCallState('ready');
        setCallDuration(0);
        if (autoAdvance && currentIndex < filteredCustomers.length - 1) {
            handleNext();
        }
    };

    if (!currentCustomer && filteredCustomers.length > 0) {
        return (
            <div className="fixed inset-0 lg:left-60 z-40 flex items-center justify-center bg-background text-muted-foreground">
                Loading Call Mode cockpit…
            </div>
        );
    }

    if (filteredCustomers.length === 0) {
        return (
            <div className="fixed inset-0 lg:left-60 z-40 flex items-center justify-center bg-background text-foreground p-6">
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
        <div className="fixed inset-0 lg:left-60 z-40 flex flex-col overflow-hidden bg-background text-foreground font-sans">
            <CallModeHeader
                currentIndex={currentIndex}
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
                handleTierChange={handleTierChange}
                selectedState={selectedState}
                selectedDistrict={selectedDistrict}
                stateOptions={stateOptions}
                districtOptions={districtOptions}
                onStateChange={handleStateFilterChange}
                onDistrictChange={handleDistrictFilterChange}
                handleCreateTask={handleCreateTask}
                handleWhatsApp={handleWhatsApp}
                handleEmail={handleEmail}
                handleCallNow={handleCallNow}
                onOpenSearch={openCommandPalette}
                onOpenTasks={() => currentCustomer && openDetailModal(currentCustomer, 'tasks')}
                onToggleAiAssistant={() =>
                    window.dispatchEvent(new CustomEvent(AI_ASSISTANT_TOGGLE_EVENT))
                }
            />

            {/* Full-Width Top Client Hero Banner + 2-Column Independent Scroll Cockpit */}
            <main
                ref={mainScrollRef}
                onScroll={(e) => handlePaneScroll('main', e.currentTarget.scrollTop)}
                className="flex-1 flex flex-col gap-3 overflow-y-auto lg:overflow-hidden px-4 py-3 md:px-5"
            >
                {currentCustomer && (
                    <div className="mx-auto w-full max-w-[1680px] shrink-0">
                        <ProductOmniSearchBar
                            products={products}
                            compact
                            onRecordSpecialDemand={(prefillSalt) =>
                                openPartnerQuickModal(currentCustomer, 'special-demand', prefillSalt)
                            }
                            onAddProductToPitch={(p) =>
                                jumpToCallLog(`Quoted ${p.brandName} (${p.composition}, ${p.packing}): `)
                            }
                        />
                    </div>
                )}

                {currentCustomer && partnerMeta && partnerLedger && partnerTrajectory && (
                    <div
                        className={`transition-all duration-200 shrink-0 ${
                            isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                        }`}
                    >
                        <CallModeHeroBanner
                            currentIndex={currentIndex}
                            totalCustomers={filteredCustomers.length}
                            customer={currentCustomer}
                            partnerMeta={partnerMeta}
                            partnerLedger={partnerLedger}
                            cohort={partnerTrajectory.cohort}
                            hasCreditHold={hasCreditHold}
                            isCompact={isHeroCompact}
                            onEmail={handleEmail}
                            onWhatsApp={handleWhatsApp}
                            onCallNow={handleCallNow}
                        />
                    </div>
                )}

                <div
                    className={`mx-auto grid w-full max-w-[1680px] lg:flex-1 lg:min-h-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,32%)_minmax(0,1fr)] items-start transition-all duration-200 ${
                        isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                    }`}
                >
                    {/* Left Column (32%): Independent Desktop Scroll Dossier */}
                    <div
                        ref={leftScrollRef}
                        onScroll={(e) => handlePaneScroll('left', e.currentTarget.scrollTop)}
                        className="min-w-0 lg:h-full lg:overflow-y-auto lg:overflow-x-hidden lg:pr-1.5 pb-4"
                    >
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
                        />
                    </div>

                    {/* Right-Center Wide Stage (68%): Independent Desktop Scroll */}
                    <div
                        ref={rightScrollRef}
                        onScroll={(e) => handlePaneScroll('right', e.currentTarget.scrollTop)}
                        className="flex min-w-0 flex-col gap-3.5 lg:h-full lg:overflow-y-auto lg:pr-1.5 pb-4"
                    >
                        <SalesPerformanceChart
                            customer={currentCustomer}
                            customerSales={customerSales}
                            customerPayments={customerPayments}
                            onLogZeroOrderGap={(periodLabel) =>
                                jumpToCallLog(`Zero-Order Gap Review (${periodLabel}): `)
                            }
                        />

                        {/* Elevated Territory Weather & Regional News Pulse (Visible Above-the-Fold) */}
                        <LocalAreaPulseCard
                            customerId={currentCustomer.id}
                            city={partnerMeta?.city}
                            district={normalizeTerritoryPart(currentCustomer.district)}
                            state={normalizeTerritoryPart(currentCustomer.state)}
                            pincode={partnerMeta?.pincode}
                            latitude={currentCustomer.latitude}
                            longitude={currentCustomer.longitude}
                        />

                        <ProductIntelligenceGrid
                            customer={currentCustomer}
                            customerInvoices={customerInvoices}
                            customerSales={customerSales}
                        />

                        <SmartCrossSellPitchPanel
                            customer={currentCustomer}
                            customerInvoices={customerInvoices}
                            products={products}
                            onLogPitchRemark={(rec) =>
                                jumpToCallLog(
                                    `Cross-Sell Pitch (${rec.product.brandName} — ${rec.confidentialTrialScheme}): `,
                                )
                            }
                        />

                        <div id="call-mode-execution-row" ref={executionRowRef}>
                            <CallModeRightColumn
                                customer={currentCustomer}
                                customerRemarks={customerRemarks}
                                customerInvoices={customerInvoices}
                                customerPayments={customerPayments}
                                remarkText={remarkText}
                                setRemarkText={setRemarkText}
                                callDuration={callDuration}
                                textareaRef={remarkTextareaRef}
                                onNoteSaved={handleNoteSaved}
                            />
                        </div>
                    </div>
                </div>
            </main>

            <CustomerNavigator
                currentIndex={currentIndex}
                totalCustomers={filteredCustomers.length}
                autoAdvance={autoAdvance}
                onToggleAutoAdvance={() => setAutoAdvance((prev) => !prev)}
                handlePrevious={handlePrevious}
                handleNext={handleNext}
            />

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
        </div>
    );
};

export default CallMode;
