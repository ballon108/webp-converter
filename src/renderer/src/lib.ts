import type { Crop, EncodeInfo, ImageInfo, Rect, Settings } from '@shared/types'

export type Status =
  | { kind: 'idle' }
  | { kind: 'processing' }
  | { kind: 'done'; info: EncodeInfo; fileName: string }
  | { kind: 'error'; message: string }

export interface Item extends ImageInfo {
  crop: Crop
  area: Rect | null
  status: Status
}

export interface Preset {
  label: string
  width: number
  height: number
}

export const PRESETS: Preset[] = [
  { label: 'Full HD', width: 1920, height: 1080 },
  { label: 'Social media link', width: 1200, height: 630 },
  { label: 'Square', width: 1080, height: 1080 },
  { label: 'Story', width: 1080, height: 1920 },
  { label: 'Thumbnail', width: 600, height: 400 }
]

const DEFAULT_SETTINGS: Settings = {
  mode: 'fit',
  width: 1920,
  height: 1080,
  enlarge: false,
  compression: 'quality',
  quality: 80,
  maxSizeKB: 200
}

const STORAGE_KEY = 'settings'

export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export const saveSettings = (settings: Settings) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))

export const mediaUrl = (id: string, kind: 'thumb' | 'preview') => `media://${id}/${kind}`

const one = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${one.format(bytes / 1_000_000)} MB`
  return `${bytes < 10_000 ? one.format(bytes / 1000) : Math.round(bytes / 1000)} KB`
}

export function formatChange(before: number, after: number): string {
  const percent = Math.round((after / before - 1) * 100)
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}%`
}

/** Liczba z rzeczownikiem, np. plural(3, 'photo', 'photos'). */
export const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`
