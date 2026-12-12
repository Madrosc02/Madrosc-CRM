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
import { getAvailableExecutives, upsertStructuredTag } from '../lib/partnerMetadata';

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

    const availableOwners = useMemo(() => getAvailableExecutives(customers), [customers]);

    // Manual 3-state call timer: Ready -> Live Call -> Wrap-Up (never auto-starts on page load)
    const [callState, setCallState] = useState<CallTimerState>('ready');
    const [callDuration, setCallDuration] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);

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

    // Reset timer to Ready (00:00) whenever active partner switches
    useEffect(() => {
        setCallState('ready');
        setCallDuration(0);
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
            <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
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
                        />
                    </div>

                    {/* Right-Center Stage (68%): Wide Chart + 3-Way Product Intelligence + Side-by-Side Execution Row */}
                    <div className="flex min-w-0 flex-col gap-3.5">
                        <SalesPerformanceChart
                            customer={currentCustomer}
                            customerSales={customerSales}
                        />

                        <ProductIntelligenceGrid
                            customer={currentCustomer}
                            customerInvoices={customerInvoices}
                        />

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
