import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Clock,
  Layers,
  Search,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { createSmartTask, updateSmartTask } from '../../services/smartTasksApi';
import {
  buildFutureLocalDateTime,
  emitScheduleUpdated,
  FollowUpDateTimePicker,
  localDateTimeToIso,
} from '../common/FollowUpDateTimePicker';
import {
  AIRemarkPolishButton,
  AIRemarkSuggestionCard,
  useAIRemarkPolish,
} from '../common/AIRemarkPolisher';
import type {
  SmartTaskCategory,
  SmartTaskModalPrefill,
  SmartTaskPriority,
  SmartTaskWorkspace,
  TeamMember,
} from '../../types/notifications';

interface SmartTaskModalProps {
  isOpen: boolean;
  prefill: SmartTaskModalPrefill | null;
  teamMembers: TeamMember[];
  onClose: () => void;
  onSaved: () => void;
}

const PRIORITIES: { id: SmartTaskPriority; activeCls: string }[] = [
  {
    id: 'Urgent',
    activeCls: 'border-rose-500 bg-rose-600 text-white shadow-xs',
  },
  {
    id: 'High',
    activeCls: 'border-amber-500 bg-amber-500 text-white shadow-xs',
  },
  {
    id: 'Medium',
    activeCls: 'border-blue-500 bg-blue-600 text-white shadow-xs',
  },
  {
    id: 'Low',
    activeCls: 'border-slate-400 bg-slate-600 text-white shadow-xs',
  },
];

const CATEGORIES: SmartTaskCategory[] = [
  'Scheduled Callback',
  'Payment Follow-Up',
  'Order / Dispatch',
  'Proforma / Sample',
  'License / GSTIN',
  'Internal / Admin',
  'Follow-Up',
];

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

const QUICK_TASK_TEMPLATES: { label: string; title: string; category: SmartTaskCategory; priority: SmartTaskPriority }[] = [
  { label: 'Confirm UTR', title: 'Confirm promised NEFT / UPI UTR payment', category: 'Payment Follow-Up', priority: 'High' },
  { label: 'Rate & MRP List', title: 'Send updated Rate & MRP price list on WhatsApp', category: 'Proforma / Sample', priority: 'Medium' },
  { label: 'Sample AWB', title: 'Track dispatched sample kit AWB & confirm delivery', category: 'Order / Dispatch', priority: 'Medium' },
  { label: 'DL 20B/21B', title: 'Collect & verify Form 20B/21B Drug License & GSTIN', category: 'License / GSTIN', priority: 'High' },
];

export const SmartTaskModal: React.FC<SmartTaskModalProps> = ({
  isOpen,
  prefill,
  teamMembers,
  onClose,
  onSaved,
}) => {
  const { user, userDisplayName, enterpriseRole, activeWorkspace } = useAuth();
  const { customers } = useApp();
  const { leads } = useLeads();
  const { addToast } = useToast();

  const currentUserId = user?.id || null;
  const currentUserName = userDisplayName || user?.email?.split('@')[0] || 'User';
  const editing = prefill?.mode === 'edit' && prefill?.editingTask ? prefill.editingTask : null;

  const [assigneeId, setAssigneeId] = useState<string>('');
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const [assigneeOpen, setAssigneeOpen] = useState(false);

  const [priority, setPriority] = useState<SmartTaskPriority>('Medium');
  const [category, setCategory] = useState<SmartTaskCategory>('Follow-Up');
  const [linkType, setLinkType] = useState<'customer' | 'lead' | 'internal'>('customer');
  const [entityId, setEntityId] = useState<string>('');
  const [entityName, setEntityName] = useState<string>('');
  const [entitySearch, setEntitySearch] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueLocal, setDueLocal] = useState('');
  const [saving, setSaving] = useState(false);

  const descriptionPolish = useAIRemarkPolish({
    value: description,
    onApply: (nextText) => setDescription(nextText),
    workspace: 'tasks',
    autoSuggestDefault: false,
    respectStoredAutoPref: false,
  });

  // Hydrate modal fields when opened
  useEffect(() => {
    if (!isOpen) return;
    if (editing) {
      setAssigneeId(editing.assignedToUserId || currentUserId || '');
      setPriority(editing.priority || 'Medium');
      setCategory(editing.category || 'Follow-Up');
      if (editing.customerId) {
        setLinkType('customer');
        setEntityId(editing.customerId);
        setEntityName(editing.customerName || editing.entityName || '');
      } else if (editing.leadId) {
        setLinkType('lead');
        setEntityId(editing.leadId);
        setEntityName(editing.entityName || '');
      } else {
        setLinkType('internal');
        setEntityId('');
        setEntityName('');
      }
      setTitle(editing.title || '');
      setDescription(editing.task || '');
      setDueLocal(editing.dueDate ? toLocalDateTimeInput(new Date(editing.dueDate)) : toLocalDateTimeInput(new Date(Date.now() + 3600_000)));
      setEntitySearch('');
      setAssigneeSearch('');
      setAssigneeOpen(false);
      return;
    }

    const defaultDue = new Date(Date.now() + 60 * 60_000);
    setAssigneeId(currentUserId || teamMembers[0]?.userId || '');
    setPriority(prefill?.priority || 'Medium');
    setCategory(prefill?.category || 'Follow-Up');

    if (prefill?.customerId) {
      setLinkType('customer');
      setEntityId(prefill.customerId);
      setEntityName(prefill.customerName || '');
    } else if (prefill?.leadId) {
      setLinkType('lead');
      setEntityId(prefill.leadId);
      setEntityName(prefill.leadName || '');
    } else if (prefill?.linkType) {
      setLinkType(prefill.linkType);
      setEntityId('');
      setEntityName('');
    } else {
      setLinkType(activeWorkspace === 'leads_acquisition' ? 'lead' : 'customer');
      setEntityId('');
      setEntityName('');
    }

    setTitle(prefill?.title || '');
    setDescription(prefill?.description || '');
    setDueLocal(prefill?.dueDateLocal || toLocalDateTimeInput(defaultDue));
    setEntitySearch('');
    setAssigneeSearch('');
    setAssigneeOpen(false);
  }, [isOpen, prefill, editing, currentUserId, teamMembers, activeWorkspace]);

  // Guaranteed current user option even if user_roles hasn't returned yet
  const effectiveTeam = useMemo<TeamMember[]>(() => {
    const list = [...teamMembers];
    if (currentUserId && !list.some((m) => m.userId === currentUserId)) {
      list.unshift({
        userId: currentUserId,
        email: user?.email || '',
        displayName: currentUserName,
        role: enterpriseRole || 'user',
        enterpriseRole: enterpriseRole || 'inside_sales_executive',
        workspaceAccess: 'both',
        isActive: true,
        isManagement:
          enterpriseRole === 'super_admin' ||
          enterpriseRole === 'sales_manager' ||
          (user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com',
      });
    }
    return list;
  }, [teamMembers, currentUserId, currentUserName, user?.email, enterpriseRole]);

  const selectedAssignee = useMemo(
    () => effectiveTeam.find((m) => m.userId === assigneeId) || effectiveTeam[0] || null,
    [effectiveTeam, assigneeId],
  );

  const groupedAssignees = useMemo(() => {
    const q = assigneeSearch.trim().toLowerCase();
    const filtered = effectiveTeam.filter((m) =>
      !q ? true : `${m.displayName} ${m.email} ${m.role}`.toLowerCase().includes(q),
    );
    return {
      management: filtered.filter((m) => m.isManagement),
      executives: filtered.filter((m) => !m.isManagement),
    };
  }, [effectiveTeam, assigneeSearch]);

  const entitySuggestions = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (linkType === 'customer') {
      return customers
        .filter((c) =>
          !q ? true : `${c.firmName || ''} ${c.name || ''} ${c.contact || c.phone || ''}`.toLowerCase().includes(q),
        )
        .slice(0, 12)
        .map((c) => ({
          id: c.id,
          label: c.firmName || c.name,
          sublabel: [c.district, c.state, c.contact || c.phone].filter(Boolean).join(' · '),
        }));
    }
    if (linkType === 'lead') {
      return leads
        .filter((l) => l.stage !== 'Lost')
        .filter((l) =>
          !q ? true : `${l.firmName} ${l.contactPerson} ${l.phoneNormalized}`.toLowerCase().includes(q),
        )
        .slice(0, 12)
        .map((l) => ({
          id: l.id,
          label: l.firmName,
          sublabel: [l.district, l.state, l.phoneNormalized].filter(Boolean).join(' · '),
        }));
    }
    return [];
  }, [linkType, entitySearch, customers, leads]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !description.trim()) {
      addToast('Please enter a task title or description.', 'error');
      return;
    }
    if (!dueLocal) {
      addToast('Please select a due date and time.', 'error');
      return;
    }

    const chosenAssignee = selectedAssignee;
    const resolvedWorkspace: SmartTaskWorkspace =
      linkType === 'lead'
        ? 'leads_acquisition'
        : linkType === 'customer'
          ? 'partner_crm'
          : prefill?.workspace || 'general';

    const payload = {
      title: title.trim() || description.trim().slice(0, 80),
      description: description.trim() || title.trim(),
      priority,
      category,
      workspace: resolvedWorkspace,
      dueDateIso: localDateTimeToIso(dueLocal) || new Date(dueLocal).toISOString(),
      assignedToUserId: chosenAssignee?.userId || currentUserId,
      assignedToName: chosenAssignee?.displayName || currentUserName,
      assignedToRole: chosenAssignee?.isManagement ? 'Admin / Management' : 'Executive',
      createdByUserId: currentUserId,
      createdByName: currentUserName,
      customerId: linkType === 'customer' ? entityId || null : null,
      customerName: linkType === 'customer' ? entityName || null : null,
      leadId: linkType === 'lead' ? entityId || null : null,
      entityName: linkType === 'internal' ? null : entityName || null,
    };

    setSaving(true);
    try {
      if (editing) {
        await updateSmartTask(editing.id, payload, editing.assignedToUserId);
        addToast('Task updated successfully.', 'success');
      } else {
        await createSmartTask(payload);
        const delegated =
          chosenAssignee?.userId && chosenAssignee.userId !== currentUserId;
        addToast(
          delegated
            ? `Task delegated to ${chosenAssignee.displayName} (live alert sent!).`
            : 'Task saved to your queue!',
          'success',
        );
      }
      emitScheduleUpdated();
      onSaved();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to save task.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[92vh] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-gradient-to-r from-[#162338] to-[#1E3A5F] text-white">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-white/15 border border-white/20">
              <Sparkles className="size-4 text-sky-200" />
            </span>
            <div>
              <h2 className="text-sm font-bold leading-tight">
                {editing ? 'Edit / Reassign Task' : 'Create Smart Task & Delegate'}
              </h2>
              <p className="text-[11px] text-slate-300">
                Assign to executives or management with instant live screen alert
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {/* 1. Assign To (Grouped Searchable Dropdown + Assign to Me) */}
          <div className="space-y-1.5 relative">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                Assign To <span className="text-rose-500">*</span>
              </label>
              {currentUserId && (
                <button
                  type="button"
                  onClick={() => {
                    setAssigneeId(currentUserId);
                    setAssigneeOpen(false);
                  }}
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                    assigneeId === currentUserId
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Assign to Me
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setAssigneeOpen((v) => !v)}
              className="w-full flex items-center justify-between rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-left text-xs font-medium text-foreground hover:border-indigo-400 cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <UserCheck className="size-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="font-semibold truncate">
                  {selectedAssignee?.displayName || 'Select team member'}
                </span>
                {selectedAssignee && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                      selectedAssignee.isManagement
                        ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {selectedAssignee.isManagement ? 'Admin / Management' : 'Executive'}
                  </span>
                )}
              </span>
              <span className="text-[10px] text-slate-400 shrink-0 ml-2">Change</span>
            </button>

            {assigneeOpen && (
              <div className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={assigneeSearch}
                      onChange={(e) => setAssigneeSearch(e.target.value)}
                      placeholder="Search executive or admin..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {groupedAssignees.management.length > 0 && (
                    <div>
                      <div className="bg-slate-50 dark:bg-slate-800/80 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        Management / Admin
                      </div>
                      {groupedAssignees.management.map((m) => (
                        <button
                          key={m.userId}
                          type="button"
                          onClick={() => {
                            setAssigneeId(m.userId);
                            setAssigneeOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between hover:bg-indigo-50/70 dark:hover:bg-slate-800 cursor-pointer ${
                            assigneeId === m.userId ? 'bg-indigo-50/80 dark:bg-indigo-950/35' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">{m.displayName}</p>
                            <p className="text-[10.5px] text-muted-foreground truncate">{m.email}</p>
                          </div>
                          {assigneeId === m.userId && <Check className="size-3.5 text-indigo-600 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}

                  {groupedAssignees.executives.length > 0 && (
                    <div>
                      <div className="bg-slate-50 dark:bg-slate-800/80 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Sales Executives
                      </div>
                      {groupedAssignees.executives.map((m) => (
                        <button
                          key={m.userId}
                          type="button"
                          onClick={() => {
                            setAssigneeId(m.userId);
                            setAssigneeOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                            assigneeId === m.userId ? 'bg-indigo-50/80 dark:bg-indigo-950/35' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">{m.displayName}</p>
                            <p className="text-[10.5px] text-muted-foreground truncate">
                              {m.email} · {m.workspaceAccess}
                            </p>
                          </div>
                          {assigneeId === m.userId && <Check className="size-3.5 text-indigo-600 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. Priority Pills + Category Dropdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                Priority <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-4 gap-1">
                {PRIORITIES.map((p) => {
                  const active = priority === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPriority(p.id)}
                      className={`rounded-lg border py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                        active
                          ? p.activeCls
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {p.id}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                <Layers className="size-3.5 text-slate-400" />
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SmartTaskCategory)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-indigo-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Smart Optional Account Link (Client / Lead / Internal) */}
          <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Building2 className="size-3.5 text-slate-500" />
                Link Account (Optional)
              </label>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10.5px] font-semibold">
                {[
                  { id: 'customer', label: 'Client (CRM)' },
                  { id: 'lead', label: 'Lead (Growth)' },
                  { id: 'internal', label: 'Internal' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setLinkType(opt.id as 'customer' | 'lead' | 'internal');
                      setEntityId('');
                      setEntityName('');
                      setEntitySearch('');
                    }}
                    className={`rounded-md px-2 py-0.5 transition-colors cursor-pointer ${
                      linkType === opt.id
                        ? 'bg-[#1E3A5F] text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {linkType !== 'internal' && (
              entityId && entityName ? (
                <div className="flex items-center justify-between rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/35 px-3 py-1.5 text-xs">
                  <span className="font-semibold text-blue-900 dark:text-blue-200 truncate">
                    {linkType === 'customer' ? 'Client: ' : 'Lead: '}
                    {entityName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEntityId('');
                      setEntityName('');
                    }}
                    className="text-blue-700 dark:text-blue-300 hover:underline font-semibold ml-2 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={entitySearch}
                      onChange={(e) => setEntitySearch(e.target.value)}
                      placeholder={
                        linkType === 'customer'
                          ? 'Search client firm name or phone...'
                          : 'Search lead firm name or phone...'
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                    {entitySuggestions.length === 0 ? (
                      <div className="px-3 py-2 text-[11px] text-slate-400">No matches found</div>
                    ) : (
                      entitySuggestions.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setEntityId(item.id);
                            setEntityName(item.label);
                            setEntitySearch('');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <p className="font-semibold text-foreground truncate">{item.label}</p>
                          {item.sublabel && (
                            <p className="text-[10px] text-muted-foreground truncate">{item.sublabel}</p>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )
            )}
          </div>

          {/* 4. Task Title & Description (+ 1-Click Pharma Templates) */}
          <div className="space-y-2">
            {!editing && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Templates:
                </span>
                {QUICK_TASK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setTitle(tpl.title);
                      setCategory(tpl.category);
                      setPriority(tpl.priority);
                    }}
                    className="rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            )}
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                Task Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Confirm payment UTR, Send updated price list, Approve rate..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-slate-700 dark:text-slate-200">
                  Details / Notes
                </label>
                <AIRemarkPolishButton
                  onClick={descriptionPolish.triggerManualPolish}
                  disabled={!description.trim()}
                  isLoading={descriptionPolish.isLoading}
                  showAutoToggle={false}
                  variant="compact"
                />
              </div>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional extra instructions, amounts, invoice refs, or callback talking points..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
              <AIRemarkSuggestionCard
                isLoading={descriptionPolish.isLoading}
                suggestion={descriptionPolish.suggestion}
                selectedStyle={descriptionPolish.selectedStyle}
                onSelectStyle={descriptionPolish.setSelectedStyle}
                onApply={descriptionPolish.applySuggestion}
                onDismiss={descriptionPolish.dismissSuggestion}
                undoAvailable={descriptionPolish.undoText !== null}
                onUndo={descriptionPolish.undoApply}
                variant="compact"
              />
            </div>
          </div>

          {/* 5. Due Date & Time (IST-Safe Smart Picker + Presets + Past-Time Guard) */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Clock className="size-3.5 text-slate-400" />
              Due Date &amp; Time <span className="text-rose-500">*</span>
            </label>
            <FollowUpDateTimePicker
              value={dueLocal || buildFutureLocalDateTime({ addMinutes: 60, respectBusinessHours: true })}
              onChange={setDueLocal}
              variant={linkType === 'lead' ? 'growth' : 'partner'}
            />
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
            >
              <Check className="size-3.5" />
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create & Notify'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
