/** Wire-facing Isaac Studio data used by the browser workbench. */

/** Three-axis vector in Studio's Z-up metre coordinate system. */
export type Vec3 = readonly [number, number, number]
/** Studio quaternion ordered as w, x, y, z. */
export type QuatWxyz = readonly [number, number, number, number]

/** Position and orientation shared by scene objects. */
export interface StudioTransform {
  readonly t: Vec3
  readonly q: QuatWxyz
}

/** Compiled primitive geometry. */
export interface StudioShape extends StudioTransform {
  readonly path: string
  readonly kind: string
  readonly s?: Vec3
  readonly radius?: number
  readonly height?: number
  readonly color?: string
  readonly roughness?: number
  readonly metallic?: number
}

/** Compiled STL asset reference. */
export interface StudioMesh extends StudioTransform {
  readonly path: string
  readonly url: string
  readonly scale?: Vec3
  readonly color?: string
}

/** Scene camera marker and optics metadata. */
export interface StudioCamera extends StudioTransform {
  readonly id: string
  readonly path: string
  readonly hfov_deg?: number
  readonly vfov_deg?: number
  readonly near?: number
  readonly far?: number
}

/** Robot rig summary attached to the compiled scene. */
export interface StudioRig extends StudioTransform {
  readonly id: string
  readonly device?: string
  readonly class?: string
  readonly label?: string
  readonly ok?: boolean
  readonly reach_m?: number
}

/** Axis-aligned compiled-scene bounds. */
export interface StudioBounds {
  readonly min: Vec3
  readonly max: Vec3
}

/** Browser subset of the Studio compiled-scene response. */
export interface StudioScene {
  readonly scene: string
  readonly description?: string
  readonly shapes: readonly StudioShape[]
  readonly meshes: readonly StudioMesh[]
  readonly cameras: readonly StudioCamera[]
  readonly rigs: readonly StudioRig[]
  readonly bounds?: { readonly all?: StudioBounds; readonly focus?: StudioBounds }
}

/** One ROS 2 camera stream exposed by Studio. */
export interface StudioCameraStream {
  readonly key: string
  readonly label: string
}

/** Device identity and reduced freshness state for the telemetry list. */
export interface StudioDevice {
  readonly id: string
  readonly label: string
  readonly status: string
}

/** Complete observable snapshot consumed by the workbench view. */
export interface IsaacStudioState {
  readonly status: 'loading' | 'online' | 'offline'
  readonly error: string | null
  readonly scenes: readonly string[]
  readonly activeScene: string | null
  readonly scene: StudioScene | null
  readonly cameras: readonly StudioCameraStream[]
  readonly devices: readonly StudioDevice[]
  readonly updatedAt: number | null
}
