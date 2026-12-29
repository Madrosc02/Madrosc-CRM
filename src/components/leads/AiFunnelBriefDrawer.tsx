import React, { useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';

interface AiFunnelBriefDrawerProps {
  open: boolean;
  loading: boolean;
  brief: string;
  sourceMode: 'ai' | 'fallback' | null;
  modelUsed?: string;
  dateRangeLabel: string;
  onRegenerate: () => void;
  onClose: () => void;
}

export const AiFunnelBriefDrawer: React.FC<AiFunnelBriefDrawerProps> = ({
  open,
  loading,
  brief,
  sourceMode,
  modelUsed,
  dateRangeLabel,
  onRegenerate,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const bullets = brief
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const handleCopy = () => {
    if (!brief) return;
    navigator.clipboard.writeText(brief);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs">
      <div className="h-full w-full max-w-lg border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-[#162338] text-white px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold tracking-tight truncate">
                AI Funnel Brief · CEO Memo
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Scope: {dateRangeLabel} · Aggregate metrics only (Zero PII / Cost Firewall)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 px-3.5 py-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              {sourceMode === 'ai'
                ? `Generated live via ${modelUsed || 'Gemini Strategic'}`
                : 'Deterministic Executive Brief'}
            </span>
            <button
              type="button"
              onClick={onRegenerate}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
              Regenerate
            </button>
          </div>

          {loading ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 animate-pulse"
                >
                  <div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : bullets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
              No brief generated yet. Click Regenerate above to synthesize executive actions.
            </div>
          ) : (
            <div className="space-y-2.5">
              {bullets.map((line, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/35 px-4 py-3 text-xs leading-relaxed text-slate-800 dark:text-slate-100"
                >
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 px-5 py-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!brief || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied Memo' : 'Copy Brief'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#162338] dark:bg-slate-700 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
