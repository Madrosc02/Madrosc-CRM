import React from 'react';
import { Clock, Lock, ShieldCheck, Users } from 'lucide-react';
import type { DistrictAvailabilityInfo } from '../../types';

interface TerritoryStatusPillProps {
  availability?: DistrictAvailabilityInfo | null;
  compact?: boolean;
}

export const TerritoryStatusPill: React.FC<TerritoryStatusPillProps> = ({
  availability,
  compact = false,
}) => {
  if (!availability) return null;

  const status = availability.availabilityStatus;

  if (status === 'Locked') {
    return (
      <span
        title={`Locked by ${availability.lockedByName || 'Active Monopoly Partner'}`}
        className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200"
      >
        <Lock className="size-2.5 shrink-0" />
        {compact ? 'Locked' : `Locked · ${availability.lockedByName || 'Client'}`}
      </span>
    );
  }

  if (status === 'Monopoly Reserved') {
    const hrs = Math.max(1, Math.ceil(availability.hoursRemaining ?? 72));
    return (
      <span
        title={`Soft-locked by ${availability.lockedByName || 'Lead'} (${availability.assignedTo || 'Acquisition'})`}
        className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200"
      >
        <Clock className="size-2.5 shrink-0" />
        {compact ? `Reserved (${hrs}h)` : `Monopoly Reserved (${hrs}h)`}
      </span>
    );
  }

  if (status === 'Non-Monopoly Open') {
    return (
      <span
        title={`${availability.nonMonopolyCount} Non-Monopoly partner(s) active; open for additional partners`}
        className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-200"
      >
        <Users className="size-2.5 shrink-0" />
        {compact ? 'Non-Monopoly Open' : `Non-Monopoly Open (${availability.nonMonopolyCount})`}
      </span>
    );
  }

  return (
    <span
      title="Vacant district — available for exclusive Monopoly allocation"
      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200"
    >
      <ShieldCheck className="size-2.5 shrink-0" />
      {compact ? 'Vacant · Monopoly Open' : 'Vacant - Monopoly Available'}
    </span>
  );
};
