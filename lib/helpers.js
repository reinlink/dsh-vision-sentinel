import fs from 'node:fs'
import path from 'node:path'

export const workspaceOf = (exec) => {
  const session = exec && exec.agent && exec.agent.session
  const cwd = session && session.header && session.header.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd()
}

export async function readImageBytes(wsRoot, source) {
  const p = path.isAbsolute(source) ? source : path.resolve(wsRoot, source)
  if (!fs.existsSync(p)) throw new Error('image not found: ' + p)
  return fs.promises.readFile(p)
}

export function stemOf(source, suffix) {
  let base = path.basename(String(source))
  base = base.replace(/\.[a-z0-9]+$/i, '')
  base = base.replace(/[^A-Za-z0-9_\u4e00-\u9fff-]+/g, '_').slice(0, 48) || 'image'
  const stamp = Date.now().toString(36)
  return suffix ? base + '-' + suffix + '-' + stamp : base + '-' + stamp
}

export async function saveArtifact(wsRoot, artifactsRel, name, data) {
  const dir = path.resolve(wsRoot, artifactsRel)
  await fs.promises.mkdir(dir, { recursive: true })
  const target = path.join(dir, name)
  await fs.promises.writeFile(target, data)
  return { path: target, workspaceRelativePath: path.relative(wsRoot, target).split(path.sep).join('/') }
}

export function parseBox(region) {
  const parts = String(region).split(',').map((s) => Number(s.trim()))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return undefined
  const [x1, y1, x2, y2] = parts
  if (x2 <= x1 || y2 <= y1) return undefined
  return { x1, y1, x2, y2 }
}

export function sessionModelCandidates(exec) {
  const s = exec && exec.agent && exec.agent.session
  const out = []
  for (const c of [s && s.header && s.header.model, s && s.model, exec && exec.agent && exec.agent.model, exec && exec.model]) {
    if (typeof c === 'string' && c) out.push(c)
  }
  return out
}

export function providerOf(modelString) {
  const i = String(modelString).indexOf('/')
  return i > 0 ? String(modelString).slice(0, i) : ''
}

export const stringOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}
