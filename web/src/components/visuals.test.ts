import { describe, expect, it } from 'vitest'
import { allocateIcons, buildScene, iconScale, layout, prefix, type PopulationFrame } from './population'
import { sampledDays, throughDay, type Trace } from './chartData'

describe('population pictograms', () => {
  it('assigns ties by compartment order and preserves the rounded total', () => {
    expect(allocateIcons([1.5, 1.5, 1.5, 1.5], 1)).toEqual([2, 2, 1, 1])
    expect(allocateIcons([499, 1, 0, 0], 5)).toEqual([100, 0, 0, 0])
    for (let i = 0; i < 400; i++) {
      const stocks = [i * 2.38, i / 13, 20 - (i % 20), i * .09]
      const total = stocks.reduce((a, b) => a + b, 0)
      const scale = iconScale(total, 'human')
      const allocation = allocateIcons(stocks, scale)
      expect(allocation.reduce((a, b) => a + b)).toBe(Math.round(total / scale))
    }
  })
  it('uses the stated default scales and caps larger populations', () => {
    expect(iconScale(500, 'human')).toBe(5)
    expect(iconScale(1000, 'mosquito')).toBe(10)
    for (const species of ['human', 'mosquito'] as const) {
      for (const population of [0, 1501, 3001, 46_100, 123_451, 1_000_000, 1e10]) {
        expect(Math.round(population / iconScale(population, species))).toBeLessThanOrEqual(300)
      }
    }
  })
  it('repeats seeded placement and keeps small and large swarms inside their panes', () => {
    for (const count of [1, 17, 100, 300]) {
      const grid = layout(count, 280, 80, 'mosquito')
      expect(grid).toEqual(layout(count, 280, 80, 'mosquito'))
      expect(grid.points).toHaveLength(count)
      expect(grid.points.every(p => p.x >= 0 && p.x <= 280 && p.y >= 0 && p.y <= 80)).toBe(true)
    }
  })
  it('accumulates fractional deaths before showing a turnover, including equal births and deaths', () => {
    expect(prefix([0, 2, 2, 2])).toEqual([0, 2, 4, 6])
    const frame: PopulationFrame = { runId: {}, scale: 5, counts: [20, 0], day: 0, deaths: 0, births: 0, malariaDeaths: 0, capacity: 20 }
    let scene = buildScene(undefined, frame, 0, false)
    scene = buildScene(scene, { ...frame, day: 1, deaths: 4.8, births: 4.8 }, 20, false)
    expect(scene.ghosts).toHaveLength(0)
    scene = buildScene(scene, { ...frame, day: 2, deaths: 5.3, births: 5.3 }, 30, false)
    expect(scene.actors).toHaveLength(20)
    expect(scene.ghosts).toHaveLength(1)
    expect(scene.ghosts[0].death).toBe(true)
    expect(scene.actors[scene.ghosts[0].slot].born).toBe(30)
    expect(buildScene(scene, { ...frame, day: 1 }, 50, false).ghosts).toHaveLength(0)
    expect(buildScene(scene, { ...frame, day: 3, deaths: 20, births: 20 }, 50, true).ghosts).toHaveLength(0)
  })
})

describe('sampled daily curves', () => {
  const values = Array.from({ length: 11501 }, (_, day) => day === 5881 ? 1000 : Math.sin(day / 90) + 10)
  it('retains the peak, the time-window bounds and strictly increasing days', () => {
    const days = sampledDays(values, [5000, 7000], 200)
    expect(days).toHaveLength(200)
    expect([days[0], days.at(-1)]).toEqual([5000, 7000])
    expect(days).toContain(5881)
    expect(days.every((day, i) => !i || day > days[i-1])).toBe(true)
    expect(sampledDays(values, [50, 52], 100)).toEqual([50, 51, 52])
  })
  it('uses exact unsampled values at playback boundaries and displays no future samples', () => {
    const trace: Trace = { key: 'H', label: 'Healthy', color: '#34D399', reference: false, source: values,
      points: sampledDays(values, [5000, 7000], 200).map(day => [day, values[day]]) }
    expect(throughDay(trace, 100, [5000, 7000], false)).toEqual([])
    const partial = throughDay(trace, 5233, [5000, 7000], false)
    expect(partial.at(-1)).toEqual([5233, values[5233]])
    expect(partial.every(point => point[0] <= 5233)).toBe(true)
    expect(throughDay(trace, 8000, [5000, 7000], false)).toBe(trace.points)
  })
})
