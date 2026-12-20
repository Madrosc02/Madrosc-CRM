import React, { useEffect, useState } from 'react';
import { ExternalLink, FileText, Loader2, X } from 'lucide-react';
import { resolveFinancialDocumentUrl } from '../../lib/docParser';

interface DocumentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  fileUrlOrPath: string;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  fileUrlOrPath,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !fileUrlOrPath) return;
    let active = true;
    setIsLoading(true);
    setError(null);
    setResolvedUrl(null);

    resolveFinancialDocumentUrl(fileUrlOrPath)
      .then((url) => {
        if (active) setResolvedUrl(url);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load document preview.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, fileUrlOrPath]);

  if (!isOpen) return null;

  const lower = (resolvedUrl || fileUrlOrPath).toLowerCase();
  const isImage =
    lower.startsWith('data:image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(lower);

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <FileText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-foreground">{title}</h3>
              {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {resolvedUrl && (
              <a
                href={resolvedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Tab
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-[420px] flex-1 items-center justify-center overflow-auto bg-muted/20 p-4">
          {isLoading && (
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-xs">Loading secure document preview…</p>
            </div>
          )}

          {error && (
            <div className="max-w-md rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-center text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!isLoading && !error && resolvedUrl && (
            isImage ? (
              <img
                src={resolvedUrl}
                alt={title}
                className="max-h-[72vh] w-auto rounded-lg border border-border object-contain shadow-sm"
              />
            ) : (
              <iframe
                src={resolvedUrl}
                title={title}
                className="h-[72vh] w-full rounded-lg border border-border bg-white"
              />
            )
          )}
        </div>
      </div>
    </div>
  );
};
