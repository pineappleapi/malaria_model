import { init, use, type EChartsCoreOption } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TitleComponent } from 'echarts/components'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'
import tokens from '../theme/tokens.json'
import type { Run } from '../types'
import { compactValue, figures, mixColors, throughDay, type ChartKind, type Trace, type Window } from './chartData'
import { downloadFigure, saveFigurePng } from './figureExport'

use([LineChart, GridComponent, LegendComponent, TitleComponent, CanvasRenderer, SVGRenderer])
export { init }

export interface Plot {
  kind: ChartKind
  traces: Trace[]
  domain: Window
  log: boolean
  compared: boolean
}

export function presentSeries(plot: Plot, day: number) {
  return plot.traces.map(trace => ({
    id: trace.key + (trace.reference ? '-ref' : ''),
    showSymbol: day === plot.domain[0],
    data: throughDay(trace, day, plot.domain, plot.log),
  }))
}

export function options(plot: Plot, day: number, paper?: 'light' | 'dark'): EChartsCoreOption {
  const light = paper === 'light'
  const text = light ? tokens['bg-1'] : tokens['text-1']
  const muted = light ? tokens['bg-3'] : tokens['text-2']
  const grid = light ? mixColors(tokens.line, '#ffffff', .75) : tokens.line
  const { title, unit } = figures[plot.kind]
  const font = 'Poppins, sans-serif'
  const styles = { color: muted, fontFamily: font, fontSize: paper ? 12 : 10 }
  const series = plot.traces.map((trace, index) => {
    const color = light ? mixColors(trace.color, tokens['bg-0'], .36) : trace.color
    const dashed = trace.reference || (plot.kind === 'mosquito' && !plot.compared)
    const glow = !paper && index === 0
    return {
      id: trace.key + (trace.reference ? '-ref' : ''),
      name: trace.label + (trace.reference ? ' (reference)' : ''),
      type: 'line', smooth: false, silent: true, symbol: 'circle', symbolSize: 5,
      showSymbol: day === plot.domain[0], clip: true,
      lineStyle: { color, width: trace.reference ? 1.7 : 2.6, type: dashed ? 'dashed' : 'solid',
        opacity: trace.reference ? .85 : 1, shadowColor: glow ? color : 'transparent', shadowBlur: glow ? 4 : 0 },
      itemStyle: { color }, z: trace.reference ? 4 : 3,
      areaStyle: !paper && index === 0 ? { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
        colorStops: [{ offset: 0, color: color + '26' }, { offset: 1, color: color + '02' }] } } : undefined,
      data: throughDay(trace, day, plot.domain, plot.log),
    }
  })
  // Keep the scale stationary during playback so vertical motion represents a real change.
  let max = 0, minPositive = Infinity
  for (const trace of plot.traces) for (let day = plot.domain[0]; day <= plot.domain[1]; day++) {
    const value = trace.source[day]
    max = Math.max(max, value)
    if (value > 0) minPositive = Math.min(minPositive, value)
  }
  const targetTick = (max || 1) / 5
  const magnitude = Math.max(Number.MIN_VALUE, 10 ** Math.floor(Math.log10(targetTick)))
  const tick = [1, 2, 2.5, 5, 10].reduce((best, step) =>
    Math.abs(step - targetTick / magnitude) < Math.abs(best - targetTick / magnitude) ? step : best) * magnitude
  const linearMax = Math.min(Number.MAX_VALUE, Math.ceil((max || 1) / tick) * tick)
  const logMin = minPositive < Infinity ? Math.max(Number.MIN_VALUE, 10 ** Math.floor(Math.log10(minPositive))) : .1
  const logMax = max > 0 ? Math.min(Number.MAX_VALUE, 10 ** Math.ceil(Math.log10(max))) : 1
  const label = { ...styles, formatter: compactValue, hideOverlap: true, margin: 9 }
  return {
    animation: false,
    backgroundColor: paper ? (light ? '#ffffff' : tokens['bg-1']) : 'transparent',
    textStyle: { fontFamily: font, color: text },
    title: paper ? { left: 24, top: 18, text: title, subtext: `Through day ${day.toLocaleString('en')} · ${plot.log ? 'Logarithmic' : 'Linear'} scale`,
      textStyle: { color: text, fontFamily: font, fontSize: 22, fontWeight: 600 }, subtextStyle: styles } : undefined,
    legend: paper ? { bottom: 18, left: 'center', textStyle: styles, itemWidth: 26,
      selectedMode: false, data: series.map(line => line.name) } : undefined,
    grid: { top: paper ? 105 : 12, right: paper ? 43 : 18, bottom: paper ? 85 : 28,
      left: paper ? 78 : 45, outerBoundsMode: 'none' },
    xAxis: { type: 'value', min: plot.domain[0], max: plot.domain[1], minInterval: 1, splitNumber: 5,
      name: paper ? 'Day' : '', nameLocation: 'middle', nameGap: 35, nameTextStyle: styles,
      axisLine: { show: true, lineStyle: { color: grid } }, axisTick: { show: false },
      axisLabel: { ...label, formatter: (v: number) => Number.isInteger(v) ? v.toLocaleString('en') : '' }, splitLine: { show: false } },
    yAxis: { type: plot.log ? 'log' : 'value', min: plot.log ? logMin : 0,
      max: plot.log ? (logMax === logMin ? Math.min(Number.MAX_VALUE, logMax * 10) : logMax) : linearMax,
      interval: plot.log ? undefined : tick,
      name: paper ? unit : '', nameGap: 12, nameTextStyle: styles,
      splitNumber: 4, axisTick: { show: false }, axisLine: { show: false },
      axisLabel: label, splitLine: { lineStyle: { color: grid, type: 'dashed', opacity: .85 } } },
    series,
  }
}

export async function exportPlot(plot: Plot, run: Run, reference: Run | undefined, day: number, format: 'png' | 'svg', paper: 'light' | 'dark') {
  await Promise.all([document.fonts.load('400 12px Poppins'), document.fonts.load('600 22px Poppins')])
  const container = document.createElement('div')
  const chart = init(container, undefined, { renderer: format === 'svg' ? 'svg' : 'canvas', width: 960, height: 540, devicePixelRatio: 2 })
  try {
    chart.setOption(options(plot, day, paper))
    const name = `malaria-${plot.kind}-day-${day}-${paper}`
    const metadata = { figure: figures[plot.kind].title, day, day_range: plot.domain, scale: plot.log ? 'log' : 'linear',
      series: plot.traces.map(trace => trace.key + (trace.reference ? ' (reference)' : '')),
      exported_at: new Date().toISOString(), ...run.meta, ...(reference ? { reference: reference.meta } : {}) }
    if (format === 'svg') {
      const svg = new DOMParser().parseFromString(chart.renderToSVGString(), 'image/svg+xml').documentElement as unknown as SVGSVGElement
      await downloadFigure(svg, { name, format, metadata })
    } else {
      const uri = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: paper === 'light' ? '#ffffff' : tokens['bg-1'] })
      await saveFigurePng(await (await fetch(uri)).blob(), name, metadata)
    }
  } finally {
    chart.dispose()
  }
}
