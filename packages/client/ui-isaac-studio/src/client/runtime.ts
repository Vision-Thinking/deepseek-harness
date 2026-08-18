/** React-free polling and command runtime for the Studio browser view. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  IsaacStudioState, StudioCameraStream, StudioDevice, StudioLoadStatus, StudioScene,
} from './types.ts'

const API_PREFIX = '/isaac-studio'
const POLL_INTERVAL_MS = 2_500
const LOAD_POLL_INTERVAL_MS = 750

const EMPTY_LOAD: StudioLoadStatus = {
  enabled: false, active: false, phase: 'unavailable', scene: null,
  loadId: null, ok: null, message: null,
}

const INITIAL: IsaacStudioState = {
  status: 'loading', error: null, scenes: [], activeScene: null, scene: null,
  cameras: [], devices: [], runningScenes: [], load: EMPTY_LOAD,
  operation: 'idle', operationError: null, operationResult: null,
  reloadRequired: false, updatedAt: null,
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function sceneNames(value: unknown): readonly string[] {
  const root = record(value)
  if (root === null) return []
  const direct = strings(root.scenes)
  if (direct.length > 0) return direct
  const entries = Array.isArray(root.scenes) ? root.scenes : []
  return entries.flatMap((entry) => {
    const row = record(entry)
    const name = row?.name ?? row?.id
    return typeof name === 'string' ? [name] : []
  })
}

function runningSceneNames(value: unknown): readonly string[] {
  const root = record(value)
  if (!Array.isArray(root?.scenes)) return []
  return root.scenes.flatMap((entry) => {
    const row = record(entry)
    return typeof row?.scene === 'string' && row.scene !== '' ? [row.scene] : []
  })
}

function activeSceneName(value: unknown): string | null {
  const root = record(value)
  if (root === null) return null
  for (const candidate of [root.scene, root.active_scene, root.activeScene]) {
    if (typeof candidate === 'string' && candidate !== '') return candidate
    const nested = record(candidate)
    if (typeof nested?.name === 'string') return nested.name
  }
  return runningSceneNames(value)[0] ?? null
}

function cameraStreams(value: unknown): readonly StudioCameraStream[] {
  const root = record(value)
  const source = Array.isArray(value) ? value : Array.isArray(root?.cameras) ? root.cameras : []
  return source.flatMap((entry, index) => {
    if (typeof entry === 'string') return [{ key: entry, label: entry.split('/').at(-1) ?? entry }]
    const row = record(entry)
    const key = row?.key ?? row?.id ?? row?.name ?? row?.topic
    if (typeof key !== 'string') return []
    const label = typeof row?.label === 'string' ? row.label : key.split('/').at(-1) ?? `Camera ${index + 1}`
    return [{ key, label }]
  })
}

function devices(value: unknown): readonly StudioDevice[] {
  const root = record(value)
  if (root === null) return []
  const source = Array.isArray(root.devices)
    ? root.devices
    : record(root.devices) === null ? [] : Object.entries(record(root.devices) ?? {})
      .map(([id, device]) => ({ id, ...record(device) }))
  return source.flatMap((entry, index) => {
    const row = record(entry)
    if (row === null) return []
    const id = typeof row.id === 'string' ? row.id : `device-${index + 1}`
    const label = typeof row.label === 'string'
      ? row.label
      : typeof row.name === 'string'
        ? row.name
        : typeof row.class === 'string' ? `${row.class} · ${id}` : id
    const rawStatus = row.status ?? row.state ?? row.ok
    const signalRows = Object.values(record(row.signals) ?? {}).map(signal => record(signal))
    const status = typeof rawStatus === 'string'
      ? rawStatus
      : rawStatus === true
        ? 'online'
        : rawStatus === false
          ? 'error'
          : signalRows.length > 0 && signalRows.every(signal => signal?.stale === false)
            ? 'online'
            : signalRows.some(signal => signal?.stale === true) ? 'stale' : 'unknown'
    return [{ id, label, status }]
  })
}

function studioScene(value: unknown): StudioScene {
  const root = record(value)
  if (root === null || typeof root.scene !== 'string') throw new TypeError('invalid Studio scene payload')
  if (root.ok === false) throw new Error(typeof root.reason === 'string' ? root.reason : 'Studio scene compilation failed')
  const bounds = record(root.bounds)
  return {
    scene: root.scene,
    ...(typeof root.description === 'string' ? { description: root.description } : {}),
    shapes: Array.isArray(root.shapes) ? root.shapes as StudioScene['shapes'] : [],
    meshes: Array.isArray(root.meshes) ? root.meshes as StudioScene['meshes'] : [],
    cameras: Array.isArray(root.cameras) ? root.cameras as StudioScene['cameras'] : [],
    rigs: Array.isArray(root.rigs) ? root.rigs as StudioScene['rigs'] : [],
    ...(bounds === null ? {} : { bounds }),
  }
}

function loadStatus(value: unknown): StudioLoadStatus {
  const root = record(value)
  if (root === null) return EMPTY_LOAD
  return {
    enabled: root.enabled === true,
    active: root.active === true,
    phase: typeof root.phase === 'string' ? root.phase : 'unknown',
    scene: typeof root.scene === 'string' ? root.scene : null,
    loadId: typeof root.load_id === 'string' ? root.load_id : null,
    ok: typeof root.ok === 'boolean' ? root.ok : null,
    message: typeof root.message === 'string' ? root.message : null,
  }
}

function payloadReason(value: unknown, fallback: string): string {
  const root = record(value)
  return typeof root?.reason === 'string'
    ? root.reason
    : typeof root?.message === 'string' ? root.message : fallback
}

async function jsonRequest(url: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
  const headers = new Headers(init?.headers)
  if (!headers.has('accept')) headers.set('accept', 'application/json')
  const response = await fetch(url, {
    ...init,
    signal,
    headers,
  })
  const payload: unknown = await response.json().catch((): unknown => null)
  if (!response.ok) throw new Error(payloadReason(payload, `${response.status} ${response.statusText}`))
  return payload
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  })
}

function sceneFingerprint(scene: StudioScene | null): string | null {
  return scene === null ? null : JSON.stringify(scene)
}

/** Lifecycle-owned Studio data source shared by every session-bound view entry. */
export class IsaacStudioRuntime {
  /** Observable Studio state consumed through the slot hook adapter. */
  readonly store: SnapshotStore<IsaacStudioState> = createSnapshotStore(INITIAL, { flush: 'raf' })
  private controller: AbortController | null = null
  private operationController: AbortController | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private fingerprint: string | null = null

  /**
   * Begin polling, replacing any prior poll generation.
   * @returns A function that stops this poll generation and its active requests.
   */
  start(): () => void {
    this.stop()
    const generation = ++this.generation
    const tick = async (): Promise<void> => {
      await this.refresh(generation)
      if (generation === this.generation) this.timer = setTimeout(() => { void tick() }, POLL_INTERVAL_MS)
    }
    void tick()
    return () => { this.stop() }
  }

  /**
   * Refresh compiled truth, runtime telemetry, streams, and loader state.
   * @param expectedGeneration - Poll generation allowed to publish the response.
   */
  async refresh(expectedGeneration = this.generation): Promise<void> {
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    try {
      const [scenesPayload, runPayload, camerasPayload, loadPayload] = await Promise.all([
        jsonRequest(`${API_PREFIX}/api/scenes`, controller.signal),
        jsonRequest(`${API_PREFIX}/api/run/state`, controller.signal),
        jsonRequest(`${API_PREFIX}/api/run/cameras`, controller.signal),
        jsonRequest(`${API_PREFIX}/api/load`, controller.signal),
      ])
      if (expectedGeneration !== this.generation) return
      const scenes = sceneNames(scenesPayload)
      const activeScene = activeSceneName(runPayload) ?? scenes[0] ?? null
      const scene = activeScene === null
        ? null
        : studioScene(await jsonRequest(
          `${API_PREFIX}/api/scene/${encodeURIComponent(activeScene)}`,
          controller.signal,
        ))
      if (expectedGeneration !== this.generation) return
      const previous = this.store.getSnapshot()
      const nextFingerprint = sceneFingerprint(scene)
      const truthChanged = this.fingerprint !== null
        && nextFingerprint !== null
        && scene?.scene === previous.scene?.scene
        && nextFingerprint !== this.fingerprint
      this.fingerprint = nextFingerprint
      const runningScenes = runningSceneNames(runPayload)
      const load = loadStatus(loadPayload)
      const completedNewLoad = load.ok === true
        && !load.active
        && load.scene === activeScene
        && load.loadId !== null
        && load.loadId !== previous.load.loadId
      this.store.set({
        ...previous,
        status: 'online', error: null, scenes, activeScene, scene,
        cameras: cameraStreams(camerasPayload), devices: devices(runPayload),
        runningScenes, load,
        reloadRequired: completedNewLoad
          ? false
          : previous.reloadRequired || truthChanged || (activeScene !== null && !runningScenes.includes(activeScene)),
        updatedAt: Date.now(),
      })
    } catch (error) {
      if (controller.signal.aborted || expectedGeneration !== this.generation) return
      this.store.set({
        ...this.store.getSnapshot(), status: 'offline',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Rebuild Isaac Sim from the currently displayed compiled scene and await its load ID. */
  async loadScene(): Promise<void> {
    const scene = this.store.getSnapshot().activeScene
    if (scene === null) return
    const controller = this.beginOperation('loading')
    try {
      const started = await jsonRequest(`${API_PREFIX}/api/load`, controller.signal, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scene }),
      })
      const loadId = record(started)?.load_id
      if (typeof loadId !== 'string' || loadId === '') throw new Error('Studio did not return a load ID')
      for (;;) {
        await delay(LOAD_POLL_INTERVAL_MS, controller.signal)
        const current = loadStatus(await jsonRequest(`${API_PREFIX}/api/load`, controller.signal))
        if (current.loadId !== loadId) throw new Error('Studio load status switched to another operation')
        this.store.set({ ...this.store.getSnapshot(), load: current })
        if (current.active) continue
        if (current.ok !== true) throw new Error(current.message ?? 'Isaac Sim load failed')
        this.store.set({
          ...this.store.getSnapshot(), operation: 'idle',
          operationResult: 'loaded', reloadRequired: false,
        })
        await this.refresh()
        return
      }
    } catch (error) {
      if (!controller.signal.aborted) this.failOperation(error)
    } finally {
      if (this.operationController === controller) this.operationController = null
    }
  }

  /** Restore the currently loaded Isaac Sim stage to its loaded initial state. */
  async resetScene(): Promise<void> {
    const controller = this.beginOperation('resetting')
    try {
      await jsonRequest(`${API_PREFIX}/api/reset`, controller.signal, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      })
      this.store.set({ ...this.store.getSnapshot(), operation: 'idle', operationResult: 'reset' })
      await this.refresh()
    } catch (error) {
      if (!controller.signal.aborted) this.failOperation(error)
    } finally {
      if (this.operationController === controller) this.operationController = null
    }
  }

  private beginOperation(operation: IsaacStudioState['operation']): AbortController {
    this.operationController?.abort()
    const controller = new AbortController()
    this.operationController = controller
    this.store.set({
      ...this.store.getSnapshot(), operation,
      operationError: null, operationResult: null,
    })
    return controller
  }

  private failOperation(error: unknown): void {
    this.store.set({
      ...this.store.getSnapshot(), operation: 'idle',
      operationError: error instanceof Error ? error.message : String(error),
    })
  }

  private stop(): void {
    this.generation += 1
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
    this.operationController?.abort()
    this.operationController = null
  }
}
