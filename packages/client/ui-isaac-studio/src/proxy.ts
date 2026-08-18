/** Read-mostly HTTP proxy with two explicit Isaac Sim command endpoints. */

import { request as httpRequest, type ClientRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'

const FORWARDED_REQUEST_HEADERS = ['accept', 'accept-encoding', 'if-none-match', 'range', 'user-agent'] as const
const MAX_COMMAND_BYTES = 16 * 1024
const OMITTED_RESPONSE_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

/** Browser-visible route prefix owned by the plugin. */
export const ISAAC_STUDIO_PROXY_PATH = '/isaac-studio'
const COMMAND_PATHS = new Set([
  `${ISAAC_STUDIO_PROXY_PATH}/api/load`,
  `${ISAAC_STUDIO_PROXY_PATH}/api/reset`,
])

/**
 * Validate and normalize the configured Studio origin.
 * @param value - Absolute HTTP(S) Studio URL without credentials or query data.
 * @returns A normalized directory URL used as the proxy base.
 */
export function normalizeUpstream(value: string): URL {
  const upstream = new URL(value)
  if (upstream.protocol !== 'http:' && upstream.protocol !== 'https:') {
    throw new TypeError(`ui-isaac-studio: upstreamUrl must use http or https, got ${JSON.stringify(upstream.protocol)}`)
  }
  if (upstream.username !== '' || upstream.password !== '') {
    throw new TypeError('ui-isaac-studio: upstreamUrl must not contain credentials')
  }
  if (upstream.search !== '' || upstream.hash !== '') {
    throw new TypeError('ui-isaac-studio: upstreamUrl must not contain a query or fragment')
  }
  upstream.pathname = `${upstream.pathname.replace(/\/+$/, '')}/`
  return upstream
}

/**
 * Resolve one proxy request without allowing it to leave the configured origin.
 * @param rawUrl - Browser request target including the plugin prefix.
 * @param upstream - Validated Studio base URL.
 * @returns The upstream target with its original query.
 */
export function resolveProxyTarget(rawUrl: string | undefined, upstream: URL): URL {
  const incoming = new URL(rawUrl ?? '/', 'http://dsh.invalid')
  const pathname = incoming.pathname
  if (pathname !== ISAAC_STUDIO_PROXY_PATH && !pathname.startsWith(`${ISAAC_STUDIO_PROXY_PATH}/`)) {
    throw new TypeError(`ui-isaac-studio: request path is outside ${ISAAC_STUDIO_PROXY_PATH}`)
  }
  const suffix = pathname.slice(ISAAC_STUDIO_PROXY_PATH.length).replace(/^\/+/, '')
  const target = new URL(suffix, upstream)
  target.search = incoming.search
  return target
}

function requestHeaders(headers: IncomingHttpHeaders, upstream: URL, body?: Buffer): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = { host: upstream.host }
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = headers[name]
    if (value !== undefined) forwarded[name] = value
  }
  if (body !== undefined) {
    forwarded['content-type'] = 'application/json'
    forwarded['content-length'] = String(body.byteLength)
  }
  return forwarded
}

async function commandBody(req: IncomingMessage, pathname: string): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array)
    length += buffer.byteLength
    if (length > MAX_COMMAND_BYTES) throw new RangeError('Studio command body exceeds 16 KiB')
    chunks.push(buffer)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new TypeError('Studio command body must be valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('Studio command body must be a JSON object')
  }
  const body = parsed as Record<string, unknown>
  if (pathname.endsWith('/api/reset')) {
    if (Object.keys(body).length !== 0) throw new TypeError('Studio reset body must be an empty JSON object')
    return Buffer.from('{}')
  }
  if (Object.keys(body).length !== 1 || typeof body.scene !== 'string' || body.scene.trim() === '') {
    throw new TypeError('Studio load body must contain only a non-empty scene string')
  }
  return Buffer.from(JSON.stringify({ scene: body.scene.trim() }))
}

function responseHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = {}
  for (const [name, value] of Object.entries(headers)) {
    if (!OMITTED_RESPONSE_HEADERS.has(name) && value !== undefined) forwarded[name] = value
  }
  return forwarded
}

/** A route handler plus the disposer that closes its live MJPEG requests. */
export interface StudioProxy {
  /** Forward reads and the exact load/reset commands, rejecting all other mutations. */
  handler: (req: IncomingMessage, res: ServerResponse) => void
  /** Abort all upstream requests retained by open streams. */
  dispose: () => void
}

/**
 * Build the read-only proxy handler for one normalized Studio origin.
 * @param upstream - Validated Studio base URL.
 * @returns The route handler and its live-request disposer.
 */
export function createStudioProxy(upstream: URL): StudioProxy {
  const active = new Set<ClientRequest>()
  return {
    handler(req, res): void {
      const method = req.method ?? 'GET'
      void (async () => {
        let target: URL
        let body: Buffer | undefined
        try {
          target = resolveProxyTarget(req.url, upstream)
          const incoming = new URL(req.url ?? '/', 'http://dsh.invalid')
          if (method === 'POST') {
            if (!COMMAND_PATHS.has(incoming.pathname)) {
              res.writeHead(405, { allow: 'GET, HEAD' })
              res.end('Studio mutation is not allowed')
              return
            }
            body = await commandBody(req, incoming.pathname)
          } else if (method !== 'GET' && method !== 'HEAD') {
            res.writeHead(405, { allow: 'GET, HEAD' })
            res.end('Studio mutation is not allowed')
            return
          }
        } catch (error) {
          const status = error instanceof RangeError ? 413 : 400
          res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
          res.end(error instanceof Error ? error.message : String(error))
          return
        }

        const send = target.protocol === 'https:' ? httpsRequest : httpRequest
        const upstreamRequest = send(target, {
          method,
          headers: requestHeaders(req.headers, target, body),
        }, (upstreamResponse) => {
          res.writeHead(
            upstreamResponse.statusCode ?? 502,
            upstreamResponse.statusMessage,
            responseHeaders(upstreamResponse.headers),
          )
          upstreamResponse.pipe(res)
        })
        active.add(upstreamRequest)
        upstreamRequest.once('close', () => { active.delete(upstreamRequest) })
        upstreamRequest.once('error', (error) => {
          if (res.headersSent) {
            res.destroy(error)
            return
          }
          res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
          res.end(`Isaac Studio unavailable: ${error.message}`)
        })
        res.once('close', () => { upstreamRequest.destroy() })
        upstreamRequest.end(body)
      })()
    },
    dispose(): void {
      for (const request of active) request.destroy()
      active.clear()
    },
  }
}
