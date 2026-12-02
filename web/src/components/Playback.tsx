import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Run } from '../types'
import { count } from '../format'
import { Icon } from './Icon'

// Speeds are the time a full run takes, so every horizon plays at a readable pace.
const speeds = [{ value: '60', label: 'Slow' }, { value: '20', label: 'Normal' }, { value: '6', label: 'Fast' }]

export function usePlayback(run: Run | null) {
  const [day, setDay] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState('20')
  const cursor = useRef(day)
  useLayoutEffect(() => { cursor.current = day }, [day])
  const end = run?.days.at(-1) ?? 0
  useEffect(() => {
    if (!playing || !run) return
    const origin = performance.now()
    const daysPerSecond = end / Number(speed)
    let frame = 0
    const initialDay = cursor.current
    // Capture the cursor once so speed changes resume at the displayed day.
    function tick(now: number) {
      const next = Math.min(end, initialDay + Math.floor((now - origin) / 1000 * daysPerSecond))
      setDay(next)
      if (next === end) { setPlaying(false); return }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, run, end])
  function seek(value: number) {
    setPlaying(false)
    setDay(Math.max(0, Math.min(end, value)))
  }
  function toggle() {
    if (!run) return
    if (day === end && !playing) setDay(0)
    setPlaying(!playing)
  }
  return { day, setDay, playing, setPlaying, toggle, end, speed, setSpeed, seek }
}

export type PlaybackState = ReturnType<typeof usePlayback>
export type Marker = { day: number; label: string; kind: 'peak' | 'season' }

export function Playback({ playback, markers = [] }: { playback: PlaybackState; markers?: Marker[] }) {
  const { playing, day, end, speed, toggle, seek, setSpeed } = playback
  const progress = end ? day / end * 100 : 0
  const ticks = end ? Array.from({ length: 6 }, (_, i) => Math.round(end * i / 5)) : [0]
  return <section className="playback card" aria-label="Playback controls">
    <div className="playback-top">
      <span className="playback-ring" style={{ '--progress': progress + '%' } as React.CSSProperties}>
        <button className="transport-play" title={(playing ? 'Pause' : 'Play') + ' (Space)'} aria-label={playing ? 'Pause' : 'Play'}
          onClick={toggle}><Icon name={playing ? 'pause' : 'play'} size={17}/></button>
      </span>
      <div><h2>Day <b>{count(day)}</b></h2><span className="day-readout">of {count(end)} days</span></div>
    </div>
    <div className="playback-controls">
      <div className="transport">
        <button className="icon-button" title="Back to day 0" aria-label="Reset playback" onClick={() => seek(0)}><Icon name="reset" size={16}/></button>
        <button className="icon-button" title="Previous day (←)" aria-label="Previous day" disabled={day === 0} onClick={() => seek(day - 1)}><Icon name="previous" size={15}/></button>
        <button className="icon-button" title="Next day (→)" aria-label="Next day" disabled={day === end} onClick={() => seek(day + 1)}><Icon name="next" size={15}/></button>
        <button className="icon-button" title="Jump to the last day" aria-label="Jump to end" disabled={day === end} onClick={() => seek(end)}><Icon name="end" size={16}/></button>
      </div>
      <div className="day-ruler">
        <input type="range" aria-label="Playback day" min={0} max={end} step={1} value={day}
          style={{ '--progress': progress + '%' } as React.CSSProperties} onChange={event => seek(Number(event.target.value))}/>
        <div className="ruler-marks" aria-hidden="true">
          {markers.filter(m => m.day >= 0 && m.day <= end).map(m =>
            <i key={m.kind + m.day} className={'ruler-marker ruler-marker--' + m.kind} style={{ left: (end ? m.day / end * 100 : 0) + '%' }} title={m.label}/>)}
        </div>
        <div className="ruler-ticks" aria-hidden="true">{ticks.map(t => <span key={t}>{count(t)}</span>)}</div>
      </div>
      <div className="speed-pills" role="group" aria-label="Playback speed">
        {speeds.map(s => <button key={s.value} aria-pressed={speed === s.value} title={`Whole run in ${s.value} seconds`}
          onClick={() => setSpeed(s.value)}>{s.label}</button>)}
      </div>
    </div>
    {markers.some(m => m.kind === 'peak') && <p className="ruler-legend"><i className="ruler-marker--peak"/>Sickness peak
      {markers.some(m => m.kind === 'season') && <><i className="ruler-marker--season"/>Mosquito season peak</>}</p>}
  </section>
}
