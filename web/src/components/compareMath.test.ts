import { describe, expect, it } from 'vitest'
import type { Params, Run } from '../types'
import { costPerInfectionAverted } from './compareMath'

// Values from the Python engine: itn60_2000 against basic_2000 at days 0, 100, 1000 and 2000.
const base = { H0: 499, S0: 1, I0: 0, Rm0: 0, HM0: 1000, IM0: 0, b: 0.000092, mu: 0.00001945, alpha: 0.00016123,
  gamma: null, kappa: 0.01, beta: 0.24, bm: 0.01, dm: 0.011, q: 1 / 30, p: 0.17, bm_max: 0.02, dm_max: 0.022,
  phase_day: 0, net_type: 'ITN', e_itn: 0.5, e_untreated: null, c: 1, h: 3.6, k: 2, u_itn: 3.5, u_unt: 2.5, T: 3, dt: 1,
  relapse: false, seasonality: false, nets: false } satisfies Params
const make = (params: Partial<Params>, J: number[], net_cost = 0) =>
  ({ meta: { params: { ...base, ...params }, engine_version: 't' }, days: [0, 1, 2, 3], series: { J },
    metrics: { net_cost }, warnings: [] }) as unknown as Run
const itn = make({ nets: true, c: 0.6 }, [0, 7.164459964971609, 19330.949759199175, 33629.68627265898], 584.5)
const baseline = make({}, [0, 88.72104200954242, 35228.75084802768, 46099.580214181355])

describe('cost per infection averted', () => {
  it('matches the API value on the final day', () => {
    const result = costPerInfectionAverted(itn, baseline, 3)
    expect('value' in result && result.value).toBeCloseTo(0.04687289264375588, 12)
  })
  it('follows the playback day', () => {
    const result = costPerInfectionAverted(itn, baseline, 2)
    expect('value' in result && result.value).toBeCloseTo(584.5 / (35228.75084802768 - 19330.949759199175), 12)
  })
  it('explains when the ratio does not apply', () => {
    expect(costPerInfectionAverted(baseline, itn, 3)).toEqual({ reason: 'Turn on bed nets to see cost' })
    expect(costPerInfectionAverted(itn, baseline, 0)).toEqual({ reason: 'This run has more infections than the reference' })
    expect(costPerInfectionAverted(itn, make({ beta: 0.3 }, baseline.series.J), 3)).toHaveProperty('reason')
    expect(costPerInfectionAverted(itn, make({ gamma: 1 - base.alpha }, baseline.series.J), 3)).toHaveProperty('value')
  })
})
