import { X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { cn } from '@/lib/utils'

interface OverlayDialogProps {
  open: boolean
  title: string
  description?: string
  variant: 'drawer' | 'modal'
  size?: 'default' | '2xl' | 'wide'
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

/** Native <dialog> wrapper: focus trapping, Escape and top-layer stacking come from the browser. */
export function OverlayDialog({
  open,
  title,
  description,
  variant,
  size = 'default',
  onClose,
  children,
  footer,
}: OverlayDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className={cn(
        'bg-card p-0 text-card-foreground shadow-xl backdrop:bg-foreground/40',
        variant === 'drawer'
          ? cn(
              'ml-auto mr-0 h-dvh max-h-dvh w-full border-l border-border',
              size === 'wide' ? 'max-w-4xl' : size === '2xl' ? 'max-w-2xl' : 'max-w-md',
            )
          : cn(
              'm-auto w-[calc(100%-2rem)] rounded-xl border border-border',
              size === 'wide' ? 'max-w-5xl' : 'max-w-lg',
            ),
      )}
    >
      <div className={cn('flex flex-col', variant === 'drawer' ? 'h-full' : 'max-h-[85dvh]')}>
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex flex-col gap-0.5">
            <h2 id={titleId} className="text-lg font-semibold text-foreground">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="text-xs text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
            <span className="sr-only">Close</span>
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-border px-5 py-4">{footer}</footer>}
      </div>
    </dialog>
  )
}
