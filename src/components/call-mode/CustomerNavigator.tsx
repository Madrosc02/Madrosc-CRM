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
        <footer className="sticky bottom-0 z-30 border-t border-border bg-card/95 px-4 py-2.5 text-foreground backdrop-blur md:px-6">
            <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3">
                <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-foreground">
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
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>

                    <div className="text-center px-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground block leading-none">
                            Customer
                        </span>
                        <span className="text-sm font-bold tabular-nums text-foreground">
                            {totalCustomers > 0 ? currentIndex + 1 : 0} / {totalCustomers}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={handleNext}
                        disabled={currentIndex >= totalCustomers - 1}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                        Next
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={onToggleAutoAdvance}
                        className="h-3.5 w-3.5 rounded border-border bg-card text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Auto-Advance on Save</span>
                </label>
            </div>
        </footer>
    );
};
