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
  cameras: 'ROS 2 cameras',
  devices: 'Device status',
  noCameras: 'No camera streams',
  noDevices: 'No device telemetry',
  updated: 'Updated just now',
}
