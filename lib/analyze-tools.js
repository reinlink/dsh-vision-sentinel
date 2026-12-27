import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, parseBox, stringOutput } from './helpers.js'

const artifactsRelOf = (config) => typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'

export function buildAnalyzeTools(config) {
  const tools = []

  tools.push({
    name: 'vision_read_pixels',
    description: 'Read exact sampled decoded RGBA pixels from a local image file (no model, no resize). region [x1,y1,x2,y2] uses half-open coordinates; rows/columns 1..8 sample a grid inside the region.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path, workspace-relative or absolute' },
        region: { type: 'array', items: { type: 'number' }, description: '[x1,y1,x2,y2] half-open pixel box' },
        rows: { type: 'number', description: 'sample rows 1..8, default 1' },
        columns: { type: 'number', description: 'sample columns 1..8, default 1' },
      },
      required: ['image', 'region'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const meta = await sharp(bytes, { failOn: 'none' }).metadata()
      const width = meta.width ?? 0, height = meta.height ?? 0
      const r = args.region
      if (!Array.isArray(r) || r.length !== 4 || r.some((n) => !Number.isInteger(n))) throw new Error('vision_read_pixels: region must be [x1,y1,x2,y2] integers')
      const [x1, y1, x2, y2] = r
      if (x2 <= x1 || y2 <= y1 || x2 > width || y2 > height) throw new Error('vision_read_pixels: region invalid or out of bounds (' + width + 'x' + height + ')')
      const rows = Math.max(1, Math.min(8, Number(args.rows) || 1))
      const cols = Math.max(1, Math.min(8, Number(args.columns) || 1))
      const { data, info } = await sharp(bytes, { failOn: 'none' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const ch = info.channels
      const values = []
      for (let ry = 0; ry < rows; ry++) {
        const rowVals = []
        const y = y1 + Math.floor((ry * (y2 - y1)) / rows) + (rows > 1 ? 0 : Math.floor((y2 - y1) / 2))
        for (let cx = 0; cx < cols; cx++) {
          const x = x1 + (rows === 1 && cols === 1 ? Math.floor((x2 - x1) / 2) : Math.floor((cx * (x2 - x1)) / cols))
          const i = (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * ch
          rowVals.push([data[i], data[i + 1], data[i + 2], 255])
        }
        values.push(rowVals)
      }
      return JSON.stringify({ image: args.image, region: r, rows, columns: cols, sampledAt: values.map((row, ry) => row.map((_, cx) => [x1 + (rows === 1 && cols === 1 ? Math.floor((x2 - x1) / 2) : Math.floor((cx * (x2 - x1)) / cols)), y1 + (rows === 1 ? Math.floor((y2 - y1) / 2) : Math.floor((ry * (y2 - y1)) / rows))])), values })
    },
  })

  tools.push({
    name: 'vision_measure',
    description: 'Local pixel measurement, no model: scans uniform (near-constant-color) row bands or column bands inside an image region and reports their exact pixel extents. Use it to measure blank gaps/spacings, e.g. how many pixels of empty space sit between two UI areas. axis=y scans horizontal bands (rows), axis=x scans vertical bands (columns).',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path, workspace-relative or absolute' },
        axis: { type: 'string', description: 'y = horizontal bands (default), x = vertical bands' },
        region: { type: 'string', description: 'optional "x1,y1,x2,y2" box to scan inside; default = whole image' },
        tolerance: { type: 'number', description: 'max per-row population std-dev of luminance to count as uniform, default 6' },
        minRun: { type: 'number', description: 'minimum band length in pixels to report, default 4' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const meta = await sharp(bytes, { failOn: 'none' }).metadata()
      const width = meta.width ?? 0, height = meta.height ?? 0
      let x1 = 0, y1 = 0, x2 = width, y2 = height
      if (args.region) {
        const box = parseBox(args.region)
        if (!box) throw new Error('vision_measure: invalid region')
        x1 = Math.max(0, box.x1); y1 = Math.max(0, box.y1); x2 = Math.min(width, box.x2); y2 = Math.min(height, box.y2)
      }
      const axis = args.axis === 'x' ? 'x' : 'y'
      const tolerance = Number.isFinite(Number(args.tolerance)) ? Number(args.tolerance) : 6
      const minRun = Math.max(1, Number(args.minRun) || 4)
      const { data, info } = await sharp(bytes, { failOn: 'none' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const ch = info.channels
      const lumAt = (x, y) => { const i = (y * width + x) * ch; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] }
      const uniform = (fixed, from, to, horizontal) => {
        let sum = 0, sum2 = 0, n = 0
        const vals = []
        const step = Math.max(1, Math.floor((to - from) / 400))
        for (let v = from; v < to; v += step) {
          const l = horizontal ? lumAt(v, fixed) : lumAt(fixed, v)
          vals.push(l); sum += l; sum2 += l * l; n++
        }
        if (!n) return true
        const mean = sum / n
        const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean))
        return std < tolerance
      }
      const len = axis === 'y' ? height : width
      const from = axis === 'y' ? y1 : x1
      const to = axis === 'y' ? y2 : x2
      const bands = []
      let start = -1
      for (let v = from; v < to; v++) {
        const ok = axis === 'y' ? uniform(v, x1, x2, true) : uniform(v, y1, y2, false)
        if (ok) { if (start < 0) start = v }
        else if (start >= 0) { if (v - start >= minRun) bands.push({ start, end: v }); start = -1 }
      }
      if (start >= 0 && to - start >= minRun) bands.push({ start, end: to })
      bands.sort((a, b) => (b.end - b.start) - (a.end - a.start))
      const report = bands.slice(0, 10).map((b) => ({ start: b.start, end: b.end, length: b.end - b.start })).sort((a, b) => a.start - b.start)
      return JSON.stringify({ image: args.image, size: { width, height }, axis, region: [x1, y1, x2, y2], tolerance, minRun, bands: report, largest: report.length ? report.reduce((m, b) => b.length > m.length ? b : m) : null })
    },
  })

  tools.push({
    name: 'vision_materialize',
    description: 'Copy a readable local image into a stable content-addressed file in the session workspace (.dsh-vision-sentinel/materialize). Returns both an absolute path and a shorter workspaceRelativePath for later tool or shell calls. No model/network call.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Readable local image path (workspace-relative or absolute)' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const hash = crypto.createHash('sha256').update(bytes).digest('hex')
      const ext = (path.extname(String(args.image)) || '.png').toLowerCase()
      const dir = path.resolve(ws, artifactsRelOf(config), '..', 'materialize')
      await fs.promises.mkdir(dir, { recursive: true })
      const name = hash.slice(0, 32) + ext
      const target = path.join(dir, name)
      if (!fs.existsSync(target)) await fs.promises.writeFile(target, bytes)
      return JSON.stringify({ path: target, workspaceRelativePath: path.relative(ws, target).split(path.sep).join('/'), bytes: bytes.length, sha256: hash })
    },
  })

  return tools
}
