import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { extname, join, parse } from 'node:path'
import { promisify } from 'node:util'
import sharp, { type Sharp } from 'sharp'
import { cropToPixels, MAX_DIMENSION, settingsProblem } from '../shared/geometry'
import type { Crop, EncodeInfo, Settings } from '../shared/types'

const run = promisify(execFile)

export const SUPPORTED = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.tif', '.tiff', '.heic', '.heif'
])
const HEIC = new Set(['.heic', '.heif'])
const MIN_QUALITY = 10
const MAX_AUTO_QUALITY = 90

export interface Source {
  /** Plik, który czyta sharp. Dla HEIC jest to tymczasowa kopia TIFF. */
  file: string
  width: number
  height: number
  animated: boolean
}

export class UserError extends Error {}

/** sharp nie dekoduje HEIC, więc używamy narzędzia sips wbudowanego w macOS. */
async function decodeHeic(file: string, tempDir: string): Promise<string> {
  if (process.platform !== 'darwin') throw new UserError('Pliki HEIC działają tylko na macOS.')
  const target = join(tempDir, `${randomUUID()}.tiff`)
  await run('/usr/bin/sips', ['-s', 'format', 'tiff', file, '--out', target])
  return target
}

export async function openSource(path: string, tempDir: string): Promise<Source> {
  const file = HEIC.has(extname(path).toLowerCase()) ? await decodeHeic(path, tempDir) : path
  const meta = await sharp(file).metadata()
  const animated = (meta.format === 'gif' || meta.format === 'webp') && (meta.pages ?? 1) > 1
  return {
    file,
    width: animated ? meta.width : meta.autoOrient.width,
    height: animated ? (meta.pageHeight ?? meta.height) : meta.autoOrient.height,
    animated
  }
}

/** Zdjęcie do wyświetlenia w oknie (pierwsza klatka, obrócone zgodnie z EXIF). */
export function renderDisplay(source: Source, maxSide: number): Promise<Buffer> {
  return sharp(source.file)
    .autoOrient()
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85, effort: 2 })
    .toBuffer()
}

function transform(source: Source, settings: Settings, crop: Crop): Sharp {
  let image = sharp(source.file, { animated: source.animated })
  if (!source.animated) image = image.autoOrient()

  const { width, height } = settings
  if (settings.mode === 'crop' && width && height) {
    const rect = cropToPixels(source.width, source.height, width / height, crop)
    return image
      .extract({ left: rect.x, top: rect.y, width: rect.width, height: rect.height })
      .resize(width, height, { fit: 'fill' })
  }
  if (width || height) {
    return image.resize(width, height, { fit: 'inside', withoutEnlargement: true })
  }
  if (Math.max(source.width, source.height) > MAX_DIMENSION) {
    throw new UserError(`WebP mieści najwyżej ${MAX_DIMENSION} px na bok. Podaj mniejszy wymiar.`)
  }
  return image
}

export async function encode(
  source: Source,
  settings: Settings,
  crop: Crop
): Promise<EncodeInfo & { data: Buffer }> {
  const problem = settingsProblem(settings)
  if (problem) throw new UserError(problem)

  let base = transform(source, settings, crop)
  if (settings.compression === 'maxSize' && !source.animated) {
    // Skalowanie wykonujemy raz, a potem próbujemy tylko różnych jakości.
    const { data, info } = await base.raw().toBuffer({ resolveWithObject: true })
    base = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
  }

  // Metadane (EXIF, GPS) nie trafiają do wyniku: sharp domyślnie je pomija.
  const attempt = async (quality: number) => {
    const { data, info } = await base
      .clone()
      .webp({ quality, effort: 4, smartSubsample: true })
      .toBuffer({ resolveWithObject: true })
    return {
      data,
      size: data.length,
      width: info.width,
      height: info.pageHeight ?? info.height,
      quality
    }
  }

  if (settings.compression === 'quality') {
    return { ...(await attempt(Math.round(settings.quality))), limitMet: true }
  }

  const limit = settings.maxSizeKB * 1000
  let best = await attempt(MAX_AUTO_QUALITY)
  if (best.size <= limit) return { ...best, limitMet: true }
  best = await attempt(MIN_QUALITY)
  if (best.size > limit) return { ...best, limitMet: false }

  let low = MIN_QUALITY + 1
  let high = MAX_AUTO_QUALITY - 1
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const result = await attempt(middle)
    if (result.size <= limit) {
      best = result
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return { ...best, limitMet: true }
}

/** Zapisuje pod pierwszą wolną nazwą. Flaga „wx” gwarantuje, że nic nie zostanie nadpisane. */
export async function saveWithoutOverwrite(
  dir: string,
  originalName: string,
  data: Uint8Array
): Promise<string> {
  const { name } = parse(originalName)
  for (let i = 0; i < 10_000; i++) {
    const target = join(dir, i === 0 ? `${name}.webp` : `${name}-${i}.webp`)
    try {
      await writeFile(target, data, { flag: 'wx' })
      return target
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new UserError('Brak wolnej nazwy pliku w folderze docelowym.')
}
