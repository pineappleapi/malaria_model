import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, download, request } from './api'
import { spellOut } from './format'
import { importScenario, makeDraft, sameParams, validate, type Draft, type Errors } from './form'
import { previewLinks, useFieldLinks } from './fieldLinks'
import type { Defaults, Field, Preset, Run } from './types'
import { Icon, type IconName } from './components/Icon'
import { Parameters, type DrawerMode } from './components/Parameters'
import { Playback, usePlayback, type Marker } from './components/Playback'
import { About, Summary } from './components/RunOverview'
import { Bento } from './components/Bento'
import { RunChart } from './components/RunChart'
import { PopulationCanvas } from './components/PopulationCanvas'
import { Analysis } from './components/Analysis'

const pages = {
  simulate: {label: 'Simulate', title: 'Village simulation', description: 'Watch malaria pass between people and mosquitoes, one day at a time.'},
  compare: {label: 'Compare', title: 'Scenario comparison', description: 'Measure how the active run differs from a reference scenario.'},
  sensitivity: {label: 'Sensitivity', title: 'Sensitivity analysis', description: 'Explore the effect of changing one model parameter at a time.'},
  results: {label: 'Results table', title: 'Results table', description: 'Inspect daily stocks, flows and numerical diagnostics.'},
  about: {label: 'About model', title: 'About the model', description: 'How to read the simulator, numerical notes and project information.'},
} as const
type Page = keyof typeof pages
const currentPage = (): Page => {
  const hash = window.location.hash.slice(1)
  return Object.hasOwn(pages, hash) ? hash as Page : 'simulate'
}
const simulationRoute = 'simulate?check_convergence=true'

function Navigation({ page, engine, onNavigate }: {page: Page; engine?: string; onNavigate: () => void}) {
  return <>
    <div className="brand"><img src="/mark.svg" width="39" height="39" alt=""/><div><strong>Malaria Lab</strong><small>Transmission simulator</small></div></div>
    <nav aria-label="Workspace"><span className="nav-label">Workspace</span>
      {(Object.keys(pages) as Page[]).map(key =>
        <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined}
          title={pages[key].label} onClick={onNavigate}><Icon name={key as IconName} size={19}/><span>{pages[key].label}</span></a>)}
    </nav>
    <div className="engine-label"><span className="engine-icon"><Icon name="code" size={17}/></span>
      <div><strong>Python engine</strong><small title={engine}>{engine ? 'Build ' + engine : 'Connecting…'}</small></div></div>
  </>
}

export function App() {
  const [page, setPage] = useState<Page>(currentPage)
  const [defaults, setDefaults] = useState<Defaults | null>(null)
  const [presets, setPresets] = useState<Preset[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [presetId, setPresetId] = useState('basic_200')
  const [run, setRun] = useState<Run | null>(null)
  const [comparison, setComparison] = useState<{cost_per_infection_averted: number | null; referenceLabel: string} | null>(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [serverFields, setServerFields] = useState<Errors>({})
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<DrawerMode>('closed')
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1280px)').matches)
  const [menu, setMenu] = useState(false)
  const navDialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const filesMenu = useRef<HTMLDetailsElement>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const fileRequest = useRef<AbortController | null>(null)
  const playback = usePlayback(run)
  const links = useFieldLinks(draft, defaults)
  const {gamma, e_untreated} = links.values ?? {}
  const checked = useMemo(() => draft && defaults ? validate(draft, defaults, {gamma, e_untreated}) : null,
    [draft, defaults, gamma, e_untreated])
  const errors = useMemo(() => ({ ...checked?.errors, ...serverFields }), [checked, serverFields])
  const invalid = Object.keys(errors).length > 0
  const awaitingLinks = links.pending || !!links.error
  const preset = presets.find(p => p.id === presetId)
  const modified = !!preset && !!checked && (!sameParams(preset.params, checked.params) || invalid)
  const stale = !!run && !!checked && (!sameParams(run.meta.params, checked.params) || invalid)
  const displayMode = mode === 'pinned' && !wide ? 'modal' : mode
  const { setDay, setPlaying } = playback

  useEffect(() => {
    const change = () => { setPage(currentPage()); setPlaying(false); setMenu(false) }
    window.addEventListener('hashchange', change)
    const query = matchMedia('(min-width: 1280px)')
    const widthChanged = () => setWide(query.matches)
    query.addEventListener('change', widthChanged)
    return () => { window.removeEventListener('hashchange', change); query.removeEventListener('change', widthChanged) }
  }, [setPlaying])

  useEffect(() => {
    const dialog = navDialog.current
    if (menu) dialog?.showModal()
    return () => dialog?.close()
  }, [menu])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const details = filesMenu.current
      if (details?.open && !details.contains(event.target as Node)) details.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    async function start() {
      const [catalog, options] = await Promise.all([
        api<Defaults>('defaults', undefined, controller.signal),
        api<Preset[]>('presets', undefined, controller.signal),
      ])
      const initial = options.find(p => p.id === 'basic_200') ?? options[0]
      const input = initial?.params ?? catalog.params
      const initialRun = await api<Run>(simulationRoute, input, controller.signal)
      if (controller.signal.aborted) return
      setDefaults(catalog); setPresets(options.map(p => ({ ...p, label: spellOut(p.label) }))); setDraft(makeDraft(input)); setPresetId(initial?.id ?? '')
      setRun(initialRun); setDay(initialRun.days.at(-1) ?? 0)
    }
    start().catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { controller.abort(); activeRequest.current?.abort(); fileRequest.current?.abort() }
  }, [retry, setDay])

  function cancelPendingRun() {
    fileRequest.current?.abort()
    activeRequest.current?.abort()
    activeRequest.current = null
    setRunning(false); setPlaying(false); setError(''); setServerFields({})
  }
  function edit(key: Field, value: Draft[Field]) {
    cancelPendingRun()
    setDraft(d => d && ({ ...d, [key]: value }))
  }
  function choosePreset(id: string) {
    const next = presets.find(p => p.id === id)
    if (!next) return
    cancelPendingRun(); setPresetId(id); setDraft(makeDraft(next.params))
  }
  const execute = useCallback(async () => {
    if (!checked || invalid || running || awaitingLinks) return
    fileRequest.current?.abort()
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    setRunning(true); setPlaying(false); setError(''); setServerFields({})
    try {
      const data = await api<Run>(simulationRoute, checked.params, controller.signal)
      if (controller.signal.aborted) return
      window.history.replaceState(null, '', '#simulate')
      setPage('simulate'); setRun(data); setComparison(null); setDay(0); setPlaying(true)
      document.getElementById('workspace-main')?.focus({preventScroll: true})
    } catch (e) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : 'The simulation failed.')
      if (e instanceof ApiError && defaults) {
        const issues = Object.fromEntries(Object.entries(e.fields).filter(([key]) => Object.hasOwn(defaults.fields, key)))
        setServerFields(issues)
        if (Object.keys(issues).length) setMode('modal')
      }
    } finally {
      if (!controller.signal.aborted) { setRunning(false); activeRequest.current = null }
    }
  }, [checked, defaults, invalid, running, awaitingLinks, setDay, setPlaying])

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const element = event.target as HTMLElement
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || menu || displayMode === 'modal' ||
          element.closest('input, select, textarea, button, a, summary, [contenteditable="true"]')) return
      if (event.key.toLowerCase() === 'r') { event.preventDefault(); void execute() }
      else if (page === 'simulate' && run && !running) {
        if (event.code === 'Space') { event.preventDefault(); playback.toggle() }
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault(); playback.seek(playback.day + (event.key === 'ArrowRight' ? 1 : -1))
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [page, run, running, playback, execute, displayMode, menu])

  function closeFiles() { if (filesMenu.current) filesMenu.current.open = false }
  async function exportCsv() {
    closeFiles()
    if (!run || exporting) return
    setExporting(true); setError('')
    try {
      const response = await request('export/csv', run.meta.params)
      const filename = /filename="([\w.-]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1]
      download(await response.blob(), filename ?? 'daily-results.csv')
    } catch (e) { setError(e instanceof Error ? e.message : 'CSV export failed.') }
    finally { setExporting(false) }
  }
  function save() {
    closeFiles()
    if (!checked || invalid || awaitingLinks) return
    const scenario = { schema_version: 1, engine_version: run?.meta.engine_version,
      exported_at: new Date().toISOString(), params: checked.params }
    download(new Blob([JSON.stringify(scenario, null, 2)], {type: 'application/json'}), 'malaria-scenario.json')
  }
  async function load(file: File) {
    if (!defaults) return
    fileRequest.current?.abort()
    const controller = new AbortController()
    fileRequest.current = controller
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a scenario JSON file smaller than 1 MB.')
      const imported = importScenario(await file.text(), defaults)
      const values = await previewLinks(imported, defaults, controller.signal)
      if (controller.signal.aborted) return
      const { params, errors: issues } = validate(imported, defaults, values)
      const issue = Object.values(issues)[0]
      if (issue) throw new Error(issue)
      cancelPendingRun(); setDraft(imported); setPresetId(presets.find(p => sameParams(p.params, params))?.id ?? '')
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load the scenario.') }
  }
  const scenarioName = run && (presets.find(p => sameParams(p.params, run.meta.params))?.label ?? 'Custom scenario')
  const numericalWarning = run && (run.metrics.clip_mass > 0.5 || run.warnings.some(w => w.startsWith('Time-step sensitivity:')))
  const markers = useMemo<Marker[]>(() => {
    if (!run) return []
    const { params } = run.meta
    const list: Marker[] = [{ day: run.metrics.peak_day, label: 'Sickness peak, day ' + run.metrics.peak_day, kind: 'peak' }]
    if (params.seasonality) for (let d = ((params.phase_day % 365) + 365) % 365; d <= params.T; d += 365)
      list.push({ day: d, label: 'Mosquito season peak, day ' + d, kind: 'season' })
    return list
  }, [run])

  return <div className="app-shell">
    <a className="skip-link" href="#workspace-main" onClick={e => {e.preventDefault(); document.getElementById('workspace-main')?.focus()}}>Skip to workspace</a>
    <aside className="sidebar"><Navigation page={page} engine={run?.meta.engine_version} onNavigate={() => {}}/></aside>
    {menu && <dialog ref={navDialog} className="mobile-nav" aria-label="Workspace navigation"
      onCancel={() => setMenu(false)}><button className="icon-button mobile-close" aria-label="Close navigation" onClick={() => setMenu(false)}><Icon name="close"/></button>
      <Navigation page={page} engine={run?.meta.engine_version} onNavigate={() => setMenu(false)}/></dialog>}
    <div className="workstation">
      <header className="workspace-bar">
        <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMenu(true)}><Icon name="menu"/></button>
        <div className="scenario-picker"><label htmlFor="scenario">Scenario preset</label>
          <select id="scenario" value={presetId} disabled={!defaults} onChange={e => choosePreset(e.target.value)}>
            {(!presets.length || !presetId) && <option value={presets.length ? '' : 'basic_200'}>{presets.length ? 'Custom scenario' : 'Loading scenarios…'}</option>}
            {presets.map(p => <option key={p.id} value={p.id}>{p.label}{modified && p.id === presetId ? ' · Modified' : ''}</option>)}
          </select></div>
        <div className="toolbar-actions">
          <button className="button parameters-button" aria-label="Parameters" disabled={!draft} aria-expanded={mode !== 'closed'}
            onClick={() => setMode(mode === 'closed' ? 'modal' : 'closed')}><Icon name="sliders" size={16}/><span>Parameters</span></button>
          <details className="files-menu" ref={filesMenu} onBlur={e => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) closeFiles()
          }} onKeyDown={e => { if (e.key === 'Escape') {closeFiles(); filesMenu.current?.querySelector('summary')?.focus()} }}>
            <summary className="button" aria-label="Files"><Icon name="download" size={16}/><span>Files</span><Icon name="chevron" size={13}/></summary>
            <div className="file-options">
              <button disabled={!run || exporting} onClick={exportCsv}>Export CSV</button>
              <button disabled={!checked || invalid || awaitingLinks} onClick={save}>Save scenario</button>
              <button disabled={!defaults} onClick={() => {closeFiles(); fileInput.current?.click()}}>Load scenario</button>
            </div>
          </details>
          <input ref={fileInput} type="file" aria-label="Scenario JSON file" accept=".json,application/json" hidden
            onChange={e => {const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file)}}/>
          <button className="primary run-button" disabled={running || !checked || invalid || awaitingLinks} onClick={execute} aria-label="Run">
            <Icon name="play" size={14}/>{running ? 'Running…' : 'Run'}</button>
        </div>
      </header>
      <div className={'workspace-layout' + (displayMode === 'pinned' ? ' with-drawer' : '')}>
        {defaults && draft && checked && <Parameters mode={displayMode} allowPin={wide} setMode={setMode} defaults={defaults}
          draft={draft} onChange={edit} errors={errors} warnings={checked.warnings} onRun={execute} busy={running || awaitingLinks}
          links={links.values} linksPending={links.pending} linkError={links.error} retryLinks={links.retry}/>}
        <main className="main" id="workspace-main" tabIndex={-1}>
          <header className="page-heading">
            <div><h1>{pages[page].title}</h1><p>{pages[page].description}</p></div>
            {run && page === 'simulate' && <span className="run-badge"><span className={playback.playing ? 'pulse-dot active' : 'pulse-dot'}/>
              {running ? 'Computing' : playback.playing ? 'Playing' : playback.day === playback.end ? 'Run complete' : 'Paused'}</span>}
          </header>
          {error && <div className="alert-box" role="alert"><Icon name="alert"/><span>{error}</span>
            {!defaults && <button className="button" onClick={() => setRetry(r => r + 1)}>Retry connection</button>}</div>}
          {links.error && <div className="alert-box" role="alert"><span>Linked values could not be loaded. {links.error}</span>
            <button className="button" onClick={links.retry}>Retry linked values</button></div>}
          {stale && <div className="pending-banner" role="status"><Icon name="sliders" size={16}/>
            <span>{invalid ? 'Check the highlighted parameters.' : 'Run to apply the selected parameters.'} Results shown for {scenarioName}.</span></div>}
          {loading && <div className="card loading-panel" role="status"><Icon name="layers"/>Loading the simulation workspace…</div>}
          {page === 'about' ? <About run={run}/> : !run ? null : page !== 'simulate' ?
            <Analysis view={page} params={run.meta.params} run={run} presets={presets} onComparison={setComparison}/> :
            <>
              <div className="playback-context"><span><Icon name="layers" size={15}/>{scenarioName}</span>
                {numericalWarning && <a className="numerical-warning" href="#about"><Icon name="alert" size={12}/>Numerical note</a>}</div>
              <Playback playback={playback} markers={markers}/>
              <PopulationCanvas run={run} day={playback.day}/>
              <Bento run={run} day={playback.day} onSeek={playback.seek}/>
              <div className="chart-grid">
                <RunChart run={run} day={playback.day} kind="human"/>
                <RunChart run={run} day={playback.day} kind="mosquito"/>
                <RunChart run={run} day={playback.day} kind="incidence"/>
              </div>
              {playback.day === playback.end && <Summary run={run} comparison={comparison}/>}
            </>}
        </main>
      </div>
    </div>
  </div>
}
