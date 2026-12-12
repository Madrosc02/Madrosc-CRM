import React, { useRef } from 'react';
import {
    Bell,
    ChevronDown,
    ChevronLeft,
    Mail,
    MessageCircle,
    Phone,
    Play,
    Plus,
    RotateCcw,
    Search,
    Square,
    UserCheck,
} from 'lucide-react';
import { Customer } from '../../types';
import { extractPartnerMeta } from '../../lib/partnerMetadata';

export type CallTimerState = 'ready' | 'live' | 'wrapup';

interface CallModeHeaderProps {
    currentIndex: number;
    totalCustomers: number;
    currentCustomer: Customer | undefined;
    selectedTier: string;
    queueLabel: string;
    availableOwners: string[];
    onChangeOwner: (owner: string | null) => void;
    callDuration: number;
    callState: CallTimerState;
    onStartCall: () => void;
    onWrapUpCall: () => void;
    onResetTimer: () => void;
    handleExit: () => void;
    handleTierChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
    handleCreateTask: () => void;
    handleWhatsApp: () => void;
    handleEmail: () => void;
    handleCallNow: () => void;
    onOpenSearch?: () => void;
    onOpenTasks?: () => void;
}

export const CallModeHeader: React.FC<CallModeHeaderProps> = ({
    currentIndex,
    totalCustomers,
    currentCustomer,
    selectedTier,
    queueLabel,
    availableOwners,
    onChangeOwner,
    callDuration,
    callState,
    onStartCall,
    onWrapUpCall,
    onResetTimer,
    handleExit,
    handleTierChange,
    handleCreateTask,
    handleWhatsApp,
    handleEmail,
    handleCallNow,
    onOpenSearch,
    onOpenTasks,
}) => {
    const tierSelectRef = useRef<HTMLSelectElement>(null);
    const meta = currentCustomer ? extractPartnerMeta(currentCustomer) : null;
    const owner = meta?.owner ?? null;
    const territoryLabel = currentCustomer?.state?.trim() && !/^unknown$/i.test(currentCustomer.state)
        ? currentCustomer.state
        : meta?.city || meta?.monopolyStatus || 'India';

    const formatDuration = (seconds: number) => {
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    return (
        <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b1220]/95 px-4 py-3 backdrop-blur md:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Left: Back button, High-Contrast Title, Queue Subtitle & Owner Pill */}
                <div className="flex min-w-0 items-center gap-3">
                    <button
                        type="button"
                        onClick={handleExit}
                        title="Back to Dashboard"
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>

                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0F4C81] to-[#2563EB] text-white shadow-sm ring-1 ring-white/15">
                        <Phone className="h-4 w-4" />
                    </div>

                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-base font-bold tracking-tight text-white">Call Mode</h1>
                            <div
                                className={`relative inline-flex items-center rounded-full border text-[11px] font-semibold ${
                                    owner
                                        ? 'bg-blue-500/15 text-blue-300 border-blue-400/25'
                                        : 'bg-red-500/15 text-red-300 border-red-400/30'
                                }`}
                            >
                                <UserCheck className="pointer-events-none ml-2.5 h-3 w-3 shrink-0" />
                                <select
                                    aria-label="Assign executive owner"
                                    value={owner ?? ''}
                                    disabled={!currentCustomer}
                                    onChange={(e) => onChangeOwner(e.target.value ? e.target.value : null)}
                                    className="appearance-none bg-transparent py-0.5 pl-1.5 pr-6 text-[11px] font-semibold text-inherit focus:outline-none cursor-pointer"
                                >
                                    <option value="" className="bg-slate-900 text-slate-200">
                                        Unassigned
                                    </option>
                                    {availableOwners.map((exec) => (
                                        <option key={exec} value={exec} className="bg-slate-900 text-slate-100">
                                            Owner: {exec}
                                        </option>
                                    ))}
                                </select>
                                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 opacity-75" />
                            </div>
                        </div>
                        <p className="text-xs text-slate-400 truncate mt-0.5">
                            {queueLabel} • Client {totalCustomers > 0 ? currentIndex + 1 : 0} of {totalCustomers} •{' '}
                            {territoryLabel} Territory
                        </p>
                    </div>
                </div>

                {/* Middle: Manual 3-State Call Timer (Ready / Live Call / Wrap-Up) + Utility Icons */}
                <div className="flex items-center gap-2">
                    <div
                        className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                            callState === 'live'
                                ? 'border-red-500/40 bg-red-500/10 text-red-200'
                                : callState === 'wrapup'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                                  : 'border-slate-700/80 bg-slate-900/90 text-slate-300'
                        }`}
                    >
                        <span
                            className={`h-2 w-2 rounded-full ${
                                callState === 'live'
                                    ? 'bg-red-500 animate-pulse'
                                    : callState === 'wrapup'
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-400'
                            }`}
                        />
                        <span className="font-semibold">
                            {callState === 'live' ? 'Live Call' : callState === 'wrapup' ? 'Wrap-Up' : 'Ready'}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-white">
                            {formatDuration(callDuration)}
                        </span>

                        {callState === 'ready' && (
                            <button
                                type="button"
                                onClick={onStartCall}
                                className="ml-1 inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                            >
                                <Play className="h-2.5 w-2.5 fill-current" />
                                Start
                            </button>
                        )}
                        {callState === 'live' && (
                            <button
                                type="button"
                                onClick={onWrapUpCall}
                                className="ml-1 inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-500 cursor-pointer"
                            >
                                <Square className="h-2.5 w-2.5 fill-current" />
                                Wrap-Up
                            </button>
                        )}
                        {callState === 'wrapup' && (
                            <button
                                type="button"
                                onClick={onResetTimer}
                                title="Reset call timer"
                                className="ml-1 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                            >
                                <RotateCcw className="h-2.5 w-2.5" />
                                Reset
                            </button>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onOpenSearch}
                        title="Search Customers (Ctrl+K)"
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                    >
                        <Search className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={onOpenTasks}
                        title="View Customer Tasks"
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                    >
                        <Bell className="h-4 w-4" />
                    </button>
                </div>

                {/* Right: Queue Filter + Omnichannel Actions */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <select
                            ref={tierSelectRef}
                            aria-label="Filter Call Mode queue"
                            value={selectedTier}
                            onChange={handleTierChange}
                            className="h-9 appearance-none rounded-lg border border-slate-700/80 bg-slate-900 pl-3 pr-8 text-xs font-medium text-slate-200 hover:bg-slate-800 focus:border-blue-500 focus:outline-none cursor-pointer"
                        >
                            <option value="All">Overdue &amp; Reorder Queue</option>
                            <option value="High Risk">Smart: High Risk</option>
                            <option value="Upsell">Smart: Easy Upsell</option>
                            <option value="Platinum">Platinum</option>
                            <option value="Gold">Gold</option>
                            <option value="Silver">Silver</option>
                            <option value="Bronze">Bronze</option>
                            <option value="Dead">Dead</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    </div>

                    <button
                        type="button"
                        onClick={handleCreateTask}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        <Plus className="h-3.5 w-3.5 text-blue-400" />
                        Create Task
                    </button>

                    <button
                        type="button"
                        onClick={handleWhatsApp}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 shadow-sm transition-colors cursor-pointer"
                    >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                    </button>

                    <button
                        type="button"
                        onClick={handleEmail}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                        <Mail className="h-3.5 w-3.5 text-blue-400" />
                        Email
                    </button>

                    <button
                        type="button"
                        onClick={handleCallNow}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 shadow-sm transition-colors cursor-pointer"
                    >
                        <Phone className="h-3.5 w-3.5" />
                        Call Now
                    </button>
                </div>
            </div>
        </header>
    );
};
