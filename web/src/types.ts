export type SwitchKey = 'relapse' | 'seasonality' | 'nets'

export interface Params {
  relapse: boolean; seasonality: boolean; nets: boolean
  H0: number; S0: number; I0: number; Rm0: number; HM0: number; IM0: number
  b: number; mu: number; alpha: number; gamma: number | null; kappa: number; beta: number
  bm: number; dm: number; q: number; p: number; bm_max: number; dm_max: number; phase_day: number
  net_type: string; e_itn: number; e_untreated: number | null; c: number
  h: number; k: number; u_itn: number; u_unt: number; T: number; dt: number
}

export type Field = keyof Params

export interface FieldMetadata {
  group: string
  unit: string
  help: string
  minimum: number | null
  maximum: number | null
  choices: (number | string)[] | null
  constraints_when: SwitchKey | null
  integer: boolean
  derived_from: Field | null
}

export interface Defaults {
  params: Params
  fields: Record<Field, FieldMetadata>
  resolved_defaults: { gamma: number; e_untreated: number }
}

export interface Preset { id: string; label: string; params: Params }

export interface Metrics {
  final_H: number; final_S: number; final_I: number; final_Rm: number; final_N: number
  final_HM: number; final_IM: number; final_M: number
  final_H_share: number | null; final_S_share: number | null; final_I_share: number | null
  final_Rm_share: number | null; final_IM_share: number | null
  J: number; peak_S: number; peak_day: number; relapses: number; births: number
  natural_deaths: number; malaria_deaths: number; total_deaths: number; clip_mass: number
  max_human_balance_residual: number; max_mosquito_balance_residual: number
  net_count: number; net_cost: number; warnings: string[]
}

export interface Run {
  meta: { params: Params; engine_version: string }
  days: number[]
  series: Record<string, number[]>
  metrics: Metrics
  warnings: string[]
}
