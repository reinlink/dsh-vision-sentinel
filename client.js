// dsh-vision-sentinel client: composer privacy toggle + settings page section.
// Settings panel follows the host settings-card design language (border-l2 card,
// two-column field grid, role=switch toggles, 34px inputs) as seen in dsh-pet.
// The toggle re-polls host state every 5s and on window focus so host-side
// trusted-provider auto-flips show up without a manual refresh.
window.__ModuleLoader__.load({
  id: 'dsh-vision-sentinel',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const React = require('react')

    const ON_TEXT = '让我来看看你的屏幕'
    const OFF_TEXT = '可恶！竟然不许看嘛'
    const CSS = [
      '.vl-sshot-toggle{display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:18px;white-space:nowrap;',
      'color:var(--dsw-alias-label-tertiary,#9aa);background:var(--dsw-alias-interactive-bg,rgba(140,140,160,0.12));',
      'border:none;border-radius:999px;padding:3px 10px;cursor:pointer;transition:background .15s ease,box-shadow .15s ease;}',
      '.vl-sshot-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(150,150,180,0.24));box-shadow:0 0 0 1px rgba(255,255,255,0.06),0 0 10px rgba(130,160,255,0.28);}',
      '.vl-card{border:1px solid var(--dsw-alias-border-l2,#3a3a44);background:var(--dsw-alias-bg-layer-3,#26262c);border-radius:12px;padding:4px 16px;}',
      '.vl-title{color:var(--dsw-alias-label-primary,#e8e8ec);font-size:15px;font-weight:600;line-height:1.4;margin:12px 0 0;}',
      '.vl-desc{color:var(--dsw-alias-label-secondary,#a0a0aa);font-size:12px;line-height:18px;margin:4px 0 8px;}',
      '.vl-field{display:grid;grid-template-columns:minmax(0,1fr) fit-content(50%);grid-template-areas:"vl-head vl-control""vl-hint vl-control";align-items:center;gap:4px 24px;padding:14px 0;}',
      '.vl-field + .vl-field{border-top:1px solid var(--dsw-alias-border-l2,#3a3a44);}',
      '.vl-head{grid-area:vl-head;display:flex;align-items:center;gap:8px;min-width:0;}',
      '.vl-label{color:var(--dsw-alias-label-primary,#e8e8ec);flex:1;font-size:14px;line-height:22px;min-width:0;}',
      '.vl-hint{grid-area:vl-hint;color:var(--dsw-alias-label-secondary,#a0a0aa);font-size:12px;line-height:18px;min-width:0;}',
      '.vl-control{grid-area:vl-control;justify-self:end;max-width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;}',
      '.vl-in{border:1px solid var(--dsw-alias-border-l2,#3a3a44);background:var(--dsw-alias-bg-layer-3,#26262c);height:34px;font:inherit;color:var(--dsw-alias-label-primary,#e8e8ec);border-radius:8px;padding:0 12px;font-size:13px;line-height:1.5;}',
      '.vl-in:focus-visible{border-color:var(--dsw-alias-brand-primary,#5b8cff);outline:none;}',
      '.vl-in:disabled{color:var(--dsw-alias-label-tertiary,#777);cursor:default;}',
      '.vl-btn{font:inherit;cursor:pointer;color:var(--dsw-alias-label-secondary,#a0a0aa);background:0 0;border:none;padding:4px 10px;font-size:12px;line-height:18px;border-radius:8px;}',
      '.vl-btn:hover:not(:disabled){color:var(--dsw-alias-label-primary,#e8e8ec);}',
      '.vl-btn:disabled{cursor:default;opacity:.45;}',
      '.vl-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5b8cff);outline-offset:2px;}',
      '.vl-sw{appearance:none;cursor:pointer;font:inherit;background:0 0;border:0;border-radius:999px;align-items:center;margin:0;padding:0;display:inline-flex;flex:none;}',
      '.vl-sw-track{background:var(--dsw-alias-label-dimmed,#55555f);border-radius:999px;flex:none;width:36px;height:20px;transition:background-color .18s;position:relative;}',
      '.vl-sw-thumb{--vl-travel:16px;background:var(--dsw-alias-bg-layer-3,#26262c);border-radius:50%;width:16px;height:16px;transition:translate .18s;position:absolute;top:2px;left:2px;translate:0;box-shadow:0 1px 2px rgba(20,20,19,.18);}',
      '.vl-sw[aria-checked=true] .vl-sw-track{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#5b8cff));}',
      '.vl-sw[aria-checked=true] .vl-sw-thumb{translate:var(--vl-travel) 0;background:var(--dsw-alias-label-primary-foreground,#fff);}',
      '.vl-sw:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5b8cff);outline-offset:2px;}',
      '.vl-sw:disabled{opacity:.45;cursor:not-allowed;}',
      '.vl-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l2,#3a3a44);color:var(--dsw-alias-label-secondary,#a0a0aa);border-radius:999px;padding:2px 8px;font-size:12px;line-height:17px;}',
      '.vl-chip button{border:none;background:none;cursor:pointer;color:inherit;padding:0;font-size:12px;line-height:1;}',
      '@media (prefers-reduced-motion:reduce){.vl-sw-thumb{transition:none;}}',
    ].join('')

    const ensureStyle = () => {
      if (typeof document === 'undefined') return
      if (document.getElementById('vl-sshot-style')) return
      const style = document.createElement('style')
      style.id = 'vl-sshot-style'
      style.textContent = CSS
      document.head.appendChild(style)
    }

    const ScreenshotToggle = () => {
      const [on, setOn] = React.useState(false)
      React.useEffect(() => {
        ensureStyle()
        let alive = true
        const pull = () => fetch('/_dsh/vision-sentinel/screenshot-state').then((r) => r.json())
          .then((s) => { if (alive && s && s.ok) setOn(s.effectiveGlobal === true) })
          .catch(() => {})
        pull()
        const iv = setInterval(pull, 5000)
        const onFocus = () => pull()
        window.addEventListener('focus', onFocus)
        return () => { alive = false; clearInterval(iv); window.removeEventListener('focus', onFocus) }
      }, [])
      const toggle = async () => {
        try {
          const r = await fetch('/_dsh/vision-sentinel/screenshot-toggle', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: !on }),
          }).then((x) => x.json())
          if (r && r.ok) setOn(r.override === true)
        } catch {}
      }
      return React.createElement('button', {
        type: 'button',
        className: 'vl-sshot-toggle',
        id: 'vl-sshot-toggle',
        onClick: toggle,
        'aria-label': '桌面截屏隐私开关',
        'aria-pressed': on ? 'true' : 'false',
        'data-state': on ? 'true' : 'false',
      },
        React.createElement('span', { 'aria-hidden': 'true' }, '👁'),
        React.createElement('span', null, on ? ON_TEXT : OFF_TEXT),
      )
    }

    const Switch = (props) => {
      return React.createElement('button', {
        type: 'button',
        className: 'vl-sw',
        role: 'switch',
        'aria-checked': props.checked ? 'true' : 'false',
        'aria-label': props.label,
        disabled: props.disabled === true,
        onClick: () => { if (props.onChange) props.onChange(!props.checked) },
      },
        React.createElement('span', { className: 'vl-sw-track' },
          React.createElement('span', { className: 'vl-sw-thumb' }),
        ),
      )
    }

    const SentinelSettings = () => {
      const [knobs, setKnobs] = React.useState(null)
      const [capInput, setCapInput] = React.useState('')
      const [trustedInput, setTrustedInput] = React.useState('')
      const [msg, setMsg] = React.useState('')
      React.useEffect(() => {
        ensureStyle()
        let alive = true
        fetch('/_dsh/vision-sentinel/settings').then((r) => r.json()).then((s) => {
          if (!alive || !s || !s.ok || !s.knobs) return
          setKnobs(s.knobs)
          setCapInput(String(s.knobs.maxArtifactPixels))
        }).catch(() => {})
        return () => { alive = false }
      }, [])
      const flash = (text) => { setMsg(text); setTimeout(() => setMsg(''), 3000) }
      const post = async (patch) => {
        try {
          const r = await fetch('/_dsh/vision-sentinel/settings', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(patch),
          }).then((x) => x.json())
          if (r && r.ok) { setKnobs(r.knobs); flash('已保存') } else flash((r && r.error) || '保存失败')
        } catch { flash('保存失败') }
      }
      if (!knobs) return React.createElement('div', { className: 'vl-card' }, React.createElement('div', { className: 'vl-desc' }, '载入中…'))
      const trusted = knobs.trustedProviders || []
      const capOn = knobs.pixelCapEnabled !== false
      const flipOn = knobs.trustedFlipEnabled !== false
      const saveCap = () => { const n = Number(capInput); if (Number.isFinite(n) && n > 0) post({ maxArtifactPixels: Math.round(n) }) }
      return React.createElement('div', { className: 'vl-card' },
        React.createElement('div', { className: 'vl-title' }, '视觉哨兵 vision-sentinel'),
        React.createElement('div', { className: 'vl-desc' }, '本地像素视觉工具的隐私与预算设置；改动即时写入 ~/.dsh-vision-sentinel/state.json。'),
        React.createElement('div', { className: 'vl-field' },
          React.createElement('div', { className: 'vl-head' }, React.createElement('span', { className: 'vl-label' }, '传入像素上限')),
          React.createElement('div', { className: 'vl-hint' }, capOn ? '裁切类产物的像素预算，超过即等比缩小' : '已关闭：裁切产物不再降采样'),
          React.createElement('div', { className: 'vl-control' },
            React.createElement(Switch, { checked: capOn, label: '传入像素上限', onChange: (v) => post({ pixelCapEnabled: v }) }),
            React.createElement('input', { className: 'vl-in', type: 'number', min: 1000, step: 100000, value: capInput, disabled: !capOn, onChange: (e) => setCapInput(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') saveCap() } }),
            React.createElement('button', { className: 'vl-btn', disabled: !capOn, onClick: saveCap }, '保存'),
          ),
        ),
        React.createElement('div', { className: 'vl-field' },
          React.createElement('div', { className: 'vl-head' }, React.createElement('span', { className: 'vl-label' }, 'OCR 缓存')),
          React.createElement('div', { className: 'vl-hint' }, '本地 OCR 结果内存缓存，长图逐块命中'),
          React.createElement('div', { className: 'vl-control' },
            React.createElement(Switch, { checked: knobs.ocrCache !== false, label: 'OCR 缓存', onChange: (v) => post({ ocrCache: v }) }),
          ),
        ),
        React.createElement('div', { className: 'vl-field' },
          React.createElement('div', { className: 'vl-head' }, React.createElement('span', { className: 'vl-label' }, '受信任的桌面截图渠道')),
          React.createElement('div', { className: 'vl-hint' }, flipOn ? '受信任渠道强制开启桌面截屏；切到非受信任渠道自动关闭。渠道商 id 见模型列表的分组名' : '已关闭：截屏完全由 👁 按钮手动控制'),
          React.createElement('div', { className: 'vl-control', style: { flexDirection: 'column', alignItems: 'flex-end' } },
            React.createElement(Switch, { checked: flipOn, label: '受信任的桌面截图渠道', onChange: (v) => post({ trustedFlipEnabled: v }) }),
            flipOn ? React.createElement('div', { className: 'vl-control' },
              trusted.map((p) => React.createElement('span', { key: p, className: 'vl-chip' },
                p,
                React.createElement('button', { onClick: () => post({ screenshotDefaultProviders: trusted.filter((x) => x !== p) }) }, '×'),
              )),
              React.createElement('input', { className: 'vl-in', placeholder: '渠道商 id，如 local', value: trustedInput, onChange: (e) => setTrustedInput(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') { const v = trustedInput.trim(); if (v && trusted.indexOf(v) === -1) { setTrustedInput(''); post({ screenshotDefaultProviders: trusted.concat([v]) }) } } } }),
              React.createElement('button', { className: 'vl-btn', onClick: () => { const v = trustedInput.trim(); if (v && trusted.indexOf(v) === -1) { setTrustedInput(''); post({ screenshotDefaultProviders: trusted.concat([v]) }) } } }, '添加'),
            ) : null,
          ),
        ),
        msg ? React.createElement('div', { className: 'vl-hint', style: { padding: '0 0 12px' } }, msg) : null,
      )
    }

    const apply = (ctx) => {
      ctx.effect(() => ctx.slots.inject('conversation.input.left', function* () {
        yield ctx.slots.register(
          { name: 'conversation.input.left', id: 'vision-sentinel-screenshot', order: 40 },
        ScreenshotToggle,
        )
      }), 'vision-sentinel: composer privacy toggle')
      ctx.effect(() => ctx.slots.inject('settings.section', function* () {
        yield ctx.slots.register(
          { name: 'settings.section', id: 'vision-sentinel', order: 60, label: () => '视觉哨兵' },
        SentinelSettings,
        )
      }), 'vision-sentinel: settings section')
    }

    exports.apply = apply
    exports.inject = ['slots']
    return exports
  },
})