import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { liveAudioPlaying, liveAudioTime, usePlayer } from '../store'
import { lyricTiming } from '../lyricTiming'
import type { LrcLine } from '../types'
import { lyricLight, stickToPrevious } from '../lyricLight'
import { sungEmphasis } from '../lyricMotion'

// 由普通播放页与特效共用。保留时间片之间的停顿，行内折行不改变字的点亮顺序。
export function prepareSweep(box: HTMLElement | null, light = false): (t: number) => void {
  const nodes = Array.from(box?.querySelectorAll<HTMLElement>('.lrc-unit') ?? [], el => ({
    el, start: Number(el.dataset.start), end: Number(el.dataset.end), last: -1, lastLight: -1,
    voiced: light && /[\p{L}\p{N}]/u.test(el.textContent ?? '')
  }))
  for (const unit of nodes) {
    if (!unit.voiced && unit.el.hasAttribute('data-lit')) {
      unit.el.removeAttribute('data-lit')
      unit.el.style.removeProperty('--light-level')
    }
  }
  return t => {
    for (const unit of nodes) {
      const p = t < unit.start ? 0 : t >= unit.end ? 1 : (t - unit.start) / (unit.end - unit.start)
      // 仅修改亮起中的字和刚唱完的短余光。直接跳到句中也能还原正确的亮度。
      if (unit.voiced) {
        const level = lyricLight(t, unit.start, unit.end)
        if (level !== unit.lastLight) {
          if (level > 0) {
            unit.el.style.setProperty('--light-level', level.toFixed(3))
            if (unit.lastLight <= 0) unit.el.setAttribute('data-lit', '')
          } else if (unit.el.hasAttribute('data-lit')) {
            unit.el.removeAttribute('data-lit')
            unit.el.style.removeProperty('--light-level')
          }
          unit.lastLight = level
        }
      }
      if (p === unit.last) continue
      const phase = p === 0 ? 'wait' : p === 1 ? 'done' : 'sing'
      if (phase !== unit.el.dataset.phase) unit.el.dataset.phase = phase
      if (phase === 'sing') {
        const emphasis = unit.voiced ? sungEmphasis(p,unit.end-unit.start) : 0
        unit.el.style.setProperty('--sung', emphasis.toFixed(3))
        unit.el.style.setProperty('--fill', (p * 136 - 18).toFixed(2) + '%')
        const lift = Math.sin(Math.PI * p) ** 2 * Math.min(1, (unit.end - unit.start) * 1.8)
        unit.el.style.setProperty('--lift', (-0.085 * lift).toFixed(4) + 'em')
      }
      unit.last = p
    }
  }
}

type Props = Pick<LrcLine, 'text' | 'time' | 'words' | 'endTime'> & { until?: number; previewTime?: number; light?: boolean }

export const TimedUnits = memo(function TimedUnits({ text, time, endTime, words, until }: Props) {
  const { parts } = useMemo(() => lyricTiming({ text, time, endTime, words }, until), [text, time, endTime, words, until])
  const groups: React.ReactNode[] = []
  for (let i = 0; i < parts.length;) {
    if (!parts[i].text.trim()) { groups.push(parts[i++].text); continue }
    const from = i
    const word: React.ReactNode[] = []
    do {
      const { text, start, end } = parts[i]
      word.push(<span className="lrc-unit" key={i} data-start={start} data-end={end} data-ink={text}>{text}</span>)
      i++
    } while (i < parts.length && parts[i].text.trim() && stickToPrevious(parts[i - 1].text, parts[i].text))
    groups.push(word.length > 1 ? <span className="lrc-word" key={'w' + from}>{word}</span> : word[0])
  }
  return <>{groups}</>
})

export const SungText = memo(function SungText(props: Props) {
  const ref = useRef<HTMLSpanElement>(null)
  const playing = usePlayer(s => s.playing)
  const { previewTime, light, ...line } = props
  const preview = previewTime !== undefined
  const previewPaint = useRef<((time: number) => void) | null>(null)
  useLayoutEffect(() => {
    const draw = prepareSweep(ref.current, light)
    if (preview) {
      previewPaint.current = draw
      return () => { previewPaint.current = null }
    }
    let frame = 0
    const update = (): void => {
      draw(liveAudioPlaying() ? liveAudioTime() : usePlayer.getState().currentTime)
      if (playing) frame = requestAnimationFrame(update)
    }
    update()
    if (playing) return () => cancelAnimationFrame(frame)
    return usePlayer.subscribe((s, prev) => {
      if (s.currentTime !== prev.currentTime) update()
    })
  }, [props.text, props.time, props.endTime, props.words, props.until, preview, playing, light])
  useLayoutEffect(() => {
    if (previewTime !== undefined) previewPaint.current?.(previewTime)
  })
  return <span ref={ref} className="fx-sung" dir="auto"><TimedUnits {...line} /></span>
})
