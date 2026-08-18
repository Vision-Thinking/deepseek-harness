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
5. Call isaac_scene_check once after every mutation. A check passes only when this tool returns a non-error result with an explicit successful report. Any tool error, including an HTTP 200 response carrying a failed Studio check, means the check did not pass. Preserve and report the exact diagnostic. Never infer check success from a later inspection, and never repeat the same check unless a scene correction was made.
6. If a check failure identifies a correction that is consistent with the user's request, make that correction and check once again. For an object-support failure on an intentional stack, inspect both objects and compare the upper object's bottom with the lower object's top. If they coincide, keep the requested stack and report that preview geometry is valid but Studio's current support check cannot validate object-on-object support. Do not move the object back to the belt merely to silence that check.
7. Call isaac_scene_inspect again and verify that the requested relationship exists in the new truth and preview geometry. Inspection verifies geometry only; it never changes a failed check into a passed check.
8. Report the exact instance and resulting transform or parameter, followed by separate geometry and check statuses. Never say "check passed" while isaac_scene_check returned an error. Always tell the user in their language that the Three.js truth preview is updated and Isaac Sim must be reloaded to synchronize. Call isaac_sim_load only when the user explicitly asks to reload or synchronize Isaac Sim.`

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
