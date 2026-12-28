import React, { useMemo } from 'react';
import { AlertTriangle, Bell, Calendar, Clock } from 'lucide-react';
import {
  clampToBusinessHours,
  computeBusinessHoursFollowupDate,
} from '../../lib/leadsEngine';

export { clampToBusinessHours, computeBusinessHoursFollowupDate };

export const SCHEDULE_UPDATED_EVENT = 'madrosc:schedule-updated';

/**
 * Notify GlobalNotificationCenter immediately when a callback or task is scheduled/snoozed.
 */
export function emitScheduleUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SCHEDULE_UPDATED_EVENT));
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toLocalTimeStr(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function toLocalDateTimeStr(d: Date): string {
  return `${toLocalDateStr(d)}T${toLocalTimeStr(d)}`;
}

/**
 * Round a Date up to the next 15-minute mark (e.g. 14:07 -> 14:15).
 */
export function roundUpToNext15Min(date: Date): Date {
  const d = new Date(date.getTime());
  d.setSeconds(0, 0);
  const mins = d.getMinutes();
  const rem = mins % 15;
  if (rem > 0) {
    d.setMinutes(mins + (15 - rem));
  }
  return d;
}

/**
 * Smart default time for a chosen date:
 * - Today -> current time + 1 hour rounded to next 15-minute mark (clamped cleanly if evening)
 * - Future date -> 11:00 AM (prime Indian pharma business calling hour)
 */
export function smartDefaultTimeForDate(dateStr: string): string {
  const todayStr = toLocalDateStr(new Date());
  if (dateStr === todayStr) {
    const d = new Date(Date.now() + 60 * 60_000);
    const rounded = roundUpToNext15Min(d);
    if (rounded.getHours() * 60 + rounded.getMinutes() > 19 * 60 + 30) {
      return '19:30';
    }
    if (rounded.getHours() * 60 + rounded.getMinutes() < 9 * 60 + 30) {
      return '10:30';
    }
    return toLocalTimeStr(rounded);
  }
  return '11:00';
}

/**
 * Parse a `YYYY-MM-DDTHH:mm` local value into a valid UTC ISO string with zero UTC drift.
 */
export function localDateTimeToIso(dateTimeLocal: string): string | null {
  if (!dateTimeLocal) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(dateTimeLocal.trim());
  if (!match) {
    const parsed = new Date(dateTimeLocal);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const [, y, m, d, hh, mm] = match;
  const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function buildFutureLocalDateTime(options: {
  addMinutes?: number;
  daysFromToday?: number;
  hour?: number;
  minute?: number;
  respectBusinessHours?: boolean;
}): string {
  if (options.addMinutes !== undefined) {
    const raw = new Date(Date.now() + options.addMinutes * 60_000);
    raw.setSeconds(0, 0);
    const finalDt = options.respectBusinessHours ? clampToBusinessHours(raw) : raw;
    return toLocalDateTimeStr(finalDt);
  }
  const d = new Date();
  d.setDate(d.getDate() + (options.daysFromToday ?? 1));
  d.setHours(options.hour ?? 11, options.minute ?? 0, 0, 0);
  return toLocalDateTimeStr(d);
}

/**
 * Format exact callback date + time cleanly in IST style: e.g., `26 Dec · 11:30 AM`.
 */
export function formatCallbackIst(isoOrLocal: string | null | undefined): string {
  if (!isoOrLocal) return '—';
  const dt = new Date(isoOrLocal);
  if (Number.isNaN(dt.getTime())) return '—';
  const datePart = dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
  const timePart = dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart.toUpperCase()}`;
}

export function formatCallbackTimeOnly(isoOrLocal: string | null | undefined): string {
  if (!isoOrLocal) return '—';
  const dt = new Date(isoOrLocal);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt
    .toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
}

export function formatCallbackPreview(dateTimeLocal: string): string {
  const iso = localDateTimeToIso(dateTimeLocal);
  if (!iso) return '';
  const dt = new Date(iso);
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const tmr = new Date(now);
  tmr.setDate(tmr.getDate() + 1);
  const tmrStr = toLocalDateStr(tmr);
  const valDateStr = toLocalDateStr(dt);

  const dayLabel =
    valDateStr === todayStr
      ? 'Today'
      : valDateStr === tmrStr
        ? 'Tomorrow'
        : dt.toLocaleDateString('en-IN', { weekday: 'short' });
  const dateLabel = dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const timeLabel = dt
    .toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    .toUpperCase();
  return `${dayLabel}, ${dateLabel} at ${timeLabel} IST`;
}

type PresetId = '15m' | '30m' | '1h' | '2h' | 'today5' | 'tmrw11';

const PRESETS: { id: PresetId; label: string; compute: () => string }[] = [
  { id: '15m', label: '+15m', compute: () => buildFutureLocalDateTime({ addMinutes: 15 }) },
  { id: '30m', label: '+30m', compute: () => buildFutureLocalDateTime({ addMinutes: 30, respectBusinessHours: true }) },
  { id: '1h', label: '+1h', compute: () => buildFutureLocalDateTime({ addMinutes: 60, respectBusinessHours: true }) },
  { id: '2h', label: '+2h', compute: () => buildFutureLocalDateTime({ addMinutes: 120, respectBusinessHours: true }) },
  {
    id: 'today5',
    label: 'Today 5 PM',
    compute: () => {
      const target = new Date();
      target.setHours(17, 0, 0, 0);
      if (target.getTime() <= Date.now()) {
        return toLocalDateTimeStr(clampToBusinessHours(roundUpToNext15Min(new Date(Date.now() + 60 * 60_000))));
      }
      return toLocalDateTimeStr(target);
    },
  },
  {
    id: 'tmrw11',
    label: 'Tmrw 11 AM',
    compute: () => buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }),
  },
];

export interface FollowUpDateTimePickerProps {
  /** Local datetime string: `YYYY-MM-DDTHH:mm`. */
  value: string;
  onChange: (nextLocalDateTime: string) => void;
  variant?: 'partner' | 'growth';
  disabled?: boolean;
  className?: string;
}

export const FollowUpDateTimePicker: React.FC<FollowUpDateTimePickerProps> = ({
  value,
  onChange,
  variant = 'partner',
  disabled = false,
  className = '',
}) => {
  const [activePreset, setActivePreset] = React.useState<PresetId | null>(null);

  const [datePart, timePart] = useMemo(() => {
    if (!value || !value.includes('T')) {
      const defDate = buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 });
      const [d, t] = defDate.split('T');
      return [d, t.slice(0, 5)];
    }
    const [d, t] = value.split('T');
    return [d, (t || '11:00').slice(0, 5)];
  }, [value]);

  const isPast = useMemo(() => {
    const iso = localDateTimeToIso(`${datePart}T${timePart}`);
    if (!iso) return false;
    return new Date(iso).getTime() < Date.now() - 60_000;
  }, [datePart, timePart]);

  const previewText = useMemo(
    () => formatCallbackPreview(`${datePart}T${timePart}`),
    [datePart, timePart],
  );

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setActivePreset(null);
    const todayStr = toLocalDateStr(new Date());
    // When switching to Today or from Today/default, pick smart business time (never 12:00 AM)
    const nextTime =
      nextDate === todayStr || timePart === '00:00'
        ? smartDefaultTimeForDate(nextDate)
        : timePart || smartDefaultTimeForDate(nextDate);
    onChange(`${nextDate}T${nextTime}`);
  };

  const handleTimeChange = (nextTime: string) => {
    if (!nextTime) return;
    setActivePreset(null);
    onChange(`${datePart}T${nextTime.slice(0, 5)}`);
  };

  const handlePresetClick = (preset: (typeof PRESETS)[number]) => {
    setActivePreset(preset.id);
    onChange(preset.compute());
  };

  const isGrowth = variant === 'growth';
  const activePillClass = isGrowth
    ? 'border-[#0F6B54] bg-[#0F6B54] text-white'
    : 'border-indigo-600 bg-indigo-600 text-white';

  const inputFocusClass = isGrowth
    ? 'focus:border-[#0F6B54] focus:ring-emerald-500/15'
    : 'focus:border-indigo-500 focus:ring-indigo-500/15';

  return (
    <div className={`space-y-1.5 ${className}`}>
      {/* Side-by-side Date + Exact Time inputs */}
      <div className="grid grid-cols-[1fr_118px] gap-1.5">
        <div className="relative">
          <Calendar className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="date"
            aria-label="Follow-up date"
            disabled={disabled}
            value={datePart}
            onChange={(e) => handleDateChange(e.target.value)}
            className={`w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-7 pr-2 py-1.5 text-[11.5px] font-medium text-foreground focus:outline-none focus:ring-2 tabular-nums ${inputFocusClass}`}
          />
        </div>
        <div className="relative">
          <Clock className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="time"
            aria-label="Follow-up time"
            disabled={disabled}
            value={timePart}
            onChange={(e) => handleTimeChange(e.target.value)}
            className={`w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-7 pr-1.5 py-1.5 text-[11.5px] font-medium text-foreground focus:outline-none focus:ring-2 tabular-nums ${inputFocusClass}`}
          />
        </div>
      </div>

      {/* 1-Click Quick Schedule Presets */}
      <div className="flex flex-wrap items-center gap-1">
        {PRESETS.map((preset) => {
          const active = activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => handlePresetClick(preset)}
              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                active
                  ? activePillClass
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Past-Time Guard OR Live Alarm Confirmation Preview */}
      {isPast ? (
        <p className="flex items-center gap-1 text-[10.5px] font-semibold text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          Time already passed — choose a future time for alarm
        </p>
      ) : previewText ? (
        <p className="flex items-center gap-1 text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
          <Bell
            className={`h-3 w-3 shrink-0 ${
              isGrowth ? 'text-[#0F6B54] dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'
            }`}
          />
          <span>Screen alarm set for {previewText}</span>
        </p>
      ) : null}
    </div>
  );
};
