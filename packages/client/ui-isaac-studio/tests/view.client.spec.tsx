// @vitest-environment jsdom
/** Operator controls and truth synchronization notice in the Studio view. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IsaacStudioView } from '../src/client/IsaacStudioView.tsx'
import { zh } from '../src/client/locales.ts'
import type { IsaacStudioState } from '../src/client/types.ts'

vi.mock('../src/client/scene.ts', () => ({
  IsaacSceneRenderer: class {
    setScene(): void {}
    dispose(): void {}
  },
}))

afterEach(cleanup)

const STATE: IsaacStudioState = {
  status: 'online', error: null, scenes: ['cell-a'], activeScene: 'cell-a',
  scene: { scene: 'cell-a', shapes: [], meshes: [], cameras: [], rigs: [] },
  cameras: [], devices: [], runningScenes: ['cell-a'],
  load: {
    enabled: true, active: false, phase: 'idle', scene: 'cell-a',
    loadId: 'previous', ok: true, message: null,
  },
  operation: 'idle', operationError: null, operationResult: null,
  reloadRequired: true, updatedAt: 1,
}

describe('IsaacStudioView', () => {
  it('shows the truth-change reminder and exposes load and reset commands', () => {
    const loadScene = vi.fn(async () => {})
    const resetScene = vi.fn(async () => {})
    const props = {
      useStudio: (select: (state: IsaacStudioState) => unknown) => select(STATE),
      refresh: vi.fn(async () => {}), loadScene, resetScene,
      t: (key: keyof typeof zh) => zh[key],
    } as unknown as Parameters<typeof IsaacStudioView>[0]
    render(<IsaacStudioView {...props} />)
    expect(screen.getByRole('status').textContent).toContain('Three.js 场景真值已更新')
    fireEvent.click(screen.getByRole('button', { name: zh.reloadScene }))
    fireEvent.click(screen.getByRole('button', { name: zh.resetScene }))
    expect(loadScene).toHaveBeenCalledOnce()
    expect(resetScene).toHaveBeenCalledOnce()
  })
})
