import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { collectImages } from '../src/main/files'
import { encode, openSource, saveWithoutOverwrite } from '../src/main/processor'
import { cropToFraction, cropToPixels, DEFAULT_CROP, settingsProblem } from '../src/shared/geometry'
import type { Settings } from '../src/shared/types'

const base: Settings = {
  mode: 'crop', width: 300, height: 300, compression: 'quality', quality: 80, maxSizeKB: 200
}
let dir: string

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } })
const pixel = async (data: Buffer, left: number, top: number) => {
  const raw = await sharp(data).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer()
  return [...raw]
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'webp-test-'))
  // Lewa połowa czerwona, prawa niebieska.
  const right = await solid(400, 400, '#0000ff').png().toBuffer()
  const halves = await solid(800, 400, '#ff0000').composite([{ input: right, left: 400, top: 0 }]).png().toBuffer()
  await writeFile(join(dir, 'halves.png'), halves)
  await sharp(halves).withExif({ IFD0: { Copyright: 'test' } }).withMetadata({ orientation: 6 })
    .jpeg({ quality: 95 }).toFile(join(dir, 'rotated.jpg'))
  await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } })
    .png().toFile(join(dir, 'noise.png'))
  const frames = await Promise.all(['red', 'lime', 'blue'].map((c) => solid(300, 200, c).png().toBuffer()))
  await sharp(frames, { join: { animated: true } }).gif({ delay: [100, 100, 100] }).toFile(join(dir, 'anim.gif'))
})

const convert = async (name: string, settings: Partial<Settings>, crop = DEFAULT_CROP) =>
  encode(await openSource(join(dir, name), dir), { ...base, ...settings }, crop)

describe('kadrowanie i skalowanie', () => {
  it('daje dokładnie zadany wymiar i wybrany fragment', async () => {
    const left = await convert('halves.png', {}, { cx: 0, cy: 0.5, zoom: 1 })
    const right = await convert('halves.png', {}, { cx: 1, cy: 0.5, zoom: 1 })
    expect([left.width, left.height]).toEqual([300, 300])
    expect((await sharp(left.data).metadata()).format).toBe('webp')
    const [l, r] = [await pixel(left.data, 290, 150), await pixel(right.data, 10, 150)]
    expect(l[0]).toBeGreaterThan(200)
    expect(l[2]).toBeLessThan(60)
    expect(r[2]).toBeGreaterThan(200)
    expect(r[0]).toBeLessThan(60)
  })

  it('uwzględnia obrót EXIF i usuwa metadane', async () => {
    const source = await openSource(join(dir, 'rotated.jpg'), dir)
    expect([source.width, source.height]).toEqual([400, 800])
    const top = await encode(source, base, { cx: 0.5, cy: 0, zoom: 1 })
    const p = await pixel(top.data, 150, 150)
    expect(p[0]).toBeGreaterThan(200)
    expect(p[2]).toBeLessThan(60)
    const meta = await sharp(top.data).metadata()
    expect(meta.exif).toBeUndefined()
    expect(meta.orientation).toBeUndefined()
  })

  it('zmniejsza z zachowaniem proporcji i nie powiększa', async () => {
    const small = await convert('halves.png', { mode: 'fit', width: 200, height: null })
    expect([small.width, small.height]).toEqual([200, 100])
    const same = await convert('halves.png', { mode: 'fit', width: 4000, height: 4000 })
    expect([same.width, same.height]).toEqual([800, 400])
  })

  it('zachowuje animację GIF', async () => {
    const result = await convert('anim.gif', { width: 100, height: 100 })
    const meta = await sharp(result.data, { animated: true }).metadata()
    expect([result.width, result.height, meta.pages, meta.pageHeight]).toEqual([100, 100, 3, 100])
  })
})

describe('kompresja', () => {
  it('mieści się w limicie wagi i wykorzystuje go', async () => {
    const r = await convert('noise.png', { mode: 'fit', width: null, height: null, compression: 'maxSize', maxSizeKB: 250 })
    expect(r.limitMet).toBe(true)
    expect(r.size).toBeLessThanOrEqual(250_000)
    expect(r.size).toBeGreaterThan(200_000)
  })

  it('zgłasza limit nie do spełnienia', async () => {
    const r = await convert('noise.png', { compression: 'maxSize', maxSizeKB: 1 })
    expect(r.limitMet).toBe(false)
  })
})

describe('pliki', () => {
  it('nigdy nie nadpisuje istniejących plików', async () => {
    const out = join(dir, 'out')
    await mkdir(out)
    await writeFile(join(out, 'a.webp'), 'stary')
    await Promise.all([1, 2].map(() => saveWithoutOverwrite(out, 'a.jpg', Buffer.from('nowy'))))
    expect(await readFile(join(out, 'a.webp'), 'utf8')).toBe('stary')
    expect((await readdir(out)).sort()).toEqual(['a-1.webp', 'a-2.webp', 'a.webp'])
  })

  it('przeszukuje foldery i pomija inne pliki', async () => {
    const tree = join(dir, 'tree')
    await mkdir(join(tree, 'sub'), { recursive: true })
    for (const f of ['b.JPG', 'x.txt', '.ukryty.png', 'sub/c.heic']) await writeFile(join(tree, f), '')
    const found = await collectImages([tree])
    expect(found.sort()).toEqual([join(tree, 'b.JPG'), join(tree, 'sub/c.heic')])
  })
})

describe('geometria', () => {
  it('kadr zawsze mieści się w obrazie', () => {
    for (const [w, h] of [[4000, 3000], [3, 7000], [1, 1]] as const) {
      for (const aspect of [1, 16 / 9, 0.1]) {
        const r = cropToPixels(w, h, aspect, { cx: 2, cy: -1, zoom: 3 })
        expect(r.x + r.width).toBeLessThanOrEqual(w)
        expect(r.y).toBeGreaterThanOrEqual(0)
        expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(1)
      }
    }
    expect(cropToFraction(200, 100, 1, DEFAULT_CROP)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 })
  })

  it('wymaga obu wymiarów przy kadrowaniu', () => {
    expect(settingsProblem({ ...base, height: null })).toMatch(/szerokość i wysokość/)
    expect(settingsProblem({ ...base, mode: 'fit', height: null })).toBeNull()
  })
})
