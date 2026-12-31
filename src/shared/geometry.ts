import type { Crop, Rect, Settings } from './types'

export const MAX_ZOOM = 8
/** Największy bok, jaki dopuszcza format WebP. */
export const MAX_DIMENSION = 16383
/** Całe zdjęcie. */
export const FULL_AREA: Rect = { x: 0, y: 0, width: 1, height: 1 }
export const DEFAULT_CROP: Crop = { cx: 0.5, cy: 0.5, zoom: 1 }

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

/** Największy prostokąt o danych proporcjach (szer./wys.) mieszczący się w obrazie. */
export function maxCropSize(imageW: number, imageH: number, aspect: number) {
  return imageW / imageH > aspect
    ? { width: imageH * aspect, height: imageH }
    : { width: imageW, height: imageW / aspect }
}

/** Kadr w ułamkach obrazu (0–1), zawsze w jego granicach. */
export function cropToFraction(imageW: number, imageH: number, aspect: number, crop: Crop): Rect {
  const max = maxCropSize(imageW, imageH, aspect)
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM)
  const width = max.width / zoom / imageW
  const height = max.height / zoom / imageH
  return {
    x: clamp(crop.cx - width / 2, 0, 1 - width),
    y: clamp(crop.cy - height / 2, 0, 1 - height),
    width,
    height
  }
}

/** Prostokąt w ułamkach obrazu zamieniony na całe piksele, zawsze w granicach obrazu. */
export function rectToPixels(imageW: number, imageH: number, f: Rect): Rect {
  const width = clamp(Math.round(f.width * imageW), 1, imageW)
  const height = clamp(Math.round(f.height * imageH), 1, imageH)
  return {
    x: clamp(Math.round(f.x * imageW), 0, imageW - width),
    y: clamp(Math.round(f.y * imageH), 0, imageH - height),
    width,
    height
  }
}

/** Kadr w całych pikselach obrazu. */
export const cropToPixels = (imageW: number, imageH: number, aspect: number, crop: Crop): Rect =>
  rectToPixels(imageW, imageH, cropToFraction(imageW, imageH, aspect, crop))

/** Środek kadru sprowadzony do dozwolonego zakresu, żeby przesuwanie nie „uciekało” poza obraz. */
export function normalizeCrop(imageW: number, imageH: number, aspect: number, crop: Crop): Crop {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM)
  const f = cropToFraction(imageW, imageH, aspect, { ...crop, zoom })
  return { cx: f.x + f.width / 2, cy: f.y + f.height / 2, zoom }
}

/** Komunikat o błędnych ustawieniach albo null, gdy można konwertować. */
export function settingsProblem(s: Settings): string | null {
  for (const side of [s.width, s.height]) {
    if (side !== null && (!Number.isInteger(side) || side < 1 || side > MAX_DIMENSION)) {
      return `Dimensions must be whole numbers from 1 to ${MAX_DIMENSION} px.`
    }
  }
  if (s.mode === 'crop' && (s.width === null || s.height === null)) {
    return 'Enter a width and height to crop photos.'
  }
  if (s.compression === 'maxSize' && !(Number.isFinite(s.maxSizeKB) && s.maxSizeKB >= 1)) {
    return 'Enter a size limit greater than zero.'
  }
  return null
}
