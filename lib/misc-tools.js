import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import vtracer from '@visioncortex/vtracer'
import puppeteer from 'puppeteer-core'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, stringOutput } from './helpers.js'

const MAX_TRACE_PIXELS = 16_000_000
const STATE_FILE = path.join(os.homedir(), '.dsh-vision-sentinel', 'state.json')

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch { return {} }
}

function sessionModelCandidates(exec) {
  const s = exec && exec.agent && exec.agent.session
  const out = []
  for (const c of [s && s.header && s.header.model, s && s.model, exec && exec.agent && exec.agent.model, exec && exec.model]) {
    if (typeof c === 'string' && c) out.push(c)
  }
  return out
}

function providerOf(modelString) {
  const i = String(modelString).indexOf('/')
  return i > 0 ? String(modelString).slice(0, i) : ''
}

function chromeCandidates() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA || ''
  const list = [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pfx86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Chromium', 'Application', 'chrome.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pfx86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ]
  return list.filter((p) => p && fs.existsSync(p))
}

export function buildMiscTools(ctx, config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  const defaultProviders = Array.isArray(config.screenshotDefaultProviders) ? config.screenshotDefaultProviders : ['local']
  const tools = []

  tools.push({
    name: 'vision_trace',
    description: 'Vectorize an image (icon/logo) into an SVG via VTracer (local, no model). Default: color-preserving with a limited palette; set color=false for layered grayscale posterization where steps (1-16, default 4) controls levels. Writes the SVG as an artifact.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string' },
        color: { type: 'boolean', description: 'Preserve original colors (default true)' },
        colors: { type: 'number', description: 'Number of dominant colors in color mode, default 8' },
        steps: { type: 'number', description: 'Posterization steps (1-16) when color=false, default 4' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const img = sharp(bytes, { failOn: 'none', limitInputPixels: MAX_TRACE_PIXELS })
      const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const { width, height } = info
      if (width * height > MAX_TRACE_PIXELS) throw new Error('vision_trace: image exceeds pixel budget')
      let svg
      if (args.color === false) {
        const steps = Math.max(1, Math.min(16, Number(args.steps) || 4))
        const gray = await sharp(bytes, { failOn: 'none', limitInputPixels: MAX_TRACE_PIXELS }).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true })
        const rgba = Buffer.alloc(width * height * 4)
        const levels = Array.from({ length: steps }, (_, i) => Math.round((i * 255) / Math.max(1, steps - 1)))
        for (let i = 0; i < width * height; i++) {
          const g = gray.data[i * gray.info.channels]
          let q = levels[0]
          for (const c of levels) if (Math.abs(c - g) < Math.abs(q - g)) q = c
          rgba[i * 4] = q; rgba[i * 4 + 1] = q; rgba[i * 4 + 2] = q; rgba[i * 4 + 3] = 255
        }
        const palette = levels.map((v) => '#' + v.toString(16).padStart(2, '0').repeat(3))
        svg = vtracer.convertPixels(rgba, width, height, { preset: 'poster', mode: 'spline', hierarchical: 'cutout', palette, maxColors: palette.length, simplify: 0.5, optimize: 1 })
      } else {
        const maxColors = Math.max(1, Math.min(16, Number(args.colors) || 8))
        const raw = Buffer.from(data)
        for (let i = 0; i < raw.length; i += 4) {
          const alpha = raw[i + 3]
          if (alpha === 0) { raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255 }
          else if (alpha < 255) {
            const a = alpha / 255
            raw[i] = Math.round(raw[i] * a + 255 * (1 - a))
            raw[i + 1] = Math.round(raw[i + 1] * a + 255 * (1 - a))
            raw[i + 2] = Math.round(raw[i + 2] * a + 255 * (1 - a))
          }
          raw[i + 3] = 255
        }
        svg = vtracer.convertPixels(raw, width, height, { preset: 'poster', mode: 'spline', hierarchical: 'cutout', maxColors, simplify: 0.5, optimize: 1 })
      }
      const stem = stemOf(args.image, 'trace')
      const saved = await saveArtifact(ws, artifactsRel, stem + '.svg', Buffer.from(svg))
      return JSON.stringify({ path: saved.path, workspaceRelativePath: saved.workspaceRelativePath, width, height, bytes: Buffer.byteLength(svg) })
    },
  })

  tools.push({
    name: 'vision_html_screenshot',
    description: 'Render a local .html/.htm file in the system Chrome/Edge (headless, network disabled by default) and save a PNG screenshot as an artifact. With fullPage: true the whole scrollable height is captured and pageHeight is reported.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Local .html/.htm file path' },
        width: { type: 'number', description: 'Viewport width, default 1200' },
        height: { type: 'number', description: 'Viewport height, default 720' },
        fullPage: { type: 'boolean', description: 'Capture full scrollable page (default false)' },
      },
      required: ['source'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const candidates = chromeCandidates()
      if (!candidates.length) throw new Error('vision_html_screenshot: no system Chrome/Edge found')
      const src = path.isAbsolute(args.source) ? args.source : path.resolve(ws, args.source)
      if (!fs.existsSync(src)) throw new Error('vision_html_screenshot: source not found: ' + src)
      const width = Math.max(200, Number(args.width) || 1200)
      const height = Math.max(200, Number(args.height) || 720)
      const fullPage = args.fullPage === true
      const browser = await puppeteer.launch({ executablePath: candidates[0], headless: true, args: ['--no-sandbox', '--disable-gpu'] })
      try {
        const page = await browser.newPage()
        await page.setViewport({ width, height })
        await page.goto('file:///' + src.split(path.sep).join('/'), { waitUntil: 'networkidle0', timeout: 30000 }).catch(async () => { await page.goto('file:///' + src.split(path.sep).join('/'), { waitUntil: 'load', timeout: 30000 }) })
        const png = await page.screenshot({ type: 'png', fullPage })
        const stem = fullPage ? 'shot-' + width + 'x' + height + '-fullpage' : 'shot-' + width + 'x' + height
        const saved = await saveArtifact(ws, artifactsRel, stemOf(args.source, stem) + '.png', png)
        const result = { path: saved.path, workspaceRelativePath: saved.workspaceRelativePath, width, height, bytes: png.length }
        if (fullPage) result.pageHeight = await page.evaluate(() => document.documentElement.scrollHeight)
        return JSON.stringify(result)
      } finally {
        await browser.close()
      }
    },
  })

  // Desktop capture: ALWAYS registered; privacy gate resolved per call (hot, no restart).
  // Gate order: runtime state file override -> config.desktopScreenshot -> provider default list.
  tools.push({
    name: 'vision_screenshot',
    description: 'Capture the desktop screen as a PNG artifact (Windows virtual screen / macOS main display / Linux root). Privacy-gated: enabled when the runtime toggle (~/.dsh-vision-sentinel/state.json desktopScreenshot), the config desktopScreenshot, or a default-on provider (e.g. local) allows it; otherwise returns ok:false with the enabling hint.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: stringOutput,
    async execute(_args, exec) {
      const state = readState()
      const candidates = sessionModelCandidates(exec)
      const providerHit = candidates.find((c) => defaultProviders.some((p) => c === p || c.startsWith(p + '/') || providerOf(c) === p))
      let enabled = false, source = 'denied'
      if (typeof state.desktopScreenshot === 'boolean') { enabled = state.desktopScreenshot; source = 'state-file' }
      else if (config.desktopScreenshot === true) { enabled = true; source = 'config' }
      else if (providerHit) { enabled = true; source = 'provider-default' }
      if (!enabled) {
        return JSON.stringify({
          ok: false,
          code: 'VISION_SCREENSHOT_DISABLED',
          provider: providerHit || null,
          hint: 'desktop screenshot is off for this session. Enable via: state file ~/.dsh-vision-sentinel/state.json {"desktopScreenshot": true} (hot, no restart), config desktopScreenshot: true, or run on a default-on provider (' + defaultProviders.join(', ') + ').',
        })
      }
      const ws = workspaceOf(exec)
      const stem = stemOf('desktop', 'screenshot')
      const target = path.resolve(ws, artifactsRel, stem + '.png')
      await fs.promises.mkdir(path.dirname(target), { recursive: true })
      if (process.platform === 'win32') {
        const script = "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size); $bmp.Save('" + target.replace(/'/g, "''") + "',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()"
        await new Promise((resolve, reject) => {
          const p = spawn('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' })
          p.on('exit', (c) => c === 0 ? resolve() : reject(new Error('desktop capture failed, exit ' + c)))
          p.on('error', reject)
        })
      } else if (process.platform === 'darwin') {
        await new Promise((resolve, reject) => {
          const p = spawn('screencapture', ['-x', target], { stdio: 'ignore' })
          p.on('exit', (c) => c === 0 ? resolve() : reject(new Error('screencapture failed, exit ' + c)))
          p.on('error', reject)
        })
      } else {
        throw new Error('vision_screenshot: linux capture needs ImageMagick import or scrot installed')
      }
      const bytes = await fs.promises.readFile(target)
      return JSON.stringify({ path: target, workspaceRelativePath: path.relative(ws, target).split(path.sep).join('/'), bytes: bytes.length, gate: source, provider: providerHit || null })
    },
  })

  return tools
}
