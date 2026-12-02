import { init, use, type EChartsCoreOption } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import tokens from '../theme/tokens.json'
import { axisNumber } from '../format'
import { throughDay, type ChartKind, type Trace, type Window } from './chartData'

use([LineChart, GridComponent, CanvasRenderer])
export { init }

export interface Plot {
  kind: ChartKind
  traces: Trace[]
  domain: Window
  compared: boolean
}

export function presentSeries(plot: Plot, day: number) {
  return plot.traces.map(trace => ({
    id: trace.key + (trace.reference ? '-ref' : ''),
    showSymbol: day === plot.domain[0],
    data: throughDay(trace, day, plot.domain, false),
  }))
}

export function options(plot: Plot, day: number): EChartsCoreOption {
  const font = 'Poppins, sans-serif'
  const styles = { color: tokens['text-2'], fontFamily: font, fontSize: 10 }
  const series = plot.traces.map((trace, index) => {
    const color = trace.color
    const dashed = trace.reference || (plot.kind === 'mosquito' && !plot.compared)
    const glow = index === 0 || !trace.reference
    return {
      id: trace.key + (trace.reference ? '-ref' : ''),
      name: trace.label + (trace.reference ? ' (reference)' : ''),
      type: 'line', smooth: false, silent: true, symbol: 'circle', symbolSize: 5,
      showSymbol: day === plot.domain[0], clip: true,
      lineStyle: { color, width: trace.reference ? 1.7 : 2.6, type: dashed ? 'dashed' : 'solid',
        opacity: trace.reference ? .8 : 1, shadowColor: glow ? color : 'transparent', shadowBlur: glow ? 8 : 0 },
      itemStyle: { color }, z: trace.reference ? 4 : 3,
      areaStyle: !trace.reference ? { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
        colorStops: [{ offset: 0, color: color + (index === 0 ? '30' : '14') }, { offset: 1, color: color + '00' }] } } : undefined,
      data: throughDay(trace, day, plot.domain, false),
    }
  })
  // Keep the scale stationary during playback so vertical motion represents a real change.
  let max = 0
  for (const trace of plot.traces) for (let d = plot.domain[0]; d <= plot.domain[1]; d++) max = Math.max(max, trace.source[d])
  const targetTick = (max || 1) / 5
  const magnitude = Math.max(Number.MIN_VALUE, 10 ** Math.floor(Math.log10(targetTick)))
  const tick = [1, 2, 2.5, 5, 10].reduce((best, step) =>
    Math.abs(step - targetTick / magnitude) < Math.abs(best - targetTick / magnitude) ? step : best) * magnitude
  const linearMax = Math.min(Number.MAX_VALUE, Math.ceil((max || 1) / tick) * tick)
  const label = { ...styles, formatter: axisNumber, hideOverlap: true, margin: 9 }
  return {
    animation: false,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: font, color: tokens['text-1'] },
    grid: { top: 12, right: 18, bottom: 28, left: 54, outerBoundsMode: 'none' },
    xAxis: { type: 'value', min: plot.domain[0], max: plot.domain[1], minInterval: 1, splitNumber: 5,
      axisLine: { show: true, lineStyle: { color: tokens.line } }, axisTick: { show: false },
      axisLabel: { ...label, formatter: (v: number) => Number.isInteger(v) ? v.toLocaleString('en') : '' }, splitLine: { show: false } },
    yAxis: { type: 'value', min: 0, max: linearMax, interval: tick,
      splitNumber: 4, axisTick: { show: false }, axisLine: { show: false },
      axisLabel: label, splitLine: { lineStyle: { color: tokens.line, type: 'dashed', opacity: .85 } } },
    series,
  }
}
