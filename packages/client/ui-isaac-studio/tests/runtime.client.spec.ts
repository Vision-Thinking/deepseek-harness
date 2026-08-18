// @vitest-environment jsdom
/** Studio wire normalization and runtime failure behavior. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { IsaacStudioRuntime } from '../src/client/runtime.ts'

afterEach(() => { vi.unstubAllGlobals() })

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

describe('IsaacStudioRuntime', () => {
  it('joins the Studio directory, active scene, streams, and ROS device freshness', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = requestUrl(input)
      if (url.endsWith('/api/scenes')) return json({ scenes: [{ name: 'cell-a' }, { name: 'cell-b' }] })
      if (url.endsWith('/api/run/state')) return json({
        scenes: [{ scene: 'cell-b' }],
        devices: [{ id: 'arm', class: 'robot', signals: { joint_states: { stale: false } } }],
      })
      if (url.endsWith('/api/run/cameras')) return json({ cameras: [{ key: 'sim/cam_top', id: 'cam_top' }] })
      if (url.endsWith('/api/load')) return json({ enabled: true, active: false, phase: 'idle' })
      if (url.endsWith('/api/scene/cell-b')) return json({
        scene: 'cell-b', shapes: [], meshes: [], cameras: [], rigs: [],
      })
      throw new Error(`unexpected URL: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const runtime = new IsaacStudioRuntime()
    await runtime.refresh()
    expect(runtime.store.getSnapshot()).toMatchObject({
      status: 'online',
      scenes: ['cell-a', 'cell-b'],
      activeScene: 'cell-b',
      cameras: [{ key: 'sim/cam_top', label: 'cam_top' }],
      devices: [{ id: 'arm', label: 'robot · arm', status: 'online' }],
      scene: { scene: 'cell-b' },
      runningScenes: ['cell-b'],
      load: { enabled: true },
      reloadRequired: false,
    })
    await runtime.refresh()
    expect(fetchMock.mock.calls.filter(([url]) => requestUrl(url).includes('/api/scene/'))).toHaveLength(2)
  })

  it('marks Isaac Sim stale when the same compiled scene truth changes', async () => {
    let revision = 0
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = requestUrl(input)
      if (url.endsWith('/api/scenes')) return json({ scenes: ['cell-a'] })
      if (url.endsWith('/api/run/state')) return json({ scenes: [{ scene: 'cell-a' }], devices: [] })
      if (url.endsWith('/api/run/cameras')) return json({ cameras: [] })
      if (url.endsWith('/api/load')) return json({ enabled: true, active: false, phase: 'idle' })
      if (url.endsWith('/api/scene/cell-a')) return json({
        scene: 'cell-a',
        shapes: [{ path: '/cube', kind: 'box', t: [revision, 0, 0], q: [1, 0, 0, 0] }],
        meshes: [], cameras: [], rigs: [],
      })
      throw new Error(`unexpected URL: ${url}`)
    }))
    const runtime = new IsaacStudioRuntime()
    await runtime.refresh()
    expect(runtime.store.getSnapshot().reloadRequired).toBe(false)
    revision = 1
    await runtime.refresh()
    expect(runtime.store.getSnapshot().reloadRequired).toBe(true)
  })

  it('retains the last scene and exposes a non-2xx failure as offline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'down' }, 503)))
    const runtime = new IsaacStudioRuntime()
    await runtime.refresh()
    expect(runtime.store.getSnapshot()).toMatchObject({
      status: 'offline',
      error: 'down',
      scene: null,
    })
  })
})
