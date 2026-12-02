import { useEffect, useId, useRef, useState } from 'react'
import type { Defaults, Field, SwitchKey } from '../types'
import { names, type Draft, type Errors } from '../form'
import { Icon } from './Icon'
import { spellOut } from '../format'
import './parameters.css'

export type DrawerMode = 'closed' | 'modal' | 'pinned'
interface Props {
  mode: DrawerMode; setMode: (mode: DrawerMode) => void; allowPin: boolean
  defaults: Defaults; draft: Draft; errors: Errors; warnings: string[]
  links?: Partial<Defaults['resolved_defaults']>
  linkError?: string; linksPending: boolean; retryLinks: () => void
  onChange: (key: Field, value: Draft[Field]) => void
  onRun: () => void; busy: boolean
}

const assumption = new Set<Field>(['q', 'h', 'c', 'u_itn', 'u_unt'])
const handout = new Set<Field>(['b', 'mu', 'alpha', 'gamma', 'kappa', 'beta', 'bm', 'dm', 'p',
  'bm_max', 'dm_max', 'net_type', 'e_itn', 'k', 'u_itn', 'u_unt', 'T'])
const extensionText: Record<SwitchKey, string> = {
  relapse: 'Remission and recurrent illness',
  seasonality: 'Annual mosquito cycle',
  nets: 'Coverage and purchase costs',
}
const groups: { title: string; fields: Field[]; when?: SwitchKey; advanced?: boolean }[] = [
  { title: 'Initial populations', fields: ['H0', 'S0', 'I0', 'Rm0', 'HM0', 'IM0'], advanced: true },
  { title: 'Human rates', fields: ['b', 'mu', 'alpha', 'gamma', 'kappa', 'beta'], advanced: true },
  { title: 'Mosquito rates', fields: ['bm', 'dm'], advanced: true },
  { title: 'Relapse settings', fields: ['q', 'p'], when: 'relapse' },
  { title: 'Seasonality settings', fields: ['phase_day', 'bm_max', 'dm_max'], when: 'seasonality' },
  { title: 'Bed-net settings', fields: ['net_type', 'c', 'e_itn', 'e_untreated'], when: 'nets' },
  { title: 'Net costs', fields: ['h', 'k', 'u_itn', 'u_unt'], when: 'nets' },
]
const advanced = groups.filter(group => group.advanced)

function ParameterField({ field, defaults, draft, errors, onChange, links }: {
  field: Field
} & Pick<Props, 'defaults' | 'draft' | 'errors' | 'onChange' | 'links'>) {
  const id = useId()
  const [help, setHelp] = useState(false)
  const meta = defaults.fields[field]
  const linked = meta.derived_from !== null && draft[field] === null
  const derived = field === 'gamma' || field === 'e_untreated' ? links?.[field] : undefined
  const value = linked ? (derived === undefined ? '' : Number(derived.toPrecision(12))) : String(draft[field] ?? '')
  const describe = [errors[field] && id + '-error', help && id + '-help', id + '-unit'].filter(Boolean).join(' ')
  return <div className="parameter-field">
    <div className="field-label">
      <label htmlFor={id}>{names[field]}</label>
      <button type="button" className="field-help" aria-label={'Help for ' + names[field]} title={spellOut(meta.help)}
        aria-expanded={help} onClick={() => setHelp(!help)}><Icon name="about" size={13}/></button>
    </div>
    {help && <p id={id + '-help'} className="field-hint">{spellOut(meta.help)}</p>}
    <div className="field-input">
      {meta.choices ?
        <select id={id} value={value} onChange={event => onChange(field, event.target.value)}
          aria-invalid={!!errors[field]} aria-describedby={describe}>
          {meta.choices.map(option => <option key={option} value={option}>
            {option === 'ITN' ? 'Insecticide-treated nets' : option === 'untreated' ? 'Untreated nets' : option}
          </option>)}
        </select> :
        <input id={id} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
          readOnly={linked} value={value} placeholder={linked ? 'Linked value…' : undefined} aria-invalid={!!errors[field]} aria-describedby={describe}
          onChange={event => onChange(field, event.target.value)} />}
      {meta.derived_from && <button className="lock-button" disabled={linked && derived === undefined} aria-label={(linked ? 'Unlock ' : 'Link ') + names[field]}
        title={linked ? 'Unlock to edit' : 'Use linked value'} onClick={() =>
          onChange(field, linked ? String(derived ?? '') : null)}><Icon name={linked ? 'lock' : 'unlock'} size={16}/></button>}
    </div>
    {field === 'c' && <input aria-label="Bed-net coverage slider" className="coverage-slider" type="range"
      min="0" max="1" step="0.01" value={Math.min(1, Math.max(0, Number(value) || 0))}
      onChange={e => onChange('c', e.target.value)} />}
    <small id={id + '-unit'}>{meta.unit}{assumption.has(field) ? ' · assumption' : ''}
      {handout.has(field) ? ' · handout default' : ''}
      {linked ? ' · linked to ' + (field === 'gamma' ? 'α' : 'insecticide-treated net efficacy') : ''}</small>
    {errors[field] && <span id={id + '-error'} className="field-error">{errors[field]}</span>}
  </div>
}

type GroupProps = Pick<Props, 'draft' | 'defaults' | 'onChange' | 'errors' | 'links'>

function FieldGroup({ group, ...props }: { group: typeof groups[number] } & GroupProps) {
  const [expanded, setExpanded] = useState(true)
  const invalid = group.fields.some(key => !!props.errors[key])
  return <details className="field-group" open={expanded || invalid}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{group.title}<Icon name="chevron" size={16}/></summary>
    <div className="parameter-fields">{group.fields.map(field =>
      <ParameterField key={field} field={field} {...props} />)}</div>
  </details>
}

// Rates and starting populations default to the handout values from the API, so they start collapsed.
function AdvancedGroup(props: GroupProps) {
  const [expanded, setExpanded] = useState(false)
  const invalid = advanced.some(group => group.fields.some(key => !!props.errors[key]))
  return <details className="field-group advanced-group" open={expanded || invalid}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><span>Advanced<small>Starting populations and rates · handout defaults</small></span><Icon name="chevron" size={16}/></summary>
    {advanced.map(group => <section key={group.title} className="advanced-section"><h4>{group.title}</h4>
      <div className="parameter-fields">{group.fields.map(field => <ParameterField key={field} field={field} {...props} />)}</div>
    </section>)}
  </details>
}

export function Parameters({ mode, setMode, allowPin, defaults, draft, onChange, warnings, errors, busy, onRun,
  links, linkError, linksPending, retryLinks }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const close = () => setMode('closed')
  useEffect(() => {
    const dialog = modal.current
    if (mode === 'modal') dialog?.showModal()
    return () => dialog?.close()
  }, [mode])
  if (mode === 'closed') return null
  const errorCount = Object.keys(errors).length
  const content = <>
    <header className="drawer-heading"><div><span className="overline">Scenario inputs</span><h2 id="parameters-title">Parameters</h2></div>
      <div className="icon-actions">{allowPin && <button className="icon-button" title={mode === 'pinned' ? 'Unpin panel' : 'Pin panel'}
        aria-label={mode === 'pinned' ? 'Unpin panel' : 'Pin panel'} onClick={() => setMode(mode === 'pinned' ? 'modal' : 'pinned')}>
        <Icon name="pin"/></button>}
      <button className="icon-button" onClick={close} aria-label="Close parameters"><Icon name="close"/></button></div>
    </header>
    <div className="drawer-body">
      <h3>Model extensions</h3>
      <div className="extension-switches">{(Object.keys(extensionText) as SwitchKey[]).map(key =>
        <label key={key} className="extension-switch">
          <span><b>{names[key]}</b><small>{extensionText[key]}</small></span>
          <input type="checkbox" role="switch" aria-label={names[key]} checked={draft[key] === true}
            onChange={event => onChange(key, event.target.checked)}/>
          <span className="switch-track" aria-hidden="true"/>
        </label>)}</div>
      <h3>Run settings</h3>
      <div className="parameter-fields run-settings">
        <ParameterField field="T" {...{ defaults, draft, onChange, errors, links }}/>
        {(Number(draft.dt) !== 1 || errors.dt) && <div>
          <ParameterField field="dt" {...{ defaults, draft, onChange, errors, links }}/>
          <span className="nondefault-chip">Non-default time step</span></div>}
      </div>
      {groups.filter(group => group.when && draft[group.when]).map(group =>
        <FieldGroup key={group.title} group={group} {...{ defaults, draft, onChange, errors, links }}/>)}
      <AdvancedGroup {...{ defaults, draft, onChange, errors, links }}/>
      {warnings.length > 0 && <div className="form-advisories"><h3><Icon name="alert" size={15}/>Input notes</h3>
        {warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
      {errorCount > 0 && <p className="field-error" role="alert">Check {errorCount} {errorCount === 1 ? 'input' : 'inputs'} before running.</p>}
    </div>
    <div className="drawer-footer">
      {linksPending && <p className="drawer-status" role="status">Updating linked values…</p>}
      {linkError && <div className="drawer-status" role="alert">Could not update linked values. <button className="text-button" onClick={retryLinks}>Retry</button></div>}
      <button className="primary" disabled={busy || errorCount > 0}
      onClick={() => { if (mode === 'modal') close(); onRun() }}><Icon name="play" size={15}/>Run simulation</button></div>
  </>
  return mode === 'pinned' ? <aside className="parameter-drawer pinned" aria-labelledby="parameters-title">{content}</aside> :
    <dialog ref={modal} aria-labelledby="parameters-title" className="parameter-drawer modal"
      onCancel={close} onClick={event => { if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
      } }}>{content}</dialog>
}
