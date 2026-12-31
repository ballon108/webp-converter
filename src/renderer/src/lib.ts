import type { Crop, EncodeInfo, ImageInfo, Settings } from '@shared/types'

export type Status =
  | { kind: 'idle' }
  | { kind: 'processing' }
  | { kind: 'done'; info: EncodeInfo; fileName: string }
  | { kind: 'error'; message: string }

export interface Item extends ImageInfo {
  crop: Crop
  status: Status
}

export interface Preset {
  label: string
  width: number
  height: number
}

export const PRESETS: Preset[] = [
  { label: 'Full HD', width: 1920, height: 1080 },
  { label: 'Link w social media', width: 1200, height: 630 },
  { label: 'Kwadrat', width: 1080, height: 1080 },
  { label: 'Relacja', width: 1080, height: 1920 },
  { label: 'Miniatura', width: 600, height: 400 }
]

const DEFAULT_SETTINGS: Settings = {
  mode: 'crop',
  width: 1920,
  height: 1080,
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

const one = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${one.format(bytes / 1_000_000)} MB`
  return `${bytes < 10_000 ? one.format(bytes / 1000) : Math.round(bytes / 1000)} KB`
}

export function formatChange(before: number, after: number): string {
  const percent = Math.round((after / before - 1) * 100)
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}%`
}

const rules = new Intl.PluralRules('pl-PL')

/** Odmiana przez liczby, np. plural(3, 'zdjęcie', 'zdjęcia', 'zdjęć'). */
export function plural(count: number, one: string, few: string, many: string): string {
  const form = rules.select(count)
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`
}
