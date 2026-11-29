import { describe, expect, it } from 'vitest'
import { importScenario, makeDraft, readNumber, sameParams, switches, validate } from './form'
import { matchingLinks } from './fieldLinks'
import type { Defaults, Field, FieldMetadata, Params } from './types'

const params: Params = {
  H0: 499, S0: 1, I0: 0, Rm0: 0, HM0: 1000, IM0: 0,
  b: 0.000092, mu: 0.00001945, alpha: 0.00016123, gamma: null, kappa: 0.01,
  beta: 0.24, bm: 0.01, dm: 0.011, relapse: false, seasonality: false, nets: false,
  q: 1/30, p: 0.17, bm_max: 0.02, dm_max: 0.022, phase_day: 0,
  net_type: 'ITN', e_itn: 0.5, e_untreated: null, c: 1, h: 3.6, k: 2,
  u_itn: 3.5, u_unt: 2.5, T: 200, dt: 1,
}
const unrestricted: FieldMetadata = { group: '', unit: '', help: '', minimum: null,
  maximum: null, constraints_when: null, choices: null, integer: false, derived_from: null }
const fields = Object.fromEntries(Object.keys(params).map(key => [key, {...unrestricted}])) as Defaults['fields']
Object.assign(fields.gamma, { minimum: 0, maximum: 1, derived_from: 'alpha' })
Object.assign(fields.e_untreated, { minimum: 0, maximum: 1, constraints_when: 'nets', derived_from: 'e_itn' })
Object.assign(fields.k, { minimum: 1, maximum: 6, integer: true, constraints_when: 'nets' })
Object.assign(fields.net_type, { choices: ['ITN', 'untreated'], constraints_when: 'nets' })
Object.assign(fields.T, { minimum: 1, maximum: 20000, integer: true })
Object.assign(fields.dt, { choices: [1, 0.5, 0.25, 0.1, 0.05, 0.01] })
const defaults: Defaults = { params, fields, resolved_defaults: {gamma: 1 - params.alpha, e_untreated: 1 - 0.5 / 0.61} }
function check(changes: Partial<ReturnType<typeof makeDraft>>, response = defaults.resolved_defaults) {
  return validate({...makeDraft(params), ...changes}, defaults, response)
}

describe('parameter editing', () => {
  it('keeps a complete unchanged scenario and its linked values', () => {
    const result = check({})
    expect(result.params).toEqual(params)
    expect(sameParams(params, result.params)).toBe(true)
    expect(result.errors).toEqual({})
    expect(result.warnings.join(' ')).toContain('Sick outflow')
  })
  it.each(['', ' ', 'NaN', 'Infinity', '-Infinity', '0,5', '0x10', '1e900'])('rejects invalid numeric input %s', value => {
    expect(readNumber(value)).toBeUndefined()
  })
  it('retains scientific and decimal notation, including surrounding whitespace', () => {
    expect(readNumber(' 9.2e-5 ')).toBe(0.000092)
    expect(readNumber('+.5')).toBe(0.5)
    expect(readNumber('1.')).toBe(1)
  })
  it('uses API metadata for selectable steps, ranges, whole-day inputs and the combined workload', () => {
    expect(check({dt: '0.02'}).errors.dt).toBeDefined()
    expect(check({T: '20000.5'}).errors.T).toContain('whole')
    expect(check({T: '0'}).errors.T).toContain('20,000')
    expect(check({T: '20001', dt: '0.01'}).errors.dt).toContain('2,000,000')
    expect(check({T: '20000', dt: '0.01'}).errors).toEqual({})
  })
  it('validates optional subparameters only while active and retains the draft', () => {
    expect(check({nets: false, k: '-4.5'}).params.k).toBe(-4.5)
    expect(check({nets: false, k: '-4.5'}).errors).toEqual({})
    expect(check({nets: true, k: '-4.5'}).errors.k).toBeDefined()
    expect(check({nets: false, k: ''}).params.k).toBe(params.k)
    expect(check({seasonality: true, phase_day: ''}).errors.phase_day).toBeDefined()
    expect(check({seasonality: false, phase_day: ''}).errors).toEqual({})
  })
  it('attributes mixed efficacy errors to the editable linked source or override', () => {
    expect(check({nets: true, e_itn: '0.2', net_type: 'untreated'},
      {gamma: 0.99983877, e_untreated: -0.31147541}).errors.e_itn).toContain('negative')
    expect(check({nets: true, e_itn: '1'}, {gamma: 0.99983877, e_untreated: 1}).errors.e_itn).toContain('lower')
    expect(check({nets: true, e_untreated: '0.6'}).errors.e_untreated).toContain('lower')
    expect(check({nets: true, e_untreated: '0.4'}).errors).toEqual({})
  })
  it('treats initial remission as a human and infection source only when active', () => {
    const stocks = {H0: '0', S0: '0', Rm0: '3', HM0: '0', IM0: '0'}
    expect(check({...stocks, relapse: false}).errors.H0).toBeDefined()
    const active = check({...stocks, relapse: true})
    expect(active.errors).toEqual({})
    expect(active.warnings.join(' ')).toContain('No mosquitoes')
    expect(active.warnings.join(' ')).not.toContain('No infection source')
  })
})

describe('linked input previews', () => {
  const initial = defaults.resolved_defaults
  const changed = { gamma: 0.6, e_untreated: 0.4 }
  it('withholds the previous preview while a new edit is in flight', () => {
    const old = {key: 'previous', values: changed}
    expect(matchingLinks('next', old, 'default', initial)).toEqual({values: undefined, pending: true})
    expect(matchingLinks('next', {key: 'next', values: changed}, 'default', initial))
      .toEqual({values: changed, pending: false, error: undefined})
  })
  it('immediately restores engine defaults when a pending edit is reverted', () => {
    expect(matchingLinks('default', {key: 'other', values: changed}, 'default', initial))
      .toEqual({values: initial, pending: false})
  })
  it('surfaces failure only for the matching revision', () => {
    expect(matchingLinks('next', {key: 'next', error: 'Offline'}, 'default', initial))
      .toEqual({values: undefined, pending: false, error: 'Offline'})
  })
})

describe('scenario JSON interchange', () => {
  it('loads both a full parameter object and the exported metadata envelope', () => {
    for (const form of [params, {schema_version: 1, params, exported_at: '2026-11-30'}])
      expect(importScenario(JSON.stringify(form), defaults)).toEqual(makeDraft(params))
  })
  it('rejects missing fields, malformed files and unintended representations', () => {
    const { b: _unused, ...missing } = params
    expect(() => importScenario(JSON.stringify(missing), defaults)).toThrow('Missing parameter')
    expect(() => importScenario('not json', defaults)).toThrow('valid scenario JSON')
    expect(() => importScenario(JSON.stringify({...params, unexpected: 1}), defaults)).toThrow('Unknown parameter')
    for (const field of switches) {
      expect(() => importScenario(JSON.stringify({...params, [field]: 'false'}), defaults)).toThrow()
    }
    for (const field of ['b', 'gamma', 'k'] as Field[])
      expect(() => importScenario(JSON.stringify({...params, [field]: false}), defaults)).toThrow()
  })
  it('rejects invalid active ranges before replacing the current scenario', () => {
    expect(() => importScenario(JSON.stringify({...params, nets: true, k: 7}), defaults)).toThrow('People per net')
  })
})

