/** Security and carriage behavior of the Studio read-only proxy. */

import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createStudioProxy, normalizeUpstream, resolveProxyTarget,
} from '../src/proxy.ts'

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(closers.splice(0).map(close => close()))
})

async function listen(handler: RequestListener): Promise<{ url: string }> {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  closers.push(() => new Promise<void>((resolve, reject) => {
    server.close((error) => { if (error === undefined) resolve(); else reject(error) })
  }))
  const address = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${address.port}` }
}

describe('Studio proxy targets', () => {
  it('keeps requests under the configured path and preserves their query', () => {
    const upstream = normalizeUpstream('http://studio.internal:8318/base')
    expect(resolveProxyTarget('/isaac-studio/api/scene/cell?detail=1', upstream).href)
      .toBe('http://studio.internal:8318/base/api/scene/cell?detail=1')
    expect(() => resolveProxyTarget('/elsewhere', upstream)).toThrow(/outside/)
  })

  it('rejects credentials, unsupported schemes, queries, and fragments in config', () => {
    for (const value of [
      'ftp://studio.internal',
      'http://user:secret@studio.internal',
      'http://studio.internal?query=1',
      'http://studio.internal#fragment',
    ]) expect(() => normalizeUpstream(value)).toThrow()
  })
})

describe('Studio bounded proxy', () => {
  it('carries GET response status, content type, and query without forwarding arbitrary headers', async () => {
    const upstream = await listen((req, res) => {
      expect(req.url).toBe('/api/state?detail=1')
      expect(req.headers.authorization).toBeUndefined()
      res.writeHead(206, { 'content-type': 'application/json', connection: 'close' })
      res.end('{"ok":true}')
    })
    const proxy = createStudioProxy(normalizeUpstream(upstream.url))
    const outer = await listen(proxy.handler)
    closers.push(async () => { proxy.dispose() })
    const response = await fetch(`${outer.url}/isaac-studio/api/state?detail=1`, {
      headers: { authorization: 'Bearer must-not-cross' },
    })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(await response.json()).toEqual({ ok: true })
  })

  it('rejects mutation methods without contacting Studio', async () => {
    let contacted = false
    const upstream = await listen((_req, res) => { contacted = true; res.end() })
    const proxy = createStudioProxy(normalizeUpstream(upstream.url))
    const outer = await listen(proxy.handler)
    closers.push(async () => { proxy.dispose() })
    const response = await fetch(`${outer.url}/isaac-studio/api/run/reset`, { method: 'POST' })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
    expect(contacted).toBe(false)
  })

  it('forwards only validated load and reset JSON commands', async () => {
    const received: Array<{ url: string | undefined; body: string }> = []
    const upstream = await listen((req, res) => {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk: string) => { body += chunk })
      req.on('end', () => {
        received.push({ url: req.url, body })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{"ok":true}')
      })
    })
    const proxy = createStudioProxy(normalizeUpstream(upstream.url))
    const outer = await listen(proxy.handler)
    closers.push(async () => { proxy.dispose() })
    const load = await fetch(`${outer.url}/isaac-studio/api/load`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: '{"scene":" cell-a "}',
    })
    const reset = await fetch(`${outer.url}/isaac-studio/api/reset`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    })
    expect([load.status, reset.status]).toEqual([200, 200])
    expect(received).toEqual([
      { url: '/api/load', body: '{"scene":"cell-a"}' },
      { url: '/api/reset', body: '{}' },
    ])
  })

  it('rejects malformed command bodies before contacting Studio', async () => {
    let contacted = false
    const upstream = await listen((_req, res) => { contacted = true; res.end() })
    const proxy = createStudioProxy(normalizeUpstream(upstream.url))
    const outer = await listen(proxy.handler)
    closers.push(async () => { proxy.dispose() })
    const response = await fetch(`${outer.url}/isaac-studio/api/load`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"other":true}',
    })
    expect(response.status).toBe(400)
    expect(contacted).toBe(false)
  })

  it('returns a bounded 502 response when Studio is unavailable', async () => {
    const probe = await listen((_req, res) => { res.end() })
    const unavailable = normalizeUpstream(probe.url)
    await closers.pop()?.()
    const proxy = createStudioProxy(unavailable)
    const outer = await listen(proxy.handler)
    closers.push(async () => { proxy.dispose() })
    const response = await fetch(`${outer.url}/isaac-studio/api/state`)
    expect(response.status).toBe(502)
    expect(await response.text()).toMatch(/^Isaac Studio unavailable:/)
  })
})
