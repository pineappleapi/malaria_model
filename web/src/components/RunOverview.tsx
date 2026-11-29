import { useMemo } from 'react'
import type { Run } from '../types'
import { Icon, type IconName } from './Icon'

const fmt = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2})
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'})
export function number(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  const magnitude = Math.abs(value)
  return (magnitude > 0 && magnitude < 0.005) || magnitude >= 1e9 ? value.toExponential(2) : fmt.format(value)
}
const percent = (value: number | null) => value === null ? '—' : number(value * 100) + '%'

function Spark({ values, day }: { values: number[]; day: number }) {
  const points = Array.from({length: 25}, (_, i) => values[Math.floor(i * day / 24)])
  const min = Math.min(...points), span = Math.max(...points) - min
  const path = points.map((v, i) => (i ? 'L' : 'M') + (i * 3) + ' ' + (18 - (span ? (v - min) / span * 15 : 7))).join(' ')
  return <svg className="kpi-spark" viewBox="0 0 72 22" aria-hidden="true" preserveAspectRatio="none">
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke"/>
  </svg>
}

export function Kpis({ run, day }: { run: Run; day: number }) {
  const { series: s } = run
  const derived = useMemo(() => {
    let cumulative = 0
    return {
      malariaDeaths: s.deaths_malaria.map(deaths => cumulative += deaths),
      vectorShare: s.M.map((m, i) => m === 0 ? 0 : s.IM[i] / m * 100),
    }
  }, [s])
  const cards: {label: string; value: string; unit: string; icon: IconName; color: string; series?: number[]}[] = [
    {label: 'Total humans', value: number(s.N[day]), unit: 'people', icon: 'human', color: 'text-1', series: s.N},
    {label: 'Sick now', value: number(s.S[day]), unit: 'people', icon: 'sick', color: 'sick', series: s.S},
    {label: 'Immune', value: number(s.I[day]), unit: 'people', icon: 'immune', color: 'immune', series: s.I},
    {label: 'Infections', value: number(s.J[day]), unit: 'cumulative events', icon: 'infections', color: 'accent', series: s.J},
    {label: 'Deaths', value: number(s.cum_deaths[day]), unit: number(derived.malariaDeaths[day]) + ' from malaria', icon: 'deaths', color: 'dead', series: s.cum_deaths},
    {label: 'Infected vectors', value: s.M[day] ? number(derived.vectorShare[day]) + '%' : '—',
      unit: 'mosquito share', icon: 'vector', color: 'sick', series: derived.vectorShare},
  ]
  if (run.meta.params.nets) cards.push({label: 'Net cost', value: money.format(run.metrics.net_cost),
    unit: number(run.metrics.net_count) + ' nets', color: 'accent', icon: 'nets'})
  return <section className={'kpi-grid' + (run.meta.params.nets ? ' has-nets' : '')} aria-label="Daily indicators">
    {cards.map(c => <article key={c.label} className="kpi" style={{'--kpi-color': 'var(--' + c.color + ')'} as React.CSSProperties}>
      <div className="kpi-heading"><Icon name={c.icon} size={16}/><h2>{c.label}</h2></div>
      <strong title={c.value}>{c.value}</strong><small>{c.unit}</small>
      {c.series && <Spark values={c.series} day={day}/>}
    </article>)}
  </section>
}

export function ModelNotes({run, day}: {run: Run; day:number}) {
  const {params} = run.meta
  const {series} = run
  const crossing = useMemo(() => series.M.findIndex(m => m < 1), [series])
  const clipDay = useMemo(() => series.clip_mass.findIndex(c => c > 0), [series])
  const notes = []
  if ((!params.seasonality && params.bm < params.dm) || (params.seasonality && params.bm_max < params.dm_max))
    notes.push('Mosquito mortality exceeds recruitment' + (params.seasonality ? ' across the seasonal cycle.' : ' at the selected constant rates.'))
  if (crossing >= 0 && day >= crossing) notes.push('Expected mosquito count fell below one on day ' + number(crossing) + '. A positive fractional population can still contribute infections.')
  if (clipDay >= 0 && day >= clipDay) notes.push('Clipping first occurred on day ' + number(clipDay) + '. Cumulative mass added through this frame is ' + number(series.clip_mass[day]) + '.')
  if (params.nets) notes.push(number(params.c * 100) + '% bed-net coverage is assumed throughout this scenario.')
  if (params.relapse) notes.push('Relapses are reported separately from mosquito-borne infection events.')
  if (!notes.length) notes.push('Counts are deterministic expectations. Fractions of a person or mosquito are retained in the daily series.')
  return <section className="card model-notes">
    <h2><span className="heading-icon"><Icon name="notes"/></span>Model notes</h2>
    <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
    {run.warnings.length > 0 && <details className="run-warnings" id="run-warnings"><summary><Icon name="alert" size={15}/>
      Run warnings ({run.warnings.length})<Icon name="chevron" size={14}/></summary>
      <ul>{run.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
  </section>
}

export function Summary({run, comparison}: { run: Run; comparison: {cost_per_infection_averted: number | null; referenceLabel: string} | null }) {
  const m = run.metrics
  const rows = [
    ['Healthy humans', number(m.final_H), percent(m.final_H_share)],
    ['Sick humans', number(m.final_S), percent(m.final_S_share)],
    ['Immune humans', number(m.final_I), percent(m.final_I_share)],
    ...(run.meta.params.relapse ? [['In remission', number(m.final_Rm), percent(m.final_Rm_share)]] : []),
    ['Healthy mosquitoes', number(m.final_HM), m.final_M ? percent(m.final_HM / m.final_M) : '—'],
    ['Infected mosquitoes', number(m.final_IM), percent(m.final_IM_share)],
  ]
  return <section className="card final-summary"><div className="summary-heading">
    <h2><span className="heading-icon"><Icon name="check"/></span> Final summary</h2>
    <span className="quiet">Day {number(run.meta.params.T)}</span></div>
    <dl className="summary-facts">
      <div><dt>Peak sick</dt><dd>{number(m.peak_S)} <small>· day {number(m.peak_day)}</small></dd></div>
      <div><dt>Infection events</dt><dd>{number(m.J)}</dd></div>
      <div><dt>Total deaths</dt><dd>{number(m.total_deaths)} <small>· {number(m.malaria_deaths)} malaria</small></dd></div>
      {run.meta.params.nets && <div><dt>Net purchase</dt><dd>{money.format(m.net_cost)}</dd></div>}
      {comparison && <div><dt>Cost per infection averted</dt><dd>
        {comparison.cost_per_infection_averted === null ? 'N/A' : money.format(comparison.cost_per_infection_averted)}
        <small> · vs {comparison.referenceLabel}</small></dd></div>}
    </dl>
    <table className="stock-summary"><caption className="sr-only">Final populations and share of their species</caption>
      <thead><tr><th scope="col">Compartment</th><th scope="col">Final count</th><th scope="col">Share</th></tr></thead>
      <tbody>{rows.map(([label, value, share]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td><td>{share}</td></tr>)}</tbody>
    </table>
  </section>
}

export function About() {
  return <section className="about-grid">
    <article className="card about-main"><span className="heading-icon"><Icon name="layers"/></span>
      <h2>A discrete-time malaria transmission model</h2>
      <p>The simulator follows healthy, sick, immune and, optionally, remitting people alongside healthy and infected mosquitoes. Each time step moves expected counts between these compartments.</p>
      <h3>Reading a run</h3><p>Day 0 contains the initial stocks. Day 1 contains the stocks after the first day and the flows that occurred during it. An individual can experience several infections, so cumulative events can exceed the village population.</p>
      <h3>Numerical method</h3><p>The Python engine advances the model using forward Euler integration. Negative stocks are clipped to zero. The model notes and exports report the mass added by clipping.</p>
      <h3>Scope</h3><p>This deterministic teaching model explores assumptions about transmission, relapse, mosquito seasonality and bed-net coverage. It uses continuous expected counts and has no spatial or individual-level simulation. No parameters were fitted to observed incidence.</p>
    </article>
    <aside className="card about-source"><h2>Project</h2><p>Final Project in Computational Science</p><p>Paula Sophia V. Macalindong<br/>Genesis B. Makabenta</p><p>De La Salle University–Dasmariñas</p><hr/>
      <h3>Model source</h3><p>Paper §§3.2–3.6 and the malaria modeling handout based on Gordon &amp; Guilfoos, Chapter 14.</p>
      <h3>Keyboard controls</h3><dl className="key-list"><div><dt>Run scenario</dt><dd><kbd>R</kbd></dd></div><div><dt>Play / pause</dt><dd><kbd>Space</kbd></dd></div><div><dt>Step one day</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd></div></dl>
    </aside>
  </section>
}

