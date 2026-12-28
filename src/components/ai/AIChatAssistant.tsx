import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useNotifications } from '../notifications/GlobalNotificationCenter';
import { supabase } from '../../lib/supabase';
import { formatCallbackIst } from '../common/FollowUpDateTimePicker';
import { compareRecency, formatOrderRecency } from '../../lib/orderRecency';
import MarkdownRenderer from '../ui/MarkdownRenderer';

export const AI_ASSISTANT_TOGGLE_EVENT = 'madrosc:toggle-ai-assistant';

interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
  isError?: boolean;
  retryQuery?: string;
}

const WELCOME_MSG: ChatMessage = {
  role: 'ai',
  content:
    "Hi! I'm **Madrosc CRM Assistant**. Ask me about your overdue tasks, upcoming scheduled calls, priority partners/leads, or ask me to draft a WhatsApp follow-up.",
};

const AIChatAssistant: React.FC = () => {
  const { pathname } = useLocation();
  const isCallMode = pathname === '/call-mode' || pathname === '/leads/call-mode';

  const { user, userDisplayName, enterpriseRole, activeWorkspace } = useAuth();
  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';

  const { customers } = useApp();
  const { leads } = useLeads();
  const { smartTasks, upcomingCallbacks } = useNotifications();

  const [isOpen, setIsOpen] = useState(false);
  const [proformaBarOffset, setProformaBarOffset] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MSG]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const isGrowthWorkspace =
    activeWorkspace === 'leads_acquisition' || pathname.startsWith('/leads');

  const starterChips = useMemo(
    () =>
      isGrowthWorkspace
        ? ['My overdue tasks today', 'Upcoming scheduled calls', 'Top SLA-breached leads']
        : ['My overdue tasks today', 'Upcoming scheduled calls', 'Draft payment follow-up'],
    [isGrowthWorkspace],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  useEffect(() => {
    const handler = () => setIsOpen((prev) => !prev);
    window.addEventListener(AI_ASSISTANT_TOGGLE_EVENT, handler);
    return () => window.removeEventListener(AI_ASSISTANT_TOGGLE_EVENT, handler);
  }, []);

  useEffect(() => {
    const syncBarState = (ev?: Event) => {
      const detail = (ev as CustomEvent<{ active?: boolean }> | undefined)?.detail;
      if (typeof detail?.active === 'boolean') {
        setProformaBarOffset(detail.active);
        return;
      }
      const isOnProformaRoute = pathname === '/proforma' || pathname === '/leads/proforma';
      setProformaBarOffset(isOnProformaRoute && document.body.dataset.proformaSheetActive === 'true');
    };
    syncBarState();
    window.addEventListener('madrosc:proforma-sheet-bar', syncBarState);
    return () => window.removeEventListener('madrosc:proforma-sheet-bar', syncBarState);
  }, [pathname]);

  /**
   * Build a lightweight, role-scoped live workspace snapshot.
   * STRICT TRADE-SECRET FIREWALL: Never includes Purchase Rates, Manufacturer costs, or Vendor Vault data.
   */
  const buildWorkspaceContext = () => {
    const nowMs = Date.now();
    const myPendingTasks = smartTasks.filter((t) => {
      if (t.completed) return false;
      if (isSuperAdmin) return true;
      return !t.assignedToUserId || t.assignedToUserId === user?.id;
    });

    const overdueTasks = myPendingTasks.filter((t) => {
      const ts = new Date(t.dueDate).getTime();
      return !Number.isNaN(ts) && ts < nowMs;
    });

    const pendingTaskLines = myPendingTasks
      .slice(0, 15)
      .map(
        (t) =>
          `[${t.priority}] ${t.title || t.task.slice(0, 60)}${
            t.entityName ? ` (${t.entityName})` : ''
          } — Due ${formatCallbackIst(t.dueDate)}${
            new Date(t.dueDate).getTime() < nowMs ? ' [OVERDUE]' : ''
          }`,
      );

    const callbackLines = upcomingCallbacks
      .slice(0, 10)
      .map(
        (cb) =>
          `${cb.name} (${cb.workspace}) · ${formatCallbackIst(cb.scheduledAtIso)}${
            cb.phone ? ` · ${cb.phone}` : ''
          } — ${cb.subtitle}`,
      );

    const base = {
      userName: userDisplayName || user?.email?.split('@')[0] || 'User',
      userRole: isSuperAdmin ? 'Super Admin' : enterpriseRole || 'Executive',
      workspace: isGrowthWorkspace ? 'leads_acquisition' : 'partner_crm',
      route: pathname,
      currentDateTimeIst: new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
      summaryStats: {
        pendingTasksCount: myPendingTasks.length,
        overdueTasksCount: overdueTasks.length,
        upcomingCallbacksCount: upcomingCallbacks.length,
        ...(isGrowthWorkspace
          ? {
              totalActiveLeads: leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost').length,
              slaBreachedLeads: leads.filter((l) => l.slaBreached && l.stage !== 'Converted' && l.stage !== 'Lost').length,
            }
          : {
              totalPartners: customers.length,
              partnersWithOverdue: customers.filter((c) => (c.outstandingBalance || 0) > 0).length,
            }),
      },
      pendingTasks: pendingTaskLines,
      upcomingCallbacks: callbackLines,
    };

    if (isGrowthWorkspace) {
      const leadHighlights = leads
        .filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost')
        .sort(
          (a, b) =>
            Number(Boolean(b.slaBreached)) - Number(Boolean(a.slaBreached)) ||
            (b.readinessScore || 0) - (a.readinessScore || 0),
        )
        .slice(0, 15)
        .map(
          (l) =>
            `${l.firmName} (${l.district || 'Loc Pending'}, ${l.state || ''}) · Stage: ${l.stage} · Readiness: ${l.readinessScore || 0}/100 · Est: ₹${Number(l.expectedFirstOrderValue || 0).toLocaleString('en-IN')}${l.slaBreached ? ' [SLA BREACHED]' : ''}`,
        );
      return { ...base, leadHighlights };
    }

    const partnerHighlights = [...customers]
      .sort(
        (a, b) =>
          (b.outstandingBalance || 0) - (a.outstandingBalance || 0) ||
          compareRecency(a.daysSinceLastOrder, b.daysSinceLastOrder, 'desc'),
      )
      .slice(0, 15)
      .map(
        (c) =>
          `${c.firmName || c.name} (${c.tier}, ${c.district || c.state || ''}) · Sales/mo: ₹${Number(c.salesThisMonth || 0).toLocaleString('en-IN')} · Due: ₹${Number(c.outstandingBalance || 0).toLocaleString('en-IN')} · Last order: ${formatOrderRecency(c.daysSinceLastOrder)}`,
      );
    return { ...base, partnerHighlights };
  };

  const sendMessage = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query || isLoading) return;

    setInput('');
    const historyForApi = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, { role: 'user', content: query }]);
    setIsLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
        body: {
          action: 'crm_chat',
          query,
          history: historyForApi,
          context: buildWorkspaceContext(),
        },
      });

      if (error) {
        const status = (error as any)?.context?.status || 'Error';
        console.error('[CRM AI Assistant] Edge Function invoke failed:', status, error);
        const detailMsg = isSuperAdmin
          ? `AI service returned **${status}** (${error.message || 'request failed'}). Redeploy \`ai-remark-parser\` (\`supabase functions deploy ai-remark-parser --project-ref uxstrrdgyqdrcrpqtkwq\`) and verify \`GEMINI_API_KEY\` is set in Supabase Secrets.`
          : "I couldn't reach the AI assistant right now. Please tap **Retry** in a moment.";
        setMessages((prev) => [
          ...prev,
          { role: 'ai', content: detailMsg, isError: true, retryQuery: query },
        ]);
        return;
      }

      if (data?.error) {
        console.error('[CRM AI Assistant] Server returned error payload:', data);
        const detailMsg = isSuperAdmin
          ? `AI service error: **${data.error}**. Verify the \`GEMINI_API_KEY\` secret and redeploy \`ai-remark-parser\`.`
          : "I couldn't reach the AI assistant right now. Please tap **Retry** in a moment.";
        setMessages((prev) => [
          ...prev,
          { role: 'ai', content: detailMsg, isError: true, retryQuery: query },
        ]);
        return;
      }

      const reply =
        typeof data?.reply === 'string' && data.reply.trim()
          ? data.reply.trim()
          : 'I could not generate a response. Please try rephrasing.';

      setMessages((prev) => [...prev, { role: 'ai', content: reply }]);
    } catch (err: any) {
      console.error('[CRM AI Assistant] Unexpected error:', err);
      const detailMsg = isSuperAdmin
        ? `Connection error (${err?.message || 'network failure'}). Check that \`ai-remark-parser\` is deployed and \`GEMINI_API_KEY\` is configured.`
        : "I couldn't reach the AI assistant right now. Please tap **Retry** in a moment.";
      setMessages((prev) => [
        ...prev,
        { role: 'ai', content: detailMsg, isError: true, retryQuery: query },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const showStarterChips = messages.length <= 1 && !isLoading;

  const showProformaLift =
    proformaBarOffset && (pathname === '/proforma' || pathname === '/leads/proforma');

  return (
    <>
      {!isCallMode && (
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-label="Toggle AI Assistant"
          title="Open Madrosc CRM AI Assistant"
          className={`fixed right-5 w-12 h-12 bg-gradient-to-br from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white rounded-full shadow-lg hover:shadow-xl transition-all flex items-center justify-center z-50 cursor-pointer ${
            showProformaLift ? 'bottom-20 sm:bottom-24' : 'bottom-5'
          }`}
        >
          {isOpen ? <X className="w-5 h-5" /> : <Bot className="w-5 h-5" />}
        </button>
      )}

      {isOpen && (
        <div
          className={`fixed right-5 w-[380px] max-w-[92vw] h-[520px] max-h-[82vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col z-[80] overflow-hidden ${
            isCallMode ? 'bottom-16' : showProformaLift ? 'bottom-36 sm:bottom-40' : 'bottom-20'
          }`}
        >
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-[#162338] to-indigo-900 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex w-7 h-7 items-center justify-center rounded-lg bg-white/15 shrink-0">
                <Sparkles className="w-4 h-4 text-amber-300" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold leading-tight truncate">CRM AI Assistant</h3>
                <p className="text-[10px] text-slate-300 truncate">
                  {isGrowthWorkspace ? 'Madrosc Growth Context' : 'Partner CRM Context'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMessages([WELCOME_MSG])}
                title="Clear conversation"
                className="inline-flex items-center gap-1 text-[11px] font-semibold bg-white/10 hover:bg-white/20 px-2 py-1 rounded-md cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close Assistant"
                className="p-1 rounded-md bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50 dark:bg-slate-950/60 custom-scrollbar">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-br-sm'
                      : msg.isError
                        ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 rounded-bl-sm'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm shadow-xs'
                  }`}
                >
                  {msg.isError && (
                    <div className="flex items-center gap-1 font-bold text-[11px] mb-1 text-rose-700 dark:text-rose-300">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Connection Notice
                    </div>
                  )}
                  {msg.role === 'ai' ? (
                    <MarkdownRenderer content={msg.content} />
                  ) : (
                    msg.content
                  )}
                  {msg.isError && msg.retryQuery && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => void sendMessage(msg.retryQuery!)}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                  )}
                </div>
              </div>
            ))}

            {showStarterChips && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {starterChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void sendMessage(chip)}
                    className="rounded-full border border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {isLoading && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-xl rounded-bl-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-500 shadow-xs">
                  <span className="inline-block w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                  Thinking with live CRM data...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about tasks, calls, partners, or drafts..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                autoFocus
              />
              <button
                type="button"
                onClick={() => void sendMessage(input)}
                disabled={!input.trim() || isLoading}
                aria-label="Send message"
                className="w-9 h-9 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white rounded-lg flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AIChatAssistant;
