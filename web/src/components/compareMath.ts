import type { Params, Run } from '../types'

// Mirrors engine/malaria_sim/metrics.py `_non_net_dynamics`: nets must be the only difference.
function nonNetDynamics(p: Params) {
  return JSON.stringify([p.H0, p.S0, p.I0, p.HM0, p.IM0, p.dt, p.b, p.mu, p.alpha, p.gamma ?? 1 - p.alpha, p.kappa, p.beta,
    p.relapse ? [p.Rm0, p.q, p.p] : null, p.seasonality ? [p.bm_max, p.dm_max, p.phase_day] : [p.bm, p.dm]])
}

export type DayCost = { value: number } | { reason: string }

/** Cost per infection averted through `day`, using only API values and the backend's conditions
 * (metrics.py `compare`): positive net cost, a no-net reference with matched dynamics, positive averted events. */
export function costPerInfectionAverted(scenario: Run, reference: Run, day: number): DayCost {
  const cost = scenario.metrics.net_cost
  if (!scenario.meta.params.nets || cost <= 0) return { reason: 'Turn on bed nets to see cost' }
  if (reference.meta.params.nets || nonNetDynamics(scenario.meta.params) !== nonNetDynamics(reference.meta.params))
    return { reason: 'Pick a reference without nets and otherwise the same settings' }
  const averted = reference.series.J[day] - scenario.series.J[day]
  if (!(averted > 0)) return { reason: 'This run has more infections than the reference' }
  return { value: cost / averted }
}
