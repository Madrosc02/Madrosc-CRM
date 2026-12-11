import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../contexts/AppContext';

// New Componentized Imports
import { CallModeHeader } from './call-mode/CallModeHeader';
import { ClientCard } from './call-mode/ClientCard';
import { CustomerHealth } from './call-mode/CustomerHealth';
import { InsightsGrid } from './call-mode/InsightsGrid';
import { TerritoryInsights } from './call-mode/TerritoryInsights';
import { SalesTrend } from './call-mode/SalesTrend';
import { ChatPanel } from './call-mode/ChatPanel';
import { RightSidebar } from './call-mode/RightSidebar';
import { CustomerNavigator } from './call-mode/CustomerNavigator';
import { InvoiceUploadModal } from './call-mode/InvoiceUploadModal';
import { useAIActions } from '../hooks/useAIActions';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { buildWhatsAppUrl } from '../utils';

const CallMode: React.FC = () => {
    const { customers, remarks, invoices, addRemark, openAddTaskModal, openDetailModal, openCommandPalette } = useApp();
    const navigate = useNavigate();
    const [currentIndex, setCurrentIndex] = useState(0);
    const [isAnimating, setIsAnimating] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string>('All');
    const [showAICallPrep, setShowAICallPrep] = useState(false);
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [remarkText, setRemarkText] = useState('');
    const [callDuration, setCallDuration] = useState(0);

    const filteredCustomers = useMemo(() => {
        if (selectedTier === 'All') return customers;
        if (selectedTier === 'High Risk') {
            return customers.filter(c => (c.outstandingBalance || 0) > (c.avg6MoSales || 1) && (c.daysSinceLastOrder || 0) > 30);
        }
        if (selectedTier === 'Upsell') {
            return customers.filter(c => (c.outstandingBalance || 0) <= 0 && (c.daysSinceLastOrder || 0) > 30);
        }
        return customers.filter(c => c.tier === selectedTier);
    }, [customers, selectedTier]);

    // Clamp currentIndex whenever filteredCustomers shrinks (e.g. after delete)
    useEffect(() => {
        if (filteredCustomers.length > 0 && currentIndex >= filteredCustomers.length) {
            setCurrentIndex(filteredCustomers.length - 1);
        }
    }, [filteredCustomers.length, currentIndex]);

    const currentCustomer = filteredCustomers[currentIndex];

    // Timer logic
    useEffect(() => {
        setCallDuration(0);
        const timer = setInterval(() => {
            setCallDuration(prev => prev + 1);
        }, 1000);
        return () => clearInterval(timer);
    }, [currentCustomer?.id]);
    
    // Calculate AI Actions for the Modal
    const aiActions = useAIActions(currentCustomer, invoices);

    // Real Interaction History from Context
    const customerRemarks = useMemo(() => {
        if (!currentCustomer) return [];
        return remarks
            .filter(r => r.customerId === currentCustomer.id)
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }, [remarks, currentCustomer]);

    // --- Handlers ---
    const handleNext = useCallback(() => {
        if (isAnimating) return;
        setIsAnimating(true);
        setTimeout(() => {
            setCurrentIndex(prev => (prev < filteredCustomers.length - 1 ? prev + 1 : prev));
            setIsAnimating(false);
        }, 300);
    }, [filteredCustomers.length, isAnimating]);

    const handlePrevious = useCallback(() => {
        if (isAnimating) return;
        setIsAnimating(true);
        setTimeout(() => {
            setCurrentIndex(prev => (prev > 0 ? prev - 1 : prev));
            setIsAnimating(false);
        }, 300);
    }, [isAnimating]);

    // Global keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if user is typing in an input or textarea
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
                return;
            }
            
            if (e.key === 'ArrowRight') {
                handleNext();
            } else if (e.key === 'ArrowLeft') {
                handlePrevious();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleNext, handlePrevious]);

    const handleExit = () => {
        navigate('/');
    };

    const handleTierChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedTier(e.target.value);
        setCurrentIndex(0);
    };

    const handleCreateTask = () => {
        if (currentCustomer) {
            const now = new Date();
            const localIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
            openAddTaskModal({
                customerId: currentCustomer.id,
                task: '',
                dueDate: localIso
            });
        }
    };

    const handleWhatsApp = () => {
        const phoneToUse = currentCustomer?.contact || currentCustomer?.phone;
        const balance = currentCustomer?.outstandingBalance || 0;
        const greeting = `Hi ${currentCustomer?.personName || currentCustomer?.firmName}, this is regarding your account.`;
        const paymentReminder = balance > 0 ? ` We noticed an outstanding balance of ₹${balance.toLocaleString('en-IN')}.` : '';
        const textToSend = remarkText.trim() || (greeting + paymentReminder);
        const url = buildWhatsAppUrl(phoneToUse, textToSend);
        if (url) {
            if (currentCustomer) {
                void addRemark(
                    currentCustomer.id,
                    formatActivityRemark({
                        channel: 'WhatsApp',
                        outcome: /(quote|rate|slab|order)/i.test(textToSend) ? 'QuoteSent' : 'Sent',
                        execName: extractOwnerTag(currentCustomer.tags),
                        body: `Sent WhatsApp message in Call Mode`,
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
                        body: `Sent email follow-up in Call Mode`,
                    }),
                ).catch(() => {});
            }
            const subject = encodeURIComponent('Following up regarding your account');
            const body = encodeURIComponent(`Hi ${currentCustomer?.personName || currentCustomer?.firmName},\n\nHope you are doing well.\n\nBest regards,\nMadrosc Team`);
            window.location.href = `mailto:${email}?subject=${subject}&body=${body}`;
        } else {
            alert('No email address available for this customer.');
        }
    };

    const handleCallNow = () => {
        const phoneToUse = currentCustomer?.contact || currentCustomer?.phone;
        if (phoneToUse) {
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

    const handleViewCustomerDetails = () => {
        if (currentCustomer) {
            openDetailModal(currentCustomer, 'overview');
        }
    };

    const onRemarkAdded = () => {
        console.log("Remark added in Call Mode");
    };

    // --- Action Button Handlers ---
    const openGoals = () => currentCustomer && openDetailModal(currentCustomer, 'goals');
    const openSalesHistory = () => currentCustomer && openDetailModal(currentCustomer, 'sales');
    const openTasks = () => currentCustomer && openDetailModal(currentCustomer, 'tasks');
    const openQuickActions = () => currentCustomer && openDetailModal(currentCustomer, 'actions');

    if (!currentCustomer && filteredCustomers.length > 0) return <div>Loading...</div>;
    if (filteredCustomers.length === 0) return (
        <div className="min-h-screen flex items-center justify-center bg-[#F4F7FB] text-[#111827]">
            <div className="text-center">
                <h2 className="text-2xl font-bold mb-2">No Customers Found</h2>
                <p className="text-[#6B7280] mb-4">No customers match the selected filter: {selectedTier}</p>
                <button onClick={() => setSelectedTier('All')} className="px-6 py-2 bg-[#00B894] text-white rounded-lg hover:bg-[#008C6E] transition-colors">Reset Filter</button>
            </div>
        </div>
    );

    return (
        <div className="fixed top-0 left-[240px] right-0 bottom-0 z-[60] bg-slate-50 text-slate-900 font-sans flex flex-col overflow-hidden">
            
            <CallModeHeader 
                currentIndex={currentIndex}
                totalCustomers={filteredCustomers.length}
                currentCustomer={currentCustomer}
                selectedTier={selectedTier}
                callDuration={callDuration}
                handleExit={handleExit}
                handleTierChange={handleTierChange}
                handleCreateTask={handleCreateTask}
                handleWhatsApp={handleWhatsApp}
                handleEmail={handleEmail}
                handleCallNow={handleCallNow}
                onOpenSearch={openCommandPalette}
                onOpenTasks={openTasks}
            />

            <div className="flex flex-1 overflow-hidden relative">
                {/* Background Mesh Gradient Effect */}
                <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none z-0">
                    <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-200/30 rounded-full blur-[120px]"></div>
                    <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-teal-200/30 rounded-full blur-[120px]"></div>
                </div>

                {/* Main Content Area */}
                <main className="flex-1 overflow-y-auto relative z-10 pb-32">
                    <div className={`p-6 space-y-6 transition-all duration-500 ease-in-out ${isAnimating ? 'opacity-0 translate-x-8' : 'opacity-100 translate-x-0'}`}>
                        {/* Section 1: Client Card */}
                        <ClientCard 
                            currentCustomer={currentCustomer}
                            customerRemarks={customerRemarks}
                            handleCallNow={handleCallNow}
                        />

                        {/* Section 2: Customer Health + Territory Insights */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-auto">
                            <div className="h-full">
                                <CustomerHealth customer={currentCustomer} remarks={customerRemarks} onActionClick={openQuickActions} />
                            </div>
                            <div className="h-full">
                                <TerritoryInsights customer={currentCustomer} />
                            </div>
                        </div>

                        {/* Section 3: Sales Trend */}
                        <SalesTrend customer={currentCustomer} invoices={invoices} />

                        {/* Section 4: Chat Panel (replaces ActivityTimeline) */}
                        <ChatPanel 
                            customer={currentCustomer}
                            customerRemarks={customerRemarks}
                            setShowAICallPrep={setShowAICallPrep}
                            remarkText={remarkText}
                            setRemarkText={setRemarkText}
                            callDuration={callDuration}
                            onViewDetails={handleViewCustomerDetails}
                        />

                        {/* Section 6: Additional Insights */}
                        <InsightsGrid customer={currentCustomer} invoices={invoices} />
                    </div>
                </main>

                {/* Right Sidebar */}
                <RightSidebar 
                    customer={currentCustomer}
                    openGoals={openGoals}
                    openSalesHistory={openSalesHistory}
                    openTasks={openTasks}
                    openQuickActions={openQuickActions}
                    openInvoiceModal={() => setIsInvoiceModalOpen(true)}
                    setShowAICallPrep={setShowAICallPrep}
                />
            </div>

            <CustomerNavigator 
                currentIndex={currentIndex}
                totalCustomers={filteredCustomers.length}
                handlePrevious={handlePrevious}
                handleNext={handleNext}
            />

            {/* AI Invoice Scanner Modal */}
            <InvoiceUploadModal 
                isOpen={isInvoiceModalOpen}
                onClose={() => setIsInvoiceModalOpen(false)}
                customerId={currentCustomer?.id || ''}
            />

            {/* AI Call Prep Modal */}
            {showAICallPrep && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[150] flex items-center justify-center p-4" onClick={() => setShowAICallPrep(false)}>
                    <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="sticky top-0 bg-gradient-to-r from-indigo-500 to-purple-600 text-white p-6 rounded-t-2xl">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center">
                                        <i className="fas fa-sparkles text-xl"></i>
                                    </div>
                                    <h2 className="text-2xl font-bold">AI Call Prep</h2>
                                </div>
                                <button onClick={() => setShowAICallPrep(false)} className="w-8 h-8 rounded-full hover:bg-white/20 transition-colors flex items-center justify-center">
                                    <i className="fas fa-times text-xl"></i>
                                </button>
                            </div>
                        </div>

                        <div className="p-6 space-y-6">
                            {aiActions.map((action, idx) => (
                                <div key={idx} className={`${action.priorityBg} rounded-xl p-5 border`}>
                                    <div className="flex items-start gap-3">
                                        <div className={`w-10 h-10 rounded-lg ${action.priorityIconBg} flex items-center justify-center shrink-0`}>
                                            <i className={`fas fa-lightbulb ${action.iconColor} text-lg`}></i>
                                        </div>
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2 mb-1">
                                                <h3 className="font-bold text-slate-900">{action.title}</h3>
                                                <span className={`${action.priorityBg} ${action.priorityColor} text-[10px] uppercase font-bold px-2 py-0.5 rounded border`}>
                                                    {action.priority}
                                                </span>
                                            </div>
                                            <p className="text-slate-700 text-sm mb-3">
                                                {action.desc}
                                            </p>
                                            <div className="bg-white rounded-lg p-3 border shadow-inner">
                                                <p className="text-sm font-medium text-slate-800 italic">
                                                    "{action.scriptSnippet}"
                                                </p>
                                            </div>
                                            <button 
                                                onClick={() => {
                                                    setRemarkText(action.scriptSnippet);
                                                    setShowAICallPrep(false);
                                                }}
                                                className="mt-3 text-sm font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 transition-colors"
                                            >
                                                <i className="fas fa-copy"></i> Use this script
                                            </button>
                                        </div>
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
