// dsh-vision-sentinel: standalone local pixel-vision tools for DSH.
// No model routing, no session gating, no cloud vision calls.
// NOTE: shares vision_* tool names with dsh-vision-router — disable the
// router plugin before enabling this one.

import z from '@deepseek-ai/schemastery'
import { buildTools } from './lib/sharp-tools.js'
import { buildPixelTools } from './lib/pixel-tools.js'
import { buildAnalyzeTools } from './lib/analyze-tools.js'
import { buildPresentTools } from './lib/present-tools.js'
import { buildMiscTools } from './lib/misc-tools.js'
import { buildOcrTools } from './lib/ocr-tools.js'
import { buildRatioCropTools } from './lib/ratio-crop.js'
import { buildImageInfoTools } from './lib/image-info.js'
import { installReadImageNote } from './lib/readimage-note.js'
import { installTrustedFlip } from './lib/trusted-flip.js'
import { registerToggleRoute } from './lib/toggle-route.js'

export const name = 'vision-sentinel'
export const inject = ['tools']

export const Config = z.object({
  artifactsDir: z.string().default('.dsh-vision-sentinel/artifacts'),
  ocrLang: z.string().default('chi_sim+eng'),
  desktopScreenshot: z.boolean().default(false),
  screenshotDefaultProviders: z.array(z.string()).default(['local']),
  maxArtifactPixels: z.number().default(4000000),
  ocrCache: z.boolean().default(true),
  ocrCacheTtlSeconds: z.number().default(3600),
  ocrCacheMaxEntries: z.number().default(200),
  pixelCapEnabled: z.boolean().default(true),
  trustedFlipEnabled: z.boolean().default(true),
})

export function apply(ctx, config = {}) {
  registerToggleRoute(ctx, config)
  installReadImageNote(ctx)
  installTrustedFlip(ctx, config)
  const defs = [
    ...buildTools(config),
    ...buildPixelTools(config),
    ...buildAnalyzeTools(config),
    ...buildRatioCropTools(config),
    ...buildImageInfoTools(config),
    ...buildPresentTools(ctx, config),
    ...buildMiscTools(ctx, config),
    ...buildOcrTools(config),
  ]
  for (const def of defs) {
    ctx.effect(() => ctx.tools.register(def), 'vision-sentinel: ' + def.name)
  }
}
