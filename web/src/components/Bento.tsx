import { useMemo } from 'react'
import type { Run } from '../types'
import tokens from '../theme/tokens.json'
import { count, money, percent, roundParts } from '../format'
import { prefix } from './population'
import { Icon, type IconName } from './Icon'
import './bento.css'

const shareOf = (part: number, whole: number) => whole > 0 ? part / whole : 0

/** Displayed parts add up to the displayed total; a small positive part reads "<1". */
function partsText(values: number[]) {
  const parts = roundParts(values)
  return parts.map((part, i) => part === 0 && values[i] > 0 ? '<1' : count(part))
}

function Tiles({ run, day }: { run: Run; day: number }) {
  const s = run.series
  const relapse = run.meta.params.relapse
  const keys = relapse ? ['H', 'S', 'I', 'Rm'] : ['H', 'S', 'I']
  const values = keys.map(key => s[key][day])
  const text = partsText(values)
  const tiles: { label: string; value: string; unit: string; color: string; icon: IconName }[] = [
    { label: 'Healthy', value: text[0], unit: 'people', color: 'healthy', icon: 'human' },
    { label: 'Sick now', value: text[1], unit: 'people', color: 'sick', icon: 'sick' },
    { label: 'Immune', value: text[2], unit: 'people', color: 'immune', icon: 'immune' },
    ...(relapse ? [{ label: 'In remission', value: text[3], unit: 'people', color: 'remission', icon: 'layers' as IconName }] : []),
    { label: 'Infections so far', value: count(s.J[day]), unit: 'mosquito-borne', color: 'accent', icon: 'infections' },
  ]
  return <section className="bento-card tiles" aria-label="Counts on this day">
    <header><h2>Village today</h2><span>{count(s.N[day])} people</span></header>
    <div className="tile-grid">{tiles.map(t =>
      <article key={t.label} className="tile" style={{ '--tile': 'var(--' + t.color + ')' } as React.CSSProperties}>
        <span className="tile-icon"><Icon name={t.icon} size={16}/></span>
        <h3>{t.label}</h3><strong>{t.value}</strong><small>{t.unit}</small>
      </article>)}</div>
  </section>
}

function Gauge({ label, share, detail }: { label: string; share: number; detail: string }) {
  const sweep = Math.PI * Math.min(1, Math.max(0, share))
  const x = 50 - 40 * Math.cos(sweep), y = 52 - 40 * Math.sin(sweep)
  return <figure className="gauge">
    <svg viewBox="0 0 100 60" aria-hidden="true">
      <path d="M10 52 A40 40 0 0 1 90 52" className="gauge-track"/>
      {share > 0 && <path d={`M10 52 A40 40 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`} className="gauge-value"/>}
    </svg>
    <strong>{percent(share)}</strong>
    <figcaption>{label}<small>{detail}</small></figcaption>
  </figure>
}

function Gauges({ run, day }: { run: Run; day: number }) {
  const s = run.series
  return <section className="bento-card gauges" aria-label="Infection shares">
    <header><h2>Who is infected</h2></header>
    <div className="gauge-pair">
      <Gauge label="People sick" share={shareOf(s.S[day], s.N[day])} detail={`${count(s.S[day])} of ${count(s.N[day])}`}/>
      <Gauge label="Mosquitoes infected" share={shareOf(s.IM[day], s.M[day])} detail={`${count(s.IM[day])} of ${count(s.M[day])}`}/>
    </div>
    <dl className="gauge-today">
      <div><dt>People infected today</dt><dd>{count(s.F[day])}</dd></div>
      <div><dt>Mosquitoes infected today</dt><dd>{count(s.G[day])}</dd></div>
    </dl>
    <p className="gauge-note">People catch malaria according to the <b>share</b> of mosquitoes that are infected, not their number,
      so a very small mosquito population can still infect people.</p>
  </section>
}

function Donut({ run, day }: { run: Run; day: number }) {
  const s = run.series
  const parts = [
    { key: 'H', label: 'Healthy', color: tokens.healthy },
    { key: 'S', label: 'Sick', color: tokens.sick },
    { key: 'I', label: 'Immune', color: tokens.immune },
    ...(run.meta.params.relapse ? [{ key: 'Rm', label: 'Remission', color: tokens.remission }] : []),
  ]
  const total = s.N[day]
  const counts = partsText(parts.map(part => s[part.key][day]))
  let offset = 0
  const circumference = 2 * Math.PI * 38
  return <section className="bento-card donut" aria-label="Share of people in each state">
    <header><h2>Share of people</h2></header>
    <div className="donut-body">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="38" className="donut-track"/>
        {parts.map(part => {
          const length = shareOf(s[part.key][day], total) * circumference
          const arc = <circle key={part.key} cx="50" cy="50" r="38" stroke={part.color} className="donut-arc"
            strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset}/>
          offset += length
          return arc
        })}
        <text x="50" y="49" className="donut-total">{count(total)}</text>
        <text x="50" y="61" className="donut-unit">people</text>
      </svg>
      <ul>{parts.map((part, i) => {
        const share = shareOf(s[part.key][day], total)
        return <li key={part.key} style={{ '--part': part.color } as React.CSSProperties}>
          <span className="donut-label"><i/>{part.label}<b>{percent(share)}</b></span>
          <span className="donut-count">{counts[i]} people</span>
          <span className="donut-bar"><span style={{ width: share * 100 + '%' }}/></span>
        </li>
      })}</ul>
    </div>
  </section>
}

function WeekBars({ run, day }: { run: Run; day: number }) {
  const F = run.series.F
  const days = Array.from({ length: 7 }, (_, i) => day - 6 + i).filter(d => d >= 1)
  const peak = Math.max(1e-9, ...days.map(d => F[d]))
  return <section className="bento-card week" aria-label="New infections in the last seven days">
    <header><h2>New infections</h2><span>people per day</span></header>
    {days.length === 0 ? <p className="bento-empty">Infections start after day 0.</p> :
      <div className="week-bars">{days.map(d => <div key={d} className={'week-bar' + (d === day ? ' current' : '')}>
        <span className="week-value">{count(F[d])}</span>
        <span className="week-pill" style={{ height: Math.max(6, F[d] / peak * 100) + '%' }}/>
        <span className="week-day">{d === day ? 'Today' : 'Day ' + count(d)}</span>
      </div>)}</div>}
    <p className="gauge-note">The last 7 days up to the current day. Each bar is that day's expected number of new infections, rounded.</p>
  </section>
}

/** Plain-language reading of the run, using only values the API returned. */
function Insight({ run, day, onSeek }: { run: Run; day: number; onSeek: (day: number) => void }) {
  const { series: s, metrics: m, meta: { params } } = run
  const relapses = useMemo(() => prefix(s.relapses), [s])
  const lastDay = run.days.length - 1
  const lines: [IconName, React.ReactNode][] = []
  lines.push(['sick', m.peak_day === lastDay && lastDay > 0
    ? <>Sickness is <b>still rising</b> on the last day ({count(m.peak_S)} sick). Run longer to see the peak.</>
    : day >= m.peak_day
      ? <>Sickness peaked on <b>day {count(m.peak_day)}</b> with <b>{count(m.peak_S)}</b> people sick.</>
      : <>Sickness is still rising. It peaks on <b>day {count(m.peak_day)}</b> with <b>{count(m.peak_S)}</b> people sick.</>])
  lines.push(['infections', <><b>{count(s.J[day])}</b> infections from mosquito bites so far. One person can be infected more than once.</>])
  if (params.relapse) lines.push(['layers', <><b>{count(relapses[day])}</b> relapses so far, counted separately from new infections.</>])
  if (params.nets) lines.push(['nets', <>Bed nets cover <b>{percent(params.c)}</b> of people: a one-time purchase of {count(m.net_count)} nets for <b>{money(m.net_cost)}</b>.</>])
  if (params.seasonality) lines.push(['calendar', <>Mosquito births and deaths rise and fall over each 365-day season.</>])
  if (s.M[day] < 1) lines.push(['vector', <>Fewer than one mosquito is expected now. The model keeps the fraction, so infections can continue.</>])
  return <section className="bento-card insight" aria-label="What's happening">
    <header><span className="insight-chip"><Icon name="notes" size={13}/>What's happening</span></header>
    <p className="insight-lead"><b>{count(s.S[day])}</b> of {count(s.N[day])} people are sick on day {count(day)}.</p>
    <ul>{lines.map(([icon, line], i) => <li key={i}><Icon name={icon} size={15}/><span>{line}</span></li>)}</ul>
    <div className="insight-actions">
      <button className="insight-primary" onClick={() => onSeek(m.peak_day)}>Jump to peak</button>
      <a className="insight-secondary" href="#compare">Compare runs</a>
    </div>
  </section>
}

export function Bento({ run, day, onSeek }: { run: Run; day: number; onSeek: (day: number) => void }) {
  return <div className="bento">
    <Tiles run={run} day={day}/>
    <Insight run={run} day={day} onSeek={onSeek}/>
    <Gauges run={run} day={day}/>
    <Donut run={run} day={day}/>
    <WeekBars run={run} day={day}/>
  </div>
}
