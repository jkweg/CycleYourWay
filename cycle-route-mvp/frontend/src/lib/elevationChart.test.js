import { describe, expect, it } from 'vitest'
import {
  elevationDomain,
  elevationTicks,
  fitLabels,
  indexToX,
  monotonePath,
  pointAt,
  tooltipPosition,
} from './elevationChart'

const plot = { left: 38, top: 4, width: 354, height: 130 }
const profile = (...elevations) => elevations.map((elevation, distance) => ({ distance, elevation }))

describe('elevationDomain', () => {
  it('adds at least five metres of padding, also to a flat route', () => {
    expect(elevationDomain(profile(820, 840.5, 860))).toEqual([815, 865])
    expect(elevationDomain(profile(838, 838))).toEqual([833, 843])
  })

  it('scales the padding with the height difference', () => {
    expect(elevationDomain(profile(1000, 2000))).toEqual([920, 2080])
  })

  it('does not pad below sea level', () => {
    expect(elevationDomain(profile(0, 2.4))).toEqual([0, 8])
  })

  it.each([
    ['from -3 to 1 m', (i) => -3 + (4 * i) / 39, [-3, 6]],
    ['flat at -1.8 m', () => -1.8, [-2, 4]],
    ['flat at -5 m', () => -5, [-5, 0]],
    ['flat at -10 m', () => -10, [-10, -5]],
  ])('reaches the lowest point of a route below sea level: %s', (_, elevationAt, domain) => {
    expect(elevationDomain(profile(...Array.from({ length: 40 }, (_, i) => elevationAt(i))))).toEqual(domain)
  })
})

describe('elevationTicks', () => {
  it.each([
    [[815, 865], [815, 830, 845, 860, 865]],
    [[815, 840], [815, 822, 829, 836, 840]],
    [[1052, 1740], [1052, 1252, 1452, 1652, 1740]],
    [[1921, 2334], [1921, 2071, 2221, 2334]],
    [[833, 843], [833, 836, 839, 842, 843]],
    [[0, 5], [0, 2, 4, 5]],
  ])('picks round steps for %j', (domain, ticks) => {
    expect(elevationTicks(domain)).toEqual(ticks)
  })

  it('handles an empty range', () => {
    expect(elevationTicks([10, 10])).toEqual([10])
  })
})

describe('pointAt', () => {
  it('returns the point nearest to the pointer', () => {
    expect(pointAt(38, 60, 3, plot)).toBe(0)
    expect(pointAt(126, 60, 3, plot)).toBe(0)
    expect(pointAt(127, 60, 3, plot)).toBe(1)
    expect(pointAt(392, 60, 3, plot)).toBe(2)
  })

  it('agrees with the drawn position of every point', () => {
    for (let index = 0; index < 360; index += 1) {
      expect(pointAt(indexToX(index, 360, plot), 60, 360, plot)).toBe(index)
    }
  })

  it('ignores the axes and margins', () => {
    expect(pointAt(20, 60, 3, plot)).toBeNull()
    expect(pointAt(393, 60, 3, plot)).toBeNull()
    expect(pointAt(200, 2, 3, plot)).toBeNull()
    expect(pointAt(200, 150, 3, plot)).toBeNull()
  })

  it('handles a single point and no points', () => {
    expect(indexToX(0, 1, plot)).toBe(215)
    expect(pointAt(300, 60, 1, plot)).toBe(0)
    expect(pointAt(300, 60, 0, plot)).toBeNull()
  })
})

describe('fitLabels', () => {
  const ticks = [0, 25, 50, 75, 100].map((at) => ({ at }))

  it('moves edge labels inside and skips those that would overlap', () => {
    expect(fitLabels(ticks, () => 30, 100, true).map((tick) => [tick.at, tick.labelAt])).toEqual([
      [0, 15],
      [50, 50],
      [100, 85],
    ])
  })

  it('keeps every label when there is room', () => {
    expect(fitLabels(ticks, () => 10, 110)).toHaveLength(5)
  })

  it('handles one label and a label wider than the chart', () => {
    expect(fitLabels([{ at: 50 }], () => 20, 100, true)).toEqual([{ at: 50, labelAt: 50 }])
    expect(fitLabels(ticks, () => 200, 100, true)).toEqual([])
  })
})

describe('monotonePath', () => {
  it('matches the curve drawn before by the chart library', () => {
    expect(monotonePath([{ x: 38, y: 121 }, { x: 215, y: 67.7 }, { x: 392, y: 17 }])).toBe(
      'M38,121C97,103.017,156,85.033,215,67.7C274,50.367,333,33.683,392,17',
    )
  })

  it('stays flat on a flat route and does not overshoot a summit', () => {
    expect(monotonePath([0, 1, 2].map((x) => ({ x: x * 3, y: 5 })))).toBe('M0,5C1,5,2,5,3,5C4,5,5,5,6,5')
    expect(monotonePath([{ x: 0, y: 9 }, { x: 3, y: 0 }, { x: 6, y: 9 }])).toContain('2,0,3,0C4,0')
  })

  it('handles two, one and no points', () => {
    expect(monotonePath([{ x: 0, y: 1 }, { x: 9, y: 4 }])).toBe('M0,1L9,4')
    expect(monotonePath([{ x: 0, y: 1 }])).toBe('M0,1')
    expect(monotonePath([])).toBe('')
  })
})

describe('tooltipPosition', () => {
  const box = { width: 196, height: 78 }

  it('sits right and below the pointer', () => {
    expect(tooltipPosition({ x: 38, y: 20 }, box, plot)).toEqual({ x: 48, y: 30 })
  })

  it('flips when there is no room and never leaves the plot', () => {
    expect(tooltipPosition({ x: 392, y: 116 }, box, plot)).toEqual({ x: 186, y: 28 })
    expect(tooltipPosition({ x: 215, y: 78 }, box, plot)).toEqual({ x: 38, y: 4 })
  })
})
