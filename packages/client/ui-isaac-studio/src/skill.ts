/** Runtime skill contributed by the optional Isaac Studio plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-skill'

/** Stable identifier used by prompt routing and the skill registry. */
export const ISAAC_SCENE_EDIT_SKILL_NAME = 'isaac-studio-edit-scene'

/** Canonical scene-editing workflow loaded by the model on demand. */
export const ISAAC_SCENE_EDIT_SKILL = `# Edit an Isaac Studio scene

Treat Studio, not the DSH container filesystem, as the scene authority. Never use Bash, Grep, Glob, or filesystem search to locate scene YAML. Never edit generated USDA or manifest files.

1. Resolve the intended scene from the user's words, /api/scenes, and /api/run/state. Ask when more than one scene remains plausible.
2. Call isaac_scene_inspect before editing. Use truth.devices, truth.objects, and truth.props for exact instance IDs. Use preview.shapes and preview.meshes for rendered dimensions, centers, rotations, materials, and colors.
3. Translate spatial language into world coordinates. A box position is its center and s is its full size. To place box A directly on box B, align A's x/y with B and set A.z = B.z + B.s.z / 2 + A.s.z / 2. Preserve coordinates the user did not ask to change. Do not guess dimensions or instance IDs.
4. Call isaac_scene_move for position/orientation changes or isaac_scene_set_param for one declared scalar parameter. These tools are the only authorized persistent scene mutations. Do not call load, reset, jog, arbitrary Studio endpoints, or filesystem editors as a substitute.
5. Call isaac_scene_check after every mutation. If it fails, use its exact report to make a corrective edit, then check again. Do not claim completion while checks fail.
6. Call isaac_scene_inspect again and verify that the requested relationship exists in the new truth and preview geometry.
7. Report the exact instance and resulting transform or parameter. Always tell the user in their language that the Three.js truth preview is updated and Isaac Sim must be reloaded to synchronize. Call isaac_sim_load only when the user explicitly asks to reload or synchronize Isaac Sim.`

/**
 * Register the Studio workflow into the global DSH skill catalog.
 * @param ctx - Context carrying the skill registry.
 */
export function registerStudioSkill(ctx: Context): void {
  ctx.skills.register({
    name: ISAAC_SCENE_EDIT_SKILL_NAME,
    description: 'Inspect and safely modify authoritative Isaac Studio scene truth. Use for requests to move, stack, align, rotate, resize, or change a parameter of an existing scene item.',
    source: 'runtime',
    provider: '@deepseek-ai/dsh-client-ui-isaac-studio',
    content: ISAAC_SCENE_EDIT_SKILL,
  })
}
