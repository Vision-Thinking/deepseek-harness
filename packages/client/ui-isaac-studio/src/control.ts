/** Model-facing, explicitly authorized Isaac Studio load and reset commands. */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

const LOAD_POLL_MS = 750

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Isaac Studio returned an invalid JSON object')
  }
  return value as Record<string, unknown>
}

async function studioJson(
  upstream: URL,
  path: string,
  signal: AbortSignal,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  const target = new URL(path.replace(/^\/+/, ''), upstream)
  const headers = new Headers(init?.headers)
  if (!headers.has('accept')) headers.set('accept', 'application/json')
  const response = await fetch(target, {
    ...init,
    signal,
    headers,
  })
  const payload = object(await response.json().catch(() => ({})))
  if (!response.ok || payload.ok === false) {
    const detail = typeof payload.reason === 'string'
      ? payload.reason
      : typeof payload.message === 'string' ? payload.message : `${response.status} ${response.statusText}`
    throw new Error(detail)
  }
  return payload
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason instanceof Error ? signal.reason : new Error('Isaac Studio command aborted'))
    }, { once: true })
  })
}

/**
 * Load one compiled scene and wait for Studio to confirm the same load ID.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param scene - Exact compiled scene name.
 * @param signal - Cancellation signal for the request and status polling.
 * @param pollMs - Delay between load-status requests.
 * @returns Studio's completion message, or a stable fallback message.
 * @throws When Studio rejects the load, returns invalid JSON, changes operation ID, or the signal aborts.
 */
export async function loadIsaacScene(
  upstream: URL,
  scene: string,
  signal: AbortSignal,
  pollMs = LOAD_POLL_MS,
): Promise<string> {
  const started = await studioJson(upstream, '/api/load', signal, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scene }),
  })
  const loadId = started.load_id
  if (typeof loadId !== 'string' || loadId === '') throw new Error('Isaac Studio did not return a load ID')
  for (;;) {
    await delay(pollMs, signal)
    const status = await studioJson(upstream, '/api/load', signal)
    if (status.load_id !== loadId) throw new Error('Isaac Studio load status switched to another operation')
    if (status.active === true) continue
    if (status.ok !== true) {
      throw new Error(typeof status.message === 'string' ? status.message : 'Isaac Sim load failed')
    }
    return typeof status.message === 'string' ? status.message : `Isaac Sim loaded ${scene}`
  }
}

/**
 * Reset the running stage to the initial state from its most recent load.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param signal - Cancellation signal for the reset request.
 * @returns Studio's reset message, or a stable fallback message.
 * @throws When Studio rejects the reset, returns invalid JSON, or the signal aborts.
 */
export async function resetIsaacScene(upstream: URL, signal: AbortSignal): Promise<string> {
  const result = await studioJson(upstream, '/api/reset', signal, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  return typeof result.message === 'string' ? result.message : 'Isaac Sim scene reset to its loaded initial state'
}

/**
 * Register explicit simulation commands; arbitrary Studio writes remain unavailable.
 * @param ctx - Agent context that owns the tool registrations.
 * @param upstream - Existing Isaac Studio HTTP origin used by both tools.
 */
export function registerStudioTools(ctx: Context, upstream: URL): void {
  ctx.tools.register(defineTool({
    name: 'isaac_sim_load',
    description: 'Load a compiled Three.js-previewed Studio scene into Isaac Sim. Use only when the user explicitly asks to load or synchronize the simulation.',
    parameters: {
      scene: { type: 'string', required: true, description: 'Exact scene name from the connected Isaac Studio.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    timeoutMs: 15 * 60_000,
    execute: (args, exec) => loadIsaacScene(upstream, args.scene, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'isaac_sim_reset',
    description: 'Reset the running Isaac Sim stage to the initial state from its most recent load. Use only when the user explicitly asks to reset it.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    timeoutMs: 60_000,
    execute: (_args, exec) => resetIsaacScene(upstream, exec.signal),
  }))
}
