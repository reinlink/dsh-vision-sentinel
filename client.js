// dsh-vision-sentinel client: composer privacy toggle via host conversation.input.left slot.
// Pill styling with hover glow; state shown by text, not by dimming.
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
      'border:none;border-radius:999px;padding:3px 10px;cursor:pointer;',
      'transition:background .15s ease,box-shadow .15s ease;}',
      '.vl-sshot-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(150,150,180,0.24));',
      'box-shadow:0 0 0 1px rgba(255,255,255,0.06),0 0 10px rgba(130,160,255,0.28);}',
      '.vl-sshot-toggle:active{transform:translateY(0.5px);}',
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
        fetch('/_dsh/vision-sentinel/screenshot-state')
          .then((r) => r.json())
          .then((s) => { if (alive && s && s.ok) setOn(s.effectiveGlobal === true) })
          .catch(() => {})
        return () => { alive = false }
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

    const apply = (ctx) => {
      ctx.effect(() => ctx.slots.inject('conversation.input.left', function* () {
        yield ctx.slots.register(
          { name: 'conversation.input.left', id: 'vision-sentinel-screenshot', order: 40 },
          ScreenshotToggle,
        )
      }), 'vision-sentinel: composer privacy toggle')
    }

    exports.apply = apply
    exports.inject = ['slots']
    return exports
  },
})
