import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Run } from '../types'
import { figures, linesFor, prepareTraces, type ChartKind, type Window } from './chartData'
import { exportPlot, init, options, presentSeries, type Plot } from './chartRenderer'
import './visuals.css'

export interface RunChartProps { run: Run; day: number; kind: ChartKind; reference?: Run }

export function RunChart({ run, day, kind, reference }: RunChartProps) {
  const { title, unit } = figures[kind]
  const lastDay = run.days.length - 1
  const current = Math.max(0, Math.min(lastDay, Math.floor(day)))
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<ReturnType<typeof init> | null>(null)
  const menu = useRef<HTMLDetailsElement>(null)
  const frame = useRef(0)
  const active = useRef(true)
  const lastPlot = useRef<Plot | undefined>(undefined)
  const [width, setWidth] = useState(500)
  const [log, setLog] = useState(false)
  const [cumulative, setCumulative] = useState(false)
  const [muted, setMuted] = useState<string[]>([])
  const [zoom, setZoom] = useState<Window | null>(null)
  const [table, setTable] = useState(false)
  const [readDay, setReadDay] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [hover, setHover] = useState<{ day: number; x: number; y: number } | null>(null)
  const domain = useMemo<Window>(() => zoom && zoom[0] < lastDay
    ? [zoom[0], Math.min(zoom[1], lastDay)] : [0, lastDay], [zoom, lastDay])
  const lines = useMemo(() => linesFor(kind, run.meta.params.relapse || Boolean(reference?.meta.params.relapse), cumulative),
    [kind, run.meta.params.relapse, reference?.meta.params.relapse, cumulative])
  const traces = useMemo(() => prepareTraces(lines.filter(line => !muted.includes(line.key)), run, reference, domain, width, log),
    [lines, muted, run, reference, domain, width, log])
  const plot = useMemo<Plot>(() => ({ traces, kind, domain, log, compared: Boolean(reference) }), [traces, kind, domain, log, reference])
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

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])

  function closeMenu() { if (menu.current) menu.current.open = false }
  async function download(format: 'png' | 'svg', appearance: 'dark' | 'light') {
    closeMenu()
    setError('')
    try { await exportPlot(plot, run, reference, current, format, appearance) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not export this figure.') }
  }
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
  const inspected = Math.max(0, Math.min(current, readDay ?? current))

  return <section className={`card run-chart run-chart--${kind}`} aria-labelledby={id}>
    <header className="figure-header">
      <h2 id={id}>{title}</h2>
      <div className="figure-tools">
        <button className="figure-scale" aria-label={`${log ? 'Log' : 'Linear'} scale for ${title.toLowerCase()}. Switch to ${log ? 'linear' : 'logarithmic'} scale.`} aria-pressed={log} onClick={() => setLog(!log)} title="Switch linear or logarithmic scale">
          {log ? 'Log' : 'Linear'} <span aria-hidden="true">⇅</span>
        </button>
        <details ref={menu} className="figure-menu" onKeyDown={event => { if (event.key === 'Escape') { closeMenu(); menu.current?.querySelector('summary')?.focus() } }}>
          <summary aria-label={`Export or inspect ${title.toLowerCase()}`} title="Export or inspect figure">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 3v11m-4-4 4 4 4-4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" /></svg>
          </summary>
          <div className="figure-menu-list">
            <button onClick={() => void download('png', 'dark')}>Download PNG · dark</button>
            <button onClick={() => void download('png', 'light')}>Download PNG · light</button>
            <button onClick={() => void download('svg', 'light')}>Download SVG · light</button>
            <button onClick={() => void download('svg', 'dark')}>Download SVG · dark</button>
            <button onClick={() => { setTable(!table); closeMenu() }}>{table ? 'Hide' : 'View'} daily values</button>
          </div>
        </details>
      </div>
    </header>
    <div className="figure-subheader">
      {kind === 'incidence' ? <div className="figure-segment" aria-label="Infection measure">
        <button aria-pressed={!cumulative} onClick={() => setCumulative(false)}>Daily F</button>
        <button aria-pressed={cumulative} onClick={() => setCumulative(true)}>Cumulative J</button>
      </div> : <div className="figure-legend" aria-label={`${title} series`}>
        {lines.map(line => <button key={line.key} aria-pressed={!muted.includes(line.key)} onClick={() =>
          setMuted(keys => keys.includes(line.key) ? keys.filter(key => key !== line.key) : [...keys, line.key])}>
          <span className="figure-dot" style={{ background: line.color }} />{line.label}
        </button>)}
      </div>}
      {reference && <span className="figure-comparison"><i /> Scenario <i /> Reference</span>}
    </div>
    <div className="figure-unit">{kind === 'incidence' && !cumulative ? 'Infections / day' : unit}</div>
    <div className="figure-stage" onPointerMove={inspect} onPointerDown={inspect} onPointerLeave={() => setHover(null)}>
      <div ref={host} className="figure-surface" role="img" aria-label={`${title}, days ${domain[0]}–${domain[1]}, plotted through day ${current}. Exact daily values are available in the chart menu and Results table.`} />
      {!traces.length && <span className="figure-empty">Select a series to plot.</span>}
      {hovered && traces.length > 0 && <>
        <i className="figure-cross figure-cross-x" style={{ left: hovered.x }} /><i className="figure-cross figure-cross-y" style={{ top: hovered.y }} />
        <div className="figure-tooltip" role="tooltip" style={{ left: Math.max(3, Math.min(width - Math.min(258, width - 8), hovered.x > width / 2 ? hovered.x - 270 : hovered.x + 12)),
          top: Math.min(32, Math.max(4, hovered.y - 20)) }}>
          <strong>Day {hovered.day.toLocaleString('en')}</strong>
          {traces.map(trace => <div key={trace.key + trace.reference}><span><i style={{ background: trace.color }} />{trace.label}{trace.reference ? ' · ref' : ''}</span>
            <b>{String(trace.source[hovered.day])}</b></div>)}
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
    {table && <div className="figure-values"><label>Inspect day <input type="number" min="0" max={current} value={inspected}
      onChange={event => setReadDay(Math.max(0, Math.min(current, Math.floor(Number(event.target.value)))))} /></label>
      <table><caption className="visually-hidden-figure">{title} at day {inspected}</caption>
        <thead><tr><th>Compartment or event</th><th>Scenario</th>{reference && <th>Reference</th>}</tr></thead>
        <tbody>{lines.map(line => <tr key={line.key}><th>{line.label} ({line.key})</th><td>{String(run.series[line.key][inspected])}</td>{reference && <td>{String(reference.series[line.key][inspected])}</td>}</tr>)}</tbody>
      </table>
    </div>}
    {error && <p role="alert" className="figure-error">{error}</p>}
  </section>
}
