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

    const thumb = host.matches('.view-glass, .tab-glass')
    const toolbar = host.classList.contains('tool-lens')
    const target = thumb ? host.parentElement! : host
    const vertical = !!host.closest('.sidebar-toolbar')
    const hover = { x: 0, v: 0 }
    let inside = false, w = 0, h = 0
    let color: Rgb = [0, 0, 0], surface: Rgb = [0, 0, 0]
    let glint = 1, transmission = 0, light = false
    const rgb = (css: string) => engine.resolveColor(css).slice(0, 3) as Rgb
    const view: GlassView = {
        // A shared lens is not a single button. Keep its rim glint, and let each
        // native button handle :active without lighting up the entire group.
        canvas, ctx, dirty: true, visible: false, choices: false, pull: false,
        step(dt, reduced) {
            return stepSpring(hover, !reduced && inside ? 1 : 0, SPRINGS.hoverY, dt)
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
                // Mostly reflect the panel under the glass. Only a trace of the
                // accent reaches the face, so dark controls don't turn silver.
                const accent = rgb(style.getPropertyValue('--accent-color'))
                const tint = mixRgb(base, accent, light ? .012 : thumb ? .045 : .025)
                color = mixRgb(tint, ink, light ? 0 : thumb ? .083 : .043)
                // Use the same theme and preset as the live Chromium backdrop.
                glint = .33 + Number(style.getPropertyValue('--lg-specular')) * .82
                const opacity = Number(style.getPropertyValue('--lg-opacity'))
                transmission = Math.max(.12, (thumb ? .39 : toolbar ? .64 : .55) - opacity)
            }
            if (!w || !h) return null
            const rect = host.getBoundingClientRect()
            const size = Math.min(w, h)
            const unit = size / DESIGN_HEIGHT
            // The selector geometry already follows the hand during a drag.
            // Hovering a neighbouring label must not expand the active segment.
            const swell = thumb ? 0 : hover.x * .5
            const hx = w / 2 + swell * (vertical ? 1 : 1.45)
            const hy = h / 2 + swell * (vertical ? 1.45 : 1)
            const padding = 12
            return {
                left: -padding, top: -padding, width: w + padding * 2, height: h + padding * 2,
                cx: padding + w / 2, cy: padding + h / 2, hx, hy,
                radius: Math.min(hx, hy), bodyX: 0, unit, color, surface,
                bevel: DESIGN_HEIGHT * .42,
                shadow: light ? .095 : .21, shadowSoftness: 23, shadowOffset: 11,
                strength: 1, edgeClear: .25, cursorLight: true, pointerLight: false,
                tune: {
                    glint: glint + .06 * hover.x, transmission, rim: .39, rimWidth: .66,
                    fresnel: 1.5, inner: light ? 1.05 : .8, reflection: light ? .48 : .45, caustic: .52,
                },
                screenX: rect.left + rect.width / 2, screenY: rect.top + rect.height / 2, scale: rect.width / w,
            }
        },
        drawn() { if (!host.hasAttribute('data-glass-ready')) host.dataset.glassReady = '' },
        lost() { delete host.dataset.glassReady },
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    target.addEventListener('pointerenter', () => { inside = true; engine.wake() }, options)
    target.addEventListener('pointerleave', () => { inside = false; engine.wake() }, options)

    // The pane switch moves these controls to a new parent. Chromium can
    // report the detach without reporting the reattach to IntersectionObserver.
    // They stay in the viewport whenever laid out, so use their actual size.
    const paneControl = thumb || toolbar
    const resize = new ResizeObserver(() => {
        if (paneControl) view.visible = !!(host.offsetWidth && host.offsetHeight)
        view.dirty = true
        engine.wake()
    })
    resize.observe(host)
    const visibility = paneControl ? null : new IntersectionObserver(entries => {
        view.visible = entries[entries.length - 1].isIntersecting
        view.dirty = true
        engine.wake()
    })
    visibility?.observe(host)
    engine.add(view)
    return () => {
        events.abort()
        visibility?.disconnect()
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
