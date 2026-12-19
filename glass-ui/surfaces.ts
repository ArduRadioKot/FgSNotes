// Adapt the kit's GlassButtonGroup optics to existing DOM groups. Keep the note
// itself in Chromium's live backdrop layer, never rasterise it or copy its text.
import { DESIGN_HEIGHT, getGlassEngine, mixRgb, SPRINGS, stepSpring, type GlassEngine, type GlassView, type Rgb } from './components/engine'

function mountSurface(host: HTMLElement, engine: GlassEngine) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return () => {}
    canvas.className = 'glass-surface'
    canvas.setAttribute('aria-hidden', 'true')
    host.prepend(canvas)

    const thumb = host.classList.contains('view-glass')
    const toolbar = host.classList.contains('tool-lens')
    const target = thumb ? host.parentElement! : host
    const vertical = !!host.closest('.sidebar-toolbar')
    const hover = { x: 0, v: 0 }
    const press = { x: 0, v: 0 }
    let inside = false, down = false, w = 0, h = 0
    let color: Rgb = [0, 0, 0], surface: Rgb = [0, 0, 0]
    let glint = 1, transmission = 0, light = false
    const rgb = (css: string) => engine.resolveColor(css).slice(0, 3) as Rgb
    const view: GlassView = {
        canvas, ctx, dirty: true, visible: false, button: !thumb, pull: false,
        step(dt, reduced) {
            const a = stepSpring(hover, !reduced && inside ? 1 : 0, SPRINGS.hoverY, dt)
            const b = stepSpring(press, !reduced && down ? 1 : 0, SPRINGS.press, dt)
            return a || b
        },
        lens(refresh) {
            if (refresh) {
                w = host.offsetWidth
                h = host.offsetHeight
                const style = getComputedStyle(host)
                surface = rgb(style.getPropertyValue('--window-bg'))
                const base = rgb(style.getPropertyValue('--card-bg'))
                const ink = rgb(style.getPropertyValue('--text-color'))
                light = style.colorScheme.includes('light')
                color = mixRgb(base, ink, light ? 0 : thumb ? .185 : .115)
                // Use the same theme and preset as the live Chromium backdrop.
                glint = .48 + Number(style.getPropertyValue('--lg-specular'))
                const opacity = Number(style.getPropertyValue('--lg-opacity'))
                transmission = thumb ? .08 : Math.max(.08, (toolbar ? .59 : .44) - opacity)
            }
            if (!w || !h) return null
            const rect = host.getBoundingClientRect()
            const size = Math.min(w, h)
            const unit = size / DESIGN_HEIGHT
            const swell = hover.x * .7 + press.x * 1.1
            const hx = w / 2 + swell * (vertical ? 1 : 1.45)
            const hy = h / 2 + swell * (vertical ? 1.45 : 1)
            const padding = 12
            return {
                left: -padding, top: -padding, width: w + padding * 2, height: h + padding * 2,
                cx: padding + w / 2, cy: padding + h / 2, hx, hy,
                radius: Math.min(hx, hy), bodyX: 0, unit, color, surface,
                bevel: DESIGN_HEIGHT * .42 + press.x * 11.6,
                shadow: (light ? .095 : .21) + press.x * .03, shadowSoftness: 23, shadowOffset: 11,
                strength: 1, edgeClear: .25, cursorLight: true, pointerLight: true,
                tune: {
                    glint: glint + .12 * hover.x, transmission, rim: .52, rimWidth: .75,
                    fresnel: 1.8, inner: light ? 1.18 : .85, reflection: light ? .64 : .55, caustic: .72,
                },
                screenX: rect.left + rect.width / 2, screenY: rect.top + rect.height / 2, scale: rect.width / w,
            }
        },
        drawn() { if (!host.hasAttribute('data-glass-ready')) host.dataset.glassReady = '' },
        lost() { delete host.dataset.glassReady },
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    const release = () => { if (down) { down = false; engine.wake() } }
    target.addEventListener('pointerenter', () => { inside = true; engine.wake() }, options)
    target.addEventListener('pointerleave', () => { inside = down = false; engine.wake() }, options)
    target.addEventListener('pointerdown', () => { down = true; engine.wake() }, options)
    target.addEventListener('pointerup', release, options)
    target.addEventListener('pointercancel', release, options)
    if (thumb) target.addEventListener('click', () => engine.light(view, { brief: true }), options)

    const resize = new ResizeObserver(() => { view.dirty = true; engine.wake() })
    resize.observe(host)
    const visibility = new IntersectionObserver(([entry]) => {
        view.visible = entry.isIntersecting
        view.dirty = true
        engine.wake()
    })
    visibility.observe(host)
    engine.add(view)
    return () => {
        events.abort()
        visibility.disconnect()
        resize.disconnect()
        engine.remove(view)
        view.lost()
        canvas.remove()
    }
}

export function bindSurfaces(groups: NodeListOf<HTMLElement>) {
    const root = document.documentElement
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const active: (() => void)[] = []
    function sync() {
        const enabled = root.dataset.liquidGlass && root.dataset.liquidGlass !== 'off' &&
            !motion.matches && root.dataset.lgQuality !== 'low'
        if (!enabled) {
            active.splice(0).forEach(dispose => dispose())
            return
        }
        if (active.length) return
        const engine = getGlassEngine()
        if (engine) groups.forEach(host => active.push(mountSurface(host, engine)))
    }
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-liquid-glass', 'data-lg-quality'] })
    motion.addEventListener('change', sync)
    sync()
    return () => {
        observer.disconnect()
        motion.removeEventListener('change', sync)
        active.splice(0).forEach(dispose => dispose())
    }
}
