// One display format for the whole interface (PLAN §4.4). The Results table and CSV
// exports keep exact engine values; everything else goes through these helpers.
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const unitDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 })

export const roundingNote = 'Counts are rounded to whole numbers; the model uses continuous expected values.'

/** People, mosquitoes, infections, deaths and days. Values between 0 and ½ read "<1". */
export function count(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  if (value > 0 && value < .5) return '<1'
  return whole.format(Math.round(value) || 0)
}

/** A difference between two counts, always signed. */
export function signedCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  if (value !== 0 && Math.abs(value) < .5) return (value > 0 ? '+' : '−') + '<1'
  const rounded = Math.round(value)
  return (rounded > 0 ? '+' : rounded < 0 ? '−' : '') + whole.format(Math.abs(rounded))
}

/** A share in [0, 1] shown as a percentage with one decimal. */
export function percent(share: number | null | undefined): string {
  if (share == null || !Number.isFinite(share)) return '—'
  return oneDecimal.format(share * 100) + '%'
}

/** A difference between two shares, in percentage points. */
export function signedPoints(delta: number | null | undefined): string {
  if (delta == null || !Number.isFinite(delta)) return '—'
  const text = oneDecimal.format(Math.abs(delta * 100))
  return (text === '0.0' ? '' : delta > 0 ? '+' : '−') + text + ' pp'
}

/** Purchase totals in US dollars with cents. */
export function money(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? '—' : dollars.format(value)
}

/** Per-infection costs are fractions of a cent apart, so they keep four decimals. */
export function unitMoney(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? '—' : unitDollars.format(value)
}

/** Full chart-axis labels: whole numbers with separators, never "1.5K" or exponents. */
export function axisNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  if (Math.abs(value) >= 1 || value === 0) return whole.format(Math.round(value))
  return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2 }).format(value)
}

/** Largest-remainder rounding, so displayed parts add up to the displayed total. */
export function roundParts(values: number[]): number[] {
  const floors = values.map(value => Math.floor(Math.max(0, value)))
  const target = Math.round(values.reduce((sum, value) => sum + Math.max(0, value), 0))
  const order = values.map((value, index) => ({ index, rest: Math.max(0, value) - floors[index] }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
  const missing = target - floors.reduce((sum, value) => sum + value, 0)
  for (let i = 0; i < missing; i++) floors[order[i].index]++
  return floors
}

/** Spell out abbreviations in labels that come from the API, e.g. preset names. */
export const spellOut = (text: string) => text.replace(/\bITNs?\b/g, 'Insecticide-treated nets')
