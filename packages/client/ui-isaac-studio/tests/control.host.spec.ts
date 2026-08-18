/** Agent command behavior against the exact Studio scene and simulation contracts. */

import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkIsaacScene,
  inspectIsaacScene,
  loadIsaacScene,
  moveIsaacSceneItem,
  resetIsaacScene,
  setIsaacSceneParam,
} from '../src/control.ts'

const closers: Array<() => Promise<void>> = []

afterEach(async () => { await Promise.all(closers.splice(0).map(close => close())) })

async function listen(handler: RequestListener): Promise<URL> {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  closers.push(() => new Promise<void>((resolve, reject) => {
    server.close((error) => { if (error === undefined) resolve(); else reject(error) })
  }))
  return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
}

describe('Isaac Studio Agent commands', () => {
  it('waits for the matching load ID to finish', async () => {
    let statusCalls = 0
    const upstream = await listen((req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.method === 'POST' && req.url === '/api/load') {
        res.end('{"ok":true,"load_id":"load-1","active":true}')
        return
      }
      statusCalls += 1
      res.end(statusCalls === 1
        ? '{"load_id":"load-1","active":true}'
        : '{"load_id":"load-1","active":false,"ok":true,"message":"loaded exactly"}')
    })
    await expect(loadIsaacScene(upstream, 'cell-a', new AbortController().signal, 0))
      .resolves.toBe('loaded exactly')
    expect(statusCalls).toBe(2)
  })

  it('returns the reset result from Studio', async () => {
    const upstream = await listen((req, res) => {
      expect([req.method, req.url]).toEqual(['POST', '/api/reset'])
      res.setHeader('content-type', 'application/json')
      res.end('{"ok":true,"message":"reset exactly"}')
    })
    await expect(resetIsaacScene(upstream, new AbortController().signal)).resolves.toBe('reset exactly')
  })

  it('combines authoritative truth with preview geometry', async () => {
    const upstream = await listen((req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.method === 'GET') {
        expect(req.url).toBe('/api/scene/cell-a')
        res.end('{"ok":true,"scene":"cell-a","shapes":[{"path":"/World/Objects/red","s":[0.05,0.05,0.05]}]}')
        return
      }
      expect([req.method, req.url]).toEqual(['POST', '/api/tool/scene_describe'])
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk: string) => { body += chunk })
      req.on('end', () => {
        expect(JSON.parse(body)).toEqual({ scene: 'cell-a' })
        res.end('{"ok":true,"text":"{\\"scene\\":\\"cell-a\\",\\"objects\\":[]}"}')
      })
    })
    const result: unknown = JSON.parse(await inspectIsaacScene(upstream, 'cell-a', new AbortController().signal))
    expect(result).toMatchObject({
      scene: 'cell-a',
      truth: { scene: 'cell-a', objects: [] },
      preview: { scene: 'cell-a', shapes: [{ path: '/World/Objects/red', s: [0.05, 0.05, 0.05] }] },
    })
  })

  it('maps only typed move, parameter, and check operations to Studio tools', async () => {
    const received: Array<{ url: string | undefined; body: unknown }> = []
    const upstream = await listen((req, res) => {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk: string) => { body += chunk })
      req.on('end', () => {
        received.push({ url: req.url, body: JSON.parse(body) })
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ok: true, text: `result:${req.url}` }))
      })
    })
    const signal = new AbortController().signal
    await expect(moveIsaacSceneItem(upstream, {
      scene: 'cell-a', instanceId: 'red', at: [-0.26, 0, 0.975],
    }, signal)).resolves.toBe('result:/api/tool/scene_move')
    await expect(setIsaacSceneParam(upstream, {
      scene: 'cell-a', instanceId: 'belt', key: 'length_m', value: 4,
    }, signal)).resolves.toBe('result:/api/tool/scene_set_param')
    await expect(checkIsaacScene(upstream, 'cell-a', signal))
      .resolves.toBe('result:/api/tool/build_check')
    expect(received).toEqual([
      { url: '/api/tool/scene_move', body: { scene: 'cell-a', instance_id: 'red', at: [-0.26, 0, 0.975] } },
      { url: '/api/tool/scene_set_param', body: { scene: 'cell-a', instance_id: 'belt', key: 'length_m', value: 4 } },
      { url: '/api/tool/build_check', body: { scene: 'cell-a' } },
    ])
  })

  it('preserves the diagnostic text from an HTTP 200 Studio check failure', async () => {
    const upstream = await listen((_req, res) => {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        ok: false,
        text: 'FAIL [object-support] `red` is above the belt',
      }))
    })
    await expect(checkIsaacScene(upstream, 'cell-a', new AbortController().signal))
      .rejects.toThrow('FAIL [object-support] `red` is above the belt')
  })

  it('rejects malformed transforms before contacting Studio', async () => {
    let contacted = false
    const upstream = await listen((_req, res) => { contacted = true; res.end() })
    await expect(moveIsaacSceneItem(upstream, {
      scene: 'cell-a', instanceId: 'red', at: [1, 2],
    }, new AbortController().signal)).rejects.toThrow(/exactly three/)
    expect(contacted).toBe(false)
  })
})
