// Trusted-provider transition enforcement for the desktop-screenshot gate.
// Tracks a per-session trust signature; when it changes (trusted <-> untrusted)
// the state file is rewritten so the visible toggle follows the privacy rule:
// trusted on, untrusted off. Manual clicks between transitions still win.
import { sessionModelCandidates, providerOf } from './helpers.js'
import { readKnobs, writeStatePatch } from './state-store.js'

const trustSigBySession = new Map()

const sessionKeyOf = (exec) => {
  const s = exec && exec.agent && exec.agent.session
  for (const c of [s && s.id, s && s.header && s.header.id, s && s.header && s.header.sessionId]) {
    if (typeof c === 'string' && c !== '') return c
  }
  return 'default'
}

export function sessionTrusted(exec, config) {
  const knobs = readKnobs(config)
  const candidates = sessionModelCandidates(exec)
  return candidates.some((c) => knobs.trustedProviders.some((p) => c === p || c.startsWith(p + '/') || providerOf(c) === p))
}

export function installTrustedFlip(ctx, config) {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    try { enforceTrustedFlip(exec, config) } catch {}
    return downstream
  })
}

export function enforceTrustedFlip(exec, config) {
  const knobs = readKnobs(config)
  if (!knobs.trustedFlipEnabled) return null
  const candidates = sessionModelCandidates(exec)
  if (!candidates.length) return null
  const key = sessionKeyOf(exec)
  const sig = sessionTrusted(exec, config) ? 'T' : 'F'
  const prev = trustSigBySession.get(key)
  if (prev === undefined) { trustSigBySession.set(key, sig); return null }
  if (prev === sig) return null
  trustSigBySession.set(key, sig)
  writeStatePatch({ desktopScreenshot: sig === 'T' })
  return { session: key, from: prev, to: sig }
}
