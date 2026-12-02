import { describe, expect, it } from 'vitest'
import { allocateIcons, buildScene, humanColors, iconScale, layout, prefix, type PopulationFrame } from './population'
import { sampledDays, throughDay, type Trace } from './chartData'

describe('population pictograms', () => {
  it('preserves the rounded total and shows any non-empty compartment', () => {
    expect(allocateIcons([1.5, 1.5, 1.5, 1.5], 1)).toEqual([2, 2, 1, 1])
    // The single sick person on day 0 is 0.2 of an icon but must still appear.
    expect(allocateIcons([499, 1, 0, 0], 5)).toEqual([100, 1, 0, 0])
    for (let i = 0; i < 400; i++) {
      const stocks = [i * 2.38, i / 13, 20 - (i % 20), i * .09]
      const total = stocks.reduce((a, b) => a + b, 0)
      const scale = iconScale(total)
      const allocation = allocateIcons(stocks, scale)
      const forced = stocks.filter(s => s > 0).length
      const sum = allocation.reduce((a, b) => a + b)
      expect(sum).toBeGreaterThanOrEqual(Math.round(total / scale))
      expect(sum).toBeLessThanOrEqual(Math.round(total / scale) + forced)
      allocation.forEach((n, k) => expect(n > 0).toBe(stocks[k] > 0 || n > 0))
      stocks.forEach((s, k) => { if (s > 0) expect(allocation[k]).toBeGreaterThan(0) })
    }
  })
  it('uses one scale from the run peak and caps large populations at about 300 icons', () => {
    expect(iconScale(1000)).toBe(5)
    for (const peak of [0, 1501, 3001, 46_100, 123_451, 1_000_000, 1e10]) {
      expect(Math.round(peak / iconScale(peak))).toBeLessThanOrEqual(300)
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
  const base: PopulationFrame = { runId: {}, species: 'human', scale: 5, counts: [20, 0, 0, 0], day: 0, deaths: 0, births: 0, malariaDeaths: 0, capacity: 30 }
  const tally = (scene: ReturnType<typeof buildScene>) => [0, 1, 2, 3].map(k => scene.actors.filter(a => a.status === k).length)
  it('accumulates fractional deaths before showing a turnover, including equal births and deaths', () => {
    expect(prefix([0, 2, 2, 2])).toEqual([0, 2, 4, 6])
    let scene = buildScene(undefined, base, 0, false)
    scene = buildScene(scene, { ...base, day: 1, deaths: 4.8, births: 4.8 }, 20, false)
    expect(scene.ghosts).toHaveLength(0)
    scene = buildScene(scene, { ...base, day: 2, deaths: 5.3, births: 5.3 }, 30, false)
    expect(tally(scene)).toEqual([20, 0, 0, 0])
    expect(scene.ghosts).toHaveLength(1)
    expect(scene.ghosts[0].death).toBe(true)
    expect(scene.actors.some(a => a.born === 30)).toBe(true)
    expect(buildScene(scene, { ...base, day: 1 }, 50, false).ghosts).toHaveLength(0)
    expect(buildScene(scene, { ...base, day: 3, deaths: 20, births: 20 }, 50, true).ghosts).toHaveLength(0)
  })
  it('recolours icons only along model flows', () => {
    let scene = buildScene(undefined, { ...base, counts: [15, 5, 0, 0] }, 0, false)
    // Net change healthy −1, immune +1: shown as healthy→sick and sick→immune, never healthy→immune.
    scene = buildScene(scene, { ...base, day: 1, counts: [14, 5, 1, 0] }, 10, false)
    expect(tally(scene)).toEqual([14, 5, 1, 0])
    const changed = scene.actors.filter(a => a.changed === 10)
    expect(changed.map(a => [a.previousColor, a.status]).sort()).toEqual([[humanColors[0], 1], [humanColors[1], 2]].sort())
    // Immune cannot become healthy: a fall in I with a rise in H is a death plus a birth.
    scene = buildScene(scene, { ...base, day: 2, counts: [15, 5, 0, 0] }, 20, false)
    expect(tally(scene)).toEqual([15, 5, 0, 0])
    expect(scene.actors.some(a => a.changed === 20 && a.previousColor === humanColors[2])).toBe(false)
    expect(scene.ghosts.some(g => g.time === 20 && g.color === humanColors[2])).toBe(true)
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
