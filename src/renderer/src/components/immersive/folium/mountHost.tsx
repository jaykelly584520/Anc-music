/**
 * Folium 挂载宿主（v2.10.89）
 *
 * 对应 Folia `FoliumMountHost-B9rPszwz.js` 的两件事：
 *
 * 1) 帧调度：所有档共用一个 rAF，档自己的动画不再各开一个循环。
 *    Folia 的 ctx 只有 4 个方法：onFrame / every / onResize / onDispose，
 *    并用 `end()` 一次性把这一档申请的定时器、观察器、rAF 全退掉。
 *    好处很实在：切档时不会留下"还在跑的旧档"，也不会 18 帧循环互相抢时间片。
 *
 * 2) 挂载点：一档的绘制挂到 `visualizer`，它的设置挂到 `visualizer-settings`。
 *    元素上打 `data-folium-owner / data-folium-kind / data-folium-entry`，
 *    切档调试时可以直接在 Elements 里看出"这块是谁画的"。
 */
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef } from 'react'
import type { FoliumKind } from './kinds'
import { type FoliumTheme, themeVars } from './theme'

/** 一档在渲染时拿到的运行时句柄 */
export interface FoliumCtx {
  /** 每帧回调；返回退订函数 */
  onFrame: (cb: (timestamp: number) => void) => () => void
  /** 固定间隔回调（最小 16ms，最大 2147483647ms，与 Folia 一致） */
  every: (ms: number, cb: () => void) => () => void
  /** 元素尺寸变化回调（ResizeObserver） */
  onResize: (el: Element, cb: (size: { width: number; height: number }) => void) => () => void
  /** 登记一个清理函数，end() 时按逆序执行 */
  onDispose: (fn: () => void) => void
  /** 结束这一档：退掉全部订阅 */
  end: () => void
}

const MIN_INTERVAL = 16
const MAX_INTERVAL = 2147483647

/** 全局只有一个 rAF 循环，所有档都挂在它上面 */
const frameSubs = new Set<(t: number) => void>()
let rafId = 0
let loopSubs: Array<(t: number) => void> | null = null

function tick(t: number): void {
  rafId = requestAnimationFrame(tick)
  const list = loopSubs ?? (loopSubs = Array.from(frameSubs))
  for (let i = 0; i < list.length; i += 1) {
    const cb = list[i]
    if (frameSubs.has(cb)) {
      try {
        cb(t)
      } catch {
        /* 单档抛错不拖垮整条循环 */
      }
    }
  }
}

function ensureLoop(): void {
  if (rafId === 0) rafId = requestAnimationFrame(tick)
}

function stopLoopIfIdle(): void {
  if (frameSubs.size === 0 && rafId !== 0) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

/** 造一个 ctx。每次挂载（一档被选中）造一个，卸载时 end() */
export function createFoliumCtx(): FoliumCtx {
  const disposers: Array<() => void> = []
  const frames = new Set<(t: number) => void>()
  const timers = new Set<() => void>()
  let ended = false

  const offFrame = (cb: (t: number) => void): (() => void) => () => {
    frames.delete(cb)
    frameSubs.delete(cb)
    loopSubs = null
    stopLoopIfIdle()
  }

  const onFrame = (cb: (t: number) => void): (() => void) => {
    if (ended) return () => undefined
    frames.add(cb)
    frameSubs.add(cb)
    loopSubs = null
    ensureLoop()
    const off = offFrame(cb)
    disposers.push(off)
    return off
  }

  const every = (ms: number, cb: () => void): (() => void) => {
    if (ended) return () => undefined
    const fixed = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Math.round(ms)))
    const id = window.setInterval(cb, fixed)
    const off = (): void => {
      window.clearInterval(id)
      timers.delete(off)
    }
    timers.add(off)
    disposers.push(off)
    return off
  }

  const onResize = (
    el: Element,
    cb: (size: { width: number; height: number }) => void
  ): (() => void) => {
    if (ended) return () => undefined
    const ro = new ResizeObserver((entries) => {
      const last = entries[entries.length - 1]
      if (!last) return
      const { width, height } = last.contentRect
      cb({ width, height })
    })
    ro.observe(el)
    const off = (): void => {
      ro.disconnect()
    }
    disposers.push(off)
    return off
  }

  const onDispose = (fn: () => void): void => {
    if (ended) {
      fn()
      return
    }
    disposers.push(fn)
  }

  const end = (): void => {
    if (ended) return
    ended = true
    while (disposers.length > 0) {
      const fn = disposers.pop()
      try {
        fn?.()
      } catch {
        /* 清理失败不阻断其它清理 */
      }
    }
    for (const cb of frames) {
      frameSubs.delete(cb)
    }
    frames.clear()
    for (const off of timers) off()
    timers.clear()
    loopSubs = null
    stopLoopIfIdle()
  }

  return { onFrame, every, onResize, onDispose, end }
}

/** 挂载点的 DOM 元信息（Folia 的 `$`） */
export function foliumAttrs(kind: FoliumKind, entryId: string): Record<string, string> {
  return {
    'data-folium-kind': kind,
    'data-folium-entry': entryId
  }
}

export interface FoliumMountProps {
  kind: FoliumKind
  /** 哪一档（档名 / 背景名 / tuning 名） */
  entryId: string
  theme: FoliumTheme
  /** 是否撑满父容器 */
  fill?: boolean
  pointerEvents?: 'auto' | 'none'
  className?: string
  style?: CSSProperties
  children: ReactNode
}

/**
 * 挂载点组件：一档的绘制/设置都塞在它里面对齐 Folia 的 mount 语义。
 * 主题色落成 --folium-*，档内 CSS 直接用 var(--folium-accent) 就能跟着封面走。
 */
export function FoliumMount({
  kind,
  entryId,
  theme,
  fill = true,
  pointerEvents = 'auto',
  className,
  style,
  children
}: FoliumMountProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null)
  const vars = useMemo(() => themeVars(theme), [theme])
  const merged = useMemo<CSSProperties>(
    () => ({
      ...vars,
      position: 'relative',
      width: '100%',
      height: fill ? '100%' : undefined,
      pointerEvents,
      fontFamily: vars['--folium-font'],
      color: vars['--folium-primary'],
      ...style
    }),
    [vars, fill, pointerEvents, style]
  )

  // 只为了在 Elements 里能看出"这块是谁画的"，不参与渲染逻辑
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.setAttribute('data-folium-kind', kind)
    el.setAttribute('data-folium-entry', entryId)
  }, [kind, entryId])

  return (
    <div ref={ref} className={className} style={merged}>
      {children}
    </div>
  )
}
