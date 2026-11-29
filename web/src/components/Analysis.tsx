import { useEffect, useRef, useState } from 'react';
import type { Params, Preset, Run } from '../types';
import { RunChart } from './RunChart';
import { SweepFigure } from './SweepFigure';
import { api, download } from '../api';
import { sweepMetrics, type SweepRow } from './sweepFields';
import './analysis.css';

type SweepKey = 'beta' | 'kappa' | 'q' | 'p' | 'c';
type Comparison = {
  scenario: Run; reference: Run; delta: Record<string, number | null>;
  infections_averted: number; cost_per_infection_averted: number | null;
};
const comparisonMetrics = [...sweepMetrics, { key: 'malaria_deaths', label: 'Malaria deaths' } as const,
  { key: 'net_cost', label: 'Net purchase cost ($)' } as const];
const inputs: Record<SweepKey, { label: string; values: string }> = {
  beta: { label: 'Transmission coefficient (β)', values: '0.12, 0.18, 0.24, 0.30, 0.36' },
  kappa: { label: 'Immunity rate (κ)', values: '0.005, 0.01, 0.02, 0.05, 0.10' },
  q: { label: 'Remission exit rate (q)', values: '0.01111, 0.01667, 0.03333, 0.07143' },
  p: { label: 'Relapse share (p)', values: '0, 0.10, 0.17, 0.25, 0.35' },
  c: { label: 'Net coverage (c)', values: '0, 0.25, 0.5, 0.6, 0.75, 1' },
};
const fmt = (n: number | null, share = false) => n == null ? '—' :
  share ? n.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 }) :
  n.toLocaleString('en-US', { maximumFractionDigits: 3 });

function tableCSV(name: string, run: Run, context: object, header: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
  const meta = { version: run.meta.engine_version, exported: new Date().toISOString(), params: run.meta.params, ...context };
  const text = ['# ' + JSON.stringify(meta), ...[header, ...rows].map(row => row.map(esc).join(','))].join('\r\n');
  download(new Blob([text], { type: 'text/csv;charset=utf-8' }), name);
}

type OnComparison = (result: {cost_per_infection_averted: number | null; referenceLabel: string}) => void;

function referenceName(preset: Preset) {
  return preset.id === 'basic_200' ? 'Baseline' : preset.label.split(' · ')[0];
}

function Compare({ run, presets, onComparison }: {run: Run; presets: Preset[]; onComparison?: OnComparison}) {
  const [choice, setChoice] = useState('basic_200');
  const [saved, setSaved] = useState<Params | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const [chart, setChart] = useState<'human' | 'mosquito' | 'incidence'>('human');
  const file = useRef<HTMLInputElement>(null);
  const notify = useRef(onComparison);
  useEffect(() => { notify.current = onComparison; }, [onComparison]);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setError('');
    const preset = presets.find(p => p.id === choice);
    const ref = choice === 'saved' ? saved : choice === 'no-nets' ? { ...run.meta.params, nets: false } : preset?.params;
    const label = preset ? referenceName(preset) : choice === 'saved' ? 'Imported scenario' : 'Same settings, nets off';
    if (ref) {
      const reference = { ...ref, T: run.meta.params.T, dt: run.meta.params.dt };
      api<Comparison>('compare', { scenario: run.meta.params, reference }, controller.signal)
        .then(data => {
          if (controller.signal.aborted) return;
          setResult(data);
          notify.current?.({cost_per_infection_averted:data.cost_per_infection_averted, referenceLabel:label});
        })
        .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    }
    return () => controller.abort();
  }, [choice, saved, run, presets]);
  return <div className="analysis-stack">
    <section className="analysis-card analysis-controls" aria-label="Comparison settings">
      <label>Reference scenario<select value={choice} onChange={e => setChoice(e.target.value)}>
        {presets.filter(p => p.id === 'basic_200' || !p.id.startsWith('basic_')).map(p =>
          <option key={p.id} value={p.id}>{referenceName(p)}</option>)}
        <option value="no-nets">Same settings, nets off</option>{saved && <option value="saved">Imported scenario</option>}
      </select></label>
      <button type="button" onClick={() => file.current?.click()}>Import reference</button>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={async e => {
        const input = e.currentTarget, selected = input.files?.[0]; input.value = '';
        if (!selected) return;
        try {
          const parsed = JSON.parse(await selected.text()); const candidate = parsed?.params ?? parsed;
          if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || !Object.keys(candidate).length)
            throw new Error('Choose a scenario JSON object.');
          setFileError(''); setSaved(candidate); setChoice('saved');
        } catch { setFileError('Choose a valid scenario JSON file.'); }
      }}/>
      <span>Both runs use {run.meta.params.T.toLocaleString()} days and a {run.meta.params.dt}-day step.</span>
    </section>
    {(error || fileError) && <p role="alert" className="analysis-error">{fileError || error}</p>}
    {!result && !error && <p role="status">Calculating the reference run…</p>}
    {result && <>
      <section className="analysis-highlights" aria-label="Comparison summary">
        <div><span>Infections averted</span><strong>{fmt(result.infections_averted)}</strong></div>
        <div><span>Scenario net cost</span><strong>{fmt(result.scenario.metrics.net_cost)} <small>USD</small></strong></div>
        <div><span>Cost per infection averted</span><strong>{result.cost_per_infection_averted == null ? 'Not applicable' : '$' + result.cost_per_infection_averted.toFixed(4)}</strong></div>
      </section>
      <div className="analysis-tabs" role="group" aria-label="Comparison chart">
        {(['human','mosquito','incidence'] as const).map(kind => <button key={kind} aria-pressed={kind===chart} onClick={() => setChart(kind)}>{{human:'People',mosquito:'Mosquitoes',incidence:'Infections'}[kind]}</button>)}
      </div>
      <RunChart run={result.scenario} reference={result.reference} day={run.meta.params.T} kind={chart}/>
      <section className="analysis-card"><div className="analysis-title"><h2>Outcome differences</h2>
        <button onClick={() => tableCSV('comparison.csv', result.scenario, {reference:result.reference.meta.params},
          ['Metric','Scenario','Reference','Difference'], comparisonMetrics.map(m =>
            [m.key,result.scenario.metrics[m.key],result.reference.metrics[m.key],result.delta[m.key]]))}>Export comparison CSV</button></div>
        <div className="analysis-scroll"><table><thead><tr><th>Measure</th><th>Scenario</th><th>Reference</th><th>Difference</th></tr></thead>
          <tbody>{comparisonMetrics.map(m => { const share = 'share' in m && m.share; const d = result.delta[m.key];
            return <tr key={m.key}><th scope="row">{m.label}</th><td>{fmt(result.scenario.metrics[m.key],share)}</td><td>{fmt(result.reference.metrics[m.key],share)}</td>
              <td>{d == null ? '—' : (d > 0 ? '+' : '') + fmt(share ? d*100 : d) + (share ? ' pp' : '')}</td></tr>;
          })}</tbody></table></div>
      </section>
    </>}
  </div>;
}

function Sensitivity({run}: {run: Run}) {
  const [param, setParam] = useState<SweepKey>('beta');
  const [values, setValues] = useState(inputs.beta.values);
  const [rows, setRows] = useState<SweepRow[]>([]);
  const [busy, setBusy] = useState(false), [error,setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function invalidate() { active.current?.abort(); setRows([]); setBusy(false); setError(''); }
  async function sweep() {
    invalidate();
    const parts = values.split(',').map(v=>v.trim()), samples = parts.map(Number);
    if (parts.some(v => !v) || !samples.every(Number.isFinite) || samples.length > 64) {
      setError('Enter 1–64 numbers separated by commas.'); return;
    }
    const ctrl = new AbortController(); active.current = ctrl; setBusy(true);
    try {
      const data = await api<{results:SweepRow[]}>('sensitivity',{base:run.meta.params,param,values:samples},ctrl.signal);
      if (!ctrl.signal.aborted) setRows(data.results);
    } catch (e) { if(!ctrl.signal.aborted) setError((e as Error).message); }
    finally { if(!ctrl.signal.aborted) setBusy(false); }
  }
  return <div className="analysis-stack"><form className="analysis-card analysis-controls" onSubmit={e => { e.preventDefault(); void sweep(); }}>
    <label>Vary parameter<select value={param} onChange={e=>{const k=e.target.value as SweepKey; invalidate();setParam(k);setValues(inputs[k].values);}}>
      {(Object.keys(inputs) as SweepKey[]).map(k=><option key={k} value={k} disabled={(k==='p'||k==='q')&&!run.meta.params.relapse || k==='c'&&!run.meta.params.nets}>{inputs[k].label}</option>)}
    </select></label>
    <label className="sweep-values">Values, separated by commas<input value={values} onChange={e=>{invalidate();setValues(e.target.value);}}/></label>
    <button className="analysis-primary" disabled={busy}>{busy ? 'Calculating…' : 'Run sweep'}</button>
    </form>
    {error && <p role="alert" className="analysis-error">{error}</p>}
    {rows.length===0 ? <p className="analysis-hint">{busy?'Calculating scenarios…':'Run the sweep to compare outcomes with all other settings held constant.'}</p> : <>
      <SweepFigure rows={rows} param={param} label={inputs[param].label} run={run}/>
      <section className="analysis-card"><div className="analysis-title"><h2>Sweep results</h2>
        <button onClick={()=>tableCSV('sensitivity.csv',run,{param},[param,...sweepMetrics.map(m=>m.key)],rows.map(r=>[r.value,...sweepMetrics.map(m=>r.metrics[m.key])]))}>Export sweep CSV</button></div>
        <div className="analysis-scroll"><table><thead><tr><th>{inputs[param].label}</th>{sweepMetrics.map(m=><th key={m.key}>{m.label}</th>)}</tr></thead>
          <tbody>{rows.map((r,i)=><tr key={i}><th scope="row">{r.value}</th>{sweepMetrics.map(m=><td key={m.key}>{fmt(r.metrics[m.key],m.share)}</td>)}</tr>)}</tbody></table></div>
      </section>
    </>}
  </div>;
}

const columns = {Population:['H','S','I','Rm','N','HM','IM','M'], Infections:['F','G','J','relapses'],
  'Births and deaths':['births_H','births_M','deaths_natural','deaths_malaria','deaths_M','cum_deaths']};
const names: Record<string,string> = {H:'Healthy',S:'Sick',I:'Immune',Rm:'Remission',N:'All people',HM:'Healthy mosquitoes',IM:'Infected mosquitoes',M:'All mosquitoes',F:'New human infections',G:'New mosquito infections',J:'Cumulative infections',relapses:'Relapses'};
function Results({run}: {run:Run}) {
  type Group = keyof typeof columns | 'All series';
  const [group,setGroup]=useState<Group>('Population'), [page,setPage]=useState(0);
  const [jump,setJump]=useState(''); const size=20, last=Math.floor((run.days.length-1)/size);
  const keys=group==='All series' ? Object.keys(run.series) : columns[group];
  return <section className="analysis-card"><div className="analysis-title"><h2>Daily results</h2>
    <label>Columns <select value={group} onChange={e=>setGroup(e.target.value as Group)}>{[...Object.keys(columns),'All series'].map(x=><option key={x}>{x}</option>)}</select></label></div>
    <div className="analysis-scroll" role="region" aria-label="Daily data table" tabIndex={0}><table><thead><tr><th>Day</th>{keys.map(k=><th key={k}>{names[k]??k.replaceAll('_',' ')}</th>)}</tr></thead>
      <tbody>{run.days.slice(page*size,(page+1)*size).map(d=><tr key={d}><th scope="row">{d}</th>{keys.map(k=><td key={k}>{fmt(run.series[k][d])}</td>)}</tr>)}</tbody></table></div>
    <div className="analysis-paging"><span>Days {page*size}–{Math.min((page+1)*size-1,run.days.length-1)} of {run.days.length-1}</span>
      <form onSubmit={e=>{e.preventDefault(); if(jump.trim() && Number.isInteger(+jump)) setPage(Math.max(0,Math.min(last, Math.floor(+jump/size))));}}><label>Go to day <input type="number" min="0" max={run.days.length-1} value={jump} onChange={e=>setJump(e.target.value)}/></label><button>Go</button></form>
      <button disabled={page===0} onClick={()=>setPage(n=>n-1)}>Previous</button><button disabled={page>=last} onClick={()=>setPage(n=>n+1)}>Next</button></div>
  </section>;
}

export function Analysis({view,run,presets,onComparison}: {view:'compare'|'sensitivity'|'results';params:Params;run:Run;presets:Preset[];onComparison?:OnComparison}) {
  const identity=JSON.stringify(run.meta.params);
  return <div className="analysis">{view==='compare' ? <Compare run={run} presets={presets} onComparison={onComparison}/> :
    view==='sensitivity' ? <Sensitivity key={identity} run={run}/> : <Results key={identity} run={run}/>}</div>;
}
