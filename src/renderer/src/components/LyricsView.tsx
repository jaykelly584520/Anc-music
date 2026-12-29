import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { liveAudioPlaying, liveAudioTime, liveAudioSeeking, seekRevision, usePlayer } from '../store'
import { continuousLine, followDuration, followFrames, followMode, FOLLOW_LABELS, nextFollow, restDot } from '../lyricMotion'
import { activeLineIndex, fmtTime } from '../utils'
import { lyricRestStart, lyricTiming } from '../lyricTiming'
import { validClipStart } from '../platformPlayback'
import type { LrcLine } from '../types'
import Slider from './Slider'
import { prepareSweep, TimedUnits } from './SungText'
import { IconLyrics } from './Icons'
import './previewLyrics.css'
import { usePreference } from '../usePreference'
import { useLyricPresentation, useTranslationFirst } from '../useLyricPresentation'
import { hasDistinctTranslation } from '../lyricPresentation'

function timeNow(): number {
  return liveAudioPlaying() ? liveAudioTime() : usePlayer.getState().currentTime
}

const Row = memo(function Row({ line, distance, until, sweep, translated, onSeek }: {
  line: LrcLine
  distance: number
  until?: number
  sweep: boolean
  translated: boolean
  onSeek: (seconds: number) => void
}) {
  const active = distance === 0
  const timed = active && sweep && !/纯音乐|純音樂/.test(line.text)
  return (
    <button type="button" className={'lrc-line' + (active ? ' active' : '')} data-distance={distance}
      aria-current={active ? 'true' : undefined} aria-label={fmtTime(line.time) + ' ' + line.text}
      onClick={event => {
        // 鼠标点唱后焦点跟着行滚到远处，会在下一次键盘操作时多亮一行。
        // 键盘激活和无障碍工具触发的 click 仍保留焦点。
        if (event.detail > 0) event.currentTarget.blur()
        onSeek(line.time)
      }}>
      <span className="lrc-original" dir="auto">
        {timed ? <TimedUnits text={line.text} time={line.time} endTime={line.endTime} words={line.words} until={until} /> : line.text}
      </span>
      {translated && line.translation && line.translation !== line.text &&
        <span className="lrc-translation" dir="auto">{line.translation}</span>}
    </button>
  )
})

function PreviewLyrics(): React.JSX.Element {
  const originalLyrics = usePlayer(s => s.previewLyrics)
  const source = useLyricPresentation(originalLyrics)
  const [translationFirst, setTranslationFirst] = useTranslationFirst()
  const loading = usePlayer(s => s.lyricLoading)
  const lines = useMemo(() => source.filter(line => line.text.trim()), [source])
  const [translation, setTranslation] = usePreference('anc.lyric.translation', 'yes')
  const translated = translation === 'yes'
  const hasTranslation = originalLyrics.some(hasDistinctTranslation)
  const [sizeValue, setSize] = usePreference('anc.lyric.preview.px', '14')
  const size = Math.min(20, Math.max(12, Number(sizeValue) || 14))
  return (
    <section className="np-lyrics-wrap preview-lyrics" aria-label="试听歌词"
      style={{ '--preview-lyric-size': size + 'px' } as React.CSSProperties}>
      <header className="preview-lyrics-heading">
        <span><IconLyrics size={16} aria-hidden="true" />试听歌词</span>
        {lines.length > 0 && (
          <div className="preview-lyrics-controls">
            {hasTranslation && <button type="button" aria-pressed={translated}
              onClick={() => setTranslation(translated ? 'no' : 'yes')}>{translationFirst ? '原文' : '译文'}</button>}
            {hasTranslation && <button type="button" aria-pressed={translationFirst}
              title="主歌词与译文互换" onClick={() => setTranslationFirst(!translationFirst)}>原译互换</button>}
            <button type="button" aria-label="缩小试听歌词" disabled={size <= 12}
              onClick={() => setSize(String(size - 1))}>−</button>
            <output aria-label="试听歌词字号">{size}</output>
            <button type="button" aria-label="放大试听歌词" disabled={size >= 20}
              onClick={() => setSize(String(size + 1))}>+</button>
          </div>
        )}
      </header>
      {lines.length ? (
        <>
          <p className="preview-lyrics-note">试听片段无法同步歌词，可手动滚动阅读</p>
          <div className="preview-lyrics-scroll" role="region" aria-label="手动滚动阅读歌词" tabIndex={0}>
            {lines.map((line, i) => (
              <p key={i}>
                <span dir="auto">{line.text}</span>
                {translated && line.translation?.trim() && line.translation !== line.text &&
                  <small dir="auto">{line.translation}</small>}
              </p>
            ))}
          </div>
        </>
      ) : (
        <p className="preview-lyrics-status" role="status">
          {loading ? '正在查找完整歌词…' : '未匹配到这首歌的歌词'}
        </p>
      )}
    </section>
  )
}

export default function LyricsView({ seek }: { seek: (time: number) => void }): React.JSX.Element {
  const readOnly = usePlayer(s => {
    const spec = s.queue[s.index]?.audioSpec
    return !!spec?.preview && !validClipStart(spec.clipStartMs, spec.fullDurationMs)
  })
  return readOnly ? <PreviewLyrics /> : <SyncedLyrics seek={seek} />
}

function SyncedLyrics({ seek }: { seek: (time: number) => void }): React.JSX.Element {
  const originalLyrics = usePlayer(s => s.lyrics)
  const lyrics = useLyricPresentation(originalLyrics)
  const [translationFirst, setTranslationFirst] = useTranslationFirst()
  const loading = usePlayer(s => s.lyricLoading)
  const offset = usePlayer(s => s.lyricOffset)
  const setOffset = usePlayer(s => s.setLyricOffset)
  const playing = usePlayer(s => s.playing)
  const duration = usePlayer(s => s.duration)
  const [active, setActive] = useState(() => activeLineIndex(lyrics, timeNow()))
  const [sizeValue, setSize] = usePreference('anc.lyric.px', '16')
  const size = Math.min(34, Math.max(12, Number(sizeValue) || 16))
  const cue = useRef<HTMLDivElement>(null)
  const [followValue, setFollow] = usePreference('anc.lyric.follow', 'spring')
  const [interlude] = usePreference('anc.lyric.interlude', 'yes')
  const movement = followMode(followValue)
  const glide = useRef(false)
  const cancelMoves = useRef<() => void>(() => {})
  const [mode, setMode] = usePreference('anc.lyric.mode', 'sweep')
  const [translation, setTranslation] = usePreference('anc.lyric.translation', 'yes')
  const [light] = usePreference('anc.lyric.light', 'soft')
  const [browsing, setBrowsing] = useState(false)
  const timeout = useRef<number | undefined>(undefined)
  const scroll = useRef<HTMLDivElement>(null)
  const previous = useRef<number | null>(null)
  const hasTranslation = useMemo(() => originalLyrics.some(hasDistinctTranslation), [originalLyrics])
  const sweep = mode === 'sweep'
  const translated = translation === 'yes'
  const follow = (): void => {
    window.clearTimeout(timeout.current)
    setBrowsing(false)
  }
  function browse(): void {
    window.clearTimeout(timeout.current)
    setBrowsing(true)
    timeout.current = window.setTimeout(() => setBrowsing(false), 4500)
  }
  useEffect(() => () => window.clearTimeout(timeout.current), [])
  const jump = useMemo(() => (t: number) => {
    window.clearTimeout(timeout.current)
    setBrowsing(false)
    glide.current = false
    cancelMoves.current()
    seek(t)
  }, [seek])

  // 同一帧读一次音频，只有正在唱的字需要连续写样式。暂停只响应跳转和偏移。
  useLayoutEffect(() => {
    if (!lyrics.length) {
      setActive(-1)
      previous.current = null
      return
    }
    const box = scroll.current
    const hint = cue.current
    const dots = Array.from(hint?.querySelectorAll<HTMLElement>('i') ?? [])
    const counter = hint?.querySelector('span')
    const next = lyrics[active + 1]?.time
    const rest = lyricRestStart(lyrics[active], next)
    let lastSeconds = -1
    // A preference change and seek can land in one React commit. The first paint
    // has no preceding playback sample, so it must never start an animated step.
    let sampled = false, lastTime = timeNow(), revision = seekRevision()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const paint = prepareSweep(box, light !== 'off')
    let frame = 0
    const draw = (): void => {
      const t = timeNow()
      const index = activeLineIndex(lyrics, t)
      const serial = seekRevision()
      const advancing = serial === revision && !liveAudioSeeking()
      if (!advancing || t < lastTime - .015 || t > lastTime + .46) cancelMoves.current()
      if (index !== active) {
        glide.current = sampled && continuousLine(active,index,lastTime,t,playing,advancing)
        setActive(index)
        return
      }
      sampled = true
      lastTime = t
      revision = serial
      const seconds = next !== undefined && rest !== null && t >= rest ? Math.ceil(next - t) : 0
      if (seconds !== lastSeconds) {
        lastSeconds = seconds
        box?.toggleAttribute('data-rest', seconds > 0)
        hint?.toggleAttribute('hidden', !seconds || interlude==='no')
        if (counter) counter.textContent = seconds > 0
          ? (active < 0 ? '前奏' : '间奏') + ' · ' + fmtTime(seconds)
          : ''
      }
      if (seconds > 0 && hint && interlude !== 'no' && next !== undefined && rest !== null && !reduced.matches) {
        const elapsed = Math.max(0,t-rest), remaining = Math.max(0,next-t)
        hint.style.setProperty('--rest-progress', (elapsed/Math.max(.001,next-rest)).toFixed(4))
        dots.forEach((dot,i) => dot.style.setProperty('--dot',restDot(elapsed,remaining,i).toFixed(3)))
      }
      paint(t)
    }
    const tick = (): void => {
      draw()
      frame = requestAnimationFrame(tick)
    }
    draw()
    if (playing) {
      frame = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(frame)
    }
    return usePlayer.subscribe((s, prev) => {
      if (s.currentTime !== prev.currentTime) draw()
    })
  }, [lyrics, active, playing, sweep, duration, light, interlude])

  useLayoutEffect(() => {
    const box = scroll.current
    if (!box || !lyrics.length || browsing) return
    const row = box.querySelector<HTMLElement>('.active') ?? box.querySelector<HTMLElement>('.lrc-line')
    if (!row) return
    // 先定位到新句，再让可见行从上一帧的位置移入。只动画 translate，避免每帧重排正文。
    let motions: Animation[] = []
    const stop = (): void => {
      motions.forEach(motion => motion.cancel())
      motions = []
    }
    cancelMoves.current = stop
    const center = (smooth: boolean): void => {
      stop()
      box.toggleAttribute('data-snap',!smooth)
      const top = row.offsetTop + (row.offsetHeight - box.clientHeight) / 2
      const from = box.scrollTop
      box.scrollTop = top
      const delta = box.scrollTop - from
      if (!smooth || Math.abs(delta) < 1 || Math.abs(delta) > box.clientHeight * .65) return
      const gap = (lyrics[active + 1]?.time ?? Infinity) - (lyrics[active]?.time ?? 0)
      const ms = followDuration(movement,gap)
      if (ms < 100) return
      const frames = followFrames(movement,delta)
      const rows = box.getElementsByClassName('lrc-line')
      for (let i = Math.max(active - 10, 0); i <= active + 10 && i < rows.length; i++) {
        const delay = Math.max(0, Math.min(5, (i - active) * Math.sign(delta) + 1)) * ms * .036
        motions.push(rows[i].animate(
          frames,
          { duration: ms, delay, fill: 'backwards', easing: movement==='spring'?'linear':'cubic-bezier(.2,.72,.2,1)' }
        ))
      }
    }
    const last = previous.current
    const animate = playing && glide.current && movement!=='fixed' && last !== null && active===last+1 &&
      !document.body.classList.contains('perf-low') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    glide.current = false
    previous.current = active
    center(animate)
    let width = box.clientWidth
    let height = box.clientHeight
    const observer = new ResizeObserver(() => {
      if (width === box.clientWidth && height === box.clientHeight) return
      width = box.clientWidth
      height = box.clientHeight
      center(false)
    })
    observer.observe(box)
    return () => { observer.disconnect(); stop() }
  }, [lyrics, active, browsing, size, translated, sweep, duration, movement, playing])

  const line = lyrics[active]
  const native = useMemo(() => line && lyricTiming(line).native, [line])
  const instrumental = lyrics.length === 1 && /纯音乐|純音樂/.test(lyrics[0].text)
  return (
    <div className="np-lyrics-wrap" data-follow={movement} data-lyric-light={sweep ? light : 'off'} data-browse={browsing}
      style={{ '--lyric-size': size + 'px' } as React.CSSProperties}>
      {!!lyrics.length && !instrumental && (
        <div className="lyric-tools">
          <button onClick={() => setMode(sweep ? 'line' : 'sweep')} aria-pressed={sweep}
            title={sweep ? '切换为整句高亮' : '开启逐字高亮'}>
            {sweep ? (line && !native ? '逐字 · 估算' : '逐字') : '整句'}
          </button>
          <button type="button" className="lyric-motion-choice" onClick={()=>setFollow(nextFollow(movement))}
            aria-label={'换行动画，当前'+FOLLOW_LABELS[movement]} title={'切换到'+FOLLOW_LABELS[nextFollow(movement)]+'换行'}>{FOLLOW_LABELS[movement]}</button>
          {hasTranslation && <button aria-pressed={translated} onClick={() => setTranslation(translated ? 'no' : 'yes')}>{translationFirst ? '原文' : '译文'}</button>}
          {hasTranslation && <button aria-pressed={translationFirst} title="主歌词与译文互换"
            onClick={() => setTranslationFirst(!translationFirst)}>原译互换</button>}
          <span className="type-adjust">
            <button aria-label="缩小歌词" title="缩小歌词" disabled={size <= 12} onClick={() => setSize(String(size - 1))}>−</button>
            <output aria-label="歌词字号">{size}</output>
            <button aria-label="放大歌词" title="放大歌词" disabled={size >= 34} onClick={() => setSize(String(size + 1))}>+</button>
          </span>
          <span className="lyric-divider" />
          <span>偏移</span>
          <Slider ariaLabel="当前歌曲的歌词偏移" className="np-offset-slider" min={-3} max={3} step={0.05} value={offset}
            onChange={setOffset} format={v => v.toFixed(2) + 's'} />
          <button className="np-offset-val" title="点击归零" onClick={() => setOffset(0)} disabled={offset === 0}>
            {(offset > 0 ? '+' : '') + offset.toFixed(2)}s
          </button>
        </div>
      )}
      {!lyrics.length ? <div className="lyric-status">{loading ? '正在加载歌词…' : '暂无歌词'}</div> :
        <div className="np-lyrics" ref={scroll} onWheel={browse} onTouchMove={browse}
          onKeyDown={e => { if (['PageUp','PageDown','Home','End','ArrowUp','ArrowDown','Tab'].includes(e.key)) browse() }}>
          {lyrics.map((item, i) => <Row key={i} line={item}
            distance={Math.min(4, Math.abs(Math.max(0, active) - i) + Number(active < 0))}
            until={lyrics[i + 1]?.time ?? duration} sweep={sweep} translated={translated} onSeek={jump} />)}
        </div>}
      {!!lyrics.length && !instrumental && <div className="lyric-cue" ref={cue} hidden>
        <b aria-hidden="true"><i/><i/><i/></b><span/>
      </div>}
      {browsing && <button className="lyric-return" onClick={follow}>回到当前歌词</button>}
    </div>
  )
}
