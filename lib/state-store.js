// Single owner of ~/.dsh-vision-sentinel/state.json runtime overrides.
// Precedence everywhere: state.json > cordis config > built-in defaults.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const STATE_FILE = process.env.VS_STATE_FILE && process.env.VS_STATE_FILE !== ''
  ? process.env.VS_STATE_FILE
  : path.join(os.homedir(), '.dsh-vision-sentinel', 'state.json')

export function readStateRaw() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch { return {} }
}

export function writeStatePatch(patchIn) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
  let s = {}
  try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch { s = {} }
  Object.assign(s, patchIn)
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2))
  return s
}

export function readKnobs(config) {
  const s = readStateRaw()
  const capState = Number(s.maxArtifactPixels)
  const capConfig = Number(config && config.maxArtifactPixels)
  const maxArtifactPixels = Number.isFinite(capState) && capState > 0
    ? capState
    : (Number.isFinite(capConfig) && capConfig > 0 ? capConfig : 4000000)
  const ocrCache = typeof s.ocrCache === 'boolean' ? s.ocrCache : !(config && config.ocrCache === false)
  const trusted = Array.isArray(s.screenshotDefaultProviders)
    ? s.screenshotDefaultProviders.filter((x) => typeof x === 'string' && x.trim() !== '')
    : (Array.isArray(config && config.screenshotDefaultProviders) ? config.screenshotDefaultProviders : ['local'])
  const ttl = Number(config && config.ocrCacheTtlSeconds)
  const maxEntries = Number(config && config.ocrCacheMaxEntries)
  const boolKnob = (stateKey, configKey) => typeof s[stateKey] === 'boolean' ? s[stateKey] : !(config && config[configKey] === false)
  return {
    pixelCapEnabled: boolKnob('pixelCapEnabled', 'pixelCapEnabled'),
    trustedFlipEnabled: boolKnob('trustedFlipEnabled', 'trustedFlipEnabled'),
    maxArtifactPixels,
    ocrCache,
    ocrCacheTtlSeconds: Number.isFinite(ttl) ? ttl : 3600,
    ocrCacheMaxEntries: Number.isFinite(maxEntries) && maxEntries > 0 ? maxEntries : 200,
    trustedProviders: trusted,
  }
}
