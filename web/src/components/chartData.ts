import tokens from '../theme/tokens.json'
import type { Run } from '../types'

export type ChartKind = 'human' | 'mosquito' | 'incidence'
export const figures = {
  human: { title: 'Human compartments', unit: 'People' },
  mosquito: { title: 'Mosquito compartments', unit: 'Mosquitoes' },
  incidence: { title: 'New infections', unit: 'Infection events' },
}
export type Line = { key: string, label: string, color: string }
export type Window = [number, number]
export type Point = [number, number | '-']
export type Trace = Line & { source: number[], points: Point[], reference: boolean }

export function linesFor(kind: ChartKind, relapse: boolean, cumulative: boolean): Line[] {
  if (kind === 'incidence') return cumulative
    ? [{ key: 'J', label: 'Cumulative infections', color: tokens.accent }]
    : [{ key: 'F', label: 'Daily infections', color: tokens.accent }]
  const lines = [
    { key: kind === 'human' ? 'H' : 'HM', label: 'Healthy', color: tokens.healthy },
    { key: kind === 'human' ? 'S' : 'IM', label: kind === 'human' ? 'Sick' : 'Infected', color: tokens.sick },
  ]
  if (kind === 'human') {
    lines.push({ key: 'I', label: 'Immune', color: tokens.immune })
    if (relapse) lines.push({ key: 'Rm', label: 'Remission', color: tokens.remission })
  }
  return lines
}

// Largest Triangle Three Buckets, restricted to the actual viewport. The source array
// always stays intact for the day inspector and the exact tip of a growing line.
export function sampledDays(values: number[], [start, end]: Window, budget: number): number[] {
  const length = end - start + 1
  if (length <= budget) return Array.from({ length }, (_, index) => start + index)
  const step = (length - 2) / (budget - 2)
  const result = [start]
  let anchor = start
  for (let bucket = 0; bucket < budget - 2; bucket++) {
    const left = start + 1 + Math.floor(bucket * step)
    const middle = start + 1 + Math.floor((bucket + 1) * step)
    const right = Math.min(end + 1, start + 1 + Math.floor((bucket + 2) * step))
    const meanX = (middle + right - 1) / 2
    let meanY = 0
    for (let i = middle; i < right; i++) meanY += values[i] / (right - middle)
    let best = left
    let maxArea = -1
    for (let i = left; i < middle; i++) {
      const area = Math.abs((anchor - meanX) * (values[i] - values[anchor]) - (anchor - i) * (meanY - values[anchor]))
      if (area > maxArea) {
        maxArea = area
        best = i
      }
    }
    anchor = best
    result.push(best)
  }
  result.push(end)
  return result
}

export function prepareTraces(lines: Line[], run: Run, reference: Run | undefined, domain: Window, pixels: number, log: boolean): Trace[] {
  function make(source: Run, compared: boolean): Trace[] {
    return lines.map(line => {
      const values = source.series[line.key]
      const budget = run.days.length > 2001 ? Math.max(80, Math.floor(pixels / 2)) : values.length
      const indices = sampledDays(values, domain, budget)
      return { ...line, source: values, reference: compared, points: indices.map(index =>
        [index, log && values[index] <= 0 ? '-' : values[index]] as Point) }
    })
  }
  return [...make(run, false), ...(reference ? make(reference, true) : [])]
}

export function throughDay(trace: Trace, day: number, domain: Window, log: boolean): Point[] {
  const points = trace.points
  if (day < domain[0]) return []
  if (day >= domain[1]) return points
  let low = 0, high = points.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (points[mid][0] <= day) low = mid + 1
    else high = mid
  }
  const visible = points.slice(0, low)
  if (visible.at(-1)?.[0] !== day) {
    const value = trace.source[day]
    visible.push([day, log && value <= 0 ? '-' : value])
  }
  return visible
}

const axisNumbers = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })
export function compactValue(value: number): string {
  if (value >= 1e9 || (value > 0 && value < .001)) return value.toExponential(1)
  return axisNumbers.format(value)
}

export function mixColors(from: string, to: string, fraction: number): string {
  const result = [1, 3, 5].map(start => {
    const a = parseInt(from.slice(start, start + 2), 16)
    const b = parseInt(to.slice(start, start + 2), 16)
    return Math.round(a + (b - a) * fraction).toString(16).padStart(2, '0')
  })
  return '#' + result.join('')
}
