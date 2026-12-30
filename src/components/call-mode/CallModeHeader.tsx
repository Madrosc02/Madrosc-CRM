import React, { useRef } from 'react';
import {
    Bot,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ListPlus,
    ListTodo,
    Phone,
    Play,
    RotateCcw,
    Search,
    Square,
    UserCheck,
} from 'lucide-react';
import { NotificationBellDropdown } from '../notifications/GlobalNotificationCenter';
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
    handlePrevious: () => void;
    handleNext: () => void;
    handleTierChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
    selectedState?: string;
    selectedDistrict?: string;
    stateOptions?: { value: string; label: string }[];
    districtOptions?: string[];
    onStateChange?: (state: string) => void;
    onDistrictChange?: (district: string) => void;
    handleCreateTask: () => void;
    onOpenSearch?: () => void;
    onOpenTasks?: () => void;
    onToggleAiAssistant?: () => void;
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
    handlePrevious,
    handleNext,
    handleTierChange,
    selectedState = 'All',
    selectedDistrict = 'All',
    stateOptions = [],
    districtOptions = [],
    onStateChange,
    onDistrictChange,
    handleCreateTask,
    onOpenSearch,
    onOpenTasks,
    onToggleAiAssistant,
}) => {
    const tierSelectRef = useRef<HTMLSelectElement>(null);
    const meta = currentCustomer ? extractPartnerMeta(currentCustomer) : null;
    const owner = meta?.owner ?? null;

    const formatDuration = (seconds: number) => {
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const queuePosition = totalCustomers > 0 ? currentIndex + 1 : 0;

    return (
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 px-4 py-2.5 text-foreground backdrop-blur md:px-5">
            <div className="mx-auto flex max-w-[1680px] flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
                {/* Left: Back, Call Mode Title, Owner Dropdown & Queue Stepper */}
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={handleExit}
                        title="Back to Dashboard"
                        className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer shrink-0"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>

                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0F4C81] to-[#2563EB] text-white shadow-sm ring-1 ring-black/10 dark:ring-white/15">
                        <Phone className="h-3.5 w-3.5" />
                    </div>

                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-sm font-bold tracking-tight text-foreground whitespace-nowrap">
                                Call Mode
                            </h1>
                            <div
                                className={`relative inline-flex items-center rounded-full border text-[11px] font-semibold ${
                                    owner
                                        ? 'bg-blue-500/10 text-blue-700 border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-400/25'
                                        : 'bg-red-500/10 text-red-700 border-red-500/30 dark:bg-red-500/15 dark:text-red-300 dark:border-red-400/30'
                                }`}
                            >
                                <UserCheck className="pointer-events-none ml-2 h-3 w-3 shrink-0" />
                                <select
                                    aria-label="Assign executive owner"
                                    value={owner ?? ''}
                                    disabled={!currentCustomer}
                                    onChange={(e) => onChangeOwner(e.target.value ? e.target.value : null)}
                                    className="appearance-none bg-transparent py-0.5 pl-1 pr-5 text-[11px] font-semibold text-inherit focus:outline-none cursor-pointer"
                                >
                                    <option value="" className="bg-popover text-popover-foreground">
                                        Unassigned
                                    </option>
                                    {availableOwners.map((exec) => (
                                        <option
                                            key={exec}
                                            value={exec}
                                            className="bg-popover text-popover-foreground"
                                        >
                                            Owner: {exec}
                                        </option>
                                    ))}
                                </select>
                                <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 opacity-75" />
                            </div>
                        </div>

                        {/* Queue Label + Compact Count Pill & < > Stepper */}
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className="font-medium truncate">{queueLabel}</span>
                            <span className="rounded-full border border-border bg-muted/70 px-2 py-0.2 font-mono text-[10px] font-bold text-foreground tabular-nums">
                                {queuePosition} of {totalCustomers}
                            </span>
                            <div className="inline-flex items-center rounded-md border border-border bg-muted/50 overflow-hidden shrink-0">
                                <button
                                    type="button"
                                    onClick={handlePrevious}
                                    disabled={currentIndex <= 0}
                                    aria-label="Previous partner in queue"
                                    className="inline-flex h-5 w-5 items-center justify-center text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </button>
                                <span className="h-3.5 w-px bg-border" />
                                <button
                                    type="button"
                                    onClick={handleNext}
                                    disabled={currentIndex >= totalCustomers - 1}
                                    aria-label="Next partner in queue"
                                    className="inline-flex h-5 w-5 items-center justify-center text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right: Single-Row Workspace Controls (No duplicate WhatsApp/Email/Call Now) */}
                <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5">
                    {/* Manual 3-State Call Timer Pill */}
                    <div
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shrink-0 ${
                            callState === 'live'
                                ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200'
                                : callState === 'wrapup'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                                  : 'border-border bg-muted/60 text-foreground'
                        }`}
                    >
                        <span
                            className={`h-2 w-2 rounded-full ${
                                callState === 'live'
                                    ? 'bg-red-500 animate-pulse'
                                    : callState === 'wrapup'
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-500'
                            }`}
                        />
                        <span className="font-semibold hidden sm:inline">
                            {callState === 'live' ? 'Live' : callState === 'wrapup' ? 'Wrap-Up' : 'Ready'}
                        </span>
                        <span className="font-mono font-bold tabular-nums">{formatDuration(callDuration)}</span>

                        {callState === 'ready' && (
                            <button
                                type="button"
                                onClick={onStartCall}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                            >
                                <Play className="h-2.5 w-2.5 fill-current" />
                                Start
                            </button>
                        )}
                        {callState === 'live' && (
                            <button
                                type="button"
                                onClick={onWrapUpCall}
                                className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-500 cursor-pointer"
                            >
                                <Square className="h-2.5 w-2.5 fill-current" />
                                Wrap
                            </button>
                        )}
                        {callState === 'wrapup' && (
                            <button
                                type="button"
                                onClick={onResetTimer}
                                title="Reset call timer"
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
                            >
                                <RotateCcw className="h-2.5 w-2.5" />
                            </button>
                        )}
                    </div>

                    {/* Queue Filter Dropdown */}
                    <div className="relative">
                        <select
                            ref={tierSelectRef}
                            aria-label="Filter Call Mode queue"
                            value={selectedTier}
                            onChange={handleTierChange}
                            className="h-8 appearance-none rounded-lg border border-border bg-muted/60 pl-2.5 pr-7 text-xs font-medium text-foreground hover:bg-muted focus:border-primary focus:outline-none cursor-pointer"
                        >
                            <option value="All" className="bg-popover text-popover-foreground">
                                Overdue &amp; Reorder
                            </option>
                            <option value="High Risk" className="bg-popover text-popover-foreground">
                                Smart: High Risk
                            </option>
                            <option value="Upsell" className="bg-popover text-popover-foreground">
                                Smart: Easy Upsell
                            </option>
                            <option value="Platinum" className="bg-popover text-popover-foreground">
                                Platinum
                            </option>
                            <option value="Gold" className="bg-popover text-popover-foreground">
                                Gold
                            </option>
                            <option value="Silver" className="bg-popover text-popover-foreground">
                                Silver
                            </option>
                            <option value="Bronze" className="bg-popover text-popover-foreground">
                                Bronze
                            </option>
                            <option value="Dead" className="bg-popover text-popover-foreground">
                                Dead
                            </option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    </div>

                    {onStateChange && stateOptions.length > 0 && (
                        <div className="relative">
                            <select
                                aria-label="Filter Call Mode by State or UT"
                                value={selectedState}
                                onChange={(e) => onStateChange(e.target.value)}
                                className="h-8 max-w-[165px] appearance-none rounded-lg border border-border bg-muted/60 pl-2.5 pr-7 text-xs font-medium text-foreground hover:bg-muted focus:border-primary focus:outline-none cursor-pointer"
                            >
                                <option value="All" className="bg-popover text-popover-foreground">
                                    All States (36)
                                </option>
                                {stateOptions.map((opt) => (
                                    <option key={opt.value} value={opt.value} className="bg-popover text-popover-foreground">
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        </div>
                    )}

                    {onDistrictChange && selectedState !== 'All' && (
                        <div className="relative">
                            <select
                                aria-label="Filter Call Mode by District"
                                value={selectedDistrict}
                                onChange={(e) => onDistrictChange(e.target.value)}
                                className="h-8 max-w-[155px] appearance-none rounded-lg border border-border bg-muted/60 pl-2.5 pr-7 text-xs font-medium text-foreground hover:bg-muted focus:border-primary focus:outline-none cursor-pointer"
                            >
                                <option value="All" className="bg-popover text-popover-foreground">
                                    All Districts ({districtOptions.length})
                                </option>
                                {districtOptions.map((dist) => (
                                    <option key={dist} value={dist} className="bg-popover text-popover-foreground">
                                        {dist}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleCreateTask}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                        <ListPlus className="h-3.5 w-3.5" />
                        + New Task
                    </button>

                    {/* Docked Search, Tasks & AI Assistant Trigger */}
                    <div className="flex items-center gap-1 border-l border-border pl-1.5">
                        <button
                            type="button"
                            onClick={onOpenSearch}
                            title="Search Customers (Ctrl+K)"
                            className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                        >
                            <Search className="h-3.5 w-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={onOpenTasks}
                            title="View Partner Tasks"
                            aria-label="View Partner Tasks"
                            className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                        >
                            <ListTodo className="h-3.5 w-3.5" />
                        </button>
                        <NotificationBellDropdown />
                        {onToggleAiAssistant && (
                            <button
                                type="button"
                                onClick={onToggleAiAssistant}
                                title="Open AI CRM Assistant"
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
                            >
                                <Bot className="h-3.5 w-3.5" />
                                <span className="hidden md:inline">AI</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
};
