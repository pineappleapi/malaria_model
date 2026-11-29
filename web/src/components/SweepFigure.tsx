import { useEffect, useRef, useState } from 'react';
import type { Run } from '../types';
import tokens from '../theme/tokens.json';
import { downloadFigure } from './figureExport';
import { sweepMetrics, type SweepRow } from './sweepFields';

const tick = (n: number) => Intl.NumberFormat('en', { maximumSignificantDigits: 3,
  notation: Math.abs(n) >= 10000 ? 'compact' : 'standard' }).format(n);

export function SweepFigure({ rows, param, label, run }: {
  rows: SweepRow[]; param: string; label: string; run: Run;
}) {
  const container = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null);
  const [narrow, setNarrow] = useState(false), [light, setLight] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const observer = new ResizeObserver(entries => setNarrow(entries[0].contentRect.width < 560));
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const columns = narrow ? 1 : 2, width = columns * 360, height = (4 / columns) * 159 + 35;
  const bg = light ? '#ffffff' : tokens['bg-1'], fg = light ? '#20263a' : tokens['text-1'];
  const muted = light ? '#4c5770' : tokens['text-2'], line = light ? '#c6cdd9' : tokens.line;
  const accent = light ? '#5e47ba' : tokens.accent;
  const sorted = [...rows].sort((a, b) => a.value - b.value);
  const xMin = sorted[0].value, xMax = sorted[sorted.length-1].value;
  const x = (value: number) => xMax === xMin ? 183 : 56 + (value - xMin) / (xMax - xMin) * 274;
  async function save(format: 'svg' | 'png') {
    if (!svg.current) return;
    setError('');
    try {
      await downloadFigure(svg.current, {name: 'sensitivity-' + param, format, metadata: {
        engine_version: run.meta.engine_version, params: run.meta.params, parameter: param,
        values: rows.map(r => r.value), exported_at: new Date().toISOString(),
      }});
    } catch { setError('Could not export the figure. Please try again.'); }
  }
  return <section className="analysis-card" aria-label="Sensitivity plots">
    <div className="analysis-title"><h2>Response to {param === 'beta' ? 'β' : param === 'kappa' ? 'κ' : param}</h2>
      <div className="figure-tools"><label><input type="checkbox" checked={light} onChange={e=>setLight(e.target.checked)}/> Light background</label>
        <button onClick={()=>void save('png')}>PNG</button><button onClick={()=>void save('svg')}>SVG</button></div></div>
    <div ref={container} className="sweep-figure">
      <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox={'0 0 '+width+' '+height} width={width} height={height}
        fontFamily="Poppins, sans-serif" role="img" aria-label={'Sensitivity of four outcomes to '+label}>
        <title>One-at-a-time sensitivity to {label}</title><desc>The exact values appear in the sweep results table.</desc>
        <rect width={width} height={height} fill={bg}/>
        {sweepMetrics.map((m,i) => {
          const samples = sorted.flatMap(row => {
            const val = row.metrics[m.key]; return val == null ? [] : [{ x: row.value, y: m.share ? val*100 : val }];
          });
          const yMin = Math.min(...samples.map(s=>s.y)), yMax = Math.max(...samples.map(s=>s.y));
          const y = (v: number) => yMin === yMax ? 83 : 123 - (v - yMin) / (yMax - yMin) * 78;
          const ticks = yMin===yMax ? [yMin] : [yMin, (yMin+yMax)/2, yMax];
          return <g key={m.key} transform={'translate('+i%columns*360+' '+Math.floor(i/columns)*159+')'}>
            <text x="17" y="25" fill={fg} fontSize="13" fontWeight="600">{m.label}{m.share?' (%)':''}</text>
            {samples.length ? <>
              {ticks.map((v,j)=><g key={j}><line x1="56" x2="330" y1={y(v)} y2={y(v)} stroke={line}/>
                <text x="49" y={y(v)+3} fill={muted} textAnchor="end" fontSize="10">{tick(v)}</text></g>)}
              <polyline points={samples.map(s=>x(s.x)+','+y(s.y)).join(' ')} fill="none" stroke={accent} strokeWidth="2"/>
              {samples.map((s,j)=><circle key={j} cx={x(s.x)} cy={y(s.y)} r="3.8" fill={accent} stroke={bg}><title>{label} = {s.x}, {m.label} = {s.y}{m.share?'%':''}</title></circle>)}
              {(xMin===xMax?[xMin]:[xMin,xMax]).map(v=><text key={v} x={x(v)} y="146" fill={muted} textAnchor="middle" fontSize="11">{tick(v)}</text>)}
            </> : <text x="56" y="82" fill={muted} fontSize="12">Undefined for these populations</text>}
          </g>;
        })}
        <text x={width/2} y={height-11} fill={fg} textAnchor="middle" fontSize="12">{label}</text>
      </svg>
    </div>{error && <p role="alert">{error}</p>}
  </section>;
}
