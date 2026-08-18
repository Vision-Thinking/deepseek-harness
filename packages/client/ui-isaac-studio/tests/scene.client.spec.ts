// @vitest-environment jsdom
/** Studio material contract inherited from the reference viewer. */

import { describe, expect, it } from 'vitest'
import { studioMaterial } from '../src/client/scene.ts'

describe('studioMaterial', () => {
  it('preserves Studio linear RGB channels and physical material values', () => {
    const material = studioMaterial([0.8, 0.05, 0.05], 0.55, 0)
    expect(material.color.toArray()).toEqual([0.8, 0.05, 0.05])
    expect(material.roughness).toBe(0.55)
    expect(material.metalness).toBe(0)
    material.dispose()
  })
})
