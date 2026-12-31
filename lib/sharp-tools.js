import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, parseBox, stringOutput } from './helpers.js'
import { readKnobs } from './state-store.js'

const dim = async (bytes) => {
  const meta = await sharp(bytes, { failOn: 'none' }).metadata()
  return { width: meta.width ?? 0, height: meta.height ?? 0 }
}

export function buildTools(config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  const tools = []

  const ctxOf = (exec) => ({ ws: workspaceOf(exec), save: (stem, suffix, data) => saveArtifact(workspaceOf(exec), artifactsRel, stem + '-' + suffix + '.png', data) })

  tools.push({
    name: 'vision_crop',
    description: 'Crop a pixel region (x1,y1,x2,y2 in ORIGINAL pixels) out of an image and write the result as a PNG artifact for a closer look. Regions exceeding the configured pixel ceiling (config maxArtifactPixels, default 4MP) are downscaled; crop smaller for exact pixels. If you are looking at a downscaled/compressed view of a large image, prefer vision_crop_ratio (fractional 0..1 coordinates map exactly back to original pixels).',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path (png/jpeg/webp/gif), workspace-relative or absolute' },
        region: { type: 'string', description: 'Pixel box "x1,y1,x2,y2" in original image coordinates' },
      },
      required: ['image', 'region'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const { ws } = ctxOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const { width, height } = await dim(bytes)
      const box = parseBox(args.region)
      if (!box) throw new Error('vision_crop: invalid region (expect "x1,y1,x2,y2" integers)')
      if (box.x2 > width || box.y2 > height) throw new Error('vision_crop: region exceeds image bounds (' + width + 'x' + height + ')')
      let pipeline = sharp(bytes, { failOn: 'none' }).extract({ left: box.x1, top: box.y1, width: box.x2 - box.x1, height: box.y2 - box.y1 })
      const w = box.x2 - box.x1, h = box.y2 - box.y1
      const knobs = readKnobs(config)
      const maxPixels = knobs.pixelCapEnabled ? knobs.maxArtifactPixels : Infinity
      if (w * h > maxPixels) {
        const scale = Math.sqrt(maxPixels / (w * h))
        pipeline = pipeline.resize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), { fit: 'fill' })
      }
      const cropped = await pipeline.png().toBuffer()
      const stem = stemOf(args.image, 'crop-' + box.x1 + '-' + box.y1 + '-' + box.x2 + '-' + box.y2)
      const saved = await ctxOf(exec).save(stem, '', cropped)
      const meta = await sharp(cropped).metadata()
      return JSON.stringify({ path: saved.path, workspaceRelativePath: saved.workspaceRelativePath, width: meta.width, height: meta.height, bytes: cropped.length })
    },
  })

  tools.push({
    name: 'vision_colors',
    description: 'Extract the dominant colors of an image with their share of pixels, e.g. to match a palette when rebuilding a UI.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string' },
        top: { type: 'number', description: 'How many colors to return, default 8' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const { ws } = ctxOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const top = Math.max(1, Math.min(32, Number(args.top) || 8))
      const img = sharp(bytes, { failOn: 'none' }).resize(96, 96, { fit: 'inside' }).removeAlpha()
      const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
      const buckets = new Map()
      for (let i = 0; i < data.length; i += info.channels) {
        const r = data[i], g = data[i + 1], b = data[i + 2]
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
        const e = buckets.get(key)
        if (e) { e.n++; e.r += r; e.g += g; e.b += b }
        else buckets.set(key, { n: 1, r, g, b })
      }
      const total = [...buckets.values()].reduce((s, e) => s + e.n, 0)
      const colors = [...buckets.values()]
        .sort((a, b) => b.n - a.n)
        .slice(0, top)
        .map((e) => {
          const hex = '#' + [e.r, e.g, e.b].map((v) => Math.round(v / e.n).toString(16).padStart(2, '0')).join('')
          return { hex, share: +(e.n / total).toFixed(4) }
        })
      return JSON.stringify({ image: args.image, total, colors })
    },
  })

  return tools
}
