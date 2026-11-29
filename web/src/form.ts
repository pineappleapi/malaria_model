import type { Defaults, Field, Params, SwitchKey } from './types'

export type Draft = Record<Field, string | boolean | null>
export type Errors = Partial<Record<Field, string>>
export const switches: SwitchKey[] = ['relapse', 'seasonality', 'nets']

export const names: Record<Field, string> = {
  H0: 'Healthy humans', S0: 'Sick humans', I0: 'Immune humans', Rm0: 'Humans in remission',
  HM0: 'Healthy mosquitoes', IM0: 'Infected mosquitoes',
  b: 'Human birth rate', mu: 'Natural death rate', alpha: 'Malaria death rate',
  gamma: 'Recovery rate', kappa: 'Immunity rate', beta: 'Bite rate',
  bm: 'Mosquito birth rate', dm: 'Mosquito death rate', relapse: 'Relapse',
  seasonality: 'Seasonality', nets: 'Bed nets', q: 'Remission exit rate',
  p: 'Relapse fraction', bm_max: 'Peak birth rate', dm_max: 'Peak death rate',
  phase_day: 'Peak day', net_type: 'Net type', e_itn: 'ITN efficacy',
  e_untreated: 'Untreated efficacy', c: 'Coverage and use', h: 'Household size',
  k: 'People per net', u_itn: 'ITN price', u_unt: 'Untreated net price',
  T: 'Run length', dt: 'Time step',
}

export function makeDraft(params: Params): Draft {
  return Object.fromEntries(Object.entries(params).map(([key, value]) =>
    [key, typeof value === 'number' ? String(value) : value])) as Draft
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

export function readNumber(value: Draft[Field]): number | undefined {
  if (typeof value !== 'string' || !decimal.test(value.trim())) return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

// These two linked form values provide immediate display and validation. The engine
// receives null for links and resolves both values independently for each run.
export function linkedValue(field: 'gamma' | 'e_untreated', draft: Draft): number | undefined {
  const source = readNumber(draft[field === 'gamma' ? 'alpha' : 'e_itn'])
  if (source === undefined) return undefined
  return field === 'gamma' ? 1 - source : 1 - (1 - source) / 0.61
}

export function validate(draft: Draft, defaults: Defaults) {
  const params = { ...defaults.params }
  const errors: Errors = {}
  const warnings: string[] = []
  for (const key of switches) {
    if (typeof draft[key] !== 'boolean') errors[key] = 'Choose on or off.'
    else params[key] = draft[key]
  }
  for (const key of Object.keys(defaults.fields) as Field[]) {
    if (key === 'relapse' || key === 'seasonality' || key === 'nets') continue
    const meta = defaults.fields[key]
    const switchKey = key === 'phase_day' ? 'seasonality' : meta.constraints_when
    const active = !switchKey || params[switchKey]
    const value = draft[key]
    if (key === 'net_type') {
      if (typeof value !== 'string' || (active && !meta.choices?.includes(value))) {
        errors[key] = 'Choose ITN or untreated.'
      } else params[key] = value
      continue
    }
    if ((key === 'gamma' || key === 'e_untreated') && value === null) {
      params[key] = null
      continue
    }
    const number = readNumber(value)
    if (number === undefined) {
      if (active) errors[key] = 'Enter a finite number, using a decimal point.'
      continue
    }
    params[key] = number
    if (!active) continue
    if (meta.choices && !meta.choices.includes(number)) errors[key] = 'Choose one of the available time steps.'
    else if (meta.integer && !Number.isInteger(number)) errors[key] = 'Enter a whole number.'
    else if ((meta.minimum !== null && number < meta.minimum) ||
             (meta.maximum !== null && number > meta.maximum)) {
      errors[key] = 'Must be between ' + meta.minimum?.toLocaleString('en-US') + ' and ' + meta.maximum?.toLocaleString('en-US') + '.'
    }
  }
  if (params.H0 + params.S0 + params.I0 + (params.relapse ? params.Rm0 : 0) === 0) {
    errors.H0 = 'The village needs at least one person.'
  }
  if (params.nets) {
    const efficacy = params.e_untreated ?? linkedValue('e_untreated', draft)
    const key = params.e_untreated === null ? 'e_itn' : 'e_untreated'
    if (efficacy !== undefined && efficacy >= params.e_itn)
      errors[key] = 'Untreated efficacy must be lower than ITN efficacy.'
    else if (params.net_type === 'untreated' && efficacy !== undefined && efficacy < 0)
      errors[key] = 'This ITN efficacy gives a negative untreated efficacy.'
  }
  if (params.T / params.dt > 2_000_000) errors.dt = 'This run exceeds 2,000,000 steps.'
  if (params.HM0 + params.IM0 === 0) warnings.push('No mosquitoes — no transmission will occur.')
  if (params.S0 === 0 && params.IM0 === 0 && !(params.relapse && params.Rm0 > 0 && params.q > 0 && params.p > 0))
    warnings.push('No infection source — the disease cannot start.')
  if (params.dt === 1 && (params.gamma ?? (1 - params.alpha)) + params.kappa + params.alpha + params.mu > 1)
    warnings.push('Sick outflow exceeds 100%/day. Values may be clipped. Consider Δt = 0.1.')
  return { params, errors, warnings }
}

export function sameParams(a: Params, b: Params) {
  return (Object.keys(a) as Field[]).every(key => a[key] === b[key])
}

export function importScenario(text: string, defaults: Defaults): Draft {
  let json
  try { json = JSON.parse(text) } catch { throw new Error('The file must contain valid scenario JSON.') }
  const candidate = json?.params ?? json
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
    throw new Error('The scenario must contain a parameter object.')
  const keys = Object.keys(defaults.fields) as Field[]
  const unknown = Object.keys(candidate).filter(key => !Object.hasOwn(defaults.fields, key))
  if (unknown.length) throw new Error('Unknown parameter: ' + unknown.join(', ') + '.')
  for (const key of keys) {
    if (!Object.hasOwn(candidate, key)) throw new Error('Missing parameter: ' + names[key] + '.')
    const value = candidate[key]
    if (switches.includes(key as SwitchKey) ? typeof value !== 'boolean' :
      key === 'net_type' ? typeof value !== 'string' :
      !(typeof value === 'number' && Number.isFinite(value)) && !(value === null && defaults.fields[key].derived_from)) {
      throw new Error('Invalid value for ' + names[key] + '.')
    }
  }
  const draft = makeDraft(candidate)
  const [issue] = Object.entries(validate(draft, defaults).errors)
  if (issue) throw new Error(names[issue[0] as Field] + ': ' + issue[1])
  return draft
}
