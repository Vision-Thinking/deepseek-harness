/** Agent command behavior against the exact Studio load/reset contract. */

import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { loadIsaacScene, resetIsaacScene } from '../src/control.ts'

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
})
