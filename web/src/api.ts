export class ApiError extends Error {
  constructor(message: string, readonly fields: Record<string, string> = {}) {
    super(message)
  }
}

export async function request(path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ApiError('Cannot reach the simulation engine. Check the local server and try again.')
  }
  if (response.ok) return response
  const payload = await response.json().catch(() => ({}))
  if (Array.isArray(payload.detail)) {
    const entries = payload.detail.map((issue: {loc?: (string | number)[]; msg: string}) =>
      [String(issue.loc?.at(-1) ?? ''), issue.msg.replace(/^Value error, /, '')])
    throw new ApiError(entries.map(([, msg]: string[]) => msg).join(' '), Object.fromEntries(entries))
  }
  throw new ApiError(typeof payload.detail === 'string' ? payload.detail :
    'The simulation engine could not finish the request (HTTP ' + response.status + ').')
}

export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return (await request(path, body, signal)).json()
}

export function download(blob: Blob, filename: string) {
  // Excel uses the byte-order mark to detect UTF-8 when a CSV is opened directly.
  const file = filename.toLowerCase().endsWith('.csv')
    ? new Blob(['\uFEFF', blob], { type: 'text/csv;charset=utf-8' }) : blob
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
