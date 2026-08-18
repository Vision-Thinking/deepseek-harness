/** Regression coverage for model-facing Isaac Studio scene-editing rules. */

import { describe, expect, it } from 'vitest'
import { ISAAC_SCENE_EDIT_SKILL } from '../src/skill.ts'

describe('Isaac Studio scene-editing skill', () => {
  it('keeps failed checks distinct from geometric inspection', () => {
    expect(ISAAC_SCENE_EDIT_SKILL).toContain('Any tool error, including an HTTP 200 response')
    expect(ISAAC_SCENE_EDIT_SKILL).toContain('never changes a failed check into a passed check')
    expect(ISAAC_SCENE_EDIT_SKILL).toContain('cannot validate object-on-object support')
    expect(ISAAC_SCENE_EDIT_SKILL).toContain('never repeat the same check unless a scene correction was made')
  })
})
