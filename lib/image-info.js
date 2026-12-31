import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { workspaceOf, stringOutput } from './helpers.js'
import { readKnobs } from './state-store.js'


const storePathFor = (attachmentId) => {
  const m = String(attachmentId).match(/^sha256:([0-9a-f]{64})$/i)
  if (!m) return undefined
  const h = m[1]
  return path.join(os.homedir(), '.dsh', 'attachments', 'v1', 'objects', h.slice(0, 2), h)
}

const dimsOf = async (file) => {
  const meta = await sharp(file, { failOn: 'none' }).metadata()
  const st = fs.statSync(file)
  return { width: meta.width ?? 0, height: meta.height ?? 0, pixels: (meta.width ?? 0) * (meta.height ?? 0), format: meta.format, bytes: st.size }
}

export function buildImageInfoTools(config) {
  return [{
    name: 'vision_image_info',
    description: 'Report the TRUE original dimensions of an image (local file path or session attachment id) before trusting any coordinates from VIEWING it. Detection rule: compare these file dimensions against what the delivered view/note reports — equal means NOT compressed (whatever its size); different means the view was downscaled, so locate with vision_crop_ratio (fractional coords) and measure with vision_measure/vision_read_pixels on the file. Works on any channel without knowing the pixel ceiling.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path (workspace-relative or absolute)' },
        attachmentId: { type: 'string', description: 'Session attachment id (sha256:...) to inspect the persisted store copy instead' },
      },
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const knobs = readKnobs(config)
      const typicalCeiling = knobs.pixelCapEnabled ? knobs.maxArtifactPixels : Infinity
      if (args.attachmentId) {
        const p = storePathFor(args.attachmentId)
        if (!p || !fs.existsSync(p)) return JSON.stringify({ ok: false, code: 'STORE_COPY_NOT_FOUND', attachmentId: args.attachmentId, hint: 'persisted attachment copy not found in the host store; pass a local image path instead' })
        const d = await dimsOf(p)
        return JSON.stringify({ ok: true, source: 'attachment-store', attachmentId: args.attachmentId, storePath: p, ...d, exceedsTypicalCeiling: d.pixels > typicalCeiling })
      }
      if (typeof args.image !== 'string' || args.image.trim() === '') throw new Error('vision_image_info: provide image path or attachmentId')
      const ws = workspaceOf(exec)
      const p = path.isAbsolute(args.image) ? args.image : path.resolve(ws, args.image)
      if (!fs.existsSync(p)) throw new Error('vision_image_info: file not found: ' + p)
      const d = await dimsOf(p)
      return JSON.stringify({
        ok: true,
        source: 'file',
        path: p,
        ...d,
        exceedsTypicalCeiling: d.pixels > typicalCeiling,
        hint: d.pixels > TYPICAL_CEILING
          ? 'above the configured pixel ceiling (' + Math.round(typicalCeiling / 1_000_000) + 'MP) — the delivered view may be downscaled: verify view dimensions against these, and prefer vision_crop_ratio for locating'
          : 'small enough to view at full fidelity on typical channels',
      })
    },
  }]
}
