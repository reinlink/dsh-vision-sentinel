import sharp from 'sharp'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildOcrTools } from './lib/ocr-tools.js'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-ocr-'))
const p = path.join(tmp, 't.png')
fs.writeFileSync(p, await sharp({ create: { width: 500, height: 150, channels: 3, background: '#ffffff' } }).png().toBuffer())
const exec = { agent: { session: { header: { cwd: tmp } } }, callId: 1 }
const ocr = buildOcrTools({}).find(t => t.name === 'vision_ocr')
const t0 = Date.now(); const a = JSON.parse(await ocr.execute({ image: p, lang: 'eng' }, exec)); const t1 = Date.now()
const t2 = Date.now(); const b = JSON.parse(await ocr.execute({ image: p, lang: 'eng' }, exec)); const t3 = Date.now()
console.log('first', (t1 - t0) + 'ms | second(cached)', (t3 - t2) + 'ms | identical:', a.text === b.text, '| chars', a.chars)
fs.rmSync(tmp, { recursive: true, force: true })