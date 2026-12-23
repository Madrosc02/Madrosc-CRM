import React from 'react';
import { ArrowRight, PhoneCall, RotateCcw } from 'lucide-react';
import type { CallModeSessionSnapshot } from '../../hooks/useCallModeSession';

interface ResumeCallSessionBannerProps {
    session: CallModeSessionSnapshot | null;
    isFromPreviousDay?: boolean;
    entityLabel: string; // e.g. "Client" or "Lead"
    onResume: () => void;
    onStartFromFirst: () => void;
}

export const ResumeCallSessionBanner: React.FC<ResumeCallSessionBannerProps> = ({
    session,
    isFromPreviousDay = false,
    entityLabel,
    onResume,
    onStartFromFirst,
}) => {
    if (!session || !session.lastEntityId) return null;

    const calledCount = session.calledTodayIds.length;
    const statusText = isFromPreviousDay
        ? `Yesterday's checkpoint · Last ${entityLabel.toLowerCase()}: ${session.lastEntityName || 'Saved spot'}`
        : session.lastEntityCompleted
          ? `Paused after ${calledCount} ${calledCount === 1 ? 'call' : 'calls'} today · Next up after ${session.lastEntityName || 'last call'}`
          : `Left midway on ${session.lastEntityName || `saved ${entityLabel.toLowerCase()}`}${
                calledCount > 0 ? ` · ${calledCount} called today` : ''
            }`;

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/10 via-card to-sky-500/5 px-4 py-2.5 shadow-sm">
            <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
                    <PhoneCall className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground">Resume Call Session</p>
                    <p className="text-[11px] text-muted-foreground truncate">{statusText}</p>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                    type="button"
                    onClick={onStartFromFirst}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                    <RotateCcw className="h-3 w-3" />
                    Start from #1
                </button>
                <button
                    type="button"
                    onClick={onResume}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500 shadow-sm cursor-pointer"
                >
                    Resume Calling
                    <ArrowRight className="h-3.5 w-3.5" />
                </button>
            </div>
        </div>
    );
};
