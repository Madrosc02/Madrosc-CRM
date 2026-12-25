import React, { useEffect, useState } from 'react';
import { AlertTriangle, TrendingUp } from 'lucide-react';
import {
  ACTIVITY_LOGGED_EVENT,
  computeExpectedCallsNow,
  DEFAULT_ACTIVITY_SETTINGS,
  getIstMinutesOfDay,
  parseTimeToMinutes,
} from '../../services/activityLogger';

export interface LiveSelfScorecardPillProps {
  callsToday: number;
  connectedToday: number;
  quotesToday: number;
  scheduledClearedToday: number;
  scheduledDueToday: number;
  dailyTarget?: number;
  workStartIst?: string;
  workEndIst?: string;
  onFocusScheduled?: () => void;
}

/**
 * Compact, calm live self-pacing pill shown inside both Call Mode headers.
 * Plus End-of-Day (> 17:15 IST) unfinished scheduled calls nudge.
 */
export const LiveSelfScorecardPill: React.FC<LiveSelfScorecardPillProps> = ({
  callsToday,
  connectedToday,
  quotesToday,
  scheduledClearedToday,
  scheduledDueToday,
  dailyTarget = DEFAULT_ACTIVITY_SETTINGS.dailyCallTarget,
  workStartIst = DEFAULT_ACTIVITY_SETTINGS.workStartIst,
  workEndIst = DEFAULT_ACTIVITY_SETTINGS.workEndIst,
  onFocusScheduled,
}) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    const refresh = () => setTick((t) => t + 1);
    window.addEventListener(ACTIVITY_LOGGED_EVENT, refresh);
    const id = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(ACTIVITY_LOGGED_EVENT, refresh);
      window.clearInterval(id);
    };
  }, []);

  const expectedNow = computeExpectedCallsNow(dailyTarget, workStartIst, workEndIst);
  const onPace = expectedNow === 0 || callsToday >= Math.max(1, expectedNow - 2);
  const nowMin = getIstMinutesOfDay(new Date().toISOString());
  const eodWarningActive = nowMin >= parseTimeToMinutes('17:15') && scheduledDueToday > 0;

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <span
        title={`Target: ${dailyTarget} calls/day (${workStartIst}–${workEndIst} IST) · Expected pace right now: ~${expectedNow} calls`}
        className={`hidden xl:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold tabular-nums whitespace-nowrap ${
          onPace
            ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
            : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
        }`}
      >
        <TrendingUp className="size-3 shrink-0" />
        <span>
          Today: <strong>{callsToday}/{dailyTarget}</strong> Calls ·{' '}
          <strong>{connectedToday}</strong> Connected ·{' '}
          <strong>{quotesToday}</strong> Quotes ·{' '}
          <strong>
            {scheduledClearedToday}/{scheduledClearedToday + scheduledDueToday}
          </strong>{' '}
          Sched
        </span>
      </span>

      {eodWarningActive && (
        <button
          type="button"
          onClick={onFocusScheduled}
          className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-100/90 dark:bg-amber-950/60 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-200/80 cursor-pointer whitespace-nowrap"
        >
          <AlertTriangle className="size-3 shrink-0" />
          {scheduledDueToday} scheduled call{scheduledDueToday === 1 ? '' : 's'} still due today
        </button>
      )}
    </div>
  );
};
