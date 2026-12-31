import { X } from 'lucide-react'

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'error'
  action?: { label: string; run(): void }
}

export function ToastArea({ toast, onClose }: { toast: Toast | null; onClose(id: number): void }) {
  return (
    <div role="status" className="pointer-events-none absolute inset-x-4 top-1 z-20 flex justify-center">
      {toast && (
        <div
          key={toast.id}
          className="no-drag pointer-events-auto flex min-w-0 items-center gap-3 rounded-xl border border-line bg-panel py-1.5 pr-2 pl-4 shadow-xl"
        >
          <span className={`min-w-0 truncate ${toast.tone === 'error' ? 'text-danger' : ''}`} title={toast.text}>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="rounded-md px-2 py-1 font-medium whitespace-nowrap text-accent hover:bg-stage"
              onClick={toast.action.run}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" className="btn-icon" aria-label="Zamknij powiadomienie" onClick={() => onClose(toast.id)}>
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
