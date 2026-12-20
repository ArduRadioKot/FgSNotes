// Adapt Liquid Glass UI's shared WebGL renderer to existing native form controls.
// The browser still owns value, pointer capture, focus, keyboard and form events.
import { bindSurfaces } from './surfaces'
export { bindSurfaces }
import { drawTrack, scaleOptics } from './components/controls/glass/draw'
import { pressedLens, saturate, sliderOptics, stepSpring, PRESS } from './components/controls/glass/physics'
import { getGlassRuntime, type GlassViewSpec } from './components/controls/glass/runtime'

type Runtime = Awaited<ReturnType<typeof getGlassRuntime>>
type Mounted = { update: () => void, dispose: () => void }

async function mount(input: HTMLInputElement, runtime: Runtime): Promise<Mounted> {
    const toggle = input.type === 'checkbox'
    const host = input.parentElement!
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.className = 'glass-control-canvas'
    const read = () => toggle ? Number(input.checked) : saturate((input.valueAsNumber - Number(input.min)) / (Number(input.max || 100) - Number(input.min) || 1))
    const pos = { x: read(), v: 0 }, press = { x: 0, v: 0 }
    let down = false, accent = '', width = 0
    const unit = toggle ? 22 / 60 : .25
    const knob = toggle ? { w: 81, h: 51 } : { w: 132, h: 68 }
    const expanded = toggle ? { w: 124, h: 78 } : { w: 200, h: 98 }
    const optics = scaleOptics(sliderOptics, expanded.h / 120)
    const inset = toggle ? 4.5 : 0
    const spec: GlassViewSpec = {
        unit, width: 0, height: 72, cursorLight: true,
        step(dt) {
            const target = read()
            const moving = stepSpring(pos, target, toggle ? 16 : 42, toggle ? .72 : 1, dt)
            const held = down || (toggle && Math.abs(target - pos.x) > .08)
            const swelling = stepSpring(press, Number(held), PRESS.omega, PRESS.zeta, dt)
            return moving || swelling
        },
        draw(bg, _fg, tokens, theme) {
            const fraction = saturate(pos.x)
            drawTrack(bg, {
                x: 24, y: 30, length: width, height: toggle ? 22 : 8,
                fillEnd: 24 + width * (toggle ? 1 : fraction),
                track: tokens.track, accent: accent || tokens.accent,
                fillOpacity: toggle ? fraction : 1,
            })
            const dark = theme === 'dark'
            const lens = pressedLens(press.x, knob, expanded, dark ? .86 : .94, optics)
            const length = width / unit
            const margin = toggle ? inset + knob.w / 2 : lens.hx * (1 - .44 * saturate(press.x))
            const x = toggle ? margin + pos.x * (length - 2 * margin) : Math.max(margin, Math.min(length - margin, fraction * length))
            return {
                ...lens, x: 24 / unit + x, y: 30 / unit,
                stretchX: 1, stretchY: 1, shiftX: 0,
                frostCenter: dark ? '#eaf2f4' : tokens.frostCenter,
                frostEdge: dark ? '#bfd0d5' : tokens.frostEdge,
            }
        },
    }
    function measure() {
        width = host.clientWidth
        spec.width = width + 48
        const style = getComputedStyle(input)
        const theme = style.colorScheme.includes('dark') ? 'dark' : 'light'
        if (canvas.dataset.theme !== theme) canvas.dataset.theme = theme
        accent = style.getPropertyValue('--accent-color').trim()
    }
    measure()
    const view = await runtime.createView(canvas, () => spec)
    const events = new AbortController()
    const options = { signal: events.signal }
    input.addEventListener('input', view.invalidate, options)
    input.addEventListener('pointerdown', () => { down = true; view.invalidate() }, options)
    const release = () => { if (down) { down = false; view.invalidate() } }
    window.addEventListener('pointerup', release, options)
    window.addEventListener('pointercancel', release, options)
    window.addEventListener('blur', release, options)
    host.append(canvas)
    const update = () => { measure(); view.invalidate() }
    const resize = new ResizeObserver(update)
    resize.observe(host)
    return {
        update,
        dispose() {
            events.abort()
            resize.disconnect()
            view.dispose()
            canvas.remove()
        },
    }
}

// One renderer for the visible section. An async renderer may finish after a section closes.
export function bindSettings(modal: HTMLElement) {
    // Keep references while the formatting toolbar moves in and out of panes.
    bindSurfaces(document.querySelectorAll<HTMLElement>(
        '.sidebar-main-buttons, .sidebar-bottom-buttons, .tool-lens, .view-glass, .tab-glass'
    ))
    const root = document.documentElement
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const active = new Map<HTMLInputElement, Promise<Mounted>>()
    let unavailable = false
    function sync() {
        const enabled = !unavailable && !motion.matches && modal.classList.contains('show') &&
            root.dataset.liquidGlass && root.dataset.liquidGlass !== 'off' && root.dataset.lgQuality !== 'low'
        const inputs = new Set(enabled ? modal.querySelectorAll<HTMLInputElement>(
            '.settings-panel.is-active :is(.setting-toggle, .glass-range) > input:enabled:not([hidden] *)'
        ) : [])
        for (const [input, pending] of active) {
            if (inputs.has(input)) continue
            active.delete(input)
            pending.then(control => control.dispose(), () => {})
        }
        for (const input of inputs) {
            const existing = active.get(input)
            if (existing) {
                existing.then(control => control.update(), () => {})
                continue
            }
            const pending = getGlassRuntime().then(runtime => mount(input, runtime))
            active.set(input, pending)
            pending.catch(() => {
                // A missing WebGL2 context leaves the ordinary HTML control in place.
                unavailable = true
                sync()
            })
        }
    }
    const observer = new MutationObserver(sync)
    observer.observe(modal, { attributes: true, attributeFilter: ['class'] })
    modal.querySelectorAll('.settings-panel, #glass-details').forEach(section =>
        observer.observe(section, { attributes: true, attributeFilter: ['hidden'] }))
    // Installing or toggling a plugin replaces its entire row, including the input.
    const plugins = modal.querySelector('#plugin-manager')
    if (plugins) observer.observe(plugins, { childList: true, subtree: true })
    observer.observe(root, { attributes: true, attributeFilter: ['data-liquid-glass', 'data-theme', 'data-lg-quality'] })
    motion.addEventListener('change', sync)
    window.addEventListener('fgs-settings', () => queueMicrotask(sync))
    sync()
}
