import tokens from '../theme/tokens.json'

export type Species = 'human' | 'mosquito'
export const humanKeys = ['H', 'S', 'I', 'Rm']
export const mosquitoKeys = ['HM', 'IM']
export const colors = [tokens.healthy, tokens.sick, tokens.immune, tokens.remission]

// Both glyphs are drawn in a twelve-unit square centered on the origin.
export const humanPath = 'M0 -5.9a1.65 1.65 0 1 1 0 3.3a1.65 1.65 0 1 1 0 -3.3ZM-1.55 -2.05Q0 -2.6 1.55 -2.05Q2.15 -1.85 2.48 -.93L3.42 1.41Q3.72 2.25 2.96 2.5Q2.38 2.74 2.04 1.97L1.5 .9L1.64 5.08Q1.68 5.82 .94 5.82Q.29 5.82 .22 5.08L0 2.5L-.22 5.08Q-.29 5.82 -.94 5.82Q-1.68 5.82 -1.64 5.08L-1.5 .9L-2.04 1.97Q-2.38 2.74 -2.96 2.5Q-3.72 2.25 -3.42 1.41L-2.48 -.93Q-2.15 -1.85 -1.55 -2.05Z'
export const mosquitoBody = 'M-1.3 -.9Q-.9 -2.2 .35 -2.15Q1.7 -2.05 1.05 -.63L-1.4 3.61Q-2.22 4.47 -2 3.15ZM.8 -2.12a.83 .83 0 1 1 1.5 -.72a.83 .83 0 1 1 -1.5 .72Z'
export const mosquitoLines = 'M-.3 -.8Q-5.1 -1.4 -4.5 -4.08Q-3.7 -5.3 -.3 -.8ZM.13 -.64Q2.76 2.9 4.01 1.6Q5.08 .2 .13 -.64ZM-1 .05L-3.8 1.2L-5.21 3.47M-.86 -.46L-3.51 -.57L-5.71 .78M.03 -.8L-1.75 -2.62L-2.17 -4.82M.65 -1.1L2.08 -3.97L3.39 -4.67M.65 -.51L3.75 -1.64L5.5 -1.28M.1 .05L1.8 3.55L3.7 4.52M1.64 -2.75L3.7 -5.3'

// Largest remainder preserves the rounded total across all displayed compartments.
export function allocateIcons(stocks: number[], scale: number): number[] {
  const quotas = stocks.map(stock => stock / scale)
  const counts = quotas.map(Math.floor)
  const remain = Math.round(quotas.reduce((sum, value) => sum + value, 0)) - counts.reduce((sum, value) => sum + value, 0)
  const order = quotas.map((value, index) => ({ remainder: value - counts[index], index }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index)
  for (let i = 0; i < remain; i++) counts[order[i].index]++
  return counts
}

export function iconScale(total: number, species: Species): number {
  const base = species === 'human' ? 5 : 10
  if (total <= 300 * base) return base
  const magnitude = 10 ** Math.floor(Math.log10(total / 300))
  const step = [1, 2, 5, 10].find(value => value * magnitude >= total / 300) ?? 10
  return step * magnitude
}

export function prefix(values: number[]): number[] {
  let total = 0
  return values.map(value => (total += value))
}

function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function layout(capacity: number, width: number, height: number, species: Species) {
  const blend = random(species === 'human' ? 9175 : 38091)
  const cols = Math.max(1, Math.ceil(Math.sqrt(capacity * width / height)))
  const rows = Math.max(1, Math.ceil(capacity / cols))
  const cells = Array.from({ length: cols * rows }, (_, index) => index)
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(blend() * (i + 1))
    ;[cells[i], cells[j]] = [cells[j], cells[i]]
  }
  const cw = width / cols, ch = height / rows
  return {
    size: Math.min(species === 'human' ? 19 : 17, cw * .91, ch * .89),
    points: cells.slice(0, capacity).map(cell => ({
      x: ((cell % cols) + .5 + (blend() - .5) * .24) * cw,
      y: (Math.floor(cell / cols) + .5 + (blend() - .5) * .2) * ch,
      phase: blend() * Math.PI * 2, angle: (blend() - .5) * 1.25,
    })),
  }
}

export interface PopulationFrame {
  runId: object
  day: number
  scale: number
  counts: number[]
  deaths: number
  births: number
  malariaDeaths: number
  capacity: number
}
type Actor = { status: number; previousColor: string; changed: number; born: number }
type Ghost = { slot: number; color: string; time: number; death: boolean }
export interface Scene { frame: PopulationFrame; actors: Actor[]; ghosts: Ghost[] }
const old = -1e10

export function buildScene(previous: Scene | undefined, frame: PopulationFrame, now: number, reduce: boolean): Scene {
  const statuses = frame.counts.flatMap((count, status) => Array<number>(count).fill(status))
  const reset = !previous || previous.frame.runId !== frame.runId || previous.frame.scale !== frame.scale ||
    frame.day < previous.frame.day || frame.day - previous.frame.day > 40 || reduce
  if (reset) return { frame, actors: statuses.map(status => ({ status, previousColor: colors[status], changed: old, born: old })), ghosts: [] }
  if (frame.day === previous.frame.day) return previous
  const before = previous.actors
  const actors = statuses.map((status, slot) => {
    const prior = before[slot]
    if (!prior) return { status, previousColor: colors[0], changed: now, born: now }
    if (prior.status === status) return prior
    return { status, previousColor: colors[prior.status], changed: now, born: prior.born }
  })
  const dead = Math.max(0, Math.floor(frame.deaths / frame.scale) - Math.floor(previous.frame.deaths / frame.scale))
  const born = Math.max(0, Math.floor(frame.births / frame.scale) - Math.floor(previous.frame.births / frame.scale))
  const ghosts = previous.ghosts.filter(ghost => now - ghost.time < 600)
  const dropped = Math.max(0, before.length - actors.length)
  for (let i = 0; i < dropped; i++) {
    const slot = before.length - 1 - i
    ghosts.push({ slot, time: now, death: i < dead, color: colors[before[slot].status] })
  }
  // Gross turnover can be positive with unchanged net stocks. Show representative
  // simultaneous events without layering hundreds of flashes during fast scrubs.
  const room = Math.max(0, Math.ceil(before.length * .16) - ghosts.length)
  const turnover = Math.max(0, Math.min(dead - dropped, born, room, actors.length))
  const malariaShare = (frame.malariaDeaths - previous.frame.malariaDeaths) / (frame.deaths - previous.frame.deaths || 1)
  const rng = random(frame.day * 349 + before.length * 47)
  const flashing = new Set(ghosts.map(ghost => ghost.slot))
  const available = actors.map((_, i) => i).filter(i => i < before.length && !flashing.has(i))
  const healthy = available.filter(i => actors[i].status === 0)
  for (let i = 0; i < turnover && available.length; i++) {
    const sick = rng() < malariaShare ? available.filter(slot => before[slot].status === 1) : []
    const candidates = sick.length ? sick : available
    const slot = candidates[Math.floor(rng() * candidates.length)]
    available.splice(available.indexOf(slot), 1)
    ghosts.push({ slot, time: now, death: true, color: colors[before[slot].status] })
    const healthyIndex = actors[slot].status === 0 ? healthy.indexOf(slot) : Math.floor(rng() * healthy.length)
    const birthSlot = healthyIndex >= 0 ? healthy.splice(healthyIndex, 1)[0] : undefined
    if (birthSlot !== undefined) actors[birthSlot] = { ...actors[birthSlot], born: now }
  }
  return { frame, actors, ghosts }
}
