import React from 'react';
import { Lock, ShieldCheck, Users } from 'lucide-react';
import type { DistrictAvailabilityInfo } from '../../types';

interface TerritoryStatusPillProps {
  availability?: DistrictAvailabilityInfo | null;
  compact?: boolean;
  showInquiryCount?: boolean;
}

/**
 * True post-onboarding-only Partner CRM territory status pill.
 * A district is Locked ONLY when an active onboarded Partner CRM client holds Monopoly.
 * Leads never lock or reserve a district; concurrent inquiries show as a non-blocking tag.
 */
export const TerritoryStatusPill: React.FC<TerritoryStatusPillProps> = ({
  availability,
  compact = false,
  showInquiryCount = false,
}) => {
  if (!availability) return null;

  const status = availability.availabilityStatus;
  const activeInquiries = availability.activeLeadCount ?? 0;

  const inquiryBadge =
    showInquiryCount && activeInquiries > 0 ? (
      <span
        title={`${activeInquiries} unconverted lead inquiry/inquiries currently exploring this district (non-blocking)`}
        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-indigo-700/60 dark:bg-indigo-950/35 dark:text-indigo-200 dark:shadow-none"
      >
        <Users className="size-2.5 shrink-0" />
        {activeInquiries} Active {activeInquiries === 1 ? 'Inquiry' : 'Inquiries'} in District
      </span>
    ) : null;

  if (status === 'Locked') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span
          title={`Locked by active Partner ${availability.lockedByName || 'Client'}`}
          className="inline-flex items-center gap-1 rounded-full border border-[#F87171] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-semibold text-[#991B1B] shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200 dark:shadow-none"
        >
          <Lock className="size-2.5 shrink-0" />
          {compact
            ? 'Locked by Partner'
            : `Locked by Active Partner · ${availability.lockedByName || 'Client'}`}
        </span>
        {inquiryBadge}
      </span>
    );
  }

  if (status === 'Non-Monopoly Open') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span
          title={`${availability.nonMonopolyCount} Non-Monopoly partner(s) active; open for additional partners`}
          className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-sky-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200 dark:shadow-none"
        >
          <Users className="size-2.5 shrink-0" />
          {compact ? 'Non-Monopoly Open' : `Non-Monopoly Open (${availability.nonMonopolyCount})`}
        </span>
        {inquiryBadge}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        title="Vacant district — available for exclusive Monopoly allocation upon onboarding"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200 dark:shadow-none"
      >
        <ShieldCheck className="size-2.5 shrink-0" />
        {compact ? 'Vacant · Monopoly Available' : 'Vacant · Monopoly Available'}
      </span>
      {inquiryBadge}
    </span>
  );
};
