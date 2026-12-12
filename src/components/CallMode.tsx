import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import { CallModeHeader, type CallTimerState } from './call-mode/CallModeHeader';
import { CallModeLeftColumn } from './call-mode/CallModeLeftColumn';
import { SalesPerformanceChart } from './call-mode/SalesPerformanceChart';
import { ProductIntelligenceGrid } from './call-mode/ProductIntelligenceGrid';
import { CallModeRightColumn } from './call-mode/CallModeRightColumn';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { TemplateDispatchModal } from './call-mode/TemplateDispatchModal';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { computePartnerLedger } from '../lib/partnerLedger';
import { getAvailableExecutives, upsertStructuredTag } from '../lib/partnerMetadata';
import { formatLakh } from './crm-dashboard/format';
import { ArrowDownRight, Check, Copy, MessageCircle, Phone } from 'lucide-react';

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
        addRemark,
        updateCustomer,
        openAddTaskModal,
        openDetailModal,
        openCommandPalette,
    } = useApp();
    const { addToast } = useToast();
    const navigate = useNavigate();

    const [currentIndex, setCurrentIndex] = useState(0);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [templateChannel, setTemplateChannel] = useState<'WhatsApp' | 'Email' | null>(null);
    const [remarkText, setRemarkText] = useState('');
    const [showStickyMiniBar, setShowStickyMiniBar] = useState(false);
    const [miniPhoneCopied, setMiniPhoneCopied] = useState(false);

    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);

    // Manual 3-state call timer: Ready -> Live Call -> Wrap-Up (never auto-starts on page load)
    const [callState, setCallState] = useState<CallTimerState>('ready');
    const [callDuration, setCallDuration] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);

    const mainScrollRef = useRef<HTMLDivElement>(null);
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
        if (filteredCustomers.length > 0 && currentIndex >= filteredCustomers.length) {
            setCurrentIndex(filteredCustomers.length - 1);
        }
    }, [filteredCustomers.length, currentIndex]);

    const currentCustomer = filteredCustomers[currentIndex];

    // Reset timer & scroll position whenever active partner switches
    useEffect(() => {
        setCallState('ready');
        setCallDuration(0);
        setShowStickyMiniBar(false);
        mainScrollRef.current?.scrollTo({ top: 0 });
    }, [currentCustomer?.id]);

    // Tick ONLY while callState === 'live'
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
                  })
                : null,
        [currentCustomer, customerSales, customerInvoices, customerPayments, products, customerRemarks],
    );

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
        setTemplateChannel('WhatsApp');
    };

    const handleEmail = () => {
        if (!currentCustomer) return;
        setTemplateChannel('Email');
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
            alert('No phone number available for this customer.');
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
            <div className="fixed inset-0 lg:left-60 z-40 flex items-center justify-center bg-[#060a13] text-slate-300">
                Loading Call Mode cockpit…
            </div>
        );
    }

    if (filteredCustomers.length === 0) {
        return (
            <div className="fixed inset-0 lg:left-60 z-40 flex items-center justify-center bg-[#060a13] text-slate-100 p-6">
                <div className="rounded-xl border border-slate-800 bg-[#0e1525] p-8 text-center max-w-md shadow-xl">
                    <h2 className="text-xl font-bold text-white mb-2">No Partners in Queue</h2>
                    <p className="text-sm text-slate-400 mb-5">
                        No franchise partners match the selected filter ({QUEUE_LABELS[selectedTier] || selectedTier}).
                    </p>
                    <button
                        type="button"
                        onClick={() => setSelectedTier('All')}
                        className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                    >
                        Reset to Overdue &amp; Reorder Queue
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 lg:left-60 z-40 flex flex-col overflow-hidden bg-[#060a13] text-slate-100 font-sans">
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
            />

            {/* 2-Column Asymmetric Cockpit: 32% Left Client Dossier + 68% Wide Analytical & Execution Stage */}
            <main
                ref={mainScrollRef}
                onScroll={(e) => setShowStickyMiniBar(e.currentTarget.scrollTop > 180)}
                className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5"
            >
                {/* Sticky Mini-Header on Scroll */}
                {showStickyMiniBar && currentCustomer && (
                    <div className="sticky top-0 z-20 -mt-2 mb-3 mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-blue-500/30 bg-[#0b1220]/95 px-4 py-2 text-xs shadow-lg backdrop-blur">
                        <div className="flex flex-wrap items-center gap-3 min-w-0">
                            <span className="font-bold text-white truncate max-w-[260px]">
                                {currentCustomer.firmName || currentCustomer.name}
                            </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-300">
                                {currentCustomer.tier || 'Bronze'}
                            </span>
                            {(currentCustomer.contact || currentCustomer.phone) && (
                                <button
                                    type="button"
                                    onClick={handleCopyMiniPhone}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-200 hover:border-blue-500 cursor-pointer"
                                    title="Copy primary phone"
                                >
                                    {miniPhoneCopied ? (
                                        <Check className="h-3 w-3 text-emerald-400" />
                                    ) : (
                                        <Copy className="h-3 w-3 text-slate-400" />
                                    )}
                                    {currentCustomer.contact || currentCustomer.phone}
                                </button>
                            )}
                            {partnerLedger && (
                                <span
                                    className={`font-semibold tabular-nums ${
                                        partnerLedger.availableCredit > 0
                                            ? 'text-emerald-300'
                                            : 'text-red-300'
                                    }`}
                                >
                                    Avail Credit: {formatLakh(partnerLedger.availableCredit)}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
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
                                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                            >
                                <ArrowDownRight className="h-3 w-3 text-blue-400" />
                                Jump to Call Log
                            </button>
                        </div>
                    </div>
                )}

                <div
                    className={`mx-auto grid max-w-[1680px] grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,32%)_minmax(0,1fr)] items-start transition-all duration-200 ${
                        isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                    }`}
                >
                    {/* Left Column (32%): Deep Client Dossier & Local Area Pulse */}
                    <div className="min-w-0">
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
                                jumpToCallLog(`Vacant Division Cross-Sell Pitch (${division}): `)
                            }
                        />
                    </div>

                    {/* Right-Center Stage (68%): Wide Chart + 3-Way Product Intelligence + Side-by-Side Execution Row */}
                    <div className="flex min-w-0 flex-col gap-3.5">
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
                    onClose={() => setTemplateChannel(null)}
                />
            )}
        </div>
    );
};

export default CallMode;
