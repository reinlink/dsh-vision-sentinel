import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { createWorker } from 'tesseract.js'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, stringOutput } from './helpers.js'
import { readKnobs } from './state-store.js'

const cacheDir = path.join(os.homedir(), '.dsh-vision-sentinel', 'ocr-cache')
let workerPromise = null
const getWorker = async (lang) => {
  if (!workerPromise) {
    fs.mkdirSync(cacheDir, { recursive: true })
    workerPromise = createWorker(lang, { cachePath: cacheDir }).catch((e) => { workerPromise = null; throw e })
  }
  return workerPromise
}

export function buildOcrTools(config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  const defaultLang = typeof config.ocrLang === 'string' && config.ocrLang !== '' ? config.ocrLang : 'chi_sim+eng'
  const resultCache = new Map()
  const cacheGet = (key, knobs) => {
    const hit = resultCache.get(key)
    if (!hit) return undefined
    const ttlMs = knobs.ocrCacheTtlSeconds * 1000
    if (ttlMs > 0 && Date.now() - hit.at > ttlMs) { resultCache.delete(key); return undefined }
    return hit.text
  }
  const cacheSet = (key, text, knobs) => {
    resultCache.set(key, { text, at: Date.now() })
    while (resultCache.size > knobs.ocrCacheMaxEntries) resultCache.delete(resultCache.keys().next().value)
  }
  const recognizeCached = async (buf, lang) => {
    const knobs = readKnobs(config)
    const key = crypto.createHash('sha256').update(buf).update('|').update(lang).digest('hex')
    if (knobs.ocrCache) {
      const hit = cacheGet(key, knobs)
      if (hit !== undefined) return hit
    }
    const worker = await getWorker(lang)
    const { data } = await worker.recognize(buf)
    const text = String(data.text || '')
    if (knobs.ocrCache) cacheSet(key, text, knobs)
    return text
  }
  const tools = []

  tools.push({
    name: 'vision_ocr',
    description: 'Transcribe TEXT from an image using LOCAL tesseract (tesseract.js WASM, no model/network at recognition time; traineddata downloads once on first use). Engine is always local — there is no vision-model fallback in this plugin.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path (png/jpeg/webp/gif), workspace-relative or absolute' },
        lang: { type: 'string', description: 'tesseract language(s), default chi_sim+eng' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: stringOutput,
    async execute(args, exec) {
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const lang = typeof args.lang === 'string' && args.lang.trim() !== '' ? args.lang.trim() : defaultLang
      const text = await recognizeCached(bytes, lang)
      return JSON.stringify({ image: args.image, engine: 'tesseract.js (local)', lang, chars: text.length, text })
    },
  })

  tools.push({
    name: 'vision_long_screenshot_ocr',
    description: 'Transcribe a LONG screenshot (chat logs, long documents) into ordered Markdown: splits the image into overlapping horizontal chunks, OCRs each with local tesseract, and stitches in reading order. Writes chunk PNGs, the Markdown and a manifest into the artifacts dir.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string' },
        chunkHeight: { type: 'number', description: 'Chunk height in pixels, default 1200' },
        overlap: { type: 'number', description: 'Overlap between adjacent chunks in pixels, default 120' },
        lang: { type: 'string', description: 'tesseract language(s), default chi_sim+eng' },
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
      const chunkHeight = Math.max(100, Number(args.chunkHeight) || 1200)
      const overlap = Math.max(0, Math.min(chunkHeight - 50, Number(args.overlap ?? 120)))
      const lang = typeof args.lang === 'string' && args.lang.trim() !== '' ? args.lang.trim() : defaultLang
      const stem = stemOf(args.image, 'long-ocr')
      const dir = path.resolve(ws, artifactsRel, stem)
      await fs.promises.mkdir(dir, { recursive: true })
      const parts = []
      const chunkFiles = []
      for (let top = 0; top < height; top += chunkHeight - overlap) {
        const h = Math.min(chunkHeight, height - top)
        if (h < 50) break
        const buf = await sharp(bytes, { failOn: 'none' }).extract({ left: 0, top, width, height: h }).png().toBuffer()
        const name = 'chunk-' + String(parts.length).padStart(3, '0') + '.png'
        await fs.promises.writeFile(path.join(dir, name), buf)
        chunkFiles.push(name)
        const text = await recognizeCached(buf, lang)
        parts.push({ index: parts.length, top, height: h, file: name, text })
        if (top + h >= height) break
      }
      const md = parts.map((p) => '<!-- chunk ' + p.index + ' y=' + p.top + '..' + (p.top + p.height) + ' file=' + p.file + ' -->\n' + p.text.trim()).join('\n\n')
      const mdPath = path.join(dir, 'transcript.md')
      await fs.promises.writeFile(mdPath, md, 'utf8')
      const manifest = { image: args.image, size: { width, height }, chunkHeight, overlap, lang, chunks: parts.length, markdown: mdPath, chunkFiles }
      await fs.promises.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
      return JSON.stringify({ markdownPath: mdPath, workspaceRelativePath: path.relative(ws, mdPath).split(path.sep).join('/'), chunks: parts.length, preview: md.slice(0, 500) })
    },
  })

  return tools
}
