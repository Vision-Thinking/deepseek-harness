/**
 * Isaac Studio host adapter: bounded same-origin proxy, shell address, and
 * model orientation for the browser workbench.
 * @module @deepseek-ai/dsh-client-ui-isaac-studio
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-shell-env'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { registerStudioTools } from './control.ts'
import { createStudioProxy, ISAAC_STUDIO_PROXY_PATH, normalizeUpstream } from './proxy.ts'
import { ISAAC_SCENE_EDIT_SKILL_NAME, registerStudioSkill } from './skill.ts'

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
export const ISAAC_STUDIO_PROMPT = `An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene truth, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. For every request to modify scene truth, load and follow the ${ISAAC_SCENE_EDIT_SKILL_NAME} skill; do not search the DSH container filesystem for scene YAML. Use isaac_sim_load only when the user explicitly asks to load or synchronize the displayed truth into Isaac Sim. Use isaac_sim_reset only when the user explicitly asks to restore the running stage to the initial state from its most recent load; reset does not incorporate later truth edits. After changing scene truth, always remind the user in their language that the Three.js preview is updated and Isaac Sim needs the scene reloaded to synchronize. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Never call other Studio mutation or jog endpoints.`

/**
 * Mount the bounded Studio proxy and optional Agent context.
 * @param ctx - Host context carrying the Web server.
 * @param config - Validated upstream and context settings.
 */
export function apply(ctx: Context, config: Config): void {
  const upstream = normalizeUpstream(config.upstreamUrl)
  const proxy = createStudioProxy(upstream)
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
  }, 'ui-isaac-studio: bounded Studio proxy')

  if (!config.surfaceContext) return
  ctx.inject(['skills'], (skillCtx) => { registerStudioSkill(skillCtx) })
  ctx.inject(['tools', 'systemPrompt'], (promptCtx) => {
    registerStudioTools(promptCtx, upstream)
    return promptCtx.systemPrompt.section({
      name: 'app:isaac-studio',
      order: -97,
      text: ISAAC_STUDIO_PROMPT,
    })
  })
  ctx.inject(['shellEnv'], runtimeCtx => runtimeCtx.shellEnv.register({
    name: 'isaac-studio',
    variables: {
      DSH_ISAAC_STUDIO_URL: {
        description: 'Existing Isaac Studio HTTP origin used for inspection and explicit load/reset commands.',
      },
    },
    resolve: () => ({ DSH_ISAAC_STUDIO_URL: upstream.origin }),
  }))
}
