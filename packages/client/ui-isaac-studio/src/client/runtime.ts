/** React-free polling runtime for the Studio browser view. */

import {
  createSnapshotStore, type SnapshotStore,
} from '@deepseek-ai/dsh-client-runtime/client'
import type {
  IsaacStudioState, StudioCameraStream, StudioDevice, StudioScene,
} from './types.ts'

const API_PREFIX = '/isaac-studio'
const POLL_INTERVAL_MS = 1_500

const INITIAL: IsaacStudioState = {
  status: 'loading',
  error: null,
  scenes: [],
  activeScene: null,
  scene: null,
  cameras: [],
  devices: [],
  updatedAt: null,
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

function activeSceneName(value: unknown): string | null {
  const root = record(value)
  if (root === null) return null
  for (const candidate of [root.scene, root.active_scene, root.activeScene]) {
    if (typeof candidate === 'string' && candidate !== '') return candidate
    const nested = record(candidate)
    if (typeof nested?.name === 'string') return nested.name
  }
  if (Array.isArray(root.scenes)) {
    for (const candidate of root.scenes) {
      const row = record(candidate)
      if (typeof row?.scene === 'string' && row.scene !== '') return row.scene
    }
  }
  return null
}

function cameraStreams(value: unknown): readonly StudioCameraStream[] {
  const root = record(value)
  const source = Array.isArray(value)
    ? value
    : Array.isArray(root?.cameras) ? root.cameras : []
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

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
  return response.json()
}

/** Lifecycle-owned Studio data source shared by every session-bound view entry. */
export class IsaacStudioRuntime {
  /** Browser-observable joined Studio state. */
  readonly store: SnapshotStore<IsaacStudioState> = createSnapshotStore(INITIAL, { flush: 'raf' })
  private controller: AbortController | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0

  /**
   * Begin polling, replacing any prior poll generation.
   * @returns A disposer that aborts requests and cancels future polls.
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
   * Refresh immediately without changing the poll lifecycle.
   * @param expectedGeneration - Poll generation allowed to publish the result.
   */
  async refresh(expectedGeneration = this.generation): Promise<void> {
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    try {
      const [scenesPayload, runPayload, camerasPayload] = await Promise.all([
        getJson(`${API_PREFIX}/api/scenes`, controller.signal),
        getJson(`${API_PREFIX}/api/run/state`, controller.signal),
        getJson(`${API_PREFIX}/api/run/cameras`, controller.signal),
      ])
      if (expectedGeneration !== this.generation) return
      const scenes = sceneNames(scenesPayload)
      const activeScene = activeSceneName(runPayload) ?? scenes[0] ?? null
      const currentScene = this.store.getSnapshot().scene
      const scene = activeScene === null
        ? null
        : currentScene?.scene === activeScene
          ? currentScene
          : studioScene(await getJson(`${API_PREFIX}/api/scene/${encodeURIComponent(activeScene)}`, controller.signal))
      if (expectedGeneration !== this.generation) return
      this.store.set({
        status: 'online',
        error: null,
        scenes,
        activeScene,
        scene,
        cameras: cameraStreams(camerasPayload),
        devices: devices(runPayload),
        updatedAt: Date.now(),
      })
    } catch (error) {
      if (controller.signal.aborted || expectedGeneration !== this.generation) return
      this.store.set({
        ...this.store.getSnapshot(),
        status: 'offline',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  private stop(): void {
    this.generation += 1
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
  }
}
