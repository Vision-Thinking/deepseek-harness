/** Browser registration for the Isaac Studio conversation view. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { IsaacStudioView, type IsaacStudioViewInjected } from './IsaacStudioView.tsx'
import { IsaacStudioRuntime } from './runtime.ts'
import { en, NS, zh } from './locales.ts'

/** Required browser services. */
export const inject = ['slots', 'locale']

/** Register one session view backed by a plugin-scoped Studio runtime. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-isaac-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  const runtime = new IsaacStudioRuntime()
  ctx.effect(() => runtime.start(), 'ui-isaac-studio: telemetry runtime')
  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'isaac-studio',
    order: 20,
    locale: NS,
    label: () => t('view'),
    inject: (): IsaacStudioViewInjected => ({
      hooks: { studio: runtime.store },
      refresh: () => runtime.refresh(),
      loadScene: () => runtime.loadScene(),
      resetScene: () => runtime.resetScene(),
    }),
  }, IsaacStudioView))
}
