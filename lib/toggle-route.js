// Host-side routes for the desktop-screenshot gate + client settings page.
// GET  /_dsh/vision-sentinel/screenshot-state   -> current effective state
// POST /_dsh/vision-sentinel/screenshot-toggle  -> {enabled: bool|null} write state file
// GET  /_dsh/vision-sentinel/settings           -> knobs (state overrides + config defaults)
// POST /_dsh/vision-sentinel/settings           -> patch state.json knobs
import fs from 'node:fs'
import path from 'node:path'
import { STATE_FILE, readStateRaw, writeStatePatch, readKnobs } from './state-store.js'

export { STATE_FILE }

export function readScreenshotState() {
  const s = readStateRaw()
  return typeof s.desktopScreenshot === 'boolean' ? s.desktopScreenshot : null
}

const json = (res, code, body) => {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.writeHead(code)
  res.end(JSON.stringify(body))
}

const sameOrigin = (req) => {
  const site = String(req.headers?.['sec-fetch-site'] ?? '')
  return site === '' || site === 'same-origin' || site === 'none' || site === 'localhost'
}

const configDefaultsOf = (config) => ({
  maxArtifactPixels: Number(config.maxArtifactPixels) > 0 ? Number(config.maxArtifactPixels) : 4000000,
  ocrCache: config.ocrCache !== false,
  screenshotDefaultProviders: Array.isArray(config.screenshotDefaultProviders) ? config.screenshotDefaultProviders : ['local'],
})

export function registerToggleRoute(ctx, config) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: '/_dsh/vision-sentinel/screenshot-state',
      handler: async (req, res) => {
        if (req.method !== 'GET') { res.writeHead(405, { allow: 'GET' }); res.end(); return }
        if (!sameOrigin(req)) { json(res, 403, { ok: false, error: 'cross-origin' }); return }
        const override = readScreenshotState()
        const configDefault = config.desktopScreenshot === true
        const knobs = readKnobs(config)
        json(res, 200, {
          ok: true,
          override,
          configDefault,
          effectiveGlobal: override === null ? configDefault : override,
          defaultProviders: knobs.trustedProviders,
        })
      },
    }), 'vision-sentinel: screenshot-state route')

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: '/_dsh/vision-sentinel/screenshot-toggle',
      handler: async (req, res) => {
        if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end(); return }
        if (!sameOrigin(req)) { json(res, 403, { ok: false, error: 'cross-origin' }); return }
        let body = ''
        for await (const chunk of req) { body += chunk; if (body.length > 4096) break }
        let enabled
        try { const p = JSON.parse(body || '{}'); enabled = p.enabled === true ? true : p.enabled === false ? false : null }
        catch { json(res, 400, { ok: false, error: 'bad json' }); return }
        if (enabled === null) {
          const s = readStateRaw()
          delete s.desktopScreenshot
          fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
          fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2))
        } else {
          writeStatePatch({ desktopScreenshot: enabled })
        }
        json(res, 200, { ok: true, override: readScreenshotState() })
      },
    }), 'vision-sentinel: screenshot-toggle route')

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: '/_dsh/vision-sentinel/settings',
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'POST') { res.writeHead(405, { allow: 'GET, POST' }); res.end(); return }
        if (!sameOrigin(req)) { json(res, 403, { ok: false, error: 'cross-origin' }); return }
        if (req.method === 'GET') {
          const knobs = readKnobs(config)
          const raw = readStateRaw()
          json(res, 200, {
            ok: true,
            knobs,
            configDefaults: configDefaultsOf(config),
            overrides: {
              maxArtifactPixels: Number.isFinite(Number(raw.maxArtifactPixels)) && Number(raw.maxArtifactPixels) > 0 ? Number(raw.maxArtifactPixels) : null,
              ocrCache: typeof raw.ocrCache === 'boolean' ? raw.ocrCache : null,
              screenshotDefaultProviders: Array.isArray(raw.screenshotDefaultProviders) ? raw.screenshotDefaultProviders : null,
            },
          })
          return
        }
        let body = ''
        for await (const chunk of req) { body += chunk; if (body.length > 8192) break }
        let p
        try { p = JSON.parse(body || '{}') } catch { json(res, 400, { ok: false, error: 'bad json' }); return }
        const patch = {}
        if (p.maxArtifactPixels !== undefined) {
          const n = Number(p.maxArtifactPixels)
          if (!Number.isFinite(n) || n <= 0) { json(res, 400, { ok: false, error: 'maxArtifactPixels must be > 0' }); return }
          patch.maxArtifactPixels = Math.round(n)
        }
        if (p.pixelCapEnabled !== undefined) {
          if (typeof p.pixelCapEnabled !== 'boolean') { json(res, 400, { ok: false, error: 'pixelCapEnabled must be boolean' }); return }
          patch.pixelCapEnabled = p.pixelCapEnabled
        }
        if (p.trustedFlipEnabled !== undefined) {
          if (typeof p.trustedFlipEnabled !== 'boolean') { json(res, 400, { ok: false, error: 'trustedFlipEnabled must be boolean' }); return }
          patch.trustedFlipEnabled = p.trustedFlipEnabled
        }
        if (p.ocrCache !== undefined) {
          if (typeof p.ocrCache !== 'boolean') { json(res, 400, { ok: false, error: 'ocrCache must be boolean' }); return }
          patch.ocrCache = p.ocrCache
        }
        if (p.screenshotDefaultProviders !== undefined) {
          if (!Array.isArray(p.screenshotDefaultProviders) || p.screenshotDefaultProviders.some((x) => typeof x !== 'string')) { json(res, 400, { ok: false, error: 'screenshotDefaultProviders must be string[]' }); return }
          patch.screenshotDefaultProviders = p.screenshotDefaultProviders.map((x) => x.trim()).filter((x) => x !== '')
        }
        writeStatePatch(patch)
        json(res, 200, { ok: true, knobs: readKnobs(config) })
      },
    }), 'vision-sentinel: settings route')
  })
}