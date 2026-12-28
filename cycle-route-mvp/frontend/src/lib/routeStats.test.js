import { describe, expect, it } from 'vitest'
import {
  buildElevationProfile,
  buildRouteAlternatives,
  formatDurationShort,
  formatShare,
  getElevationGainMeters,
  getMainRoadSharePercent,
  getRouteSummary,
  summarizeRouteSteepness,
  summarizeRouteSurfaces,
} from './routeStats'

describe('routeStats', () => {
  it('formats short durations', () => {
    expect(formatDurationShort(90)).toBe('2 min')
    expect(formatDurationShort(3700)).toBe('1 h 2 min')
  })

  it('reads summary from feature properties', () => {
    const feature = {
      properties: { summary: { distance: 12500, duration: 2400 } },
    }
    expect(getRouteSummary(feature)).toEqual({
      distanceMeters: 12500,
      durationSeconds: 2400,
    })
  })

  it('computes main-road share from waytype extras', () => {
    const feature = {
      properties: {
        extras: {
          waytype: {
            summary: [
              { value: 1, amount: 20 },
              { value: 2, amount: 10 },
              { value: 3, amount: 70 },
            ],
          },
        },
      },
    }
    expect(getMainRoadSharePercent(feature)).toBe(30)
  })

  it('computes elevation gain from 3D coordinates', () => {
    const feature = {
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0, 10],
          [0, 0, 15],
          [0, 0, 12],
          [0, 0, 20],
        ],
      },
    }
    expect(getElevationGainMeters(feature)).toBe(13)
  })

  it('removes zero elevation spikes by interpolation', () => {
    const profile = buildElevationProfile(
      [
        [0, 0, 100],
        [0.01, 0, 0],
        [0.02, 0, 120],
      ],
      { forDisplay: false },
    )
    expect(profile).toHaveLength(3)
    expect(profile[0].elevation).toBe(100)
    expect(profile[2].elevation).toBe(120)
    expect(profile[1].elevation).toBeGreaterThan(90)
    expect(profile[1].elevation).toBeLessThan(130)
  })

  it('removes deep V-spikes that are not exactly zero', () => {
    const profile = buildElevationProfile([
      [0, 0, 300],
      [0.001, 0, 310],
      [0.002, 0, 140],
      [0.003, 0, 305],
      [0.004, 0, 320],
    ])
    const elevations = profile.map((point) => point.elevation)
    expect(Math.min(...elevations)).toBeGreaterThan(250)
  })

  it('removes multi-point elevation valleys', () => {
    const profile = buildElevationProfile([
      [0, 0, 300],
      [0.001, 0, 305],
      [0.002, 0, 310],
      [0.003, 0, 120],
      [0.004, 0, 125],
      [0.005, 0, 118],
      [0.006, 0, 308],
      [0.007, 0, 315],
      [0.008, 0, 320],
    ])
    const elevations = profile.map((point) => point.elevation)
    expect(Math.min(...elevations)).toBeGreaterThan(280)
  })

  it('places the chart points at equal distances, also where the route has many points', () => {
    // 1 km with a point every 10 m climbs 50 m, then 1 km with a single point is flat.
    const lngPerKm = 1 / 111.195
    const climb = Array.from({ length: 101 }, (_, i) => [(i / 100) * lngPerKm, 0, 800 + i / 2])
    const profile = buildElevationProfile([...climb, [2 * lngPerKm, 0, 850]])
    const middle = profile[Math.round((profile.length - 1) / 2)]
    expect(middle.distance).toBeCloseTo(1, 1)
    expect(profile.at(-1)).toEqual({ distance: 2, elevation: 850 })
    expect(profile[Math.round((profile.length - 1) / 4)].elevation).toBeCloseTo(825, 0)
  })

  it('keeps hills and dips that fall between two chart points of a long route', () => {
    // 230 km with a point every 27 m: the chart shows one of about 24 of them.
    const count = 8517
    const step = 230 / 111.195 / (count - 1)
    const route = Array.from({ length: count }, (_, i) => [19.95, 49 + i * step, 800])
    const place = (index, height) =>
      [-3, -2, -1, 0, 1, 2, 3].forEach((d) => {
        route[index + d][2] = 800 + height * (1 - Math.abs(d) / 4)
      })
    const spacing = (count - 1) / 359
    const between = (n) => Math.round((n + 0.5) * spacing)
    place(between(100), 60)
    place(between(150), 35)
    place(between(200), -32)
    const smooth = buildElevationProfile(route, { maxPoints: Infinity }).map((p) => p.elevation)
    const profile = buildElevationProfile(route)
    const elevations = profile.map((p) => p.elevation)

    expect(profile).toHaveLength(360)
    expect(Math.max(...elevations)).toBeCloseTo(Math.max(...smooth), 0)
    expect(Math.min(...elevations)).toBeCloseTo(Math.min(...smooth), 0)
    // The smaller hill is not the highest point of the route and still stays.
    expect(Math.max(...elevations.slice(145, 156))).toBeGreaterThan(820)
    expect([elevations[0], elevations.at(-1)]).toEqual([800, 800])
  })

  it('puts the chart points on the slope, also when the route has many points between them', () => {
    const count = 8517
    const step = 230 / 111.195 / (count - 1)
    const route = Array.from({ length: count }, (_, i) => [19.95, 49 + i * step, 200 + i / 10])
    const profile = buildElevationProfile(route)
    profile.forEach((point, i) => expect(point.elevation).toBeCloseTo(200 + (851.6 * i) / 359, 0))
  })

  it('ends at the height of the finish, also when the last two points lie in the same place', () => {
    const route = [[19.95, 49.3, 800], [19.95, 49.305, 840], [19.95, 49.31, 870], [19.95, 49.31, 930]]
    expect(buildElevationProfile(route).at(-1).elevation).toBe(930)
  })

  it('finds the previous height among the points that were not rejected', () => {
    const route = [300, 0, 0, 140, 305, null, 306].map((height, i) => [i / 1000, 0, height])
    const elevations = buildElevationProfile(route, { forDisplay: false }).map((p) => p.elevation)
    expect(Math.min(...elevations)).toBe(300)
    expect(Math.max(...elevations)).toBe(306)
  })

  it('summarizes climb steepness from extras', () => {
    const feature = {
      properties: {
        extras: {
          steepness: {
            summary: [
              { value: 0, amount: 40, distance: 4000 },
              { value: 3, amount: 25, distance: 2500 },
              { value: 5, amount: 10, distance: 1000 },
              { value: -2, amount: 25, distance: 2500 },
            ],
          },
        },
      },
    }
    const result = summarizeRouteSteepness(feature)
    expect(result.climbs).toHaveLength(2)
    expect(result.climbs[0].code).toBe(5)
    expect(result.totalClimbPercent).toBe(35)
  })

  it('summarizes route surfaces from extras', () => {
    const feature = {
      properties: {
        extras: {
          surface: {
            summary: [
              { value: 3, amount: 60, distance: 6000 },
              { value: 0, amount: 30, distance: 3000 },
              { value: 12, amount: 10, distance: 1000 },
            ],
          },
        },
      },
    }
    const result = summarizeRouteSurfaces(feature)
    expect(result.known).toHaveLength(2)
    expect(result.known[0].label).toBe('Asfalt')
    expect(result.unknownPercent).toBe(30)
    expect(result.known.every((row) => !row.isUnknown)).toBe(true)
  })

  it('computes asphalt share from surface extras', async () => {
    const { getAsphaltSharePercent } = await import('./routePreferences')
    const feature = {
      properties: {
        extras: {
          surface: {
            summary: [
              { value: 3, amount: 70 },
              { value: 1, amount: 10 },
              { value: 12, amount: 20 },
            ],
          },
        },
      },
    }
    expect(getAsphaltSharePercent(feature)).toBe(80)
  })

  it('builds route alternatives from geojson', () => {
    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            summary: { distance: 10000, duration: 1800 },
            extras: { waytype: { summary: [{ value: 1, amount: 40 }] } },
          },
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0, 10],
              [1, 1, 15],
            ],
          },
        },
        {
          type: 'Feature',
          properties: {
            summary: { distance: 12000, duration: 2000 },
          },
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        },
      ],
    }

    const alternatives = buildRouteAlternatives(geojson)
    expect(alternatives).toHaveLength(2)
    expect(alternatives[0].distanceKm).toBe(10)
    expect(alternatives[0].mainRoadShare).toBe(40)
    expect(alternatives.map(({ bikeShare }) => bikeShare)).toEqual([null, null])
    // Without road data only the length can be named.
    expect(alternatives.map(({ names }) => names)).toEqual([['Najkrótsza'], []])
    expect([null, 0, 64.6].map(formatShare)).toEqual(['—', '0%', '65%'])
  })

  it('names variants only for a clear, measured lead', () => {
    const names = (...rows) => buildRouteAlternatives({
      features: rows.map(([distance, duration, bike, main]) => ({
        properties: {
          summary: { distance, duration },
          extras: { waytype: { summary: [{ value: 2, amount: main }] } },
          cyw_bike_share: bike,
        },
      })),
    }).map((alternative) => alternative.names)

    // Wawel – Tyniec with three ORS profiles.
    expect(names([13790, 2820, 65, 10], [11730, 2340, 1, 89], [12760, 2580, 32, 40])).toEqual([
      ['Najwięcej dróg rowerowych', 'Najspokojniejsza'],
      ['Najszybsza', 'Najkrótsza'],
      [],
    ])
    expect(names([8000, 1800, 40, 33], [8000, 1790, 42, 25])).toEqual([[], []])
    expect(names([8000, 1800, 91, 0], [9000, 1200, null, 86])).toEqual([['Najkrótsza'], []])
    expect(names([8000, 1800, 91, 0])).toEqual([[]])
  })
})
