import tokens from '../theme/tokens.json'

export type Species = 'human' | 'mosquito'
export const humanKeys = ['H', 'S', 'I', 'Rm']
export const mosquitoKeys = ['HM', 'IM']
export const humanColors = [tokens.healthy, tokens.sick, tokens.immune, tokens.remission]
export const mosquitoColors = [tokens.healthy, tokens.sick]
export const colorsFor = (species: Species) => species === 'human' ? humanColors : mosquitoColors

// Status changes an icon may show, following the model's flows (PLAN §2.3):
// infection H→S, recovery S→H (or S→Rm with remission), immunity S→I, remission exits Rm→H and Rm→S.
// Mosquitoes only move HM→IM. Births enter status 0; deaths can leave any status.
const flows: Record<Species, [number, number][]> = {
  human: [[1, 2], [1, 3], [3, 0], [3, 1], [0, 1], [1, 0]],
  mosquito: [[0, 1]],
}

// Both glyphs are drawn in a twelve-unit square centered on the origin.
export const humanPath = 'M0 -5.9a1.65 1.65 0 1 1 0 3.3a1.65 1.65 0 1 1 0 -3.3ZM-1.55 -2.05Q0 -2.6 1.55 -2.05Q2.15 -1.85 2.48 -.93L3.42 1.41Q3.72 2.25 2.96 2.5Q2.38 2.74 2.04 1.97L1.5 .9L1.64 5.08Q1.68 5.82 .94 5.82Q.29 5.82 .22 5.08L0 2.5L-.22 5.08Q-.29 5.82 -.94 5.82Q-1.68 5.82 -1.64 5.08L-1.5 .9L-2.04 1.97Q-2.38 2.74 -2.96 2.5Q-3.72 2.25 -3.42 1.41L-2.48 -.93Q-2.15 -1.85 -1.55 -2.05Z'
export const mosquitoBody = 'M-1.3 -.9Q-.9 -2.2 .35 -2.15Q1.7 -2.05 1.05 -.63L-1.4 3.61Q-2.22 4.47 -2 3.15ZM.8 -2.12a.83 .83 0 1 1 1.5 -.72a.83 .83 0 1 1 -1.5 .72Z'
export const mosquitoLines = 'M-.3 -.8Q-5.1 -1.4 -4.5 -4.08Q-3.7 -5.3 -.3 -.8ZM.13 -.64Q2.76 2.9 4.01 1.6Q5.08 .2 .13 -.64ZM-1 .05L-3.8 1.2L-5.21 3.47M-.86 -.46L-3.51 -.57L-5.71 .78M.03 -.8L-1.75 -2.62L-2.17 -4.82M.65 -1.1L2.08 -3.97L3.39 -4.67M.65 -.51L3.75 -1.64L5.5 -1.28M.1 .05L1.8 3.55L3.7 4.52M1.64 -2.75L3.7 -5.3'

/**
 * Largest remainder keeps the rounded total; any compartment above zero then gets at
 * least one icon, so a single sick person on day 0 is visible (marked "<1 icon").
 */
export function allocateIcons(stocks: number[], scale: number): number[] {
  const quotas = stocks.map(stock => Math.max(0, stock) / scale)
  const counts = quotas.map(Math.floor)
  const remain = Math.round(quotas.reduce((sum, value) => sum + value, 0)) - counts.reduce((sum, value) => sum + value, 0)
  const order = quotas.map((value, index) => ({ remainder: value - counts[index], index }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index)
  for (let i = 0; i < remain; i++) counts[order[i].index]++
  return counts.map((count, index) => count === 0 && stocks[index] > 0 ? 1 : count)
}

/** One scale per run from its peak population, so "1 icon = N" never changes during playback. */
export function iconScale(peak: number): number {
  const base = 5
  if (peak <= 300 * base) return base
  const magnitude = 10 ** Math.floor(Math.log10(peak / 300))
  const step = [1, 2, 5, 10].find(value => value * magnitude >= peak / 300) ?? 10
  return step * magnitude
}

export function prefix(values: number[]): number[] {
  let total = 0
  return values.map(value => (total += value))
}

export function random(seed: number) {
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
    size: Math.min(species === 'human' ? 24 : 21, cw * .9, ch * .88),
    points: cells.slice(0, capacity).map(cell => ({
      x: ((cell % cols) + .5 + (blend() - .5) * .24) * cw,
      y: (Math.floor(cell / cols) + .5 + (blend() - .5) * .2) * ch,
      phase: blend() * Math.PI * 2, angle: (blend() - .5) * 1.25,
    })),
  }
}

export interface PopulationFrame {
  runId: object
  species: Species
  day: number
  scale: number
  counts: number[]
  deaths: number
  births: number
  malariaDeaths: number
  capacity: number
}
/** status −1 marks an empty slot. */
export type Actor = { status: number; previousColor: string; changed: number; born: number }
type Ghost = { slot: number; color: string; time: number; death: boolean }
export interface Scene { frame: PopulationFrame; actors: Actor[]; ghosts: Ghost[] }
const old = -1e10

function freshScene(frame: PopulationFrame): Scene {
  const colors = colorsFor(frame.species)
  const statuses = frame.counts.flatMap((count, status) => Array<number>(count).fill(status))
  const size = Math.max(frame.capacity, statuses.length)
  return { frame, ghosts: [], actors: Array.from({ length: size }, (_, slot) => {
    const status = statuses[slot] ?? -1
    return { status, previousColor: colors[Math.max(0, status)], changed: old, born: old }
  }) }
}

function path(species: Species, from: number[], to: number): number[] | null {
  // Breadth-first search over the allowed flows; returns the statuses visited.
  const queue = from.map(start => [start])
  const seen = new Set(from)
  while (queue.length) {
    const route = queue.shift()!
    const last = route.at(-1)!
    if (last === to) return route
    for (const [a, b] of flows[species]) if (a === last && !seen.has(b)) { seen.add(b); queue.push([...route, b]) }
  }
  return null
}

export function buildScene(previous: Scene | undefined, frame: PopulationFrame, now: number, reduce: boolean): Scene {
  const reset = !previous || previous.frame.runId !== frame.runId || previous.frame.scale !== frame.scale ||
    frame.day < previous.frame.day || frame.day - previous.frame.day > 40 || reduce
  if (reset) return freshScene(frame)
  if (frame.day === previous.frame.day) return previous
  const colors = colorsFor(frame.species)
  const actors = previous.actors.map(actor => ({ ...actor }))
  const ghosts = previous.ghosts.filter(ghost => now - ghost.time < 600)
  const rng = random(frame.day * 349 + actors.length * 47)
  const counts = colors.map(() => 0)
  for (const actor of actors) if (actor.status >= 0) counts[actor.status]++
  const target = frame.counts
  const pick = (status: number) => {
    const slots = actors.flatMap((actor, slot) => actor.status === status ? [slot] : [])
    return slots[Math.floor(rng() * slots.length)]
  }
  const remove = (slot: number) => {
    ghosts.push({ slot, time: now, death: true, color: colors[actors[slot].status] })
    counts[actors[slot].status]--
    actors[slot] = { ...actors[slot], status: -1 }
  }
  const add = () => {
    const fading = new Set(ghosts.map(ghost => ghost.slot))
    const empty = actors.flatMap((actor, slot) => actor.status < 0 ? [slot] : [])
    const free = empty.filter(slot => !fading.has(slot))
    const pool = free.length ? free : empty
    let slot = pool[Math.floor(rng() * pool.length)]
    if (slot === undefined) { slot = actors.length; actors.push({ status: -1, previousColor: colors[0], changed: old, born: old }) }
    actors[slot] = { status: 0, previousColor: colors[0], changed: old, born: now }
    counts[0]++
  }

  // Births and deaths come from the engine's cumulative flows at the run's icon scale.
  const dead = Math.max(0, Math.floor(frame.deaths / frame.scale) - Math.floor(previous.frame.deaths / frame.scale))
  const born = Math.max(0, Math.floor(frame.births / frame.scale) - Math.floor(previous.frame.births / frame.scale))
  const net = target.reduce((a, b) => a + b, 0) - counts.reduce((a, b) => a + b, 0)
  const room = Math.max(0, Math.ceil(actors.length * .16) - ghosts.length)
  const turnover = Math.max(0, Math.min(dead - Math.max(0, -net), born - Math.max(0, net), room))
  const removals = Math.max(0, -net) + turnover
  const malariaShare = (frame.malariaDeaths - previous.frame.malariaDeaths) / (frame.deaths - previous.frame.deaths || 1)
  for (let i = 0; i < removals; i++) {
    const surplus = counts.map((count, status) => count - target[status])
    const sickFirst = frame.species === 'human' && counts[1] > 0 && rng() < malariaShare
    const status = sickFirst ? 1 : surplus.indexOf(Math.max(...surplus))
    const slot = pick(counts[status] > 0 ? status : counts.findIndex(count => count > 0))
    if (slot !== undefined) remove(slot)
  }
  for (let i = 0; i < removals + net; i++) add()

  // Route each remaining surplus to a deficit along allowed flows, recolouring one icon per hop.
  for (let guard = 0; guard < 4 * actors.length; guard++) {
    const deficit = counts.findIndex((count, status) => count < target[status])
    if (deficit < 0) break
    const sources = counts.flatMap((count, status) => count > target[status] ? [status] : [])
    const route = path(frame.species, sources, deficit)
    if (!route) {
      // No allowed flow (e.g. immune → sick): show it as a death and a healthy birth instead.
      const slot = pick(sources[0])
      if (slot === undefined) break
      remove(slot)
      add()
      continue
    }
    for (let hop = 1; hop < route.length; hop++) {
      const from = route[hop - 1], to = route[hop]
      const slot = pick(from)
      if (slot === undefined) break
      actors[slot] = { ...actors[slot], status: to, previousColor: colors[from], changed: now }
      counts[from]--
      counts[to]++
    }
  }
  return { frame, actors, ghosts }
}
