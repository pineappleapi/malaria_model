import { useMemo } from 'react'
import type { Run } from '../types'
import { count, money, percent, roundingNote, unitMoney } from '../format'
import { Icon } from './Icon'

function ModelNotes({ run }: { run: Run }) {
  const { params } = run.meta
  const { series } = run
  const crossing = useMemo(() => series.M.findIndex(m => m < 1), [series])
  const clipDay = useMemo(() => series.clip_mass.findIndex(c => c > 0), [series])
  const notes = []
  if ((!params.seasonality && params.bm < params.dm) || (params.seasonality && params.bm_max < params.dm_max))
    notes.push('Mosquito deaths outpace births' + (params.seasonality ? ' across the seasonal cycle.' : ' at the selected constant rates.'))
  if (crossing >= 0) notes.push('The expected mosquito count fell below one on day ' + count(crossing) + '. A positive fraction can still cause infections.')
  if (clipDay >= 0) notes.push('Negative values were set to zero from day ' + count(clipDay) + '. Total added by this clipping: ' +
    series.clip_mass.at(-1)!.toPrecision(4) + '.')
  if (params.nets) notes.push(percent(params.c) + ' bed-net coverage is assumed throughout this scenario.')
  if (params.relapse) notes.push('Relapses are reported separately from mosquito-borne infection events.')
  if (!notes.length) notes.push('No numerical notes for this run.')
  return <section className="card model-notes">
    <h2><span className="heading-icon"><Icon name="notes"/></span>Numerical notes for the current run</h2>
    <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
    {run.warnings.length > 0 && <details className="run-warnings" id="run-warnings"><summary><Icon name="alert" size={15}/>
      Run warnings ({run.warnings.length})<Icon name="chevron" size={14}/></summary>
      <ul>{run.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
  </section>
}

export function Summary({run, comparison}: { run: Run; comparison: {cost_per_infection_averted: number | null; referenceLabel: string} | null }) {
  const m = run.metrics
  const rows = [
    ['Healthy humans', count(m.final_H), percent(m.final_H_share)],
    ['Sick humans', count(m.final_S), percent(m.final_S_share)],
    ['Immune humans', count(m.final_I), percent(m.final_I_share)],
    ...(run.meta.params.relapse ? [['In remission', count(m.final_Rm), percent(m.final_Rm_share)]] : []),
    ['Healthy mosquitoes', count(m.final_HM), m.final_M ? percent(m.final_HM / m.final_M) : '—'],
    ['Infected mosquitoes', count(m.final_IM), percent(m.final_IM_share)],
  ]
  return <section className="card final-summary"><div className="summary-heading">
    <h2><span className="heading-icon"><Icon name="check"/></span> Final summary</h2>
    <span className="quiet">Day {count(run.meta.params.T)}</span></div>
    <dl className="summary-facts">
      <div><dt>Peak sick</dt><dd>{count(m.peak_S)} <small>· day {count(m.peak_day)}</small></dd></div>
      <div><dt>Infection events</dt><dd>{count(m.J)}</dd></div>
      <div><dt>Total deaths</dt><dd>{count(m.total_deaths)} <small>· {count(m.malaria_deaths)} malaria</small></dd></div>
      {run.meta.params.nets && <div><dt>Net purchase</dt><dd>{money(m.net_cost)} <small>· {count(m.net_count)} nets</small></dd></div>}
      {comparison && <div><dt>Cost per infection averted</dt><dd>
        {comparison.cost_per_infection_averted === null ? 'Not available' : unitMoney(comparison.cost_per_infection_averted)}
        <small> · vs {comparison.referenceLabel}</small></dd></div>}
    </dl>
    <table className="stock-summary"><caption className="sr-only">Final populations and share of their species</caption>
      <thead><tr><th scope="col">Compartment</th><th scope="col">Final count</th><th scope="col">Share</th></tr></thead>
      <tbody>{rows.map(([label, value, share]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td><td>{share}</td></tr>)}</tbody>
    </table>
    <p className="quiet summary-note">{roundingNote}</p>
  </section>
}

export function About({ run }: { run: Run | null }) {
  return <section className="about-grid">
    <article className="card about-main"><span className="heading-icon"><Icon name="layers"/></span>
      <h2>A discrete-time malaria transmission model</h2>
      <p>The simulator follows healthy, sick, immune and, optionally, remitting people alongside healthy and infected mosquitoes. Each day moves expected counts between these groups.</p>
      <h3>How to read the village stage</h3>
      <ul className="about-legend">
        <li><i style={{ background: 'var(--healthy)' }}/>Green: healthy people and mosquitoes</li>
        <li><i style={{ background: 'var(--sick)' }}/>Orange: sick people and infected mosquitoes</li>
        <li><i style={{ background: 'var(--immune)' }}/>Blue: immune people</li>
        <li><i style={{ background: 'var(--remission)' }}/>Yellow: people in remission (relapse runs)</li>
        <li><i style={{ background: 'var(--dead)' }}/>Red flash: a death at the icon scale</li>
      </ul>
      <p>Each icon stands for a fixed number of people or mosquitoes for the whole run. A group above zero always shows at least one icon. Icons change colour only along the model's flows: healthy to sick, sick to healthy, immune or remission, and remission back to healthy or sick. The arcs between the panes grow with the day's new infections in each direction. {roundingNote}</p>
      <h3>Reading a run</h3><p>Day 0 contains the initial stocks. Day 1 contains the stocks after the first day and the flows that occurred during it. An individual can experience several infections, so cumulative events can exceed the village population.</p>
      <h3>Seasonal mosquito rates</h3><p>With seasonality on, the mosquito birth and death rates follow (cos(2πt/365) + 1) / 2 × the maximum rate. This is the handout formula with the +1 outside the cosine, so both rates stay between zero and their maximum.</p>
      <h3>Numerical method</h3><p>The Python engine advances the model using forward Euler integration with a one-day step. Negative stocks are clipped to zero, and the added amount is reported in the numerical notes and the exports.</p>
      <h3>Scope</h3><p>This deterministic teaching model explores assumptions about transmission, relapse, mosquito seasonality and bed-net coverage. It uses continuous expected counts and has no spatial or individual-level simulation. No parameters were fitted to observed incidence.</p>
    </article>
    <aside className="about-side">
      {run && <ModelNotes run={run}/>}
      <section className="card about-source"><h2>Project</h2><p>Final Project in Computational Science</p><p>Paula Sophia V. Macalindong<br/>Genesis B. Makabenta</p><p>De La Salle University–Dasmariñas</p><hr/>
        <h3>Model source</h3><p>S. I. Gordon and B. Guilfoos, <cite>Introduction to Modeling and Simulation with MATLAB® and Python</cite>, CRC Press, 2017, Ch. 14.</p>
        <h3>Keyboard controls</h3><dl className="key-list"><div><dt>Run scenario</dt><dd><kbd>R</kbd></dd></div><div><dt>Play / pause</dt><dd><kbd>Space</kbd></dd></div><div><dt>Step one day</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd></div></dl>
      </section>
    </aside>
  </section>
}
