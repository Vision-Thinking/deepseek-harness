/** Imperative Three.js renderer kept outside the React data layer. */

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { LinearRgb, StudioScene, StudioTransform, Vec3 } from './types.ts'

const DEFAULT_COLOR: LinearRgb = [0.55, 0.57, 0.60]

function vector(value: Vec3 | undefined, fallback: Vec3): THREE.Vector3 {
  const source = value ?? fallback
  return new THREE.Vector3(source[0], source[1], source[2])
}

function applyTransform(object: THREE.Object3D, value: StudioTransform): void {
  object.position.copy(vector(value.t, [0, 0, 0]))
  const q = value.q
  object.quaternion.set(q[1], q[2], q[3], q[0])
}

/**
 * Build the same material used by Isaac Studio's reference viewer.
 * @param color - Linear RGB components in the Studio scene payload.
 * @param roughness - Physically based roughness in the inclusive zero-to-one range.
 * @param metallic - Physically based metalness in the inclusive zero-to-one range.
 * @returns A caller-owned Three.js material.
 */
export function studioMaterial(
  color: LinearRgb = DEFAULT_COLOR,
  roughness = 0.6,
  metallic = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    roughness,
    metalness: metallic,
  })
}

function shapeGeometry(
  kind: string,
  scale?: Vec3,
  radius?: number,
  height?: number,
  axis?: 'X' | 'Y' | 'Z',
): THREE.BufferGeometry {
  if (kind === 'sphere') return new THREE.SphereGeometry(radius ?? scale?.[0] ?? 0.1, 24, 16)
  if (kind === 'cylinder') {
    const geometry = new THREE.CylinderGeometry(
      radius ?? scale?.[0] ?? 0.1,
      radius ?? scale?.[0] ?? 0.1,
      height ?? scale?.[2] ?? 0.2,
      28,
    )
    if (axis === 'Z') geometry.rotateX(Math.PI / 2)
    else if (axis === 'X') geometry.rotateZ(-Math.PI / 2)
    return geometry
  }
  const size = scale ?? [0.1, 0.1, 0.1]
  return new THREE.BoxGeometry(size[0], size[1], size[2])
}

/** One full-bleed canvas renderer with deterministic disposal. */
export class IsaacSceneRenderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly world = new THREE.Group()
  private readonly grid = new THREE.Group()
  private readonly cameraHelpers = new THREE.Group()
  private readonly reachHelpers = new THREE.Group()
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.02, 200)
  private readonly controls: OrbitControls
  private readonly resizeObserver: ResizeObserver
  private revision = 0
  private currentScene: StudioScene | null = null
  private cameraAdjusted = false

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.92
    this.renderer.domElement.dataset.isaacScene = 'true'
    this.container.append(this.renderer.domElement)

    this.scene.add(this.world, this.grid, this.cameraHelpers, this.reachHelpers)
    this.scene.add(new THREE.HemisphereLight(0x8fa6c0, 0x14171c, 0.55))
    const key = new THREE.DirectionalLight(0xfff2e0, 1.45)
    key.position.set(3.5, -4.5, 6)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0x86a0c4, 0.35)
    fill.position.set(-4, 3.5, 2)
    this.scene.add(fill)
    this.buildGrid(6)

    this.camera.up.set(0, 0, 1)
    this.camera.position.set(4, -5, 3.5)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.target.set(0, 0, 0.8)
    this.controls.addEventListener('start', () => { this.cameraAdjusted = true })

    this.renderer.setAnimationLoop(() => {
      this.controls.update()
      this.renderer.render(this.scene, this.camera)
    })
    this.resizeObserver = new ResizeObserver(() => { this.resize() })
    this.resizeObserver.observe(this.container)
    this.resize()
  }

  /**
   * Replace all scene-owned geometry and asynchronously load its STL assets.
   * @param scene - Compiled scene, or null to clear the canvas.
   */
  setScene(scene: StudioScene | null): void {
    const revision = ++this.revision
    this.clearWorld()
    this.currentScene = scene
    this.cameraAdjusted = false
    if (scene === null) return
    for (const shape of scene.shapes) {
      const mesh = new THREE.Mesh(
        shapeGeometry(shape.kind, shape.s, shape.radius, shape.height, shape.axis),
        studioMaterial(shape.color, shape.roughness, shape.metallic),
      )
      mesh.name = shape.path
      applyTransform(mesh, shape)
      this.world.add(mesh)
    }
    const loader = new STLLoader()
    for (const item of scene.meshes) {
      loader.load(`/isaac-studio${item.url}`, (geometry) => {
        if (revision !== this.revision) {
          geometry.dispose()
          return
        }
        geometry.computeVertexNormals()
        const mesh = new THREE.Mesh(geometry, studioMaterial(item.color, item.roughness ?? 0.45, item.metallic ?? 0.15))
        mesh.name = item.path
        mesh.scale.copy(vector(item.scale, [1, 1, 1]))
        applyTransform(mesh, item)
        this.world.add(mesh)
      }, undefined, () => {
        if (revision !== this.revision) return
        const fallback = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.12, 0.12),
          new THREE.MeshBasicMaterial({ color: 0xef8080, wireframe: true }),
        )
        applyTransform(fallback, item)
        this.world.add(fallback)
      })
    }
    for (const item of scene.cameras) {
      const helper = new THREE.Group()
      helper.name = item.path
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.09, 0.06),
        studioMaterial([0.14, 0.16, 0.2], 0.5, 0.3),
      )
      helper.add(body)
      const depth = Math.min(item.far ?? 4, 3.2)
      const halfWidth = Math.tan(((item.hfov_deg ?? 60) * Math.PI) / 360) * depth
      const halfHeight = Math.tan(((item.vfov_deg ?? 45) * Math.PI) / 360) * depth
      const corners = [
        new THREE.Vector3(halfWidth, halfHeight, -depth),
        new THREE.Vector3(-halfWidth, halfHeight, -depth),
        new THREE.Vector3(-halfWidth, -halfHeight, -depth),
        new THREE.Vector3(halfWidth, -halfHeight, -depth),
      ]
      const points: THREE.Vector3[] = []
      for (const [index, corner] of corners.entries()) {
        const next = corners[(index + 1) % corners.length] ?? corners[0]
        if (next !== undefined) points.push(new THREE.Vector3(), corner.clone(), corner.clone(), next.clone())
      }
      helper.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0x5fd3bc, transparent: true, opacity: 0.5 }),
      ))
      applyTransform(helper, item)
      this.cameraHelpers.add(helper)
    }
    for (const item of scene.rigs) {
      if (item.ok !== true || item.reach_m === undefined) continue
      const reach = new THREE.Mesh(
        new THREE.SphereGeometry(item.reach_m, 26, 18),
        new THREE.MeshBasicMaterial({ color: 0x5fd3bc, wireframe: true, transparent: true, opacity: 0.085 }),
      )
      applyTransform(reach, item)
      this.reachHelpers.add(reach)
    }
    const extent = scene.bounds?.all === undefined
      ? 6
      : Math.max(
        Math.abs(scene.bounds.all.min[0]), Math.abs(scene.bounds.all.max[0]),
        Math.abs(scene.bounds.all.min[1]), Math.abs(scene.bounds.all.max[1]),
      )
    this.buildGrid(Math.max(extent, 2))
    this.fit(scene)
  }

  /** Release animation, observer, controls, GPU resources, and the canvas. */
  dispose(): void {
    this.revision += 1
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    this.controls.dispose()
    this.clearWorld()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private fit(scene: StudioScene): void {
    const bounds = scene.bounds?.focus ?? scene.bounds?.all
    const box = bounds === undefined
      ? new THREE.Box3().setFromObject(this.world)
      : new THREE.Box3(vector(bounds.min, [-1, -1, 0]), vector(bounds.max, [1, 1, 2]))
    if (box.isEmpty()) return
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const radius = Math.max(0.4, size.length() / 2)
    const verticalFov = (this.camera.fov * Math.PI) / 180
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * this.camera.aspect)
    const distance = Math.max(
      radius / Math.sin(verticalFov / 2),
      radius / Math.sin(horizontalFov / 2),
    ) * 1.02
    this.controls.target.copy(center)
    this.camera.position.set(
      center.x + distance * 0.42,
      center.y - distance * 0.82,
      center.z + distance * 0.52,
    )
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    if (!this.cameraAdjusted && this.currentScene !== null) this.fit(this.currentScene)
  }

  private clearWorld(): void {
    for (const group of [this.world, this.cameraHelpers, this.reachHelpers]) this.disposeGroup(group)
  }

  private buildGrid(extent: number): void {
    this.disposeGroup(this.grid)
    const size = Math.ceil(extent) * 2
    const grid = new THREE.GridHelper(size, size, 0x2b323c, 0x1b2027)
    grid.rotation.x = Math.PI / 2
    grid.position.z = 0.001
    this.grid.add(grid)
    for (const [direction, color] of [
      [[1, 0, 0], 0xd9686a],
      [[0, 1, 0], 0x7bbf6a],
    ] as const) {
      this.grid.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0.002),
          new THREE.Vector3(direction[0] * 0.6, direction[1] * 0.6, 0.002),
        ]),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75 }),
      ))
    }
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((object) => {
      const renderable = object as THREE.Object3D & {
        geometry?: THREE.BufferGeometry
        material?: THREE.Material | THREE.Material[]
      }
      renderable.geometry?.dispose()
      if (renderable.material === undefined) return
      const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material]
      for (const item of materials) item.dispose()
    })
    group.clear()
  }
}
