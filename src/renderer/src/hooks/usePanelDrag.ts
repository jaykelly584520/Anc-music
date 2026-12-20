import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'

// Keep the panel inside the player, even if the window changes monitor or scale.
// The offset belongs to the open player, never to a particular desktop/monitor.
export function usePanelDrag(open: boolean) {
  const panel = useRef<HTMLDivElement>(null)
  const offset = useRef({ x: 0, y: 0 })
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)

  function move(x: number, y: number): void {
    const el = panel.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const clamp = (v: number, origin: number, size: number, limit: number): number => {
      const gap = Math.max(0, Math.min(10, (limit - size) / 2))
      return Math.round(Math.max(gap - origin, Math.min(v, limit - size - gap - origin)))
    }
    const dx = clamp(x, rect.left - offset.current.x, rect.width, window.innerWidth)
    const dy = clamp(y, rect.top - offset.current.y, rect.height, window.innerHeight)
    offset.current = { x: dx, y: dy }
    el.style.translate = dx + 'px ' + dy + 'px'
  }

  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    const fit = (): void => move(offset.current.x, offset.current.y)
    const cancel = (): void => { drag.current = null }
    el.style.translate = offset.current.x + 'px ' + offset.current.y + 'px'
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    window.addEventListener('resize', fit)
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      observer.disconnect()
      window.removeEventListener('resize', fit)
      window.removeEventListener('blur', cancel)
    }
  }, [open])

  const handle = {
    onPointerDown(e: PointerEvent<HTMLButtonElement>): void {
      if (!e.isPrimary || e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, x: e.clientX - offset.current.x, y: e.clientY - offset.current.y }
    },
    onPointerMove(e: PointerEvent<HTMLButtonElement>): void {
      const start = drag.current
      if (start?.id === e.pointerId) move(e.clientX - start.x, e.clientY - start.y)
    },
    onLostPointerCapture(e: PointerEvent<HTMLButtonElement>): void {
      if (drag.current?.id === e.pointerId) drag.current = null
    },
    onDoubleClick(): void { move(0, 0) },
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
      const step = e.shiftKey ? 40 : 10
      const { x, y } = offset.current
      switch (e.key) {
        case 'ArrowLeft': move(x - step, y); break
        case 'ArrowRight': move(x + step, y); break
        case 'ArrowUp': move(x, y - step); break
        case 'ArrowDown': move(x, y + step); break
        case 'Enter': case ' ': case 'Home': move(0, 0); break
        default: return
      }
      e.preventDefault()
      e.stopPropagation()
    }
  }
  return { panel, handle }
}
