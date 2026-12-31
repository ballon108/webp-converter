import { ArrowLeftRight, FolderOpen } from 'lucide-react'
import type { Settings } from '@shared/types'
import { plural, PRESETS } from '../lib'

interface Props {
  settings: Settings
  problem: string | null
  outputDir: string | null
  count: number
  progress: { finished: number; total: number } | null
  onChange(patch: Partial<Settings>): void
  onChooseDir(): void
  onConvert(): void
  onCancel(): void
}

interface SegmentedProps<T extends string> {
  name: string
  legend: string
  value: T
  options: { value: T; label: string }[]
  onChange(value: T): void
}

export function Segmented<T extends string>({ name, legend, value, options, onChange }: SegmentedProps<T>) {
  return (
    <fieldset className="flex rounded-lg bg-stage p-0.5">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex h-7 flex-1 items-center justify-center rounded-md px-3 font-medium text-muted transition-colors hover:text-ink has-checked:bg-panel has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}

function NumberField({ id, label, unit, value, placeholder, onChange }: {
  id: string
  label: string
  unit: string
  value: number | null
  placeholder?: string
  onChange(value: number | null): void
}) {
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="label">
        {label} ({unit})
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        className="field"
        value={value ?? ''}
        placeholder={placeholder}
        onChange={(event) => {
          const next = Math.round(event.target.valueAsNumber)
          onChange(Number.isFinite(next) ? next : null)
        }}
      />
    </div>
  )
}

export function SettingsPanel(props: Props) {
  const { settings, problem, outputDir, count, progress, onChange } = props
  const { width, height } = settings
  const preset = PRESETS.findIndex((p) => p.width === width && p.height === height)

  return (
    <aside aria-label="Settings" className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
      <div data-tauri-drag-region className="h-12 shrink-0" />
      <fieldset disabled={progress !== null} className="min-h-0 flex-1 space-y-7 overflow-y-auto px-4 pb-4">
        <section aria-labelledby="h-size" className="space-y-3">
          <h2 id="h-size" className="font-semibold">Dimensions</h2>
          <Segmented
            name="mode"
            legend="Resize mode"
            value={settings.mode}
            options={[
              { value: 'crop', label: 'Crop' },
              { value: 'fit', label: 'Resize' }
            ]}
            onChange={(mode) => onChange({ mode })}
          />
          <div>
            <label htmlFor="preset" className="label">Preset size</label>
            <select
              id="preset"
              className="field"
              value={preset}
              onChange={(event) => {
                const chosen = PRESETS[Number(event.target.value)]
                if (chosen) onChange({ width: chosen.width, height: chosen.height })
              }}
            >
              <option value={-1} disabled>Custom</option>
              {PRESETS.map((p, index) => (
                <option key={p.label} value={index}>
                  {p.label}, {p.width}×{p.height}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <NumberField
              id="width" label="Width" unit="px" value={width}
              placeholder={settings.mode === 'fit' ? 'any' : undefined}
              onChange={(value) => onChange({ width: value })}
            />
            <button
              type="button"
              className="btn-icon mb-0.5"
              aria-label="Swap width and height"
              title="Swap width and height"
              onClick={() => onChange({ width: height, height: width })}
            >
              <ArrowLeftRight aria-hidden className="size-4" />
            </button>
            <NumberField
              id="height" label="Height" unit="px" value={height}
              placeholder={settings.mode === 'fit' ? 'any' : undefined}
              onChange={(value) => onChange({ height: value })}
            />
          </div>
          <p className="text-xs text-muted">
            {settings.mode === 'crop'
              ? settings.enlarge
                ? 'Every photo will have exactly this size. Adjust the crop in the preview.'
                : 'Photos are cropped to these proportions and reduced to this size. Smaller crops keep their own size.'
              : `Photos fit within this size and keep their proportions. Smaller ones are ${settings.enlarge ? '' : 'not '}enlarged.`}
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={settings.enlarge}
              onChange={(event) => onChange({ enlarge: event.target.checked })}
            />
            Enlarge smaller photos
          </label>
        </section>

        <section aria-labelledby="h-compression" className="space-y-3">
          <h2 id="h-compression" className="font-semibold">Compression</h2>
          <Segmented
            name="compression"
            legend="Compression mode"
            value={settings.compression}
            options={[
              { value: 'quality', label: 'Quality' },
              { value: 'maxSize', label: 'Size limit' }
            ]}
            onChange={(compression) => onChange({ compression })}
          />
          {settings.compression === 'quality' ? (
            <div>
              <div className="flex justify-between">
                <label htmlFor="quality" className="label">Quality</label>
                <output htmlFor="quality" className="font-medium tabular-nums">{settings.quality}</output>
              </div>
              <input
                id="quality"
                type="range"
                min={1}
                max={100}
                value={settings.quality}
                onChange={(event) => onChange({ quality: Number(event.target.value) })}
                className="w-full"
              />
              <p className="mt-1 text-xs text-muted">75–85 is usually enough for websites.</p>
            </div>
          ) : (
            <>
              <NumberField
                id="max-size" label="Maximum" unit="KB" value={settings.maxSizeKB || null}
                onChange={(value) => onChange({ maxSizeKB: value ?? 0 })}
              />
              <p className="text-xs text-muted">Quality is chosen automatically for each photo.</p>
            </>
          )}
        </section>

        <section aria-labelledby="h-output" className="space-y-3">
          <h2 id="h-output" className="font-semibold">Output folder</h2>
          <button
            type="button"
            className="btn-quiet w-full justify-start"
            title={outputDir ?? undefined}
            onClick={props.onChooseDir}
          >
            <FolderOpen aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="truncate">{outputDir ? outputDir.split('/').pop() : 'Choose folder'}</span>
          </button>
          <p className="text-xs text-muted">Originals stay unchanged.</p>
        </section>
      </fieldset>

      <div className="space-y-2 border-t border-line p-4">
        {progress ? (
          <>
            <div className="flex justify-between tabular-nums">
              <span>Converting</span>
              <span>{progress.finished} of {progress.total}</span>
            </div>
            <div
              role="progressbar"
              aria-label="Conversion progress"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.finished}
              className="h-1.5 overflow-hidden rounded-full bg-stage"
            >
              <div
                className="h-full bg-accent transition-[width] duration-200"
                style={{ width: `${(progress.finished / progress.total) * 100}%` }}
              />
            </div>
            <button type="button" className="btn-quiet w-full" onClick={props.onCancel}>Stop</button>
          </>
        ) : (
          <>
            {problem && <p role="alert" className="text-xs text-danger">{problem}</p>}
            <button
              type="button"
              className="btn-primary h-9 w-full"
              disabled={count === 0 || problem !== null}
              onClick={props.onConvert}
            >
              {count ? `Convert ${plural(count, 'photo', 'photos')}` : 'Convert'}
            </button>
          </>
        )}
      </div>
    </aside>
  )
}
