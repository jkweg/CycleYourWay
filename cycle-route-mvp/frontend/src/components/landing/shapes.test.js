import { describe, expect, it } from 'vitest'
import { DESCENT_LINE, PHONE_MAP, measurePath } from './shapes'

describe('measurePath', () => {
  it('walks straight parts', () => {
    const line = measurePath('M10 20V50H-30')
    expect(line.length).toBe(70)
    expect(line.at(0)).toEqual({ x: 10, y: 20 })
    expect(line.at(30)).toEqual({ x: 10, y: 50 })
    expect(line.at(50)).toEqual({ x: -10, y: 50 })
  })

  it('stays on the line before its start and after its end', () => {
    const line = measurePath('M0 0H100')
    expect(line.at(-26)).toEqual({ x: 0, y: 0 })
    expect(line.at(126)).toEqual({ x: 100, y: 0 })
  })

  it('follows a curve', () => {
    const corner = measurePath('M0 0Q0-40 40-40')
    // Exact length of this parabola: 40 * (1 + asinh(1) / sqrt(2)) = 64.93
    expect(corner.length).toBeCloseTo(64.93, 1)
    const middle = corner.at(corner.length / 2)
    expect(middle.x).toBeCloseTo(10, 1)
    expect(middle.y).toBeCloseTo(-30, 1)
  })

  it('reads the lines of the page', () => {
    expect(measurePath(PHONE_MAP.ridden).at(1e6)).toEqual({ x: 600, y: -1700 })
    expect(measurePath(DESCENT_LINE).at(1e6)).toEqual({ x: 25, y: 272 })
  })
})
