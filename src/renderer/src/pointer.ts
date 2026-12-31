import type { PointerEvent } from 'react'

/** Śledzi wskaźnik do puszczenia. Pozycje są w ułamkach prostokąta `area` (0–1), także poza nim. */
export function trackPointer(event: PointerEvent, area: Element, onMove: (x: number, y: number) => void) {
  event.stopPropagation()
  const target = event.currentTarget as HTMLElement
  const bounds = area.getBoundingClientRect()
  target.setPointerCapture(event.pointerId)
  const move = (e: globalThis.PointerEvent) =>
    onMove((e.clientX - bounds.left) / bounds.width, (e.clientY - bounds.top) / bounds.height)
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), {
    once: true
  })
}

/** Pozycja zdarzenia w ułamkach prostokąta `area`. */
export function pointerPosition(event: PointerEvent, area: Element) {
  const bounds = area.getBoundingClientRect()
  return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }
}
