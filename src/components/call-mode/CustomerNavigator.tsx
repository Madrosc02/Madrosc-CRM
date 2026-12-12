import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CustomerNavigatorProps {
    currentIndex: number;
    totalCustomers: number;
    autoAdvance: boolean;
    onToggleAutoAdvance: () => void;
    handlePrevious: () => void;
    handleNext: () => void;
}

export const CustomerNavigator: React.FC<CustomerNavigatorProps> = ({
    currentIndex,
    totalCustomers,
    autoAdvance,
    onToggleAutoAdvance,
    handlePrevious,
    handleNext,
}) => {
    return (
        <footer className="sticky bottom-0 z-30 border-t border-slate-800/90 bg-[#0b1220]/95 px-4 py-3 text-white backdrop-blur md:px-6">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
                <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
                    <span className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                        ← / →
                    </span>
                    <span>Keyboard navigate</span>
                </div>

                <div className="flex items-center gap-3 mx-auto sm:mx-0">
                    <button
                        type="button"
                        onClick={handlePrevious}
                        disabled={currentIndex === 0}
                        aria-label="Previous customer"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>

                    <div className="text-center px-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block leading-none">
                            Customer
                        </span>
                        <span className="text-sm font-bold tabular-nums text-white">
                            {totalCustomers > 0 ? currentIndex + 1 : 0} / {totalCustomers}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={handleNext}
                        disabled={currentIndex >= totalCustomers - 1}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                        Next
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={onToggleAutoAdvance}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                    />
                    <span>Auto-Advance on Save</span>
                </label>
            </div>
        </footer>
    );
};
