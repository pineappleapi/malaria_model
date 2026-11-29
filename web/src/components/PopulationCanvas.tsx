import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react'
import type { Run } from '../types'
import tokens from '../theme/tokens.json'
import { allocateIcons, buildScene, colors, humanKeys, humanPath, iconScale, layout, mosquitoBody, mosquitoKeys, mosquitoLines, prefix,
  type PopulationFrame, type Scene, type Species } from './population'
import './visuals.css'

const countsFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const concise = (value: number) => value >= 1e8 || (value > 0 && value < .05) ? value.toExponential(1) : countsFormat.format(value)
const emptyScene = { width: 0, height: 0, capacity: 0, geometry: { size: 0, points: [] as ReturnType<typeof layout>['points'] } }

const stampCache = new Map<string, HTMLCanvasElement>()
function stamp(species: Species, color: string) {
  const key = species + color
  let cached = stampCache.get(key)
  if (!cached) {
    cached = document.createElement('canvas')
    cached.width = cached.height = 64
    const ctx = cached.getContext('2d')!
    ctx.translate(32, 32)
    ctx.scale(4.6, 4.6)
    ctx.fillStyle = ctx.strokeStyle = color
    ctx.fill(new Path2D(species === 'human' ? humanPath : mosquitoBody))
    if (species === 'mosquito') {
      ctx.lineWidth = .92
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.stroke(new Path2D(mosquitoLines))
    }
    stampCache.set(key, cached)
  }
  return cached
}

function Habitat({ species, frame, label }: { species: Species; frame: PopulationFrame; label: string }) {
  const element = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Scene | undefined>(undefined)
  const raf = useRef(0)
  const reduce = useRef(false)
  const visible = useRef(true)
  const geometry = useRef({ ...emptyScene })
  const dimensions = useRef({ w: 0, h: 0, ratio: 1 })
  const latest = useRef(frame)

  const paint = useCallback((now: number) => {
    const canvas = element.current
    const ctx = canvas?.getContext('2d')
    const state = scene.current
    const { w, h, ratio } = dimensions.current
    if (!ctx || !state || !w || !h) return
    if (geometry.current.width !== w || geometry.current.height !== h || geometry.current.capacity !== state.frame.capacity) {
      geometry.current = { width: w, height: h, capacity: state.frame.capacity, geometry: layout(state.frame.capacity, w, h, species) }
    }
    const { size, points } = geometry.current.geometry
    const still = reduce.current
    const seconds = now / 1000
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    function mark(slot: number, color: string, opacity: number, scale = 1) {
      const point = points[slot]
      if (!point || opacity <= 0) return
      const insect = species === 'mosquito'
      const sway = point.phase
      const x = point.x + (!still && insect ? Math.sin(seconds * .57 + sway) * size * .11 : 0)
      const y = point.y + (still ? 0 : Math.sin(seconds * (insect ? .63 : 1.1) + sway) * size * (insect ? .12 : .025))
      const extent = size * scale
      ctx!.globalAlpha = Math.min(1, opacity)
      if (insect) {
        const angle = point.angle + (still ? 0 : Math.sin(seconds * .54 + sway) * .12)
        const cos = Math.cos(angle) * ratio, sin = Math.sin(angle) * ratio
        ctx!.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio)
        ctx!.drawImage(stamp(species, color), -extent / 2, -extent / 2, extent, extent)
      } else ctx!.drawImage(stamp(species, color), x - extent / 2, y - extent / 2, extent, extent)
    }
    state.actors.forEach((actor, slot) => {
      const appearance = still ? 1 : Math.min(1, (now - actor.born) / 500)
      const transition = still ? 1 : Math.min(1, (now - actor.changed) / 250)
      if (transition < 1) mark(slot, actor.previousColor, appearance)
      mark(slot, colors[actor.status], appearance * transition)
    })
    for (const ghost of state.ghosts) {
      const fraction = (now - ghost.time) / 600
      if (fraction < 1 && !still) mark(ghost.slot, ghost.death ? tokens.dead : ghost.color, 1 - fraction, 1 - .68 * fraction)
    }
    ctx.globalAlpha = 1
  }, [species])

  const requestPaint = useCallback(() => {
    if (raf.current || !visible.current) return
    const tick = (now: number) => {
      raf.current = 0
      if (!visible.current) return
      paint(now)
      if (!reduce.current) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }, [paint])

  useLayoutEffect(() => {
    latest.current = frame
    scene.current = buildScene(scene.current, frame, performance.now(), reduce.current)
    requestPaint()
  }, [frame, requestPaint])

  useEffect(() => {
    const canvas = element.current
    if (!canvas) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const checkMotion = () => {
      reduce.current = motion.matches
      if (reduce.current) scene.current = buildScene(undefined, latest.current, performance.now(), true)
      requestPaint()
    }
    const resize = () => {
      const bounds = canvas.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      dimensions.current = { w: bounds.width, h: bounds.height, ratio }
      canvas.width = Math.round(bounds.width * ratio)
      canvas.height = Math.round(bounds.height * ratio)
      requestPaint()
    }
    checkMotion()
    resize()
    const dimensionsObserver = new ResizeObserver(resize)
    dimensionsObserver.observe(canvas)
    const visibility = new IntersectionObserver(entries => {
      visible.current = entries[0].isIntersecting
      if (visible.current) requestPaint()
    })
    visibility.observe(canvas)
    motion.addEventListener('change', checkMotion)
    return () => {
      motion.removeEventListener('change', checkMotion)
      dimensionsObserver.disconnect()
      visibility.disconnect()
      cancelAnimationFrame(raf.current)
      raf.current = 0
      visible.current = true
    }
  }, [requestPaint])
  return <canvas className="population-field" ref={element} role="img" aria-label={label} />
}

function SpeciesIcon({ species }: { species: Species }) {
  return <svg aria-hidden="true" className="population-species-icon" viewBox="-7 -7 14 14" fill="currentColor">
    <path d={species === 'human' ? humanPath : mosquitoBody} />
    {species === 'mosquito' && <path d={mosquitoLines} fill="none" stroke="currentColor" strokeWidth=".9" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>
}

function Pane({ run, day, species }: { run: Run; day: number; species: Species }) {
  const human = species === 'human'
  const label = human ? 'Village' : 'Mosquito swarm'
  const units = human ? 'people' : 'mosquitoes'
  const keys = human ? humanKeys : mosquitoKeys
  const names = human ? ['Healthy', 'Sick', 'Immune', 'Remission'] : ['Healthy', 'Infected']
  const total = run.series[human ? 'N' : 'M'][day]
  const scale = iconScale(total, species)
  const history = useMemo(() => {
    const series = run.series
    return { peak: series[human ? 'N' : 'M'].reduce((a, b) => Math.max(a, b), 0),
      deaths: human ? series.cum_deaths : prefix(series.deaths_M),
      malariaDeaths: human ? prefix(series.deaths_malaria) : undefined,
      births: prefix(series[human ? 'births_H' : 'births_M']) }
  }, [human, run])
  const frame = useMemo<PopulationFrame>(() => ({
    day, runId: run, scale, counts: allocateIcons(keys.map(key => run.series[key][day]), scale),
    capacity: Math.max(1, Math.min(300, Math.round(history.peak / scale))),
    births: history.births[day], deaths: history.deaths[day], malariaDeaths: history.malariaDeaths?.[day] ?? 0,
  }), [day, run, scale, keys, history])
  return <div className={`population-pane population-pane--${species}`}>
    <div className="population-pane-heading"><h3><SpeciesIcon species={species} />{label}</h3><span>1 icon = {concise(scale)} {units}</span></div>
    <div className="population-habitat">
      <Habitat species={species} frame={frame} label={`${label}, day ${day}, ${frame.counts.reduce((a, b) => a + b, 0)} icons representing ${String(total)} ${units}`} />
      {!human && total < scale && <span className="population-threshold">{total === 0 ? 'No mosquitoes remain' : 'Below one full mosquito icon'}</span>}
    </div>
    <ul className="population-counters" aria-label={label + ' expected counts'}>
      {keys.map((key, i) => (key !== 'Rm' || run.meta.params.relapse) &&
        <li key={key} title={`${names[i]}: ${String(run.series[key][day])}`}><i style={{ background: colors[i] }} />{names[i]} <b>{concise(run.series[key][day])}</b></li>)}
      <li title={`Cumulative deaths: ${String(history.deaths[day])}`}><i style={{ background: tokens.dead }} />Dead <b>{concise(history.deaths[day])}</b></li>
    </ul>
  </div>
}

export function PopulationCanvas({ run, day }: { run: Run; day: number }) {
  const id = useId()
  const current = Math.max(0, Math.min(run.days.length - 1, Math.floor(day)))
  return <section className="card population-card" aria-labelledby={id}>
    <header className="figure-header"><h2 id={id}>Population view</h2><span className="population-day">Day {current.toLocaleString('en')}</span></header>
    <Pane run={run} day={current} species="human" />
    <Pane run={run} day={current} species="mosquito" />
    <p className="population-note">Icons show the model’s expected counts at the stated scale. Each icon represents a group.</p>
  </section>
}
