import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  History,
  MessageCircle,
  Phone,
  PhoneCall,
  Pin,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { UNIFIED_CALL_OUTCOMES } from '../../lib/leadsEngine';
import { formatActivityRemark, type ActivityOutcome } from '../../lib/activityTelemetry';
import {
  buildCustomerRemarkHistory,
  buildLeadRemarkHistory,
  type CallbackHistoryTone,
} from '../../lib/callbackRemarkHistory';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { buildWhatsAppUrl } from '../../utils';
import { updateCustomerNextFollowUp } from '../../services/api';
import { fetchLeadActivitiesForLead, updateLeadFollowupMeta } from '../../services/leadsApi';
import type { LeadActivity, Remark } from '../../types';
import {
  closeSupersededCallbackTasks,
  completeSmartTask,
  createSmartTask,
  markEntityCallNotificationsHandledInDb,
  stampTasksReminderNotified,
  syncAllOpenCallbackTasksDueDate,
} from '../../services/smartTasksApi';
import { checkRemarkQuality, logCrmActivity } from '../../services/activityLogger';
import {
  buildFutureLocalDateTime,
  emitScheduleUpdated,
  FollowUpDateTimePicker,
  formatCallbackIst,
  formatCallbackTimeOnly,
  localDateTimeToIso,
} from '../common/FollowUpDateTimePicker';
import { markAlarmAcked } from '../../lib/smartNotificationEngine';

export interface QuickCallbackTarget {
  dedupeKey: string;
  entityType: 'lead' | 'customer' | 'task';
  entityId: string;
  workspace: 'Partner CRM' | 'Madrosc Growth';
  name: string;
  phone: string;
  subtitle: string;
  scheduledAtIso: string;
  actionUrl: string;
  taskIds: string[];
  notificationId?: string | null;
}

interface QuickCallbackHandlerModalProps {
  target: QuickCallbackTarget | null;
  nearbyCountForSlot?: (iso: string, excludeEntityId?: string | null) => number;
  onClose: () => void;
  onCompleted: (target: QuickCallbackTarget) => void;
  onSnoozed: (target: QuickCallbackTarget, newIso: string, minutesLabel: string) => void;
  onDismissed: (target: QuickCallbackTarget) => void;
  onOpenFullScreen: (target: QuickCallbackTarget) => void;
}

const PARTNER_OUTCOMES: { value: ActivityOutcome; label: string; suggestFollowUp: boolean; days: number }[] = [
  { value: 'Connected', label: 'Connected', suggestFollowUp: false, days: 5 },
  { value: 'PaymentPromised', label: 'Payment Promised', suggestFollowUp: true, days: 2 },
  { value: 'OrderTaken', label: 'Order Taken', suggestFollowUp: false, days: 7 },
  { value: 'QuoteSent', label: 'Quote Sent', suggestFollowUp: true, days: 2 },
  { value: 'NoAnswer', label: 'No Answer', suggestFollowUp: true, days: 1 },
];

const OUTCOME_TONE_CLASSES: Record<CallbackHistoryTone, string> = {
  emerald:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  blue:
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  amber:
    'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  neutral:
    'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

export const QuickCallbackHandlerModal: React.FC<QuickCallbackHandlerModalProps> = ({
  target,
  nearbyCountForSlot,
  onClose,
  onCompleted,
  onSnoozed,
  onDismissed,
  onOpenFullScreen,
}) => {
  const { customers, remarks, getRemarksForCustomer, addRemark, isDemoMode } = useApp();
  const { leads, leadActivities, logLeadCall, rescheduleLeadFollowup } = useLeads();
  const { user, userDisplayName } = useAuth();
  const { addToast } = useToast();

  const userId = user?.id || null;
  const senderName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  const [leadOutcomeIdx, setLeadOutcomeIdx] = useState<number>(0);
  const [partnerOutcome, setPartnerOutcome] = useState<ActivityOutcome>('Connected');
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [scheduleNext, setScheduleNext] = useState(false);
  const [nextDateTime, setNextDateTime] = useState(() =>
    buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }),
  );
  const [saving, setSaving] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [fetchedCustomerRemarks, setFetchedCustomerRemarks] = useState<{
    entityId: string;
    rows: Remark[];
  } | null>(null);
  const [fetchedLeadActivities, setFetchedLeadActivities] = useState<{
    entityId: string;
    rows: LeadActivity[];
  } | null>(null);
  const historyScrollRef = useRef<HTMLDivElement | null>(null);

  const isLead = target?.entityType === 'lead';
  const isCustomer = target?.entityType === 'customer';
  const isGrowth = target?.workspace === 'Madrosc Growth';

  const leadObj = useMemo(
    () => (isLead && target ? leads.find((l) => l.id === target.entityId) || null : null),
    [isLead, target, leads],
  );
  const customerObj = useMemo(
    () => (isCustomer && target ? customers.find((c) => c.id === target.entityId) || null : null),
    [isCustomer, target, customers],
  );

  // Reset form cleanly whenever a new target opens
  useEffect(() => {
    if (!target) return;
    setLeadOutcomeIdx(0);
    setPartnerOutcome('Connected');
    setNotes('');
    setNotesError(null);
    setScheduleNext(false);
    setNextDateTime(buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }));
    setSaving(false);
    setCopiedPhone(false);
    setHistoryExpanded(false);
    if (historyScrollRef.current) {
      historyScrollRef.current.scrollTop = 0;
    }
  }, [target?.dedupeKey, target?.entityId]);

  // Fetch full remark/activity history for the active party (bypasses global 500-row cap on Partner CRM remarks)
  useEffect(() => {
    if (!target || isDemoMode || (!isCustomer && !isLead) || !target.entityId) {
      setLoadingHistory(false);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);

    const run = async () => {
      try {
        if (isCustomer) {
          const rows = await getRemarksForCustomer(target.entityId);
          if (!cancelled) {
            setFetchedCustomerRemarks({ entityId: target.entityId, rows });
          }
        } else if (isLead) {
          const rows = await fetchLeadActivitiesForLead(target.entityId);
          if (!cancelled) {
            setFetchedLeadActivities({ entityId: target.entityId, rows });
          }
        }
      } catch {
        // Keep in-memory history visible silently if offline or transiently failing
      } finally {
        if (!cancelled) {
          setLoadingHistory(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [target?.dedupeKey, target?.entityType, target?.entityId, isCustomer, isLead, isDemoMode, getRemarksForCustomer]);

  const historyItems = useMemo(() => {
    if (!target || !target.entityId) return [];
    if (isCustomer) {
      const freshRows =
        fetchedCustomerRemarks?.entityId === target.entityId ? fetchedCustomerRemarks.rows : [];
      return buildCustomerRemarkHistory({
        inMemoryRemarks: remarks,
        fetchedRemarks: freshRows,
        customerId: target.entityId,
        pinnedRemarkIds: customerObj?.pinnedRemarkIds,
      });
    }
    if (isLead) {
      const freshRows =
        fetchedLeadActivities?.entityId === target.entityId ? fetchedLeadActivities.rows : [];
      return buildLeadRemarkHistory({
        inMemoryActivities: leadActivities,
        fetchedActivities: freshRows,
        leadId: target.entityId,
      });
    }
    return [];
  }, [
    target,
    isCustomer,
    isLead,
    remarks,
    leadActivities,
    fetchedCustomerRemarks,
    fetchedLeadActivities,
    customerObj?.pinnedRemarkIds,
  ]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, saving, onClose]);

  if (!target || typeof document === 'undefined') return null;

  const phone =
    target.phone ||
    leadObj?.phoneNormalized ||
    customerObj?.contact ||
    customerObj?.phone ||
    '';
  const territory = leadObj
    ? [leadObj.district, leadObj.state].filter(Boolean).join(', ')
    : customerObj
      ? [customerObj.district, customerObj.state].filter(Boolean).join(', ')
      : '';
  const lastNote =
    leadObj?.nextFollowupNote ||
    leadObj?.lastCallDisposition ||
    customerObj?.nextFollowUpNote ||
    target.subtitle ||
    'Scheduled callback';
  const waUrl = phone ? buildWhatsAppUrl(phone, `Namaste ${target.name}, following up from Madrosc Pharma regarding our scheduled call.`) : null;

  const selectedLeadSpec = UNIFIED_CALL_OUTCOMES[leadOutcomeIdx] || UNIFIED_CALL_OUTCOMES[0];
  const nextIsoPreview = scheduleNext ? localDateTimeToIso(nextDateTime) : null;
  const conflictCount =
    scheduleNext && nextIsoPreview && nearbyCountForSlot
      ? nearbyCountForSlot(nextIsoPreview, target.entityId)
      : 0;

  const finalizeHandled = async () => {
    markAlarmAcked(target.dedupeKey);
    await Promise.allSettled([
      userId
        ? markEntityCallNotificationsHandledInDb({
            recipientUserId: userId,
            entityType: target.entityType,
            entityId: target.entityId,
          })
        : Promise.resolve(),
      stampTasksReminderNotified(target.taskIds),
    ]);
  };

  const handleCopyPhone = () => {
    if (!phone) return;
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedPhone(true);
    addToast(`Copied ${phone}`, 'success');
    setTimeout(() => setCopiedPhone(false), 1600);
  };

  const handleQuickRetry = async (preset: 'no_answer' | 'busy' | 'switched_off') => {
    if (saving) return;
    setSaving(true);
    const now = Date.now();
    const retryIso =
      preset === 'no_answer'
        ? localDateTimeToIso(buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }))!
        : preset === 'busy'
          ? new Date(now + 2 * 60 * 60_000).toISOString()
          : new Date(now + 4 * 60 * 60_000).toISOString();
    const noteText =
      preset === 'no_answer'
        ? 'Called back from reminder — No Answer / Ringing. Auto-retry set for tomorrow 11:00 AM.'
        : preset === 'busy'
          ? 'Called back from reminder — Line busy. Auto-retry set in 2 hours.'
          : 'Called back from reminder — Switched off / Not reachable. Auto-retry set in 4 hours.';
    const label = preset === 'no_answer' ? 'No Answer · +1d' : preset === 'busy' ? 'Busy · +2h' : 'Switched Off · +4h';

    try {
      if (isLead && leadObj) {
        await logLeadCall({
          leadId: leadObj.id,
          outcome: 'No Answer / Ringing / Switched Off',
          notes: noteText,
          nextFollowupAt: retryIso,
          durationSeconds: 0,
          isConnected: false,
        });
        await updateLeadFollowupMeta(leadObj.id, {
          nextFollowupAt: retryIso,
          ownerId: userId,
          note: noteText,
        });
        await closeSupersededCallbackTasks({
          entityType: 'lead',
          entityId: leadObj.id,
          completedByUserId: userId,
          completedByName: senderName,
          reason: `Rescheduled via quick popup (${label})`,
        });
        await createSmartTask({
          title: `Scheduled Callback: ${leadObj.firmName}`,
          description: noteText,
          priority: 'High',
          category: 'Scheduled Callback',
          workspace: 'leads_acquisition',
          dueDateIso: retryIso,
          assignedToUserId: userId,
          assignedToName: senderName,
          assignedToRole: 'Executive',
          createdByUserId: userId,
          createdByName: senderName,
          leadId: leadObj.id,
          entityName: leadObj.firmName,
        });
      } else if (isCustomer && customerObj) {
        const owner = extractOwnerTag(customerObj.tags) || senderName;
        await addRemark(
          customerObj.id,
          formatActivityRemark({
            channel: 'Call',
            outcome: 'NoAnswer',
            execName: owner,
            body: noteText,
          }),
        );
        await updateCustomerNextFollowUp(customerObj.id, {
          nextFollowUpAt: retryIso,
          ownerId: userId,
          note: noteText,
        });
        await closeSupersededCallbackTasks({
          entityType: 'customer',
          entityId: customerObj.id,
          completedByUserId: userId,
          completedByName: senderName,
          reason: `Rescheduled via quick popup (${label})`,
        });
        await createSmartTask({
          title: `Scheduled Callback: ${customerObj.firmName || customerObj.name}`,
          description: noteText,
          priority: 'Medium',
          category: 'Scheduled Callback',
          workspace: 'partner_crm',
          dueDateIso: retryIso,
          assignedToUserId: userId,
          assignedToName: senderName,
          assignedToRole: 'Executive',
          createdByUserId: userId,
          createdByName: senderName,
          customerId: customerObj.id,
          customerName: customerObj.firmName || customerObj.name,
          entityName: customerObj.firmName || customerObj.name,
        });
      } else {
        await syncAllOpenCallbackTasksDueDate({
          entityType: target.entityType,
          entityId: target.entityId,
          taskIds: target.taskIds,
          newDueDateIso: retryIso,
          ownerId: userId,
        });
      }

      void logCrmActivity({
        userId,
        userName: senderName,
        workspace: isGrowth ? 'leads_acquisition' : 'partner_crm',
        actionType: 'call_logged',
        entityType: target.entityType,
        entityId: target.entityId,
        entityName: target.name,
        districtState: territory || null,
        outcome: label,
        summaryText: noteText,
        metadata: { via_quick_popup: true, is_connected: false, scheduled_for: retryIso },
      });

      await finalizeHandled();
      emitScheduleUpdated();
      addToast(`Saved "${label}" for ${target.name} · Next alarm ${formatCallbackIst(retryIso)}`, 'success');
      onCompleted(target);
    } catch (err: any) {
      addToast(err?.message || 'Could not save quick retry.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndDone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const outcomeLabel = isLead ? selectedLeadSpec.outcome : partnerOutcome;
    const isConnected = isLead ? selectedLeadSpec.isConnected : partnerOutcome !== 'NoAnswer';

    if (isLead || isCustomer) {
      const check = checkRemarkQuality(outcomeLabel, notes);
      if (!check.ok) {
        setNotesError(check.reason || 'Please enter a short meaningful remark.');
        return;
      }
    }
    setNotesError(null);

    const followIso = scheduleNext ? localDateTimeToIso(nextDateTime) : null;
    const finalNote = notes.trim() || outcomeLabel;

    setSaving(true);
    try {
      if (isLead && leadObj) {
        await logLeadCall({
          leadId: leadObj.id,
          outcome: selectedLeadSpec.outcome,
          notes: finalNote,
          nextFollowupAt: followIso,
          durationSeconds: 0,
          isConnected,
        });
        await updateLeadFollowupMeta(leadObj.id, {
          nextFollowupAt: followIso,
          ownerId: followIso ? userId : null,
          note: followIso ? finalNote.slice(0, 300) : null,
        });
        await closeSupersededCallbackTasks({
          entityType: 'lead',
          entityId: leadObj.id,
          completedByUserId: userId,
          completedByName: senderName,
          reason: `Handled via Quick Callback Popup (${selectedLeadSpec.shortLabel})`,
        });
        if (followIso) {
          await createSmartTask({
            title: `Scheduled Callback: ${leadObj.firmName}`,
            description: finalNote,
            priority: isConnected ? 'Medium' : 'High',
            category: 'Scheduled Callback',
            workspace: 'leads_acquisition',
            dueDateIso: followIso,
            assignedToUserId: userId,
            assignedToName: senderName,
            assignedToRole: 'Executive',
            createdByUserId: userId,
            createdByName: senderName,
            leadId: leadObj.id,
            entityName: leadObj.firmName,
          });
        }
      } else if (isCustomer && customerObj) {
        const owner = extractOwnerTag(customerObj.tags) || senderName;
        await addRemark(
          customerObj.id,
          formatActivityRemark({
            channel: 'Call',
            outcome: partnerOutcome,
            execName: owner,
            body: finalNote,
          }),
        );
        await updateCustomerNextFollowUp(customerObj.id, {
          nextFollowUpAt: followIso,
          ownerId: followIso ? userId : null,
          note: followIso ? finalNote.slice(0, 300) : null,
        });
        await closeSupersededCallbackTasks({
          entityType: 'customer',
          entityId: customerObj.id,
          completedByUserId: userId,
          completedByName: senderName,
          reason: `Handled via Quick Callback Popup (${partnerOutcome})`,
        });
        if (followIso) {
          await createSmartTask({
            title: `Scheduled Callback: ${customerObj.firmName || customerObj.name}`,
            description: finalNote,
            priority: partnerOutcome === 'PaymentPromised' ? 'High' : 'Medium',
            category: 'Scheduled Callback',
            workspace: 'partner_crm',
            dueDateIso: followIso,
            assignedToUserId: userId,
            assignedToName: senderName,
            assignedToRole: 'Executive',
            createdByUserId: userId,
            createdByName: senderName,
            customerId: customerObj.id,
            customerName: customerObj.firmName || customerObj.name,
            entityName: customerObj.firmName || customerObj.name,
          });
        }
      } else {
        // Standalone task callback — mark matching task(s) done cleanly
        const taskIdsToClose = Array.from(new Set([...(target.taskIds || []), target.entityId].filter(Boolean)));
        await Promise.allSettled(
          taskIdsToClose.map((tid) =>
            completeSmartTask({
              task: {
                id: tid,
                title: target.name,
                task: target.subtitle,
                priority: 'Medium',
                category: 'Scheduled Callback',
                workspace: isGrowth ? 'leads_acquisition' : 'partner_crm',
                dueDate: target.scheduledAtIso,
                completed: false,
                assignedToUserId: userId,
                assignedToName: senderName,
                assignedToRole: 'Executive',
                createdByUserId: null,
                createdByName: null,
                customerId: null,
                customerName: null,
                leadId: null,
                entityName: target.name,
                completedAt: null,
                completedByUserId: null,
                completionNote: null,
                reminderNotifiedAt: null,
              },
              completedByUserId: userId,
              completedByName: senderName,
              completionNote: finalNote,
            }),
          ),
        );
      }

      void logCrmActivity({
        userId,
        userName: senderName,
        workspace: isGrowth ? 'leads_acquisition' : 'partner_crm',
        actionType: 'call_logged',
        entityType: target.entityType,
        entityId: target.entityId,
        entityName: target.name,
        districtState: territory || null,
        outcome: outcomeLabel,
        summaryText: finalNote,
        metadata: {
          via_quick_popup: true,
          is_connected: isConnected,
          ...(followIso ? { scheduled_for: followIso } : {}),
        },
      });

      await finalizeHandled();
      emitScheduleUpdated();
      addToast(
        followIso
          ? `Saved ${target.name} · Next alarm ${formatCallbackIst(followIso)} · Staying on your current screen`
          : `Saved & closed reminder for ${target.name} · Staying on your current screen`,
        'success',
      );
      onCompleted(target);
    } catch (err: any) {
      addToast(err?.message || 'Unable to save callback remark.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSnoozeChoice = async (minutes: number, label: string, overrideIso?: string) => {
    if (saving) return;
    setSaving(true);
    const newIso = overrideIso || new Date(Date.now() + minutes * 60_000).toISOString();
    try {
      if (isLead && target.entityId) {
        await rescheduleLeadFollowup(target.entityId, newIso);
        await updateLeadFollowupMeta(target.entityId, {
          nextFollowupAt: newIso,
          ownerId: userId,
          note: lastNote,
        });
      } else if (isCustomer && target.entityId) {
        await updateCustomerNextFollowUp(target.entityId, {
          nextFollowUpAt: newIso,
          ownerId: userId,
          note: lastNote,
        });
      }
      await syncAllOpenCallbackTasksDueDate({
        entityType: target.entityType,
        entityId: target.entityId,
        taskIds: target.taskIds,
        newDueDateIso: newIso,
        ownerId: userId,
      });
      markAlarmAcked(target.dedupeKey);
      if (userId) {
        await markEntityCallNotificationsHandledInDb({
          recipientUserId: userId,
          entityType: target.entityType,
          entityId: target.entityId,
          snoozedUntilIso: newIso,
        });
      }
      emitScheduleUpdated();
      addToast(`Snoozed ${target.name} to ${formatCallbackIst(newIso)}`, 'info');
      onSnoozed(target, newIso, label);
    } catch {
      addToast('Could not snooze reminder.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const headerGrad = isGrowth
    ? 'bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] border-[#1E5C5E]'
    : 'bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] border-[#264785]';

  const primaryBtn = isGrowth
    ? 'bg-[#0F6B54] hover:bg-[#0C5A46]'
    : 'bg-[#1D4ED8] hover:bg-[#1E40AF]';

  const tomorrow11Iso = localDateTimeToIso(
    buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }),
  )!;

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/55 p-3 sm:p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Quick Callback: ${target.name}`}
        className="w-full max-w-[540px] max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Executive Header */}
        <div className={`shrink-0 border-b px-4 py-3 text-white ${headerGrad}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                <span className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-emerald-200">
                  <PhoneCall className="size-2.5" />
                  Scheduled Call Due · {formatCallbackTimeOnly(target.scheduledAtIso)}
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                  {target.workspace}
                </span>
              </div>
              <h2 className="mt-1 text-base font-bold leading-snug truncate">
                {target.name}
              </h2>
              <p className="text-[11px] text-slate-200/90 flex flex-wrap items-center gap-2 mt-0.5">
                {phone ? (
                  <span className="font-mono font-semibold tabular-nums">{phone}</span>
                ) : (
                  <span className="opacity-75">No phone saved</span>
                )}
                {territory && <span>· {territory}</span>}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Minimize popup"
              title="Close popup (stays on your current screen)"
              className="rounded-lg p-1.5 text-white/75 hover:bg-white/15 hover:text-white cursor-pointer shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* 1-Click Call + Copy + WhatsApp + Subtle Screen-Preservation Pill */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {phone && (
                <a
                  href={`tel:${phone}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-colors"
                >
                  <Phone className="size-3" /> Dial Now
                </a>
              )}
              {phone && (
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {copiedPhone ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copiedPhone ? 'Copied' : 'Copy'}
                </button>
              )}
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2 py-1 text-[11px] font-semibold text-white"
                >
                  <MessageCircle className="size-3" /> WhatsApp
                </a>
              )}
            </div>
            <span className="rounded-full bg-white/10 border border-white/15 px-2 py-0.5 text-[10px] font-medium text-white/90">
              Current screen stays locked behind
            </span>
          </div>
        </div>

        {/* Body */}
        <form onSubmit={handleSaveAndDone} className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {/* Scheduled Context */}
          <div className="rounded-lg border border-amber-300/60 dark:border-amber-700/50 bg-[#FEF3C7] dark:bg-amber-950/35 px-3 py-2 text-[11px] text-[#78350F] dark:text-amber-200">
            <span className="font-bold uppercase tracking-wider text-[9.5px] mr-1.5">
              Reminder Note:
            </span>
            <span>{lastNote}</span>
          </div>

          {/* Scrollable Remark History (shows ~2 remarks clearly, scroll for all) */}
          {(isLead || isCustomer) && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-slate-900/65">
                <div className="flex items-center gap-1.5 min-w-0">
                  <History className="size-3 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                    Remark History
                  </span>
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                    {historyItems.length}
                  </span>
                  {loadingHistory && historyItems.length > 0 && (
                    <span className="text-[9.5px] font-medium text-slate-400 dark:text-slate-500">
                      Syncing…
                    </span>
                  )}
                </div>
                {historyItems.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setHistoryExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    {historyExpanded ? (
                      <>
                        Collapse <ChevronUp className="size-3" />
                      </>
                    ) : (
                      <>
                        Expand <ChevronDown className="size-3" />
                      </>
                    )}
                  </button>
                )}
              </div>

              {historyItems.length === 0 ? (
                <div className="px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {loadingHistory
                    ? 'Loading previous remarks…'
                    : 'No previous remarks logged yet for this party.'}
                </div>
              ) : (
                <div
                  ref={historyScrollRef}
                  aria-label="Recent remark history"
                  className={`overflow-y-auto divide-y divide-slate-200/75 dark:divide-slate-700/70 transition-[max-height] duration-150 ${
                    historyExpanded ? 'max-h-[268px]' : 'max-h-[132px]'
                  }`}
                >
                  {historyItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`px-3 py-2 space-y-1 ${
                        item.isPinned
                          ? 'bg-amber-50/55 dark:bg-amber-950/20'
                          : idx === 0
                            ? 'bg-white dark:bg-slate-900/70'
                            : 'bg-slate-50/50 dark:bg-slate-800/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center flex-wrap gap-1 min-w-0">
                          {idx === 0 && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                                isGrowth
                                  ? 'bg-[#0F6B54]/10 text-[#0F6B54] dark:bg-emerald-900/50 dark:text-emerald-300'
                                  : 'bg-[#1D4ED8]/10 text-[#1D4ED8] dark:bg-blue-900/50 dark:text-blue-300'
                              }`}
                            >
                              Latest
                            </span>
                          )}
                          <span className="rounded border border-slate-200/80 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                            {item.channelLabel}
                          </span>
                          {item.outcomeLabel && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                OUTCOME_TONE_CLASSES[item.outcomeTone]
                              }`}
                            >
                              {item.outcomeLabel}
                            </span>
                          )}
                          {item.durationLabel && (
                            <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {item.durationLabel}
                            </span>
                          )}
                          {item.isPinned && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-amber-300/70 dark:border-amber-700/60 bg-amber-100/80 dark:bg-amber-950/60 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-800 dark:text-amber-200">
                              <Pin className="size-2.5" />
                              Pinned
                            </span>
                          )}
                          {item.author && (
                            <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-[115px]">
                              · {item.author}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[9.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatCallbackIst(item.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-[1.45] text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 1-Click Fast Retry Strip */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-0.5">
              <Zap className="size-3 text-amber-500" />
              1-Click:
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleQuickRetry('no_answer')}
              className="rounded-md border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer disabled:opacity-50"
            >
              No Answer · Tmrw 11 AM
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleQuickRetry('busy')}
              className="rounded-md border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer disabled:opacity-50"
            >
              Busy · +2h
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleQuickRetry('switched_off')}
              className="rounded-md border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer disabled:opacity-50"
            >
              Switched Off · +4h
            </button>
          </div>

          {/* Outcome Chips */}
          {(isLead || isCustomer) && (
            <div className="space-y-1.5">
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Call Outcome
              </label>
              <div className="flex flex-wrap gap-1.5">
                {isLead
                  ? UNIFIED_CALL_OUTCOMES.filter((o) => !o.isTerminal).map((opt, idx) => {
                      const active = leadOutcomeIdx === idx;
                      return (
                        <button
                          key={opt.outcome}
                          type="button"
                          onClick={() => {
                            setLeadOutcomeIdx(idx);
                            setNotesError(null);
                            if (opt.defaultFollowupHours !== null && opt.defaultFollowupHours <= 48) {
                              setScheduleNext(true);
                              setNextDateTime(
                                opt.defaultFollowupHours >= 24
                                  ? buildFutureLocalDateTime({
                                      daysFromToday: Math.round(opt.defaultFollowupHours / 24),
                                      hour: 11,
                                      minute: 0,
                                    })
                                  : buildFutureLocalDateTime({
                                      addMinutes: opt.defaultFollowupHours * 60,
                                      respectBusinessHours: true,
                                    }),
                              );
                            }
                          }}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0F6B54] bg-[#0F6B54] text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      );
                    })
                  : PARTNER_OUTCOMES.map((opt) => {
                      const active = partnerOutcome === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setPartnerOutcome(opt.value);
                            setNotesError(null);
                            if (opt.suggestFollowUp) {
                              setScheduleNext(true);
                              setNextDateTime(
                                buildFutureLocalDateTime({
                                  daysFromToday: opt.days,
                                  hour: 11,
                                  minute: 0,
                                }),
                              );
                            }
                          }}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
              </div>
            </div>
          )}

          {/* Remark Box */}
          <div className="space-y-1">
            <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Call Remark
            </label>
            <textarea
              rows={3}
              autoFocus
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                if (notesError) setNotesError(null);
              }}
              placeholder="Write brief call outcome, rate discussion, UTR date, or next step..."
              className={`w-full resize-none rounded-lg border bg-white dark:bg-slate-800 p-2.5 text-xs text-foreground placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                notesError
                  ? 'border-amber-500 focus:ring-amber-500/25'
                  : 'border-slate-300 dark:border-slate-700 focus:border-emerald-500 focus:ring-emerald-500/15'
              }`}
            />
            {notesError && (
              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                {notesError}
              </p>
            )}
          </div>

          {/* Explicit Opt-in Next Callback Scheduler */}
          <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={scheduleNext}
                onChange={(e) => setScheduleNext(e.target.checked)}
                className="size-3.5 rounded border-slate-300 text-emerald-600"
              />
              <span>Schedule another callback &amp; alarm</span>
            </label>
            {scheduleNext && (
              <div className="space-y-1">
                <FollowUpDateTimePicker
                  value={nextDateTime}
                  onChange={setNextDateTime}
                  variant={isGrowth ? 'growth' : 'partner'}
                />
                {conflictCount >= 2 && (
                  <p className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                    {conflictCount} other callbacks are already booked near this time — consider staggering by +15m.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Snooze Row */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-slate-400">
              <Clock className="size-3" /> Snooze:
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSnoozeChoice(10, '+10m')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              +10m
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSnoozeChoice(30, '+30m')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              +30m
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSnoozeChoice(60, '+1h')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              +1h
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSnoozeChoice(0, 'Tmrw 11 AM', tomorrow11Iso)}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Tmrw 11 AM
            </button>
          </div>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => onOpenFullScreen(target)}
                title="Open full page (auto-returns to your current screen after saving)"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ExternalLink className="size-3" />
                Full Screen
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onDismissed(target)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <BellOff className="size-3" />
                Dismiss
              </button>
            </div>

            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50 ${primaryBtn}`}
            >
              <Check className="size-3.5" />
              {saving ? 'Saving…' : 'Save & Done'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
