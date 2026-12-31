import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp, FULL_AREA, rectToPixels } from '@shared/geometry'
import type { Rect } from '@shared/types'
import { mediaUrl, type Item } from '../lib'
import { pointerPosition, trackPointer } from '../pointer'
import { fitInside, useElementSize } from '../useElementSize'

interface Props {
  item: Item
  disabled: boolean
  onChange(area: Rect | null): void
}

/** Najmniejszy kadr w pikselach zdjęcia i najkrótszy ruch na ekranie, który zaczyna rysowanie. */
const MIN_PIXELS = 16
const MIN_DRAG = 4

/** Kierunek: -1 to lewa lub górna krawędź, 1 prawa lub dolna, 0 bez zmian. */
const HANDLES = [
  { id: 'nw', dx: -1, dy: -1, cursor: 'cursor-nwse-resize' },
  { id: 'n', dx: 0, dy: -1, cursor: 'cursor-ns-resize' },
  { id: 'ne', dx: 1, dy: -1, cursor: 'cursor-nesw-resize' },
  { id: 'e', dx: 1, dy: 0, cursor: 'cursor-ew-resize' },
  { id: 'se', dx: 1, dy: 1, cursor: 'cursor-nwse-resize' },
  { id: 's', dx: 0, dy: 1, cursor: 'cursor-ns-resize' },
  { id: 'sw', dx: -1, dy: 1, cursor: 'cursor-nesw-resize' },
  { id: 'w', dx: -1, dy: 0, cursor: 'cursor-ew-resize' }
] as const

const isFull = (r: Rect) => r.width > 0.9999 && r.height > 0.9999

export function FreeCropEditor({ item, disabled, onChange }: Props) {
  const [stageRef, stage] = useElementSize<HTMLDivElement>()
  const surfaceRef = useRef<HTMLDivElement>(null)
  const view = fitInside(stage, item)
  const area = item.area ?? FULL_AREA
  const full = isFull(area)
  const minWidth = Math.min(1, MIN_PIXELS / item.width)
  const minHeight = Math.min(1, MIN_PIXELS / item.height)
  const pixels = rectToPixels(item.width, item.height, area)

  const update = (next: Rect) => {
    const width = clamp(next.width, minWidth, 1)
    const height = clamp(next.height, minHeight, 1)
    const rect = { x: clamp(next.x, 0, 1 - width), y: clamp(next.y, 0, 1 - height), width, height }
    onChange(isFull(rect) ? null : rect)
  }

  const ignored = (event: PointerEvent) => disabled || event.button !== 0

  const startDraw = (event: PointerEvent) => {
    if (ignored(event)) return
    const surface = surfaceRef.current!
    const start = pointerPosition(event, surface)
    let drawing = false
    trackPointer(event, surface, (rawX, rawY) => {
      const x = clamp(rawX, 0, 1)
      const y = clamp(rawY, 0, 1)
      // Samo kliknięcie nie kasuje dotychczasowego kadru.
      drawing ||= Math.hypot((x - start.x) * view.width, (y - start.y) * view.height) >= MIN_DRAG
      if (!drawing) return
      const width = Math.max(Math.abs(x - start.x), minWidth)
      const height = Math.max(Math.abs(y - start.y), minHeight)
      update({
        x: x < start.x ? start.x - width : start.x,
        y: y < start.y ? start.y - height : start.y,
        width,
        height
      })
    })
  }

  const startMove = (event: PointerEvent) => {
    if (full) return startDraw(event)
    if (ignored(event)) return
    const start = pointerPosition(event, surfaceRef.current!)
    trackPointer(event, surfaceRef.current!, (x, y) =>
      update({ ...area, x: area.x + x - start.x, y: area.y + y - start.y })
    )
  }

  const startResize = (event: PointerEvent, dx: number, dy: number) => {
    if (ignored(event)) return
    const right = area.x + area.width
    const bottom = area.y + area.height
    trackPointer(event, surfaceRef.current!, (x, y) => {
      const left = dx < 0 ? clamp(x, 0, right - minWidth) : area.x
      const top = dy < 0 ? clamp(y, 0, bottom - minHeight) : area.y
      update({
        x: left,
        y: top,
        width: (dx > 0 ? clamp(x, left + minWidth, 1) : right) - left,
        height: (dy > 0 ? clamp(y, top + minHeight, 1) : bottom) - top
      })
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled) return
    const step = event.shiftKey ? 0.05 : 0.01
    const scale = (factor: number): Rect => {
      const width = clamp(area.width * factor, minWidth, 1)
      const height = clamp(area.height * factor, minHeight, 1)
      return { x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height }
    }
    const next: Record<string, Rect> = {
      ArrowLeft: { ...area, x: area.x - step },
      ArrowRight: { ...area, x: area.x + step },
      ArrowUp: { ...area, y: area.y - step },
      ArrowDown: { ...area, y: area.y + step },
      '+': scale(1.05),
      '=': scale(1.05),
      '-': scale(1 / 1.05)
    }
    const rect = next[event.key]
    if (!rect) return
    event.preventDefault()
    update(rect)
  }

  const position = {
    left: `${area.x * 100}%`,
    top: `${area.y * 100}%`,
    width: `${area.width * 100}%`,
    height: `${area.height * 100}%`
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div ref={stageRef} className="relative min-h-0 flex-1">
        <div className="checker absolute inset-0 m-auto overflow-hidden" style={view}>
          <img
            src={mediaUrl(item.id, 'preview')}
            alt={`Preview: ${item.name}`}
            draggable={false}
            className="size-full"
          />
          <div className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]" style={position} />
        </div>
        {/* Uchwyty są poza przyciętą warstwą, żeby były widoczne przy krawędzi zdjęcia. */}
        <div
          ref={surfaceRef}
          data-testid="crop-surface"
          onPointerDown={startDraw}
          className={`absolute inset-0 m-auto touch-none ${disabled ? '' : 'cursor-crosshair'}`}
          style={view}
        >
          <div
            role="group"
            tabIndex={disabled ? -1 : 0}
            data-testid="free-crop"
            aria-label="Crop area. Arrow keys move it, plus and minus resize it."
            onKeyDown={onKeyDown}
            onPointerDown={startMove}
            className={`absolute border border-white ${full || disabled ? '' : 'cursor-move'}`}
            style={position}
          >
            {!full && (
              <>
                <span aria-hidden className="absolute inset-y-0 right-1/3 left-1/3 border-x border-white/45" />
                <span aria-hidden className="absolute inset-x-0 top-1/3 bottom-1/3 border-y border-white/45" />
              </>
            )}
            {HANDLES.map(({ id, dx, dy, cursor }) => (
              <span
                key={id}
                data-handle={id}
                onPointerDown={(event) => startResize(event, dx, dy)}
                className={`absolute size-3 -translate-1/2 rounded-full border border-black/40 bg-white shadow-sm after:absolute after:-inset-1.5 ${cursor}`}
                style={{ left: `${(dx + 1) * 50}%`, top: `${(dy + 1) * 50}%` }}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto flex h-8 items-center gap-3">
        {full ? (
          <p className="text-muted">Drag on the photo to crop it</p>
        ) : (
          <>
            <p className="text-muted tabular-nums">Crop area: {pixels.width}×{pixels.height} px</p>
            <button type="button" className="btn-quiet" disabled={disabled} onClick={() => onChange(null)}>
              Reset crop
            </button>
          </>
        )}
      </div>
    </div>
  )
}
