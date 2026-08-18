/** Isaac Studio tab and workbench copy. */

export const NS = 'isaac-studio'

/** Keys owned by the Isaac Studio locale namespace. */
export type IsaacStudioKey =
  | 'view'
  | 'scene'
  | 'live'
  | 'offline'
  | 'loading'
  | 'refresh'
  | 'loadScene'
  | 'reloadScene'
  | 'loadingScene'
  | 'resetScene'
  | 'resetting'
  | 'resetHint'
  | 'reloadRequired'
  | 'loaded'
  | 'resetDone'
  | 'cameras'
  | 'devices'
  | 'noCameras'
  | 'noDevices'
  | 'updated'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Isaac Studio workbench copy. */
    'isaac-studio': IsaacStudioKey
  }
}

/** Simplified Chinese workbench dictionary. */
export const zh: Record<IsaacStudioKey, string> = {
  view: '仿真',
  scene: '场景',
  live: '实时',
  offline: '离线',
  loading: '连接中',
  refresh: '刷新 Studio 数据',
  loadScene: '载入',
  reloadScene: '重新载入',
  loadingScene: '载入中',
  resetScene: '重置',
  resetting: '重置中',
  resetHint: '恢复到最近一次载入时的初始状态',
  reloadRequired: 'Three.js 场景真值已更新。要让 Isaac Sim 同步，请重新载入场景。',
  loaded: 'Isaac Sim 已与当前 Three.js 场景同步。',
  resetDone: 'Isaac Sim 已恢复到最近一次载入时的初始状态。',
  cameras: 'ROS 2 相机',
  devices: '设备状态',
  noCameras: '暂无相机流',
  noDevices: '暂无设备遥测',
  updated: '刚刚更新',
}

/** English workbench dictionary. */
export const en: Record<IsaacStudioKey, string> = {
  view: 'Simulation',
  scene: 'Scene',
  live: 'Live',
  offline: 'Offline',
  loading: 'Connecting',
  refresh: 'Refresh Studio data',
  loadScene: 'Load',
  reloadScene: 'Reload',
  loadingScene: 'Loading',
  resetScene: 'Reset',
  resetting: 'Resetting',
  resetHint: 'Restore the initial state from the most recent load',
  reloadRequired: 'The Three.js scene truth changed. Reload the scene to synchronize Isaac Sim.',
  loaded: 'Isaac Sim is synchronized with the current Three.js scene.',
  resetDone: 'Isaac Sim was restored to the initial state from its most recent load.',
  cameras: 'ROS 2 cameras',
  devices: 'Device status',
  noCameras: 'No camera streams',
  noDevices: 'No device telemetry',
  updated: 'Updated just now',
}
