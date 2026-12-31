import { settingsProblem } from '../shared/geometry'
import type { ConvertItem, Settings } from '../shared/types'
import { UserError } from './processor'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isSide = (v: unknown): v is number | null => v === null || isNumber(v)

export function parseIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new UserError('Nieprawidłowe dane.')
  }
  return value
}

export function parseSettings(value: unknown): Settings {
  if (
    !isObject(value) ||
    (value.mode !== 'crop' && value.mode !== 'fit') ||
    (value.compression !== 'quality' && value.compression !== 'maxSize') ||
    !isSide(value.width) ||
    !isSide(value.height) ||
    !isNumber(value.quality) ||
    value.quality < 1 ||
    value.quality > 100 ||
    !isNumber(value.maxSizeKB)
  ) {
    throw new UserError('Nieprawidłowe ustawienia.')
  }
  const { mode, width, height, compression, quality, maxSizeKB } = value
  const settings: Settings = { mode, width, height, compression, quality, maxSizeKB }
  const problem = settingsProblem(settings)
  if (problem) throw new UserError(problem)
  return settings
}

export function parseItem(value: unknown): ConvertItem {
  if (!isObject(value) || typeof value.id !== 'string' || !isObject(value.crop)) {
    throw new UserError('Nieprawidłowe dane zdjęcia.')
  }
  const { cx, cy, zoom } = value.crop
  if (!isNumber(cx) || !isNumber(cy) || !isNumber(zoom)) {
    throw new UserError('Nieprawidłowy kadr.')
  }
  return { id: value.id, crop: { cx, cy, zoom } }
}
