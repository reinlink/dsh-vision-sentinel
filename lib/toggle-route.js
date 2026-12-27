// Host-side hot toggle endpoints for the desktop-screenshot gate.
// GET  /_dsh/vision-sentinel/screenshot-state   -> current effective state
// POST /_dsh/vision-sentinel/screenshot-toggle  -> {enabled: bool|null} write state file
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const STATE_FILE = path.join(os.homedir(), '.dsh-vision-sentinel', 'state.json')

export function readScreenshotState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    return typeof s.desktopScreenshot === 'boolean' ? s.desktopScreenshot : null
  } catch { return null }
}

function writeScreenshotState(value) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
  let s = {}
  try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch { s = {} }
  if (value === null) delete s.desktopScreenshot
  else s.desktopScreenshot = value === true
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2))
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
        json(res, 200, {
          ok: true,
          override,
          configDefault,
          effectiveGlobal: override === null ? configDefault : override,
          defaultProviders: Array.isArray(config.screenshotDefaultProviders) ? config.screenshotDefaultProviders : ['local'],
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
        const next = writeScreenshotState(enabled)
        json(res, 200, { ok: true, override: next })
      },
    }), 'vision-sentinel: screenshot-toggle route')
  })
}
