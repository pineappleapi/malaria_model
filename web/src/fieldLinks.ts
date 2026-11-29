import { useEffect, useState } from 'react'
import { api } from './api'
import { readNumber, type Draft } from './form'
import type { Defaults } from './types'

export type LinkValues = Defaults['resolved_defaults']
type Inputs = Pick<Defaults['params'], 'alpha' | 'e_itn'>
type Result = {key: string; values?: LinkValues; error?: string}

function validRate(value: number | undefined): value is number {
  return value !== undefined && value >= 0 && value <= 1
}

export function linkInputs(draft: Draft, defaults: Defaults): Inputs {
  const alpha = readNumber(draft.alpha), efficacy = readNumber(draft.e_itn)
  return {
    alpha: draft.gamma === null && validRate(alpha) ? alpha : defaults.params.alpha,
    e_itn: draft.nets && draft.e_untreated === null && validRate(efficacy) ? efficacy : defaults.params.e_itn,
  }
}

const inputKey = (inputs: Inputs) => new URLSearchParams({
  alpha: String(inputs.alpha), e_itn: String(inputs.e_itn),
}).toString()

export function previewLinks(draft: Draft, defaults: Defaults, signal: AbortSignal): Promise<LinkValues> {
  const key = inputKey(linkInputs(draft, defaults))
  return key === inputKey(defaults.params) ? Promise.resolve(defaults.resolved_defaults) :
    api<LinkValues>('linked-values?' + key, undefined, signal)
}

export function matchingLinks(expectedKey: string, response: Result | null, defaultKey: string, initial: LinkValues) {
  if (expectedKey === defaultKey) return {values: initial, pending: false}
  if (response?.key === expectedKey) return {values: response.values, pending: false, error: response.error}
  return {values: undefined, pending: true}
}

export function useFieldLinks(draft: Draft | null, defaults: Defaults | null) {
  const [reply, setReply] = useState<Result | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = draft && defaults ? inputKey(linkInputs(draft, defaults)) : ''
  const defaultKey = defaults ? inputKey(defaults.params) : ''
  useEffect(() => {
    if (key === defaultKey) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      api<LinkValues>('linked-values?' + key, undefined, controller.signal)
        .then(values => { if (!controller.signal.aborted) setReply({key, values}) })
        .catch(error => { if (!controller.signal.aborted) setReply({key, error: error.message}) })
    }, 100)
    return () => {window.clearTimeout(timeout); controller.abort()}
  }, [key, defaultKey, attempt])
  const status = defaults ? matchingLinks(key, reply, defaultKey, defaults.resolved_defaults) : {pending: false, values: undefined}
  const values = status.values && draft ? {
    gamma: validRate(readNumber(draft.alpha)) ? status.values.gamma : undefined,
    e_untreated: validRate(readNumber(draft.e_itn)) ? status.values.e_untreated : undefined,
  } : undefined
  return {...status, values, retry: () => { setReply(null); setAttempt(a => a + 1) }}
}

