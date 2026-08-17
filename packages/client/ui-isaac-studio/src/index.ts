/**
 * Isaac Studio host adapter: read-only same-origin proxy, shell address, and
 * model orientation for the browser workbench.
 * @module @deepseek-ai/dsh-client-ui-isaac-studio
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-shell-env'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { createReadOnlyProxy, ISAAC_STUDIO_PROXY_PATH, normalizeUpstream } from './proxy.ts'

/** Cordis plugin name. */
export const name = 'client-ui-isaac-studio'

/** Host service required to publish the browser proxy. */
export const inject = ['webServer']

/** Host adapter configuration. */
export interface Config {
  /** Absolute HTTP(S) origin of the existing Isaac Studio service. */
  upstreamUrl: string
  /** Whether the plugin contributes Agent prompt and shell environment context. */
  surfaceContext: boolean
}

/** Validated host adapter configuration. */
export const Config: z<Config> = z.object({
  upstreamUrl: z.string().required(),
  surfaceContext: z.boolean().default(true),
})

/** Stable model-visible Studio operating context. */
export const ISAAC_STUDIO_PROMPT = 'An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Do not call Studio jog, load, or reset endpoints unless the user explicitly asks for that operation and the deployment separately authorizes it.'

/**
 * Mount the read-only Studio proxy and optional Agent context.
 * @param ctx - Host context carrying the Web server.
 * @param config - Validated upstream and context settings.
 */
export function apply(ctx: Context, config: Config): void {
  const upstream = normalizeUpstream(config.upstreamUrl)
  const proxy = createReadOnlyProxy(upstream)
  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({
      kind: 'prefix',
      path: ISAAC_STUDIO_PROXY_PATH,
      handler: proxy.handler,
    })
    return () => {
      disposeRoute()
      proxy.dispose()
    }
  }, 'ui-isaac-studio: read-only proxy')

  if (!config.surfaceContext) return
  ctx.inject(['systemPrompt'], promptCtx => promptCtx.systemPrompt.section({
    name: 'app:isaac-studio',
    order: -97,
    text: ISAAC_STUDIO_PROMPT,
  }))
  ctx.inject(['shellEnv'], runtimeCtx => runtimeCtx.shellEnv.register({
    name: 'isaac-studio',
    variables: {
      DSH_ISAAC_STUDIO_URL: {
        description: 'Existing Isaac Studio HTTP origin used for read-only scene and runtime inspection.',
      },
    },
    resolve: () => ({ DSH_ISAAC_STUDIO_URL: upstream.origin }),
  }))
}
