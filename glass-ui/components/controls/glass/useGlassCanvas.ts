'use client'

import { useCallback, useEffect, useRef } from 'react'

import type { GlassViewHandle, GlassViewSpec, GlassViewStats } from './runtime'
import { glassTokens } from './tokens'

// Keep the track, check mark and handle visible when the GPU is unavailable.
function flatView(canvas: HTMLCanvasElement, read: () => GlassViewSpec): GlassViewHandle {
  const invalidate = () => {
    const spec = read()
    const scale = Math.min(devicePixelRatio || 1, 2)
    canvas.width = Math.round(spec.width * scale)
    canvas.height = Math.round(spec.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const theme = canvas.closest('[data-theme]')?.getAttribute('data-theme') ??
      (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
    const mode = theme === 'dark' ? 'dark' : 'light'
    ctx.scale(scale, scale)
    spec.step?.(0, true)
    const lens = spec.draw(ctx, ctx, glassTokens[mode], mode)
    if (!lens.frostCenter) return // Checkbox draws its own mark on the base layer.
    ctx.scale(spec.unit, spec.unit)
    ctx.beginPath()
    ctx.roundRect(lens.x - lens.hx, lens.y - lens.hy, lens.hx * 2, lens.hy * 2, lens.radius)
    ctx.fillStyle = lens.frostCenter
    ctx.shadowColor = '#0005'
    ctx.shadowBlur = 3 * scale
    ctx.fill()
  }
  invalidate()
  return { invalidate, dispose: () => {}, stats: () => ({ renders: 0, ms: 0 }) }
}

/**
 * Registers a canvas with the shared glass renderer. The spec is read fresh every
 * frame, so callers keep animation state in refs and simply return a new spec.
 */
export function useGlassCanvas(spec: GlassViewSpec) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const specRef = useRef(spec)
  specRef.current = spec
  const handle = useRef<GlassViewHandle | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let disposed = false
    // The renderer loads lazily: it is the control's own chunk, fetched when one is on the page.
    import('./runtime')
      .then(({ getGlassRuntime }) => getGlassRuntime())
      .then((runtime) => runtime.createView(canvas, () => specRef.current))
      .then((view) => {
        if (disposed) view.dispose()
        else handle.current = view
      })
      .catch(() => {
        if (!disposed) handle.current = flatView(canvas, () => specRef.current)
      })
    return () => {
      disposed = true
      handle.current?.dispose()
      handle.current = null
    }
  }, [])

  // Any React render (new props, theme, size) repaints once.
  useEffect(() => {
    handle.current?.invalidate()
  })

  const invalidate = useCallback(() => handle.current?.invalidate(), [])
  /** Running totals of GPU passes for this canvas (zero until the renderer is up). */
  const stats = useCallback((): GlassViewStats => handle.current?.stats() ?? { renders: 0, ms: 0 }, [])
  return { canvasRef, invalidate, stats }
}
