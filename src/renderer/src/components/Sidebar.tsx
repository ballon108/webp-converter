import { Check, CircleAlert, LoaderCircle, Plus, TriangleAlert, X } from 'lucide-react'
import { formatChange, formatSize, mediaUrl, plural, type Item } from '../lib'

interface Props {
  items: Item[]
  selectedId: string | null
  busy: boolean
  onSelect(id: string): void
  onRemove(ids: string[]): void
  onAdd(): void
}

function StatusLine({ item }: { item: Item }) {
  const { status } = item
  if (status.kind === 'processing') return <span>Converting…</span>
  if (status.kind === 'error') return <span className="text-danger">{status.message}</span>
  if (status.kind === 'done') {
    return (
      <span className={status.info.limitMet && status.info.size <= item.size ? 'text-accent' : 'text-warn'}>
        {formatSize(status.info.size)} ({formatChange(item.size, status.info.size)})
        {!status.info.limitMet && ', over limit'}
      </span>
    )
  }
  return (
    <span>
      {item.width}×{item.height}, {formatSize(item.size)}
    </span>
  )
}

function StatusIcon({ item }: { item: Item }) {
  const { status } = item
  if (status.kind === 'processing') {
    return <LoaderCircle aria-hidden className="size-4 animate-spin text-muted" />
  }
  if (status.kind === 'error') return <CircleAlert aria-hidden className="size-4 text-danger" />
  if (status.kind === 'done') {
    return status.info.limitMet ? (
      <Check aria-hidden className="size-4 text-accent" />
    ) : (
      <TriangleAlert aria-hidden className="size-4 text-warn" />
    )
  }
  return null
}

export function Sidebar({ items, selectedId, busy, onSelect, onRemove, onAdd }: Props) {
  return (
    <aside aria-label="Photo list" className="flex w-64 shrink-0 flex-col border-r border-line bg-panel">
      <div data-tauri-drag-region className="h-12 shrink-0" />
      <div className="flex h-8 items-center justify-between pr-3 pl-4">
        <h2 className="font-semibold">{plural(items.length, 'photo', 'photos')}</h2>
        <button
          type="button"
          className="rounded-md px-2 py-1 text-muted transition-colors hover:bg-stage hover:text-ink disabled:opacity-50"
          disabled={busy}
          onClick={() => onRemove(items.map((item) => item.id))}
        >
          Clear list
        </button>
      </div>

      <ul className="mt-2 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {items.map((item) => {
          const selected = item.id === selectedId
          return (
            <li
              key={item.id}
              className={`group flex items-center rounded-lg pr-1.5 transition-colors ${
                selected ? 'bg-accent-soft' : 'hover:bg-stage'
              }`}
            >
              <button
                type="button"
                aria-current={selected}
                onClick={() => onSelect(item.id)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-left"
              >
                <img
                  src={mediaUrl(item.id, 'thumb')}
                  alt=""
                  loading="lazy"
                  className="size-10 shrink-0 rounded-md bg-stage object-cover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium" title={item.name}>
                    {item.name}
                  </span>
                  <span className={`block truncate text-xs ${selected ? 'text-ink' : 'text-muted'}`}>
                    <StatusLine item={item} />
                  </span>
                </span>
                <StatusIcon item={item} />
              </button>
              <button
                type="button"
                className="btn-icon opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={`Remove from list: ${item.name}`}
                title="Remove from list (the file stays on disk)"
                disabled={busy}
                onClick={() => onRemove([item.id])}
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          )
        })}
      </ul>

      <div className="border-t border-line p-3">
        <button type="button" className="btn-quiet w-full" onClick={onAdd} disabled={busy}>
          <Plus aria-hidden className="size-4" />
          Add photos
        </button>
      </div>
    </aside>
  )
}
