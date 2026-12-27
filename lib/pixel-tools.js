import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, parseBox, stringOutput } from './helpers.js'

const dim = async (bytes) => {
  const meta = await sharp(bytes, { failOn: 'none' }).metadata()
  return { width: meta.width ?? 0, height: meta.height ?? 0 }
}

export function buildPixelTools(config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  const tools = []
  const save = async (exec, stem, data) => saveArtifact(workspaceOf(exec), artifactsRel, stem + '.png', data)

  tools.push({
    name: 'vision_pixel_diff',
    description: 'Compare two images pixel by pixel (no model): returns the differing-pixel ratio, the worst 8x8-grid regions as original-pixel boxes, and writes a red heatmap PNG. The candidate is resized to the original size before comparing.',
    parameters: {
      type: 'object',
      properties: {
        original: { type: 'string', description: 'Reference image path' },
        rebuilt: { type: 'string', description: 'Candidate image path' },
        threshold: { type: 'number', description: 'Per-channel difference threshold, default 16' },
      },
      required: ['original', 'rebuilt'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const { ws } = { ws: workspaceOf(exec) }
      const refBytes = await readImageBytes(ws, args.original)
      const candBytes = await readImageBytes(ws, args.rebuilt)
      const { width, height } = await dim(refBytes)
      const threshold = Number.isFinite(Number(args.threshold)) ? Number(args.threshold) : 16
      const ref = await sharp(refBytes, { failOn: 'none' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const cand = await sharp(candBytes, { failOn: 'none' }).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const a = ref.data, b = cand.data
      const ch = ref.info.channels
      const grid = 8
      const cells = Array.from({ length: grid * grid }, () => ({ diff: 0, total: 0, minX: width, minY: height, maxX: -1, maxY: -1 }))
      let diffCount = 0
      const heat = Buffer.alloc(width * height * 3)
      const cw = width / grid, chh = height / grid
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * ch
          let d = 0
          for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a[i + c] - b[i + c]))
          const gi = Math.min(grid - 1, Math.floor(y / chh)) * grid + Math.min(grid - 1, Math.floor(x / cw))
          cells[gi].total++
          if (d > threshold) {
            diffCount++; cells[gi].diff++
            const cell = cells[gi]
            if (x < cell.minX) cell.minX = x; if (x > cell.maxX) cell.maxX = x
            if (y < cell.minY) cell.minY = y; if (y > cell.maxY) cell.maxY = y
            heat[(y * width + x) * 3] = 255
          } else {
            heat[(y * width + x) * 3] = a[i] >> 2; heat[(y * width + x) * 3 + 1] = a[i + 1] >> 2; heat[(y * width + x) * 3 + 2] = a[i + 2] >> 2
          }
        }
      }
      const heatmap = await sharp(heat, { raw: { width, height, channels: 3 } }).png().toBuffer()
      const stem = stemOf(args.rebuilt, 'pixel-diff')
      const saved = await save(exec, stem, heatmap)
      const worst = cells.map((c, i) => ({
        index: i, ratio: c.total ? +(c.diff / c.total).toFixed(4) : 0,
        box: c.maxX >= 0 ? [c.minX, c.minY, c.maxX + 1, c.maxY + 1] : null,
      })).filter((c) => c.ratio > 0).sort((x, y) => y.ratio - x.ratio).slice(0, 8)
      return JSON.stringify({ original: args.original, rebuilt: args.rebuilt, width, height, threshold, diffRatio: +(diffCount / (width * height)).toFixed(5), worstRegions: worst, heatmapPath: saved.path, heatmapWorkspaceRelativePath: saved.workspaceRelativePath })
    },
  })

  tools.push({
    name: 'vision_extract_foreground',
    description: 'Remove a solid-ish background (border flood fill with color tolerance, no model) and write the cutout as a transparent PNG artifact. Best for logos on uniform backgrounds.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string' },
        tolerance: { type: 'number', description: 'Max per-channel color distance from the background, default 40' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const tolerance = Number.isFinite(Number(args.tolerance)) ? Number(args.tolerance) : 40
      const { data, info } = await sharp(bytes, { failOn: 'none' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const { width, height } = info
      const idx = (x, y) => (y * width + x) * 4
      const near = (i, bg) => Math.abs(data[i] - bg[0]) <= tolerance && Math.abs(data[i + 1] - bg[1]) <= tolerance && Math.abs(data[i + 2] - bg[2]) <= tolerance
      // background color = most common border pixel color (4-bit bucketed)
      const counts = new Map()
      const borderPixels = []
      for (let x = 0; x < width; x++) { borderPixels.push([x, 0], [x, height - 1]) }
      for (let y = 0; y < height; y++) { borderPixels.push([0, y], [width - 1, y]) }
      for (const [x, y] of borderPixels) {
        const i = idx(x, y)
        const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      let bestKey = -1, bestN = 0
      for (const [k, n] of counts) if (n > bestN) { bestN = n; bestKey = k }
      const bg = [(bestKey >> 8) & 15, (bestKey >> 4) & 15, bestKey & 15].map((v) => v * 17)
      const seen = new Uint8Array(width * height)
      const queue = []
      for (const [x, y] of borderPixels) {
        const p = y * width + x
        if (!seen[p] && near(idx(x, y), bg)) { seen[p] = 1; queue.push(p) }
      }
      while (queue.length) {
        const p = queue.pop()
        const x = p % width, y = (p - x) / width
        data[p * 4 + 3] = 0
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const np = ny * width + nx
          if (!seen[np] && near(idx(nx, ny), bg)) { seen[np] = 1; queue.push(np) }
        }
      }
      const out = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer()
      const stem = stemOf(args.image, 'foreground')
      const saved = await saveArtifact(ws, artifactsRelOf(config), stem + '.png', out)
      return JSON.stringify({ path: saved.path, workspaceRelativePath: saved.workspaceRelativePath, background: '#' + bg.map((v) => v.toString(16).padStart(2, '0')).join(''), removedRatio: +(seen.reduce((s, v) => s + v, 0) / (width * height)).toFixed(4) })
    },
  })

  return tools
}

const artifactsRelOf = (config) => typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
