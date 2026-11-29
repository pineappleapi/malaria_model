import type { CSSProperties } from 'react'

const paths = {
  simulate: 'M3 14h4l3-9 4 14 3-8h4',
  compare: 'M4 4v16h17 M8 15l4-6 4 2 4-6 M8 18l4-4 4 1 4-4',
  sensitivity: 'M4 17l4-5 4 3 8-9 M5 5v2 M4 6h2 M17 16v4 M15 18h4',
  results: 'M3 5h18v15H3z M3 10h18 M3 15h18 M10 10v10',
  about: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v.5',
  sliders: 'M3 7h9m4 0h5M3 17h3m4 0h11 M12 4v6 M7 14v6',
  play: 'M8 4l12 8-12 8z', pause: 'M7 5h3v14H7z M14 5h3v14h-3z',
  chevron: 'M8 10l4 4 4-4', arrow: 'M5 12h14m-6-6 6 6-6 6',
  previous: 'M7 5v14m11-14-9 7 9 7z', next: 'M17 5v14M6 5l9 7-9 7z',
  end: 'M20 5v14M3 6l7 6-7 6z M11 6l7 6-7 6z',
  reset: 'M4 10a8 8 0 1 1 1 7 M3 4v6h6',
  download: 'M12 3v12m-5-5 5 5 5-5 M4 16v4h16v-4',
  import: 'M12 16V4m-5 5 5-5 5 5 M4 16v4h16v-4',
  menu: 'M3 6h18M3 12h18M3 18h18', close: 'M5 5l14 14M19 5 5 19',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 6v6l4 2',
  pin: 'M9 3h7l-1 6 4 4v1h-6v7l-1 1-1-8H5v-1l4-4z',
  lock: 'M6 11h12v9H6z M9 11V7a3 3 0 0 1 6 0v4',
  unlock: 'M6 11h12v9H6z M9 11V7a3 3 0 0 1 6 0',
  human: 'M15 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M5 21v-3a7 7 0 0 1 14 0v3',
  sick: 'M2 12h5l2-6 4 12 3-8 2 2h4',
  immune: 'M12 3l8 3v6c0 5-5 8-8 10-3-2-8-5-8-10V6z M8 13l3 3 5-6',
  infections: 'M3 19h18M5 15l4-5 4 2 6-7 M15 5h4v4',
  deaths: 'M5 18h14M9 18v-7H6l6-7 6 7h-3v7',
  vector: 'M12 4v14m-2-13 2 2 2-2 M11 10C2 2 1 14 11 12m2-2c9-8 10 4 0 2 M9 14l-4 4m10-4 4 4',
  nets: 'M3 6l9-3 9 3v11l-9 4-9-4z M3 6l9 4 9-4 M12 10v11',
  notes: 'M6 3h12v18l-6-3-6 3z M9 7h6m-6 4h5',
  layers: 'M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  check: 'M4 12l5 5L20 6',
  alert: 'M12 3l10 17H2z M12 9v5m0 2v.4',
  calendar: 'M3 6h18v15H3z M3 10h18 M7 3v5m10-5v5',
  code: 'M8 7l-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
} as const

export type IconName = keyof typeof paths

export function Icon({ name, size = 18, className, style }: {
  name: IconName; size?: number; className?: string; style?: CSSProperties
}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill={name === 'play' || name === 'pause' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"
    className={className} style={style}><path d={paths[name]} /></svg>
}

