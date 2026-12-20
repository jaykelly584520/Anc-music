import { useEffect, useReducer, useRef, useState } from 'react'
import { createSmoothClock } from './smoothClock'
import type { FoliaStyleProps } from './core'

import { activeLineOf } from '../lyricPlayback'

/** 这些样式自带每帧循环，时间源已在 runtime 内部平滑（smoothClock 接在 style TSX 里），
 *  这里不能再每帧重渲染 React 树，否则纯属浪费。 */
const OWN_CLOCK_KEYS = new Set(['lumiere', 'hanabi', 'machi', 'nebbia', 'sonnet', 'tempera',
  'diorama', 'monet', 'still', 'cadenza', 'fume', 'tilt'])

/**
 * 需要 React 更新的样式共用一套逐帧时间源。
 *
 * 为什么需要：这些档由 React 渲染，`currentTime` 直接来自 audio 的 timeupdate，约 4Hz。
 * 它们内部用 `currentTime` 算"已点亮多少字"（litChars），所以逐字点亮是 250ms 跳一批，
 * 而不是像 Folia 那样一帧推一个。这里用 rAF 每帧把平滑后的时间喂进去，
 * 每帧只重渲染这一个样式子树；档内其余几何/布局都已 useMemo 命中缓存，成本很低。
 */
export function PacedFolia({
  Comp,
  styleKey,
  props
}: {
  Comp: React.ComponentType<FoliaStyleProps>
  styleKey: string
  props: FoliaStyleProps
}) {
  const rawRef = useRef(props.currentTime)
  rawRef.current = props.currentTime
  const pausedRef = useRef(Boolean(props.paused))
  pausedRef.current = Boolean(props.paused)
  const [clock] = useState(() => createSmoothClock(() => rawRef.current, () => pausedRef.current))
  const [, force] = useReducer((x: number) => x + 1, 0)
  const ownClock = OWN_CLOCK_KEYS.has(styleKey)
  useEffect(() => {
    if (ownClock || props.paused) return
    let raf = 0
    const tick = (): void => {
      /* 暂停时不推进也不重渲染，避免空转 */
      if (!pausedRef.current) force()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ownClock, props.paused])

  const t = clock.get()
  /**
   * 当前行也按同一个活时间算（v2.10.199）。
   * 以前 activeIndex 是 Immersive 层用 4Hz 的 currentTime 算出来的：行切换最多晚 250ms，
   * 而行内逐字是 60fps 推的 —— 同一块画面里两套时基，看起来就是「字到位了、行还没换」。
   */
  const liveActive = activeLineOf(props.lines, t)
  return <Comp {...props} currentTime={t} activeIndex={liveActive} />
}
