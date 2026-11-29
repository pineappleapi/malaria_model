import type { Metrics } from '../types';

export type SweepRow = { value: number; metrics: Metrics };
type Outcome = 'J' | 'peak_S' | 'final_I_share' | 'final_IM_share';

export const sweepMetrics: { key: Outcome; label: string; share?: boolean }[] = [
  { key: 'J', label: 'Cumulative infections' },
  { key: 'peak_S', label: 'Peak sick' },
  { key: 'final_I_share', label: 'Final immune share', share: true },
  { key: 'final_IM_share', label: 'Final infected mosquito share', share: true },
];
