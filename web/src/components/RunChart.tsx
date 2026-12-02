import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Run } from '../types'
import { figures, linesFor, prepareTraces, type ChartKind, type Window } from './chartData'
import { init, options, presentSeries, type Plot } from './chartRenderer'
import { count } from '../format'
import './visuals.css'

export interface RunChartProps { run: Run; day: number; kind: ChartKind; reference?: Run }

export function RunChart({ run, day, kind, reference }: RunChartProps) {
  const { title, unit } = figures[kind]
  const lastDay = run.days.length - 1
  const current = Math.max(0, Math.min(lastDay, Math.floor(day)))
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<ReturnType<typeof init> | null>(null)
  const frame = useRef(0)
  const active = useRef(true)
  const lastPlot = useRef<Plot | undefined>(undefined)
  const [width, setWidth] = useState(500)
  const [cumulative, setCumulative] = useState(false)
  const [muted, setMuted] = useState<string[]>([])
  const [zoom, setZoom] = useState<Window | null>(null)
  const [hover, setHover] = useState<{ day: number; x: number; y: number } | null>(null)
  const domain = useMemo<Window>(() => zoom && zoom[0] < lastDay
    ? [zoom[0], Math.min(zoom[1], lastDay)] : [0, lastDay], [zoom, lastDay])
  const lines = useMemo(() => linesFor(kind, run.meta.params.relapse || Boolean(reference?.meta.params.relapse), cumulative),
    [kind, run.meta.params.relapse, reference?.meta.params.relapse, cumulative])
  const traces = useMemo(() => prepareTraces(lines.filter(line => !muted.includes(line.key)), run, reference, domain, width, false),
    [lines, muted, run, reference, domain, width])
  const plot = useMemo<Plot>(() => ({ traces, kind, domain, compared: Boolean(reference) }), [traces, kind, domain, reference])
  const latest = useRef({ plot, current })
  const draw = useCallback(() => {
    if (frame.current || !active.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      if (!chart.current || !active.current) return
      const data = latest.current
      if (lastPlot.current !== data.plot) {
        chart.current.setOption(options(data.plot, data.current), { notMerge: true, silent: true })
        lastPlot.current = data.plot
      } else {
        chart.current.setOption({ series: presentSeries(data.plot, data.current) }, { lazyUpdate: true, silent: true })
      }
    })
  }, [])

  useLayoutEffect(() => { latest.current = { plot, current }; draw() }, [plot, current, draw])
  useEffect(() => {
    const element = host.current
    if (!element) return
    const resize = () => {
      if (!element.clientWidth || !element.clientHeight) return
      setWidth(element.clientWidth)
      if (chart.current) chart.current.resize({ silent: true })
      else chart.current = init(element, undefined, { renderer: 'canvas' })
      draw()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    const visibility = new IntersectionObserver(entries => {
      active.current = entries[0].isIntersecting
      if (active.current) draw()
    })
    visibility.observe(element)
    let disposed = false
    void document.fonts.ready.then(() => {
      if (!disposed) { lastPlot.current = undefined; draw() }
    })
    return () => {
      disposed = true
      observer.disconnect()
      visibility.disconnect()
      cancelAnimationFrame(frame.current)
      frame.current = 0
      chart.current?.dispose()
      chart.current = null
      lastPlot.current = undefined
      active.current = true
    }
  }, [draw])

  function inspect(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' && event.buttons === 0) return
    const instance = chart.current
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top
    if (!instance || !lastPlot.current || !instance.containPixel({ gridIndex: 0 }, [x, y])) { setHover(null); return }
    const value = instance.convertFromPixel({ xAxisIndex: 0 }, x)
    const index = Math.round(value)
    if (index < domain[0] || index > Math.min(domain[1], current)) { setHover(null); return }
    setHover({ day: index, x: Number(instance.convertToPixel({ xAxisIndex: 0 }, index)), y })
  }
  const hovered = hover && hover.day <= current && hover.day >= domain[0] && hover.day <= domain[1] ? hover : null

  return <section className={`card run-chart run-chart--${kind}`} aria-labelledby={id}>
    <header className="figure-header">
      <h2 id={id}>{title}</h2>
    </header>
    <div className="figure-subheader">
      {kind === 'incidence' ? <div className="figure-segment" aria-label="Infection measure">
        <button aria-pressed={!cumulative} onClick={() => setCumulative(false)}>Per day</button>
        <button aria-pressed={cumulative} onClick={() => setCumulative(true)}>Running total</button>
      </div> : <div className="figure-legend" aria-label={`${title} series`}>
        {lines.map(line => <button key={line.key} aria-pressed={!muted.includes(line.key)} onClick={() =>
          setMuted(keys => keys.includes(line.key) ? keys.filter(key => key !== line.key) : [...keys, line.key])}>
          <span className="figure-dot" style={{ background: line.color }} />{line.label}
        </button>)}
      </div>}
      {reference && <span className="figure-comparison"><i /> Scenario <i /> Reference</span>}
    </div>
    <div className="figure-unit">{kind === 'incidence' && !cumulative ? 'New infections per day' : unit}</div>
    <div className="figure-stage" onPointerMove={inspect} onPointerDown={inspect} onPointerLeave={() => setHover(null)}>
      <div ref={host} className="figure-surface" role="img" aria-label={`${title}, days ${domain[0]}–${domain[1]}, plotted through day ${current}. Exact daily values are in the Results table.`} />
      {!traces.length && <span className="figure-empty">Select a series to plot.</span>}
      {hovered && traces.length > 0 && <>
        <i className="figure-cross figure-cross-x" style={{ left: hovered.x }} /><i className="figure-cross figure-cross-y" style={{ top: hovered.y }} />
        <div className="figure-tooltip" role="tooltip" style={{ left: Math.max(3, Math.min(width - Math.min(258, width - 8), hovered.x > width / 2 ? hovered.x - 270 : hovered.x + 12)),
          top: Math.min(32, Math.max(4, hovered.y - 20)) }}>
          <strong>Day {hovered.day.toLocaleString('en')}</strong>
          {traces.map(trace => <div key={trace.key + trace.reference}><span><i style={{ background: trace.color }} />{trace.label}{trace.reference ? ' · ref' : ''}</span>
            <b>{count(trace.source[hovered.day])}</b></div>)}
        </div>
      </>}
    </div>
    <div className="figure-x-label">Time (days)</div>
    {lastDay > 2000 && <div className="figure-zoom">
      <span>Zoom</span>
      <label>From <input type="number" aria-label={`${title} first visible day`} min="0" max={domain[1] - 1} value={domain[0]}
        onChange={event => { if (event.target.value !== '') setZoom([Math.max(0, Math.min(domain[1] - 1, Math.round(Number(event.target.value)))), domain[1]]) }} /></label>
      <label>to <input type="number" aria-label={`${title} last visible day`} min={domain[0] + 1} max={lastDay} value={domain[1]}
        onChange={event => { if (event.target.value !== '') setZoom([domain[0], Math.max(domain[0] + 1, Math.min(lastDay, Math.round(Number(event.target.value))))]) }} /></label>
      <button onClick={() => setZoom(null)}>Reset</button>
    </div>}
  </section>
}
