import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Search,
  Sparkles,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useNotifications } from '../notifications/GlobalNotificationCenter';
import { createSmartTask } from '../../services/smartTasksApi';
import { emitScheduleUpdated } from '../common/FollowUpDateTimePicker';
import { LEAD_EXECUTIVES } from '../../lib/leadsEngine';
import type { AcquisitionTaskPriority, UnifiedSearchPartyResult } from '../../types';
import Spinner from '../ui/Spinner';

interface CreateAndTagTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCreator: string;
  initialAssignee?: string;
}

const ASSIGNEE_OPTIONS = [
  ...LEAD_EXECUTIVES.map((ex) => ({ value: ex, label: `${ex} (Acquisition Exec)` })),
  { value: 'Accounts', label: 'Accounts & DL Compliance' },
  { value: 'Management', label: 'Management (Super Admin)' },
];

function toLocalDatetimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export const CreateAndTagTaskModal: React.FC<CreateAndTagTaskModalProps> = ({
  isOpen,
  onClose,
  defaultCreator,
  initialAssignee = 'Management',
}) => {
  const { searchLeadsAndClients } = useLeads();
  const { user, userDisplayName } = useAuth();
  const { teamMembers, refreshSmartTasks } = useNotifications();
  const { addToast } = useToast();

  const liveAssigneeOptions = React.useMemo(() => {
    const dynamic = teamMembers.map((m) => ({
      value: m.userId,
      label: `${m.displayName} (${m.isManagement ? 'Admin / Management' : 'Executive'})`,
      name: m.displayName,
      userId: m.userId,
      isManagement: m.isManagement,
    }));
    if (dynamic.length > 0) return dynamic;
    return ASSIGNEE_OPTIONS.map((o) => ({
      value: o.value,
      label: o.label,
      name: o.value,
      userId: null as string | null,
      isManagement: o.value === 'Management',
    }));
  }, [teamMembers]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<AcquisitionTaskPriority>('High');
  const [assignedTo, setAssignedTo] = useState(initialAssignee);
  const [dueAt, setDueAt] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 3 * 3_600_000)),
  );

  // Unified Party / Lead Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UnifiedSearchPartyResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedParty, setSelectedParty] = useState<UnifiedSearchPartyResult | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (liveAssigneeOptions.length > 0) {
      const mgmt = liveAssigneeOptions.find((o) => o.isManagement);
      setAssignedTo(mgmt?.value || liveAssigneeOptions[0].value);
    } else {
      setAssignedTo(initialAssignee);
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      searchLeadsAndClients(searchQuery)
        .then((res) => {
          if (!cancelled) setSearchResults(res);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, searchQuery, searchLeadsAndClients, initialAssignee]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const picked =
        liveAssigneeOptions.find((o) => o.value === assignedTo) ||
        liveAssigneeOptions.find((o) => o.name.toLowerCase() === assignedTo.toLowerCase());
      const dueDateIso = dueAt
        ? new Date(dueAt).toISOString()
        : new Date(Date.now() + 3 * 3_600_000).toISOString();
      const creatorName = userDisplayName || user?.email?.split('@')[0] || defaultCreator || 'Executive';
      const isPartner = selectedParty?.entityType === 'CLIENT';
      await createSmartTask({
        title: title.trim(),
        description: description.trim() || title.trim(),
        priority,
        category: priority === 'High' ? 'Order / Dispatch' : 'Follow-Up',
        workspace: isPartner ? 'partner_crm' : 'leads_acquisition',
        dueDateIso,
        assignedToUserId: picked?.userId || null,
        assignedToName: picked?.name || assignedTo,
        assignedToRole: picked?.isManagement ? 'Admin / Management' : 'Executive',
        createdByUserId: user?.id || null,
        createdByName: creatorName,
        customerId: isPartner ? selectedParty?.id || null : null,
        customerName: isPartner ? selectedParty?.firmName || null : null,
        leadId: selectedParty?.entityType === 'LEAD' ? selectedParty.id : null,
        entityName: selectedParty?.firmName || null,
      });
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Task assigned to ${picked?.name || assignedTo} & live alert sent!`, 'success');
      setTitle('');
      setDescription('');
      setSelectedParty(null);
      setSearchQuery('');
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Failed to create task', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-info-soft text-primary">
              <Tag className="size-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-foreground">Create &amp; Tag Action Task</h2>
              <p className="text-xs text-muted-foreground">
                Attach any Lead or Partner by phone/name &amp; escalate to Management or a colleague
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs max-h-[80vh] overflow-y-auto custom-scrollbar">
          {/* Global Searchable Party / Lead Selector */}
          <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-3.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Building2 className="size-3.5 text-primary" />
                Attach Prospect Lead or Active Partner (Phone / Firm / Contact)
              </label>
              {selectedParty && (
                <button
                  type="button"
                  onClick={() => setSelectedParty(null)}
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear Selection
                </button>
              )}
            </div>

            {selectedParty ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-3 py-2">
                <div className="flex items-center gap-2">
                  <Check className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="font-bold text-foreground">
                      {selectedParty.firmName}{' '}
                      <span
                        className={`ml-1 rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                          selectedParty.entityType === 'LEAD'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {selectedParty.entityType}
                      </span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {selectedParty.contactPerson} · <span className="font-mono">{selectedParty.phone}</span> ·{' '}
                      {selectedParty.district}, {selectedParty.state}
                    </p>
                  </div>
                </div>
                <span className="rounded bg-background px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                  {selectedParty.stageOrStatus}
                </span>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Type 10-digit phone (e.g. 98154...), firm name, or contact person..."
                    className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-8 text-xs text-foreground"
                  />
                  {isSearching && (
                    <Spinner className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  )}
                </div>

                <div className="max-h-40 overflow-y-auto divide-y divide-border rounded-lg border border-border bg-card custom-scrollbar">
                  {searchResults.length === 0 ? (
                    <p className="px-3 py-2.5 text-[11px] text-muted-foreground">
                      No matching leads or active partners found.
                    </p>
                  ) : (
                    searchResults.map((item) => (
                      <button
                        key={`${item.entityType}-${item.id}`}
                        type="button"
                        onClick={() => setSelectedParty(item)}
                        className="w-full px-3 py-2 text-left hover:bg-muted/50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">
                            {item.firmName}
                            <span
                              className={`ml-1.5 rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                                item.entityType === 'LEAD'
                                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {item.entityType}
                            </span>
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {item.contactPerson} · <span className="font-mono">{item.phone}</span> · {item.district},{' '}
                            {item.state}
                          </p>
                        </div>
                        <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                          {item.stageOrStatus}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* Task Title */}
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Task / Escalation Subject *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Approve 10+2 Intro Scheme for Karnal Opening Order"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          {/* Tag Assignee + Priority + Due Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <UserCheck className="size-3" /> Tag Assignee *
              </label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs font-semibold text-foreground"
              >
                {liveAssigneeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as AcquisitionTaskPriority)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs font-semibold text-foreground"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Due Date &amp; Time *
              </label>
              <input
                type="datetime-local"
                required
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground"
              />
            </div>
          </div>

          {/* Task Description / Commercial Context */}
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Context / Commercial Details
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain scheme approval, DL check, sample tracking AWB, or management decision needed..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
            />
          </div>

          <div className="flex items-center justify-between border-t border-border pt-4">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" />
              Delegated by <strong>{defaultCreator}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !title.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? <Spinner className="size-3.5" /> : <Tag className="size-3.5" />}
                Create &amp; Tag Task
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
