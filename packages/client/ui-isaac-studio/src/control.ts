/** Model-facing, explicitly authorized Isaac Studio scene and simulation commands. */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

const LOAD_POLL_MS = 750

function requiredText(value: string, label: string): string {
  const text = value.trim()
  if (text === '') throw new TypeError(`${label} must not be empty`)
  return text
}

function vec3(value: readonly number[] | undefined, label: string): number[] | undefined {
  if (value === undefined) return undefined
  if (value.length !== 3 || value.some(component => !Number.isFinite(component))) {
    throw new TypeError(`${label} must contain exactly three finite numbers`)
  }
  return [...value]
}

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
      : typeof payload.message === 'string'
        ? payload.message
        : typeof payload.text === 'string' ? payload.text : `${response.status} ${response.statusText}`
    throw new Error(detail)
  }
  return payload
}

async function studioToolText(
  upstream: URL,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<string> {
  const result = await studioJson(upstream, `/api/tool/${name}`, signal, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (typeof result.text !== 'string') throw new TypeError(`Isaac Studio tool ${name} returned no text result`)
  return result.text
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
 * Read structured scene truth together with the exact Three.js preview geometry.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param scene - Exact compiled scene name.
 * @param signal - Cancellation signal for both reads.
 * @returns A JSON document containing the scene.yaml summary and preview geometry.
 */
export async function inspectIsaacScene(upstream: URL, scene: string, signal: AbortSignal): Promise<string> {
  const normalizedScene = requiredText(scene, 'scene')
  const [truthText, preview] = await Promise.all([
    studioToolText(upstream, 'scene_describe', { scene: normalizedScene }, signal),
    studioJson(upstream, `/api/scene/${encodeURIComponent(normalizedScene)}`, signal),
  ])
  let truth: unknown = truthText
  try {
    truth = JSON.parse(truthText)
  } catch {
    // A future Studio may return a human-readable summary; preserve it verbatim.
  }
  return JSON.stringify({ scene: normalizedScene, truth, preview }, null, 2)
}

/**
 * Move one existing scene item through Studio's scene.yaml-constrained editor.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param input - Exact scene, instance, and replacement transform fields.
 * @param signal - Cancellation signal for the edit.
 * @returns Studio's build-backed edit result.
 */
export async function moveIsaacSceneItem(
  upstream: URL,
  input: {
    scene: string
    instanceId: string
    at?: readonly number[]
    rotDeg?: readonly number[]
    lookAt?: readonly number[]
  },
  signal: AbortSignal,
): Promise<string> {
  const at = vec3(input.at, 'at')
  const rotDeg = vec3(input.rotDeg, 'rot_deg')
  const lookAt = vec3(input.lookAt, 'look_at')
  if (at === undefined && rotDeg === undefined && lookAt === undefined) {
    throw new TypeError('scene move requires at, rot_deg, or look_at')
  }
  if (rotDeg !== undefined && lookAt !== undefined) {
    throw new TypeError('rot_deg and look_at are mutually exclusive')
  }
  return studioToolText(upstream, 'scene_move', {
    scene: requiredText(input.scene, 'scene'),
    instance_id: requiredText(input.instanceId, 'instance_id'),
    ...at === undefined ? {} : { at },
    ...rotDeg === undefined ? {} : { rot_deg: rotDeg },
    ...lookAt === undefined ? {} : { look_at: lookAt },
  }, signal)
}

/**
 * Change one declared parameter through Studio's range-checked scene editor.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param input - Exact scene item, parameter key, and scalar value.
 * @param signal - Cancellation signal for the edit.
 * @returns Studio's build-backed edit result.
 */
export async function setIsaacSceneParam(
  upstream: URL,
  input: { scene: string; instanceId: string; key: string; value: number | string | boolean },
  signal: AbortSignal,
): Promise<string> {
  return studioToolText(upstream, 'scene_set_param', {
    scene: requiredText(input.scene, 'scene'),
    instance_id: requiredText(input.instanceId, 'instance_id'),
    key: requiredText(input.key, 'key'),
    value: input.value,
  }, signal)
}

/**
 * Run Studio's deterministic geometry and generated-artifact checks.
 * @param upstream - Existing Isaac Studio HTTP origin.
 * @param scene - Exact scene name to validate.
 * @param signal - Cancellation signal for the check.
 * @returns Studio's unmodified validation report.
 */
export function checkIsaacScene(upstream: URL, scene: string, signal: AbortSignal): Promise<string> {
  return studioToolText(upstream, 'build_check', { scene: requiredText(scene, 'scene') }, signal)
}

/**
 * Register explicit simulation commands; arbitrary Studio writes remain unavailable.
 * @param ctx - Agent context that owns the tool registrations.
 * @param upstream - Existing Isaac Studio HTTP origin used by the commands.
 */
export function registerStudioTools(ctx: Context, upstream: URL): void {
  ctx.tools.register(defineTool({
    name: 'isaac_scene_inspect',
    description: 'Read authoritative scene.yaml-derived truth and matching Three.js preview geometry. Use before calculating any scene edit and again after editing to verify the result.',
    parameters: {
      scene: { type: 'string', required: true, description: 'Exact scene name from the connected Isaac Studio.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    isConcurrencySafe: () => true,
    execute: (args, exec) => inspectIsaacScene(upstream, args.scene, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'isaac_scene_move',
    description: 'Move or reorient one existing scene item in authoritative scene.yaml and rebuild the Three.js preview. Use only for an explicit user-requested scene truth change.',
    parameters: {
      scene: { type: 'string', required: true, description: 'Exact Studio scene name.' },
      instance_id: { type: 'string', required: true, description: 'Exact existing instance ID returned by isaac_scene_inspect.' },
      at: { type: 'array', items: { type: 'number' }, description: 'New center/world position [x, y, z] in metres.' },
      rot_deg: { type: 'array', items: { type: 'number' }, description: 'New RPY rotation [roll, pitch, yaw] in degrees; do not combine with look_at.' },
      look_at: { type: 'array', items: { type: 'number' }, description: 'New world point [x, y, z] for the item to face; do not combine with rot_deg.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    execute: (args, exec) => moveIsaacSceneItem(upstream, {
      scene: args.scene,
      instanceId: args.instance_id,
      ...args.at === undefined ? {} : { at: args.at },
      ...args.rot_deg === undefined ? {} : { rotDeg: args.rot_deg },
      ...args.look_at === undefined ? {} : { lookAt: args.look_at },
    }, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'isaac_scene_set_param',
    description: 'Change one declared scalar parameter of an existing scene item through Studio range validation, then rebuild the Three.js preview. Use only for an explicit user-requested scene truth change.',
    parameters: {
      scene: { type: 'string', required: true, description: 'Exact Studio scene name.' },
      instance_id: { type: 'string', required: true, description: 'Exact existing instance ID returned by isaac_scene_inspect.' },
      key: { type: 'string', required: true, description: 'Declared parameter key, such as length_m.' },
      value: {
        required: true,
        oneOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }],
        description: 'Replacement scalar value using its real JSON type.',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    execute: (args, exec) => setIsaacSceneParam(upstream, {
      scene: args.scene, instanceId: args.instance_id, key: args.key, value: args.value,
    }, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'isaac_scene_check',
    description: 'Run Studio geometry, deterministic-generation, artifact-freshness, stage-manifest, and graspability checks. Call after every scene truth edit before claiming completion.',
    parameters: {
      scene: { type: 'string', required: true, description: 'Exact Studio scene name.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    isConcurrencySafe: () => true,
    execute: (args, exec) => checkIsaacScene(upstream, args.scene, exec.signal),
  }))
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
