import { describe, expect, it } from 'vitest'
import { cropToFraction, cropToPixels, DEFAULT_CROP, settingsProblem } from '../src/shared/geometry'
import type { Settings } from '../src/shared/types'

const base: Settings = {
  mode: 'crop', width: 300, height: 300, enlarge: false, compression: 'quality', quality: 80, maxSizeKB: 200
}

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
    expect(settingsProblem({ ...base, height: null })).toMatch(/width and height/)
    expect(settingsProblem({ ...base, mode: 'fit', height: null })).toBeNull()
  })
})
