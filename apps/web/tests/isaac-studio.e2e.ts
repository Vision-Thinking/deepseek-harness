// Keyless assembled-browser coverage for the optional Isaac Studio plugin.
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type {} from '@deepseek-ai/dsh-skill'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, REPO_ROOT, saveFailureShot } from './support.ts'

const MODE = webSnapshotMode()
const SNAPSHOT_DIR = fileURLToPath(new URL('./snapshots/isaac-studio', import.meta.url))
const UI_EXPECTED = join(SNAPSHOT_DIR, 'ui.expected.md')
const OVERLAY = join(REPO_ROOT, 'packages/client/ui-isaac-studio/enable.patch.yml')
const ARTIFACT_DIR = join(REPO_ROOT, '.artifacts')
const SESSION_FIXTURE = join(REPO_ROOT, 'apps/web/tests/snapshots/message-feedback-protocol/session.jsonl')
const SESSION_ID = 'isaac-studio-web-e2e'

function pngRgb(png: Buffer): Uint8Array {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const colorType = png[25]
  const channels = colorType === 2 ? 3 : colorType === 6 ? 4 : 0
  if (png[24] !== 8 || channels === 0) throw new Error(`unsupported canvas PNG color type ${String(colorType)}`)
  const chunks: Buffer[] = []
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length))
    offset += 12 + length
  }
  const encoded = inflateSync(Buffer.concat(chunks))
  const stride = width * channels
  const decoded = new Uint8Array(width * height * channels)
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }
  for (let y = 0; y < height; y += 1) {
    const source = y * (stride + 1)
    const target = y * stride
    const filter = encoded[source]
    for (let x = 0; x < stride; x += 1) {
      const raw = encoded[source + x + 1] ?? 0
      const left = x >= channels ? decoded[target + x - channels] ?? 0 : 0
      const up = y > 0 ? decoded[target + x - stride] ?? 0 : 0
      const upperLeft = y > 0 && x >= channels ? decoded[target + x - stride - channels] ?? 0 : 0
      decoded[target + x] = filter === 0 ? raw
        : filter === 1 ? raw + left
          : filter === 2 ? raw + up
            : filter === 3 ? raw + Math.floor((left + up) / 2)
              : raw + paeth(left, up, upperLeft)
    }
  }
  if (channels === 3) return decoded
  const rgb = new Uint8Array(width * height * 3)
  for (let source = 0, target = 0; source < decoded.length; source += 4, target += 3) {
    rgb[target] = decoded[source] ?? 0
    rgb[target + 1] = decoded[source + 1] ?? 0
    rgb[target + 2] = decoded[source + 2] ?? 0
  }
  return rgb
}

function countSceneColors(pixels: Uint8Array): number[] {
  const counts = [pixels.length / 3, 0, 0, 0, 0]
  for (let index = 0; index < pixels.length; index += 3) {
    const red = pixels[index] ?? 0
    const green = pixels[index + 1] ?? 0
    const blue = pixels[index + 2] ?? 0
    if (red > green * 1.5 && red > blue * 1.5) counts[1] = (counts[1] ?? 0) + 1
    if (green > red * 1.5 && green > blue * 1.5) counts[2] = (counts[2] ?? 0) + 1
    if (blue > red * 1.5 && blue > green * 1.5) counts[3] = (counts[3] ?? 0) + 1
    if (red > 80 && green > 80 && blue < Math.min(red, green) * 0.7) counts[4] = (counts[4] ?? 0) + 1
  }
  return counts
}

describe('web e2e: optional Isaac Studio workbench', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let closeStudio: () => Promise<void>
  let previousUpstream: string | undefined
  let loadRequests = 0
  let resetRequests = 0

  beforeAll(async () => {
    const studio = createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.url === '/api/scenes') {
        res.end('{"scenes":[{"name":"cell-a","built":true}]}')
        return
      }
      if (req.url === '/api/run/state') {
        res.end('{"scenes":[{"instance":"sim","scene":"cell-a"}],"devices":[]}')
        return
      }
      if (req.url === '/api/run/cameras') {
        res.end('{"cameras":[]}')
        return
      }
      if (req.url === '/api/load' && req.method === 'POST') {
        loadRequests += 1
        req.resume()
        res.statusCode = 202
        res.end('{"ok":true,"load_id":"load-test","active":true}')
        return
      }
      if (req.url === '/api/load') {
        res.end(loadRequests === 0
          ? '{"enabled":true,"active":false,"phase":"idle","load_id":null,"ok":null}'
          : '{"enabled":true,"active":false,"phase":"succeeded","scene":"cell-a","load_id":"load-test","ok":true,"message":"loaded"}')
        return
      }
      if (req.url === '/api/reset' && req.method === 'POST') {
        resetRequests += 1
        req.resume()
        res.end('{"ok":true,"message":"reset"}')
        return
      }
      if (req.url === '/api/scene/cell-a') {
        res.end(JSON.stringify({
          ok: true,
          scene: 'cell-a',
          shapes: [
            { path: '/floor', kind: 'box', s: [4, 2, 0.08], t: [0, 0, -0.08], q: [1, 0, 0, 0], color: [0.32, 0.33, 0.35], roughness: 0.85, metallic: 0 },
            { path: '/red', kind: 'box', s: [0.55, 0.55, 0.55], t: [-1.05, 0, 0.3], q: [1, 0, 0, 0], color: [0.8, 0.05, 0.05], roughness: 0.55, metallic: 0 },
            { path: '/green', kind: 'box', s: [0.55, 0.55, 0.55], t: [-0.35, 0, 0.3], q: [1, 0, 0, 0], color: [0.05, 0.8, 0.05], roughness: 0.55, metallic: 0 },
            { path: '/blue', kind: 'box', s: [0.55, 0.55, 0.55], t: [0.35, 0, 0.3], q: [1, 0, 0, 0], color: [0.05, 0.05, 0.8], roughness: 0.55, metallic: 0 },
            { path: '/yellow', kind: 'cylinder', radius: 0.28, height: 0.6, axis: 'Z', t: [1.05, 0, 0.3], q: [1, 0, 0, 0], color: [0.8, 0.8, 0.05], roughness: 0.55, metallic: 0 },
          ],
          meshes: [],
          cameras: [{ id: 'cam-top', path: '/cam-top', t: [0, 0, 2], q: [1, 0, 0, 0], hfov_deg: 60, vfov_deg: 45, far: 1.5 }],
          rigs: [],
          bounds: { all: { min: [-2, -1, -0.12], max: [2, 1, 2] }, focus: { min: [-2, -1, -0.12], max: [2, 1, 0.8] } },
        }))
        return
      }
      res.statusCode = 404
      res.end('{"ok":false,"reason":"not found"}')
    })
    await new Promise<void>((resolve, reject) => {
      studio.once('error', reject)
      studio.listen(0, '127.0.0.1', resolve)
    })
    closeStudio = () => new Promise<void>((resolve, reject) => {
      studio.close((error) => { if (error === undefined) resolve(); else reject(error) })
    })
    previousUpstream = process.env.DSH_ISAAC_STUDIO_URL
    process.env.DSH_ISAAC_STUDIO_URL = `http://127.0.0.1:${(studio.address() as AddressInfo).port}`

    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    expect(scaffold.ctx.tools.get('isaac_scene_inspect')).toBeDefined()
    expect(scaffold.ctx.tools.get('isaac_scene_move')).toBeDefined()
    expect(scaffold.ctx.tools.get('isaac_scene_set_param')).toBeDefined()
    expect(scaffold.ctx.tools.get('isaac_scene_check')).toBeDefined()
    expect(scaffold.ctx.tools.get('isaac_sim_load')).toBeDefined()
    expect(scaffold.ctx.tools.get('isaac_sim_reset')).toBeDefined()
    const sceneEditSkill = await scaffold.ctx.skills.get('isaac-studio-edit-scene')
    expect(sceneEditSkill).toMatchObject({ provider: '@deepseek-ai/dsh-client-ui-isaac-studio' })
    expect(sceneEditSkill?.content).toContain('Never use Bash, Grep, Glob')
    expect(sceneEditSkill?.content).toContain('never changes a failed check into a passed check')
    await seedSession(scaffold, await readFile(SESSION_FIXTURE, 'utf8'), SESSION_ID)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.baseUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    try {
      await page.getByRole('tab', { name: 'Simulation' }).click({ timeout: 15_000 })
    } catch (error) {
      await saveFailureShot(page, 'web-e2e-isaac-studio-plugin')
      const body = await page.locator('body').innerText().catch(() => '<body unavailable>')
      throw new Error([
        `Isaac Studio tab was not registered: ${String(error)}`,
        `page errors: ${tripwire.pageErrors.join('\n')}`,
        `warnings: ${tripwire.warnings.join('\n')}`,
        body,
      ].join('\n'))
    }
    await page.locator('canvas[data-isaac-scene="true"]').waitFor({ timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
    await closeStudio?.()
    if (previousUpstream === undefined) Reflect.deleteProperty(process.env, 'DSH_ISAAC_STUDIO_URL')
    else process.env.DSH_ISAAC_STUDIO_URL = previousUpstream
  })

  it('renders colored WebGL pixels and exposes bounded load/reset commands', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-isaac-studio'))
    expect(tripwire.pageErrors).toEqual([])
    const canvas = page.locator('canvas[data-isaac-scene="true"]')
    const colorCounts = countSceneColors(pngRgb(await canvas.screenshot()))
    for (const count of colorCounts) expect(count).toBeGreaterThan(20)

    mkdirSync(ARTIFACT_DIR, { recursive: true })
    await canvas.screenshot({ path: join(ARTIFACT_DIR, 'isaac-studio-desktop.png') })
    await page.getByRole('button', { name: 'Load', exact: true }).click()
    await page.getByText('Isaac Sim is synchronized with the current Three.js scene.').waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Reset', exact: true }).click()
    await page.getByText('Isaac Sim was restored to the initial state from its most recent load.').waitFor({ timeout: 10_000 })
    expect({ loadRequests, resetRequests }).toEqual({ loadRequests: 1, resetRequests: 1 })

    const snapshot = await captureStableAria(page, '[data-studio-status]', scaffold.workspaceCwd)
    mkdirSync(SNAPSHOT_DIR, { recursive: true })
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
  }, 60_000)

  it('stacks telemetry below a stable canvas without horizontal overflow on mobile', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-isaac-studio-mobile'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('[data-sidebar-collapsed]').waitFor({ timeout: 10_000 })
    await expect.poll(async () => await page.locator('[data-studio-status] canvas').evaluate(
      element => element.getBoundingClientRect().width,
    ), { timeout: 10_000 }).toBeGreaterThan(300)
    const layout = await page.locator('[data-studio-status]').evaluate((root) => {
      const canvas = root.querySelector('canvas')?.getBoundingClientRect()
      const aside = root.querySelector('aside')?.getBoundingClientRect()
      return {
        canvasWidth: canvas?.width ?? 0,
        canvasHeight: canvas?.height ?? 0,
        stacked: canvas !== undefined && aside !== undefined && aside.top >= canvas.bottom - 1,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    expect(layout.canvasWidth).toBeGreaterThan(300)
    expect(layout.canvasHeight).toBeGreaterThanOrEqual(300)
    expect(layout.stacked).toBe(true)
    expect(layout.overflow).toBeLessThanOrEqual(1)
    await page.locator('[data-studio-status]').screenshot({ path: join(ARTIFACT_DIR, 'isaac-studio-mobile.png') })
  })

  it.skipIf(MODE === 'record')('keeps the fixture inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})
