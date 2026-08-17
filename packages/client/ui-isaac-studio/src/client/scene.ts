/** Imperative Three.js renderer kept outside the React data layer. */

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { StudioScene, StudioTransform, Vec3 } from './types.ts'

const DEFAULT_COLOR = 0x8ca3b5

function vector(value: Vec3 | undefined, fallback: Vec3): THREE.Vector3 {
  const source = value ?? fallback
  return new THREE.Vector3(source[0], source[1], source[2])
}

function applyTransform(object: THREE.Object3D, value: StudioTransform): void {
  object.position.copy(vector(value.t, [0, 0, 0]))
  const q = value.q
  object.quaternion.set(q[1], q[2], q[3], q[0])
}

function material(color?: string, roughness = 0.64, metallic = 0.08): THREE.MeshStandardMaterial {
  const parsed = color === undefined ? DEFAULT_COLOR : new THREE.Color(color)
  return new THREE.MeshStandardMaterial({ color: parsed, roughness, metalness: metallic })
}

function shapeGeometry(kind: string, scale?: Vec3, radius?: number, height?: number): THREE.BufferGeometry {
  if (kind === 'sphere') return new THREE.SphereGeometry(radius ?? scale?.[0] ?? 0.1, 24, 16)
  if (kind === 'cylinder') return new THREE.CylinderGeometry(radius ?? scale?.[0] ?? 0.1, radius ?? scale?.[0] ?? 0.1, height ?? scale?.[2] ?? 0.2, 24)
  const size = scale ?? [0.1, 0.1, 0.1]
  return new THREE.BoxGeometry(size[0], size[1], size[2])
}

/** One full-bleed canvas renderer with deterministic disposal. */
export class IsaacSceneRenderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly world = new THREE.Group()
  private readonly camera = new THREE.PerspectiveCamera(43, 1, 0.01, 5_000)
  private readonly controls: OrbitControls
  private readonly resizeObserver: ResizeObserver
  private frame = 0
  private revision = 0

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setClearColor(0x11151a)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.domElement.dataset.isaacScene = 'true'
    this.container.append(this.renderer.domElement)

    const scene = new THREE.Scene()
    scene.add(this.world)
    scene.add(new THREE.HemisphereLight(0xddeeff, 0x29323a, 2.2))
    const key = new THREE.DirectionalLight(0xffffff, 2.4)
    key.position.set(4, -5, 8)
    key.castShadow = true
    scene.add(key)
    const grid = new THREE.GridHelper(20, 40, 0x52616c, 0x29343c)
    grid.rotateX(Math.PI / 2)
    scene.add(grid)

    this.camera.up.set(0, 0, 1)
    this.camera.position.set(4, -5, 3.5)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08

    const render = (): void => {
      this.frame = requestAnimationFrame(render)
      this.controls.update()
      this.renderer.render(scene, this.camera)
    }
    render()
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
    if (scene === null) return
    for (const shape of scene.shapes) {
      const mesh = new THREE.Mesh(
        shapeGeometry(shape.kind, shape.s, shape.radius, shape.height),
        material(shape.color, shape.roughness, shape.metallic),
      )
      mesh.name = shape.path
      mesh.castShadow = true
      mesh.receiveShadow = true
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
        const mesh = new THREE.Mesh(geometry, material(item.color))
        mesh.name = item.path
        mesh.scale.copy(vector(item.scale, [1, 1, 1]))
        mesh.castShadow = true
        mesh.receiveShadow = true
        applyTransform(mesh, item)
        this.world.add(mesh)
      })
    }
    for (const item of scene.cameras) {
      const helper = new THREE.Group()
      helper.name = item.path
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.12, 0.06),
        material('#27b7a8', 0.45, 0.15),
      )
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.032, 0.055, 16),
        material('#1c242b', 0.35, 0.3),
      )
      lens.rotateX(Math.PI / 2)
      lens.position.y = -0.08
      helper.add(body, lens)
      applyTransform(helper, item)
      this.world.add(helper)
    }
    this.fit(scene)
  }

  /** Release animation, observer, controls, GPU resources, and the canvas. */
  dispose(): void {
    this.revision += 1
    cancelAnimationFrame(this.frame)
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
    const distance = Math.max(size.length() * 0.9, 1.5)
    this.controls.target.copy(center)
    this.camera.position.copy(center).add(new THREE.Vector3(distance, -distance, distance * 0.72))
    this.camera.near = Math.max(distance / 1_000, 0.01)
    this.camera.far = Math.max(distance * 100, 100)
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private clearWorld(): void {
    this.world.traverse((object) => {
      if (!('isMesh' in object) || object.isMesh !== true) return
      const mesh = object as THREE.Mesh
      mesh.geometry.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const item of materials) item.dispose()
    })
    this.world.clear()
  }
}
