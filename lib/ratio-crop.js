import sharp from 'sharp'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, stringOutput } from './helpers.js'
import { readKnobs } from './state-store.js'

export function buildRatioCropTools(config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  return [{
    name: 'vision_crop_ratio',
    description: 'Crop a FRACTIONAL region (x1,y1,x2,y2 as 0..1 ratios of width/height) from the ORIGINAL full-resolution file. Use this whenever viewing a downscaled/compressed version of a large image (host notices like 从原始像素压缩到目标像素, or any resize): ratios survive aspect-preserving downscale, so the crop maps exactly back to original pixels. The written artifact is capped under a 4MP vision ceiling by default, and the result reports the exact original-pixel box used for follow-up pixel work.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path, workspace-relative or absolute' },
        region: { type: 'array', items: { type: 'number' }, description: '[x1,y1,x2,y2] fractional coordinates in 0..1, e.g. [0.42,0.6,0.97,0.66]' },
        maxOutputPixels: { type: 'number', description: 'cap for the written artifact so it stays viewable; defaults to config maxArtifactPixels (4000000)' },
      },
      required: ['image', 'region'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const meta = await sharp(bytes, { failOn: 'none' }).metadata()
      const W = meta.width ?? 0, H = meta.height ?? 0
      const r = args.region
      if (!Array.isArray(r) || r.length !== 4 || r.some((n) => !Number.isFinite(n))) throw new Error('vision_crop_ratio: region must be [x1,y1,x2,y2] fractions in 0..1')
      const [fx1, fy1, fx2, fy2] = r
      if (fx1 < 0 || fy1 < 0 || fx2 > 1 || fy2 > 1 || fx2 <= fx1 || fy2 <= fy1) throw new Error('vision_crop_ratio: invalid fractional region')
      const x1 = Math.round(fx1 * W), y1 = Math.round(fy1 * H)
      const x2 = Math.min(W, Math.round(fx2 * W)), y2 = Math.min(H, Math.round(fy2 * H))
      if (x2 - x1 < 1 || y2 - y1 < 1) throw new Error('vision_crop_ratio: region collapses to empty')
      const knobs = readKnobs(config)
      const cap = Number(args.maxOutputPixels) > 0 ? Number(args.maxOutputPixels) : (knobs.pixelCapEnabled ? knobs.maxArtifactPixels : Infinity)
      let pipeline = sharp(bytes, { failOn: 'none' }).extract({ left: x1, top: y1, width: x2 - x1, height: y2 - y1 })
      const pixels = (x2 - x1) * (y2 - y1)
      let downscaled = false
      if (pixels > cap) {
        const s = Math.sqrt(cap / pixels)
        pipeline = pipeline.resize(Math.max(1, Math.round((x2 - x1) * s)), Math.max(1, Math.round((y2 - y1) * s)), { fit: 'fill' })
        downscaled = true
      }
      const out = await pipeline.png().toBuffer()
      const stem = stemOf(args.image, 'ratio-crop')
      const saved = await saveArtifact(ws, artifactsRel, stem + '.png', out)
      return JSON.stringify({
        path: saved.path,
        workspaceRelativePath: saved.workspaceRelativePath,
        originalSize: { width: W, height: H },
        pixelBox: { x1, y1, x2, y2 },
        fractionalRegion: r,
        pixels,
        downscaledForCeiling: downscaled,
      })
    },
  }]
}
