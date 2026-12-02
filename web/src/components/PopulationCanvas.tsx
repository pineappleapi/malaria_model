import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react'
import type { Run } from '../types'
import tokens from '../theme/tokens.json'
import { count, roundParts, roundingNote } from '../format'
import { allocateIcons, buildScene, colorsFor, humanKeys, humanPath, iconScale, layout, mosquitoBody, mosquitoKeys, mosquitoLines, prefix,
  type PopulationFrame, type Scene, type Species } from './population'
import './visuals.css'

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
    ctx.shadowColor = color
    ctx.shadowBlur = 1.2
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
  const colors = colorsFor(species)

  const paint = useCallback((now: number) => {
    const canvas = element.current
    const ctx = canvas?.getContext('2d')
    const state = scene.current
    const { w, h, ratio } = dimensions.current
    if (!ctx || !state || !w || !h) return
    const capacity = state.actors.length
    if (geometry.current.width !== w || geometry.current.height !== h || geometry.current.capacity !== capacity) {
      geometry.current = { width: w, height: h, capacity, geometry: layout(capacity, w, h, species) }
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
        ctx!.setTransform(ratio, 0, 0, ratio, 0, 0)
      } else ctx!.drawImage(stamp(species, color), x - extent / 2, y - extent / 2, extent, extent)
    }
    state.actors.forEach((actor, slot) => {
      if (actor.status < 0) return
      const appearance = still ? 1 : Math.min(1, (now - actor.born) / 500)
      const transition = still ? 1 : Math.min(1, (now - actor.changed) / 350)
      if (transition < 1) mark(slot, actor.previousColor, appearance, 1 + .25 * (1 - transition))
      mark(slot, colors[actor.status], appearance * transition)
    })
    for (const ghost of state.ghosts) {
      const fraction = (now - ghost.time) / 600
      if (fraction < 1 && !still) mark(ghost.slot, ghost.death ? tokens.dead : ghost.color, 1 - fraction, 1 - .68 * fraction)
    }
    ctx.globalAlpha = 1
  }, [species, colors])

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

function Pane({ run, day, species, scale }: { run: Run; day: number; species: Species; scale: number }) {
  const human = species === 'human'
  const relapse = run.meta.params.relapse
  const label = human ? 'Village' : 'Mosquitoes'
  const units = human ? 'people' : 'mosquitoes'
  const keys = useMemo(() => human ? (relapse ? humanKeys : humanKeys.slice(0, 3)) : mosquitoKeys, [human, relapse])
  const names = human ? ['Healthy', 'Sick', 'Immune', 'Remission'] : ['Healthy', 'Infected']
  const colors = colorsFor(species)
  const history = useMemo(() => {
    const series = run.series
    return { peak: series[human ? 'N' : 'M'].reduce((a, b) => Math.max(a, b), 0),
      deaths: human ? series.cum_deaths : prefix(series.deaths_M),
      malariaDeaths: human ? prefix(series.deaths_malaria) : undefined,
      births: prefix(series[human ? 'births_H' : 'births_M']) }
  }, [human, run])
  const stocks = keys.map(key => run.series[key][day])
  const total = run.series[human ? 'N' : 'M'][day]
  const frame = useMemo<PopulationFrame>(() => ({
    day, runId: run, species, scale, counts: allocateIcons(keys.map(key => run.series[key][day]), scale),
    capacity: Math.ceil(history.peak / scale) + keys.length,
    births: history.births[day], deaths: history.deaths[day], malariaDeaths: history.malariaDeaths?.[day] ?? 0,
  }), [day, run, species, scale, keys, history])
  const shown = roundParts(stocks)
  const icons = frame.counts.reduce((a, b) => a + b, 0)
  return <div className={`population-pane population-pane--${species}`}>
    <div className="population-pane-heading"><h3><SpeciesIcon species={species} />{label}</h3>
      <span>{count(total)} {units}</span></div>
    <div className="population-habitat">
      <Habitat species={species} frame={frame} label={`${label}, day ${day}, ${icons} icons representing ${count(total)} ${units}`} />
      {total === 0 && <span className="population-threshold">No {units} remain</span>}
    </div>
    <ul className="population-counters" aria-label={label + ' counts'}>
      {keys.map((key, i) => {
        const small = stocks[i] > 0 && stocks[i] < scale
        return <li key={key} title={`${names[i]}: ${count(stocks[i])} ${units}${small ? ' (less than one icon, shown as one)' : ''}`}
          style={{ '--chip': colors[i] } as React.CSSProperties}>
          <i />{names[i]} <b>{shown[i] === 0 && stocks[i] > 0 ? '<1' : count(shown[i])}</b>{small && <small>&lt;1 icon</small>}
        </li>
      })}
    </ul>
    <p className="population-deaths"><i />Deaths so far <b>{count(history.deaths[day])}</b>
      {human && <span> · {count(history.malariaDeaths?.[day])} from malaria</span>}</p>
  </div>
}

/** Animated arcs whose width and speed follow the engine's daily flows F and G. */
function Transmission({ run, day }: { run: Run; day: number }) {
  const { F, G } = run.series
  const peak = useMemo(() => ({ F: F.reduce((a, b) => Math.max(a, b), 0), G: G.reduce((a, b) => Math.max(a, b), 0) }), [F, G])
  const arcs = [
    { key: 'F', value: F[day], strength: peak.F ? F[day] / peak.F : 0, label: 'Mosquito → human', unit: 'people infected today', d: 'M100 20 C 60 20, 40 60, 0 60' },
    { key: 'G', value: G[day], strength: peak.G ? G[day] / peak.G : 0, label: 'Human → mosquito', unit: 'mosquitoes infected today', d: 'M0 100 C 40 100, 60 140, 100 140' },
  ]
  return <div className="transmission" aria-label="Transmission between the village and the mosquitoes">
    <svg viewBox="0 0 100 160" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="transmission-gradient" x1="0" x2="1"><stop offset="0" stopColor={tokens.accent} /><stop offset="1" stopColor={tokens['accent-3']} /></linearGradient></defs>
      {arcs.map(arc => <g key={arc.key}>
        <path d={arc.d} className="transmission-track" vectorEffect="non-scaling-stroke" />
        {arc.value > 0 && <path d={arc.d} className="transmission-flow" vectorEffect="non-scaling-stroke"
          style={{ strokeWidth: 1.5 + 5 * arc.strength, animationDuration: (2.6 - 1.9 * arc.strength) + 's', opacity: .45 + .55 * arc.strength }} />}
      </g>)}
    </svg>
    {arcs.map(arc => <div key={arc.key} className={'transmission-label transmission-label--' + arc.key}>
      <span>{arc.label}</span><b>{count(arc.value)}</b><small>{arc.unit}</small>
    </div>)}
  </div>
}

export function PopulationCanvas({ run, day }: { run: Run; day: number }) {
  const id = useId()
  const current = Math.max(0, Math.min(run.days.length - 1, Math.floor(day)))
  const scale = useMemo(() => iconScale([...run.series.N, ...run.series.M].reduce((a, b) => Math.max(a, b), 0)), [run])
  return <section className="card population-card" aria-labelledby={id}>
    <header className="figure-header">
      <div><h2 id={id}>Village stage</h2><p className="population-sub">Day {count(current)} of {count(run.days.length - 1)}</p></div>
      <span className="population-scale"><b>1 icon = {count(scale)}</b> people or mosquitoes</span>
    </header>
    <div className="stage">
      <Pane run={run} day={current} species="human" scale={scale} />
      <Transmission run={run} day={current} />
      <Pane run={run} day={current} species="mosquito" scale={scale} />
    </div>
    <p className="population-note">Icons show the model's expected counts at a fixed scale for this run; they are not individually simulated. {roundingNote}</p>
  </section>
}
