import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownRight, Check, Copy, MessageCircle, Phone } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { AI_ASSISTANT_TOGGLE_EVENT } from './ai/AIChatAssistant';
import { CallModeHeader, type CallTimerState } from './call-mode/CallModeHeader';
import { CallModeHeroBanner } from './call-mode/CallModeHeroBanner';
import { CallModeLeftColumn } from './call-mode/CallModeLeftColumn';
import { LocalAreaPulseCard } from './call-mode/LocalAreaPulseCard';
import { SalesPerformanceChart } from './call-mode/SalesPerformanceChart';
import { ProductIntelligenceGrid } from './call-mode/ProductIntelligenceGrid';
import { CallModeRightColumn } from './call-mode/CallModeRightColumn';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { TemplateDispatchModal } from './call-mode/TemplateDispatchModal';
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
import { formatDisplayDate, formatINR, formatLakh } from './crm-dashboard/format';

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
    } = useApp();
    const { addToast } = useToast();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const requestedCustomerId = searchParams.get('customerId');

    const [currentIndex, setCurrentIndex] = useState(0);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [templateChannel, setTemplateChannel] = useState<'WhatsApp' | 'Email' | null>(null);
    const [templateSlugOverride, setTemplateSlugOverride] = useState<string | undefined>(undefined);
    const [templateBodyOverride, setTemplateBodyOverride] = useState<string | undefined>(undefined);
    const [remarkText, setRemarkText] = useState('');
    const [showStickyMiniBar, setShowStickyMiniBar] = useState(false);
    const [miniPhoneCopied, setMiniPhoneCopied] = useState(false);

    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);

    const [callState, setCallState] = useState<CallTimerState>('ready');
    const [callDuration, setCallDuration] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);

    const leftScrollRef = useRef<HTMLDivElement>(null);
    const rightScrollRef = useRef<HTMLDivElement>(null);
    const executionRowRef = useRef<HTMLDivElement>(null);
    const remarkTextareaRef = useRef<HTMLTextAreaElement>(null);

    const filteredCustomers = useMemo(() => {
        if (selectedTier === 'All') return customers;
        if (selectedTier === 'High Risk') {
            return customers.filter(
                (c) => (c.outstandingBalance || 0) > (c.avg6MoSales || 1) || (c.daysSinceLastOrder || 0) > 30,
            );
        }
        if (selectedTier === 'Upsell') {
            return customers.filter((c) => (c.outstandingBalance || 0) <= 0 && (c.daysSinceLastOrder || 0) > 20);
        }
        return customers.filter((c) => c.tier === selectedTier);
    }, [customers, selectedTier]);

    useEffect(() => {
        if (requestedCustomerId && filteredCustomers.length > 0) {
            const idx = filteredCustomers.findIndex((c) => c.id === requestedCustomerId);
            if (idx >= 0) {
                setCurrentIndex(idx);
            }
        }
    }, [requestedCustomerId, filteredCustomers]);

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
        setShowStickyMiniBar(false);
        leftScrollRef.current?.scrollTo({ top: 0 });
        rightScrollRef.current?.scrollTo({ top: 0 });
    }, [currentCustomer?.id]);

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

    const handleCopyMiniPhone = async () => {
        const phone = currentCustomer?.contact || currentCustomer?.phone;
        if (!phone) return;
        try {
            await navigator.clipboard.writeText(phone);
            setMiniPhoneCopied(true);
            addToast('Phone copied', 'success');
            setTimeout(() => setMiniPhoneCopied(false), 1600);
        } catch {
            addToast('Copy failed', 'error');
        }
    };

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
            <main className="flex-1 flex flex-col gap-3 overflow-y-auto lg:overflow-hidden px-4 py-3 md:px-5">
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
                        className="min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1.5 pb-4"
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

                    {/* Right-Center Wide Stage (68%): Independent Desktop Scroll + Flush Docked Scroll Bar */}
                    <div
                        ref={rightScrollRef}
                        onScroll={(e) => setShowStickyMiniBar(e.currentTarget.scrollTop > 160)}
                        className="flex min-w-0 flex-col gap-3.5 lg:h-full lg:overflow-y-auto lg:pr-1.5 pb-4"
                    >
                        {/* Flush Sticky Mini-Header Docked Directly Inside Stage Top on Scroll */}
                        {showStickyMiniBar && currentCustomer && (
                            <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-card/95 px-3.5 py-2 text-xs shadow-md backdrop-blur">
                                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                                    <span className="font-bold text-foreground truncate max-w-[240px]">
                                        {currentCustomer.firmName || currentCustomer.name}
                                    </span>
                                    <span className="rounded bg-secondary px-2 py-0.5 text-[10px] font-bold uppercase text-secondary-foreground">
                                        {currentCustomer.tier || 'Bronze'}
                                    </span>
                                    {(currentCustomer.contact || currentCustomer.phone) && (
                                        <button
                                            type="button"
                                            onClick={handleCopyMiniPhone}
                                            className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary cursor-pointer"
                                        >
                                            {miniPhoneCopied ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                            ) : (
                                                <Copy className="h-3 w-3 text-muted-foreground" />
                                            )}
                                            {currentCustomer.contact || currentCustomer.phone}
                                        </button>
                                    )}
                                    {partnerLedger && (
                                        <span
                                            className={`font-semibold tabular-nums ${
                                                partnerLedger.availableCredit > 0
                                                    ? 'text-emerald-600 dark:text-emerald-300'
                                                    : 'text-red-600 dark:text-red-300'
                                            }`}
                                        >
                                            Avail Credit: {formatLakh(partnerLedger.availableCredit)}
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={handleWhatsApp}
                                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                    >
                                        <MessageCircle className="h-3 w-3" />
                                        WhatsApp
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleCallNow}
                                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 cursor-pointer"
                                    >
                                        <Phone className="h-3 w-3" />
                                        Call Now
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => jumpToCallLog()}
                                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                                    >
                                        <ArrowDownRight className="h-3 w-3 text-primary" />
                                        Call Log
                                    </button>
                                </div>
                            </div>
                        )}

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
