/** Session tab containing the full Isaac Studio operating surface. */

import { useEffect, useRef } from 'react'
import type { ConvViewProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import {
  Button, IconPlayOutline16, IconRefreshOutline16, StateDot, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { IsaacStudioState, StudioScene } from './types.ts'
import type { IsaacStudioKey } from './locales.ts'
import { IsaacSceneRenderer } from './scene.ts'
import css from './IsaacStudioView.module.css'

export interface IsaacStudioViewInjected {
  hooks: { studio: SnapshotStore<IsaacStudioState> }
  refresh: () => Promise<void>
  loadScene: () => Promise<void>
  resetScene: () => Promise<void>
}

function SceneCanvas({ scene }: { scene: StudioScene | null }) {
  const host = useRef<HTMLDivElement | null>(null)
  const renderer = useRef<IsaacSceneRenderer | null>(null)
  useEffect(() => {
    if (host.current === null) return
    const instance = new IsaacSceneRenderer(host.current)
    renderer.current = instance
    return () => {
      renderer.current = null
      instance.dispose()
    }
  }, [])
  useEffect(() => { renderer.current?.setScene(scene) }, [scene])
  return <div ref={host} className={css.canvas} aria-label="Three.js scene" />
}

function statusLabel(status: IsaacStudioState['status'], t: (key: IsaacStudioKey) => string): string {
  if (status === 'online') return t('live')
  if (status === 'offline') return t('offline')
  return t('loading')
}

/** Render the Studio tab from one injected observable and command face. */
export function IsaacStudioView({
  useStudio, refresh, loadScene, resetScene, t,
}: ConvViewProps & InjectFace<IsaacStudioViewInjected> & PropsLocale<'isaac-studio'>) {
  const state = useStudio(value => value)
  const busy = state.operation !== 'idle' || state.load.active
  let notice: { kind: 'error' | 'warning' | 'success'; text: string } | null = null
  if (state.error === null) {
    if (state.operationError !== null) notice = { kind: 'error', text: state.operationError }
    else if (state.reloadRequired) notice = { kind: 'warning', text: t('reloadRequired') }
    else if (state.operationResult === 'loaded') notice = { kind: 'success', text: t('loaded') }
    else if (state.operationResult === 'reset') notice = { kind: 'success', text: t('resetDone') }
  }
  return (
    <main className={css.root} data-studio-status={state.status}>
      <section className={css.scene} aria-label={t('scene')}>
        <SceneCanvas scene={state.scene} />
        <header className={css.sceneHeader}>
          <div className={css.sceneIdentity}>
            <span className={css.eyebrow}>{t('scene')}</span>
            <strong className={css.sceneName}>{state.activeScene ?? 'Isaac Sim'}</strong>
          </div>
          <div className={css.sceneActions}>
            <span className={css.status}>
              <StateDot state={state.status === 'online' ? 'done' : state.status === 'offline' ? 'error' : 'ongoing'} />
              {statusLabel(state.status, t)}
            </span>
            <Button
              size="sm"
              variant={state.reloadRequired ? 'primary' : 'outline'}
              className={css.actionButton}
              disabled={busy || !state.load.enabled || state.activeScene === null}
              onClick={() => { void loadScene() }}
              icon={<IconPlayOutline16 />}
            >
              {state.operation === 'loading' || state.load.active
                ? t('loadingScene')
                : state.reloadRequired ? t('reloadScene') : t('loadScene')}
            </Button>
            <Tooltip label={() => t('resetHint')} side="bottom">
              <span className={css.actionTooltip}>
                <Button
                  size="sm"
                  variant="outline"
                  className={css.actionButton}
                  disabled={busy || state.status !== 'online' || state.runningScenes.length === 0}
                  onClick={() => { void resetScene() }}
                  icon={<IconRefreshOutline16 />}
                >
                  {state.operation === 'resetting' ? t('resetting') : t('resetScene')}
                </Button>
              </span>
            </Tooltip>
            <Tooltip label={() => t('refresh')} side="bottom">
              <span className={css.actionTooltip}>
                <Button
                  size="sm"
                  variant="toolbar"
                  className={css.iconButton}
                  aria-label={t('refresh')}
                  onClick={() => { void refresh() }}
                  icon={<IconRefreshOutline16 />}
                />
              </span>
            </Tooltip>
          </div>
        </header>
        {state.error !== null ? <div className={css.error}>{state.error}</div> : null}
        {notice !== null
          ? <div className={css.notice} data-kind={notice.kind} role="status">{notice.text}</div>
          : null}
      </section>

      <aside className={css.telemetry}>
        <section className={css.panel} aria-labelledby="isaac-cameras-title">
          <div className={css.panelHeader}>
            <h2 id="isaac-cameras-title">{t('cameras')}</h2>
            <span>{state.cameras.length}</span>
          </div>
          {state.cameras.length === 0
            ? <p className={css.empty}>{t('noCameras')}</p>
            : (
              <div className={css.cameraGrid}>
                {state.cameras.map(camera => (
                  <figure className={css.camera} key={camera.key}>
                    <img
                      src={`/isaac-studio/run/stream/${camera.key.split('/').map(encodeURIComponent).join('/')}`}
                      alt={camera.label}
                    />
                    <figcaption>{camera.label}</figcaption>
                  </figure>
                ))}
              </div>
            )}
        </section>

        <section className={css.panel} aria-labelledby="isaac-devices-title">
          <div className={css.panelHeader}>
            <h2 id="isaac-devices-title">{t('devices')}</h2>
            <span>{state.updatedAt === null ? '' : t('updated')}</span>
          </div>
          {state.devices.length === 0
            ? <p className={css.empty}>{t('noDevices')}</p>
            : (
              <div className={css.deviceList}>
                {state.devices.map(device => (
                  <div className={css.device} key={device.id}>
                    <span className={css.deviceName}>{device.label}</span>
                    <span className={css.deviceStatus} data-state={device.status.toLowerCase()}>
                      {device.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
        </section>
      </aside>
    </main>
  )
}
