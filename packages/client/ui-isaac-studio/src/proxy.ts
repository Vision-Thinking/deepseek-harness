/** Read-only HTTP proxy from the DSH origin to an Isaac Studio service. */

import { request as httpRequest, type ClientRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'

const FORWARDED_REQUEST_HEADERS = ['accept', 'accept-encoding', 'if-none-match', 'range', 'user-agent'] as const
const OMITTED_RESPONSE_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

/** Browser-visible route prefix owned by the plugin. */
export const ISAAC_STUDIO_PROXY_PATH = '/isaac-studio'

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

function requestHeaders(headers: IncomingHttpHeaders, upstream: URL): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = { host: upstream.host }
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = headers[name]
    if (value !== undefined) forwarded[name] = value
  }
  return forwarded
}

function responseHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = {}
  for (const [name, value] of Object.entries(headers)) {
    if (!OMITTED_RESPONSE_HEADERS.has(name) && value !== undefined) forwarded[name] = value
  }
  return forwarded
}

/** A route handler plus the disposer that closes its live MJPEG requests. */
export interface ReadOnlyProxy {
  /** Forward one GET/HEAD request, rejecting every mutating method. */
  handler: (req: IncomingMessage, res: ServerResponse) => void
  /** Abort all upstream requests retained by open streams. */
  dispose: () => void
}

/**
 * Build the read-only proxy handler for one normalized Studio origin.
 * @param upstream - Validated Studio base URL.
 * @returns The route handler and its live-request disposer.
 */
export function createReadOnlyProxy(upstream: URL): ReadOnlyProxy {
  const active = new Set<ClientRequest>()
  return {
    handler(req, res): void {
      const method = req.method ?? 'GET'
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' })
        res.end('read-only proxy')
        return
      }

      let target: URL
      try {
        target = resolveProxyTarget(req.url, upstream)
      } catch (error) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
        res.end(error instanceof Error ? error.message : String(error))
        return
      }

      const send = target.protocol === 'https:' ? httpsRequest : httpRequest
      const upstreamRequest = send(target, {
        method,
        headers: requestHeaders(req.headers, target),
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
      upstreamRequest.end()
    },
    dispose(): void {
      for (const request of active) request.destroy()
      active.clear()
    },
  }
}
