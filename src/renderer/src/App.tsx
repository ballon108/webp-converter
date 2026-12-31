import { ImagePlus, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cropToFraction, cropToPixels, DEFAULT_CROP, FULL_AREA, settingsProblem } from '@shared/geometry'
import type { AddResult, ConvertItem, Result, Settings } from '@shared/types'
import { CompareView } from './components/CompareView'
import { CropEditor } from './components/CropEditor'
import { FreeCropEditor } from './components/FreeCropEditor'
import { Segmented, SettingsPanel } from './components/SettingsPanel'
import { Sidebar } from './components/Sidebar'
import { ToastArea, type Toast } from './components/Toasts'
import { formatChange, formatSize, loadSettings, plural, saveSettings, type Item, type Status } from './lib'
import { usePreview } from './usePreview'

const toConvertItem = ({ id, crop, area }: Item): ConvertItem => ({ id, crop, area })

export function App() {
  const [items, setItems] = useState<Item[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [settings, setSettings] = useState(loadSettings)
  const [outputDir, setOutputDir] = useState<string | null>(null)
  const [view, setView] = useState<'crop' | 'compare'>('crop')
  const [progress, setProgress] = useState<{ finished: number; total: number } | null>(null)
  const [adding, setAdding] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastId = useRef(0)

  const closeToast = useCallback((id: number) => setToast((current) => (current?.id === id ? null : current)), [])
  const notify = useCallback(
    (text: string, tone: Toast['tone'] = 'info', action?: Toast['action']) => {
      const id = ++toastId.current
      setToast({ id, text, tone, action })
      // Powiadomienia z przyciskiem czekają na użytkownika.
      if (!action) setTimeout(() => closeToast(id), 8000)
    },
    [closeToast]
  )

  const setStatus = (id: string, status: Status) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, status } : item)))

  useEffect(() => {
    void window.api.getOutputDir().then((result) => result.ok && setOutputDir(result.value))
    return window.api.onConvertEvent((event) => {
      if (event.status === 'processing') {
        setStatus(event.id, { kind: 'processing' })
        return
      }
      setStatus(
        event.id,
        event.status === 'done'
          ? { kind: 'done', info: event.info, fileName: event.fileName }
          : { kind: 'error', message: event.message }
      )
      setProgress((p) => p && { ...p, finished: p.finished + 1 })
    })
  }, [])

  useEffect(() => saveSettings(settings), [settings])

  const problem = settingsProblem(settings)
  const selected = items.find((item) => item.id === selectedId) ?? null
  const busy = progress !== null
  const cropping = settings.mode === 'crop'
  const aspect = cropping && !problem ? settings.width! / settings.height! : null
  const preview = usePreview(selected && toConvertItem(selected), settings, !problem && !busy)

  const add = async (request: Promise<Result<AddResult>>) => {
    setAdding(true)
    const result = await request
    setAdding(false)
    if (!result.ok) return notify(result.message, 'error')
    const { added, failed } = result.value
    if (added.length) {
      setItems((list) => [
        ...list,
        ...added.map((info): Item => ({ ...info, crop: DEFAULT_CROP, area: null, status: { kind: 'idle' } }))
      ])
      setSelectedId((current) => current ?? added[0]!.id)
    }
    if (failed.length) {
      const names = failed.slice(0, 3).join(', ') + (failed.length > 3 ? '…' : '')
      notify(`Could not read ${plural(failed.length, 'file', 'files')} (${names})`, 'error')
    }
  }

  const remove = (ids: string[]) => {
    const removed = new Set(ids)
    const rest = items.filter((item) => !removed.has(item.id))
    if (selectedId && removed.has(selectedId)) {
      const index = items.findIndex((item) => item.id === selectedId)
      setSelectedId((rest[index] ?? rest.at(-1))?.id ?? null)
    }
    setItems(rest)
    void window.api.removeImages(ids)
  }

  const changeSettings = (patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }))
    // Poprzednie wyniki nie dotyczą już nowych ustawień.
    setItems((list) => list.map((item) => ({ ...item, status: { kind: 'idle' } })))
  }

  const changeCrop = (id: string, patch: Partial<Pick<Item, 'crop' | 'area'>>) =>
    setItems((list) =>
      list.map((item) => (item.id === id ? { ...item, ...patch, status: { kind: 'idle' } } : item))
    )

  const chooseDir = async (): Promise<string | null> => {
    const result = await window.api.chooseOutputDir()
    if (!result.ok) {
      notify(result.message, 'error')
      return null
    }
    setOutputDir(result.value)
    return result.value
  }

  const convert = async () => {
    if (!outputDir && !(await chooseDir())) return
    setItems((list) => list.map((item) => ({ ...item, status: { kind: 'idle' } })))
    setProgress({ finished: 0, total: items.length })
    const result = await window.api.convert(items.map(toConvertItem), settings)
    setProgress(null)
    if (!result.ok) return notify(result.message, 'error')
    const { done, failed, cancelled } = result.value
    const open = { label: 'Show in Finder', run: () => void window.api.openOutputDir() }
    const text =
      `${cancelled ? 'Stopped. ' : ''}Saved ${plural(done, 'photo', 'photos')}` +
      (failed ? `, failed: ${failed}` : '')
    notify(text, failed ? 'error' : 'info', done ? open : undefined)
  }

  const onDrop = useRef((_paths: string[]) => {})
  useEffect(() => {
    onDrop.current = (paths) => {
      if (paths.length && !busy) void add(window.api.addPaths(paths))
    }
  })
  useEffect(
    () =>
      window.api.onFileDrag(({ over, paths }) => {
        setDragging(over)
        onDrop.current(paths)
      }),
    []
  )

  const cropPixels = selected && aspect && cropToPixels(selected.width, selected.height, aspect, selected.crop)
  const smallCrop = cropPixels && cropPixels.width < settings.width!
  const info = preview.result

  return (
    <div className="flex h-full">
      <h1 className="sr-only">WebP Converter</h1>
      {items.length > 0 && (
        <Sidebar
          items={items}
          selectedId={selectedId}
          busy={busy}
          onSelect={setSelectedId}
          onRemove={remove}
          onAdd={() => void add(window.api.pickImages())}
        />
      )}

      <main className="relative flex min-w-0 flex-1 flex-col">
        <ToastArea toast={toast} onClose={closeToast} />
        <div data-tauri-drag-region="deep" className="flex h-12 shrink-0 items-center justify-center px-6">
          {selected && <span className="truncate font-medium">{selected.name}</span>}
        </div>

        {selected ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-4">
            <div className="mx-auto w-64">
              <Segmented<'crop' | 'compare'>
                name="view"
                legend="View"
                value={view}
                options={[
                  { value: 'crop', label: 'Crop' },
                  { value: 'compare', label: 'Before and after' }
                ]}
                onChange={setView}
              />
            </div>
            {problem ? (
              <p className="m-auto text-muted">{problem}</p>
            ) : view === 'compare' ? (
              <CompareView
                item={selected}
                preview={preview}
                crop={aspect ? cropToFraction(selected.width, selected.height, aspect, selected.crop) : (selected.area ?? FULL_AREA)}
              />
            ) : aspect === null ? (
              <FreeCropEditor
                key={selected.id}
                item={selected}
                disabled={busy}
                onChange={(area) => changeCrop(selected.id, { area })}
              />
            ) : (
              <CropEditor
                key={selected.id}
                item={selected}
                aspect={aspect}
                disabled={busy}
                onChange={(crop) => changeCrop(selected.id, { crop })}
              />
            )}

            <div className="flex min-h-10 flex-col items-center justify-center tabular-nums">
              <p className="flex items-center gap-2">
                <span className="text-muted">{formatSize(selected.size)}</span>
                <span aria-label="after conversion">→</span>
                {info ? (
                  <>
                    <strong className="font-semibold" data-testid="result-size">{formatSize(info.size)}</strong>
                    <span className={info.size <= selected.size ? 'text-accent' : 'text-warn'}>
                      {formatChange(selected.size, info.size)}
                    </span>
                    <span className="text-muted">
                      {info.width}×{info.height} px, quality {info.quality}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">{preview.loading ? 'calculating…' : '–'}</span>
                )}
                {preview.loading && info && (
                  <LoaderCircle aria-hidden className="size-3.5 animate-spin text-muted" />
                )}
              </p>
              {info && !info.limitMet && (
                <p className="text-warn">Cannot get below the limit. Reduce the dimensions.</p>
              )}
              {smallCrop && (
                <p className={settings.enlarge ? 'text-warn' : 'text-muted'}>
                  The crop is only {cropPixels.width}×{cropPixels.height} px, so the photo will be{' '}
                  {settings.enlarge ? 'enlarged' : 'saved at that size'}.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 px-6 pb-6">
            <button
              type="button"
              disabled={adding}
              onClick={() => void add(window.api.pickImages())}
              className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-control transition-colors hover:border-accent hover:bg-accent-soft"
            >
              {adding ? (
                <LoaderCircle aria-hidden className="mb-2 size-8 animate-spin text-accent" />
              ) : (
                <ImagePlus aria-hidden className="mb-2 size-8 text-accent" strokeWidth={1.5} />
              )}
              <span className="text-lg font-semibold">
                {adding ? 'Loading photos…' : 'Drop photos or a folder'}
              </span>
              <span className="text-muted">or click to choose. JPG, PNG, HEIC, TIFF, GIF, AVIF and WebP.</span>
            </button>
          </div>
        )}
      </main>

      <SettingsPanel
        settings={settings}
        problem={problem}
        outputDir={outputDir}
        count={items.length}
        progress={progress}
        onChange={changeSettings}
        onChooseDir={() => void chooseDir()}
        onConvert={() => void convert()}
        onCancel={() => void window.api.cancelConvert()}
      />

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/90 text-lg font-semibold">
          {busy ? 'Wait for the conversion to finish' : 'Drop to add'}
        </div>
      )}
    </div>
  )
}
