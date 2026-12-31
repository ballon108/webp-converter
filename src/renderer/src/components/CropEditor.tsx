import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp, cropToFraction, MAX_ZOOM, maxCropSize, normalizeCrop } from '@shared/geometry'
import type { Crop } from '@shared/types'
import { mediaUrl, type Item } from '../lib'
import { fitInside, useElementSize } from '../useElementSize'

interface Props {
  item: Item
  aspect: number
  disabled: boolean
  onChange(crop: Crop): void
}

const CORNERS = [
  { id: 'nw', right: false, bottom: false, className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
  { id: 'ne', right: true, bottom: false, className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
  { id: 'sw', right: false, bottom: true, className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
  { id: 'se', right: true, bottom: true, className: '-right-1.5 -bottom-1.5 cursor-nwse-resize' }
] as const

export function CropEditor({ item, aspect, disabled, onChange }: Props) {
  const [stageRef, stage] = useElementSize<HTMLDivElement>()
  const imageRef = useRef<HTMLDivElement>(null)
  const view = fitInside(stage, item)
  const rect = cropToFraction(item.width, item.height, aspect, item.crop)
  const update = (crop: Crop) => onChange(normalizeCrop(item.width, item.height, aspect, crop))

  /** Śledzi wskaźnik do puszczenia; pozycje są w ułamkach obrazu. */
  const track = (event: PointerEvent, onMove: (x: number, y: number) => void) => {
    if (disabled || event.button !== 0) return
    event.stopPropagation()
    const target = event.currentTarget as HTMLElement
    const bounds = imageRef.current!.getBoundingClientRect()
    target.setPointerCapture(event.pointerId)
    const move = (e: globalThis.PointerEvent) =>
      onMove((e.clientX - bounds.left) / bounds.width, (e.clientY - bounds.top) / bounds.height)
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), {
      once: true
    })
  }

  const startMove = (event: PointerEvent) => {
    const bounds = imageRef.current!.getBoundingClientRect()
    const offsetX = (event.clientX - bounds.left) / bounds.width - (rect.x + rect.width / 2)
    const offsetY = (event.clientY - bounds.top) / bounds.height - (rect.y + rect.height / 2)
    track(event, (x, y) => update({ ...item.crop, cx: x - offsetX, cy: y - offsetY }))
  }

  const startResize = (event: PointerEvent, right: boolean, bottom: boolean) => {
    // Przeciwległy róg zostaje w miejscu.
    const anchorX = right ? rect.x : rect.x + rect.width
    const anchorY = bottom ? rect.y : rect.y + rect.height
    const max = maxCropSize(item.width, item.height, aspect)
    const maxWidth = max.width / item.width
    const ratio = rect.height / rect.width
    const room = Math.min(right ? 1 - anchorX : anchorX, (bottom ? 1 - anchorY : anchorY) / ratio)
    track(event, (x, y) => {
      const wanted = Math.max(
        right ? x - anchorX : anchorX - x,
        (bottom ? y - anchorY : anchorY - y) / ratio
      )
      const width = clamp(wanted, maxWidth / MAX_ZOOM, room)
      update({
        cx: anchorX + ((right ? 1 : -1) * width) / 2,
        cy: anchorY + ((bottom ? 1 : -1) * width * ratio) / 2,
        zoom: maxWidth / width
      })
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled) return
    const step = event.shiftKey ? 0.05 : 0.01
    const { cx, cy, zoom } = normalizeCrop(item.width, item.height, aspect, item.crop)
    const next: Record<string, Crop> = {
      ArrowLeft: { cx: cx - step, cy, zoom },
      ArrowRight: { cx: cx + step, cy, zoom },
      ArrowUp: { cx, cy: cy - step, zoom },
      ArrowDown: { cx, cy: cy + step, zoom },
      '+': { cx, cy, zoom: zoom * 1.05 },
      '=': { cx, cy, zoom: zoom * 1.05 },
      '-': { cx, cy, zoom: zoom / 1.05 }
    }
    const crop = next[event.key]
    if (!crop) return
    event.preventDefault()
    update(crop)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div ref={stageRef} className="relative min-h-0 flex-1">
        <div
          ref={imageRef}
          className="checker absolute inset-0 m-auto overflow-hidden"
          style={view}
        >
          <img
            src={mediaUrl(item.id, 'preview')}
            alt={`Podgląd: ${item.name}`}
            draggable={false}
            className="size-full"
          />
          <div
            className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.width * 100}%`,
              height: `${rect.height * 100}%`
            }}
          />
        </div>
        {/* Uchwyty są poza przyciętą warstwą, żeby były widoczne przy krawędzi zdjęcia. */}
        <div className="pointer-events-none absolute inset-0 m-auto" style={view}>
          <div
            role="group"
            tabIndex={disabled ? -1 : 0}
            data-testid="crop"
            aria-label="Kadr. Strzałki przesuwają, plus i minus zmieniają zbliżenie."
            onKeyDown={onKeyDown}
            onPointerDown={startMove}
            className="pointer-events-auto absolute cursor-move border border-white"
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.width * 100}%`,
              height: `${rect.height * 100}%`
            }}
          >
            <span aria-hidden className="absolute inset-y-0 right-1/3 left-1/3 border-x border-white/45" />
            <span aria-hidden className="absolute inset-x-0 top-1/3 bottom-1/3 border-y border-white/45" />
            {CORNERS.map(({ id, right, bottom, className }) => (
              <span
                key={id}
                data-corner={id}
                onPointerDown={(event) => startResize(event, right, bottom)}
                className={`absolute size-3 rounded-full border border-black/40 bg-white shadow-sm after:absolute after:-inset-1.5 ${className}`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto flex h-8 items-center gap-3">
        <label htmlFor="zoom" className="text-muted">
          Zbliżenie
        </label>
        <input
          id="zoom"
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={item.crop.zoom}
          disabled={disabled}
          aria-valuetext={`${Math.round(item.crop.zoom * 100)}%`}
          onChange={(event) => update({ ...item.crop, zoom: Number(event.target.value) })}
          className="w-44"
        />
        <button
          type="button"
          className="btn-quiet"
          disabled={disabled}
          onClick={() => onChange({ cx: 0.5, cy: 0.5, zoom: 1 })}
        >
          Wyśrodkuj
        </button>
      </div>
    </div>
  )
}
