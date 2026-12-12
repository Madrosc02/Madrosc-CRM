import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../contexts/AppContext';
import { CallModeHeader, type CallTimerState } from './call-mode/CallModeHeader';
import { CallModeLeftColumn } from './call-mode/CallModeLeftColumn';
import { CallModeCenterColumn } from './call-mode/CallModeCenterColumn';
import { CallModeRightColumn } from './call-mode/CallModeRightColumn';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { useAIActions } from '../hooks/useAIActions';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { buildWhatsAppUrl } from '../utils';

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
        openAddTaskModal,
        openDetailModal,
        openCommandPalette,
    } = useApp();
    const navigate = useNavigate();

    const [currentIndex, setCurrentIndex] = useState(0);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [showAICallPrep, setShowAICallPrep] = useState(false);
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [remarkText, setRemarkText] = useState('');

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

    const aiActions = useAIActions(currentCustomer, invoices);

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
        const phoneToUse = currentCustomer?.contact || currentCustomer?.phone;
        const balance = currentCustomer?.outstandingBalance || 0;
        const greeting = `Hi ${currentCustomer?.personName || currentCustomer?.firmName}, this is regarding your Madrosc Pharma account.`;
        const paymentReminder =
            balance > 0 ? ` We noticed an outstanding balance of ₹${balance.toLocaleString('en-IN')}.` : '';
        const textToSend = remarkText.trim() || greeting + paymentReminder;
        const url = buildWhatsAppUrl(phoneToUse, textToSend);
        if (url) {
            if (currentCustomer) {
                void addRemark(
                    currentCustomer.id,
                    formatActivityRemark({
                        channel: 'WhatsApp',
                        outcome: /(quote|rate|slab|order)/i.test(textToSend) ? 'QuoteSent' : 'Sent',
                        execName: extractOwnerTag(currentCustomer.tags),
                        body: 'Sent WhatsApp message in Call Mode',
                    }),
                ).catch(() => {});
            }
            window.open(url, '_blank', 'noopener,noreferrer');
        } else {
            alert('No phone number available for this customer.');
        }
    };

    const handleEmail = () => {
        const email = currentCustomer?.email;
        if (email) {
            if (currentCustomer) {
                void addRemark(
                    currentCustomer.id,
                    formatActivityRemark({
                        channel: 'Email',
                        outcome: 'Sent',
                        execName: extractOwnerTag(currentCustomer.tags),
                        body: 'Sent email follow-up in Call Mode',
                    }),
                ).catch(() => {});
            }
            const subject = encodeURIComponent('Following up regarding your account');
            const body = encodeURIComponent(
                `Hi ${currentCustomer?.personName || currentCustomer?.firmName},\n\nHope you are doing well.\n\nBest regards,\nMadrosc Team`,
            );
            window.location.href = `mailto:${email}?subject=${subject}&body=${body}`;
        } else {
            alert('No email address available for this customer.');
        }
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

    const handleUseScript = (snippet: string) => {
        setRemarkText(snippet);
        remarkTextareaRef.current?.focus();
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

            {/* 3-Column Inside-Sales Cockpit */}
            <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
                <div
                    className={`mx-auto grid max-w-[1600px] grid-cols-1 gap-4 lg:grid-cols-12 transition-all duration-200 ${
                        isAnimating ? 'opacity-0 translate-x-3' : 'opacity-100 translate-x-0'
                    }`}
                >
                    {/* Left Column: Partner 360 & Compliance */}
                    <div className="lg:col-span-3">
                        <CallModeLeftColumn
                            customer={currentCustomer}
                            customerSales={customerSales}
                            customerInvoices={customerInvoices}
                            customerRemarks={customerRemarks}
                            customerTasks={customerTasks}
                            onOpenFullProfile={() => openDetailModal(currentCustomer, 'overview')}
                            onOpenInvoiceScan={() => setIsInvoiceModalOpen(true)}
                        />
                    </div>

                    {/* Center Column: Pitch, Products & Quick Order */}
                    <div className="lg:col-span-5">
                        <CallModeCenterColumn
                            customer={currentCustomer}
                            customerInvoices={customerInvoices}
                            onUseScript={handleUseScript}
                            onOpenAICallPrep={() => setShowAICallPrep(true)}
                        />
                    </div>

                    {/* Right Column: Omnichannel Log & Notes */}
                    <div className="lg:col-span-4">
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

            {/* AI Call Prep Modal (Dark-Slate Theme) */}
            {showAICallPrep && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
                    onClick={() => setShowAICallPrep(false)}
                >
                    <div
                        className="max-h-[82vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0e1525] text-slate-100 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 flex items-center justify-between border-b border-slate-800 bg-[#0b1220] px-6 py-4">
                            <div>
                                <h2 className="text-lg font-bold text-white">AI Call Prep · {currentCustomer.firmName}</h2>
                                <p className="text-xs text-slate-400">Prioritized commercial hooks &amp; scripts</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowAICallPrep(false)}
                                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                            >
                                Close
                            </button>
                        </div>

                        <div className="space-y-4 p-6">
                            {aiActions.map((action, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
                                >
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
                                            {action.priority}
                                        </span>
                                        <span className="text-[11px] text-slate-400">{action.suggested}</span>
                                    </div>
                                    <h3 className="text-sm font-bold text-white">{action.title}</h3>
                                    <p className="mt-1 text-xs text-slate-300">{action.desc}</p>
                                    <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0e1525] p-3 text-xs text-slate-200">
                                        <span className="italic">&ldquo;{action.scriptSnippet}&rdquo;</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                handleUseScript(action.scriptSnippet);
                                                setShowAICallPrep(false);
                                            }}
                                            className="shrink-0 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 cursor-pointer"
                                        >
                                            Use Script
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CallMode;
