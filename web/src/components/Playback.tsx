import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Run } from '../types'
import { Icon } from './Icon'

export function usePlayback(run: Run | null) {
  const [day, setDay] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState('auto')
  const cursor = useRef(day)
  useLayoutEffect(() => { cursor.current = day }, [day])
  const end = run?.days.at(-1) ?? 0
  useEffect(() => {
    if (!playing || !run) return
    const origin = performance.now()
    const daysPerSecond = speed === 'auto' ? end / 15 : Number(speed)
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
const count = (value: number) => value.toLocaleString('en-US')

export function Playback({ playback }: { playback: PlaybackState }) {
  const { playing, day, end, speed, toggle, seek, setSpeed } = playback
  return <section className="playback card" aria-label="Playback controls">
    <div className="playback-top"><h2><Icon name="clock" size={17}/> Playback</h2>
      <span className="day-readout">Day <b>{count(day)}</b><span> / {count(end)}</span></span>
    </div>
    <div className="playback-controls">
      <div className="transport">
        <button className="icon-button" title="Reset playback" aria-label="Reset playback"
          onClick={() => seek(0)}><Icon name="reset" size={16}/></button>
        <button className="icon-button" title="Previous day (←)" aria-label="Previous day"
          disabled={day === 0} onClick={() => seek(day - 1)}><Icon name="previous" size={15}/></button>
        <button className="transport-play" title={(playing ? 'Pause' : 'Play') + ' (Space)'} aria-label={playing ? 'Pause' : 'Play'}
          onClick={toggle}><Icon name={playing ? 'pause' : 'play'} size={15}/></button>
        <button className="icon-button" title="Next day (→)" aria-label="Next day"
          disabled={day === end} onClick={() => seek(day + 1)}><Icon name="next" size={15}/></button>
        <button className="icon-button" title="Jump to end" aria-label="Jump to end"
          disabled={day === end} onClick={() => seek(end)}><Icon name="end" size={16}/></button>
      </div>
      <input type="range" aria-label="Playback day" min={0} max={end} step={1} value={day}
        style={{background: 'linear-gradient(to right, var(--accent) ' + (end ? day / end * 100 : 0) + '%, var(--line) 0%)'}}
        onChange={event => seek(Number(event.target.value))}/>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(e.target.value)}>
        <option value="auto">Auto · 15 s</option>
        {[1, 2, 5, 10, 25, 50, 100, 200].map(v => <option key={v} value={v}>{v}×</option>)}
      </select>
    </div>
  </section>
}
