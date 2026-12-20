import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePlayer } from '../store'
import { api, canEditNas } from '../api'
import { coverKey, fmtTime } from '../utils'
import { delegatesApple, openAppleMusic, useAppleMode } from '../applePlayback'
import { TrackCredits } from './TrackCredits'
import Cover from './Cover'
import {
  IconHeart,
  IconMore,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconQueue,
  IconVolume,
  IconVolumeMute
} from './Icons'
import Slider from './Slider'
import PlayModeButton from './PlayModeButton'
import { effectQuality } from './immersive/effectTransport'
import SleepButton from './SleepButton'

export default function PlayerBar({ effect = false }: { effect?: boolean }): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const pendingPlay = usePlayer((s) => s.pendingPlay)
  const showQueue = usePlayer((s) => effect ? s.immQueueOpen : s.showQueue)
  const openInfo = usePlayer((s) => s.openInfo)

  const toggle = usePlayer((s) => s.toggle)
  const next = usePlayer((s) => s.next)
  const prev = usePlayer((s) => s.prev)
  const seek = usePlayer((s) => s.seek)
  const setLyricsVisible = usePlayer((s) => s.setLyricsVisible)
  const setQueueVisible = usePlayer((s) => effect ? s.setImmQueueOpen : s.setQueueVisible)
  const openCtx = usePlayer((s) => s.openCtx)

  // 桌面歌词浮窗：独立始终置顶窗口，开关状态由主进程回传
  const [lyricBar, setLyricBar] = useState(false)
  useEffect(() => {
    void window.fn.deskLyric.isOpen().then(setLyricBar)
    return window.fn.deskLyric.onOpen(setLyricBar)
  }, [])

  const track = index >= 0 ? queue[index] : undefined
  const isNas = usePlayer((s) => s.source === 'fnos')
  const nasTrack = isNas && track && !track.localPath && !track.sourcePlatform && canEditNas(track.guid)
  const [appleMode] = useAppleMode()
  const official = delegatesApple(track, appleMode) && !playing && !pendingPlay
  const quality = official ? null : effectQuality(track?.audioSpec)
  const qualityHint = quality ? [quality.name, quality.detail, '查看歌曲信息'].filter(Boolean).join(' · ') : undefined
  const openSong = (): void => {
    if (!track) return
    if (effect) openInfo(track)
    else setLyricsVisible(true)
  }

  // 收藏（与全屏播放页同一套接口）
  const toggleFav = async (): Promise<void> => {
    if (!track || !nasTrack || !canEditNas(track.guid)) return
    const isFav = track.isFavorite === true
    try {
      if (isFav) await api.favoriteRemove(track.guid)
      else await api.favoriteAdd(track.guid)
      usePlayer.setState((s) => ({
        queue: s.queue.map((t) => (t.guid === track.guid ? { ...t, isFavorite: !isFav } : t))
      }))
    } catch {
      /* 忽略 */
    }
  }

  // 先留一整行给歌手和专辑。歌名较长且下一行放得下时，再把音质移过去。
  const textRef = useRef<HTMLDivElement>(null)
  const [formatBelow, setFormatBelow] = useState(false)
  useLayoutEffect(() => {
    const host = textRef.current
    const title = host?.querySelector<HTMLElement>('.np-title-text')
    const credits = host?.querySelector<HTMLElement>('.pb-byline')
    if (!host || !title || !credits || !host.querySelector('.pb-quality')) {
      setFormatBelow(false)
      return
    }
    const measure = (): void => {
      const tag = host.querySelector<HTMLElement>('.pb-quality')
      if (!tag) return
      const room = host.clientWidth - tag.offsetWidth - 5
      // 读取文本的原始宽度，避免标签移到另一行之后反复跳动。
      const names = Array.from(credits.children)
      const gaps = (names.length - 1) * (parseFloat(getComputedStyle(credits).columnGap) || 0)
      const need = names.reduce((width, name) => width + name.scrollWidth, gaps)
      setFormatBelow(title.scrollWidth > room + 1 && need <= room)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    observer.observe(title)
    observer.observe(credits)
    return () => observer.disconnect()
  }, [track, quality?.short])

  const codec = track && (quality || track.sourcePlatform === 'apple' || official) && (
    <div className="pb-quality">
      {quality && (
        <button type="button" className="np-format"
          aria-haspopup="dialog" onClick={() => openInfo(track)}
          aria-label={qualityHint} title={qualityHint}>
          {quality.short}
        </button>
      )}
      {(track.sourcePlatform === 'apple' || official) && (
        <button
          type="button" className="np-apple-link" aria-label="在 Apple Music 中打开"
          title="在 Apple Music 网页播放器中打开这首歌"
          onClick={async () => {
            try {
              await openAppleMusic(track)
              const state = usePlayer.getState()
              if ((state.playing || state.pendingPlay) && state.queue[state.index]?.guid === track.guid) toggle()
            } catch {
              usePlayer.setState({audioError: '无法打开 Apple Music，请在音源设置中切换播放方式'})
            }
          }}
        >
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 12l8-8M5 4h7v7" />
          </svg>
        </button>
      )}
    </div>
  )

  return (
    <div className={effect ? 'player imm-dock' : 'player'} role="group" aria-label="播放控制" data-empty={!track || undefined}
      onDoubleClick={event => event.stopPropagation()}>
      <div className="pb-track">
        <PlayModeButton className="icon-btn pb-mode" />
        <div className="np">
          <button type="button" className="np-art" disabled={!track}
            title={track ? (effect ? '歌曲信息' : '放大播放页') : undefined}
            aria-label={effect ? '歌曲信息' : '放大播放页'} onClick={openSong}>
            <Cover coverId={track ? coverKey(track) : null} size={120} alt="" priority />
            {track && !effect && (
              <span className="pb-expand" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
                  stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 7l5-5m-4.5 0H14v4.5M7 9l-5 5m0-4.5V14h4.5" />
                </svg>
              </span>
            )}
          </button>
          <div ref={textRef} className="np-text">
            <div className="np-title">
              <button type="button" className="np-title-text" title={track?.title} disabled={!track} onClick={openSong}>
                {track?.title ?? '未在播放'}
              </button>
              {!formatBelow && codec}
            </div>
            <div className="np-meta">
              {track ? <TrackCredits key={track.guid} track={track} compact /> :
                <div className="pb-byline"><span className="np-artist">选择一首歌开始</span></div>}
              {formatBelow && codec}
            </div>
          </div>
        </div>
        {nasTrack && (
          <button
            className={`icon-btn${track.isFavorite ? ' fav' : ''}`}
            title={track.isFavorite ? '取消收藏' : '收藏'}
            onClick={() => void toggleFav()}
          >
            <IconHeart size={16} />
          </button>
        )}
      </div>
      <div className="pb-buttons">
        <button className="icon-btn" disabled={!track} title="上一首" onClick={prev}>
          <IconPrev size={20} />
        </button>
        <button className="play-btn" disabled={!track} title={official ? '在 Apple Music 中打开' : pendingPlay ? '取消自动播放' : playing ? '暂停' : '播放'} onClick={toggle}>
          {playing || pendingPlay ? <IconPause size={19} /> : <IconPlay size={19} />}
        </button>
        <button className="icon-btn" disabled={!track} title="下一首" onClick={() => next(false)}>
          <IconNext size={20} />
        </button>
      </div>
      <div className="pb-right">
        <button
          className={`icon-btn${showQueue ? ' on' : ''}`}
          title={queue.length ? '播放队列 · ' + queue.length + ' 首' : '播放队列'}
          aria-label={'播放队列，' + queue.length + ' 首'} aria-expanded={showQueue}
          data-queue-toggle
          onClick={() => setQueueVisible(!showQueue)}
        >
          <IconQueue />
        </button>
        {official ? <button type="button" className="progress-row apple-delegated" onClick={toggle}>Apple Music ↗</button> : <PbProgress seek={seek} />}
        {track && (
          <button
            className="icon-btn"
            title="更多操作"
            onClick={(e) => {
              const anchor = e.currentTarget.getBoundingClientRect()
              const bar = e.currentTarget.closest('.player')!.getBoundingClientRect()
              openCtx({ x: anchor.right, y: bar.top - 7, above: true, track, list: queue, index })
            }}
          >
            <IconMore size={16} />
          </button>
        )}
        <button
          className={`icon-btn pb-desktop${lyricBar ? ' on' : ''}`}
          title={lyricBar ? '关闭桌面歌词' : '桌面歌词浮窗（置顶小窗）'}
          onClick={() => void window.fn.deskLyric.toggle().then(setLyricBar)}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <rect x="2.5" y="4.5" width="19" height="15" rx="4.5" />
            <path d="M6.6 10h6.4M6.6 14h3.8" />
            <path d="M16 13.2v-3.6l2.6 1.8-2.6 1.8" />
          </svg>
        </button>
        {/* v2.11.0：睡眠定时器（到点 1.6s 淡出再暂停） */}
        <SleepButton />
        <PlayerVolume />
      </div>
    </div>
  )
}

function PlayerVolume(): React.JSX.Element {
  const volume = usePlayer(s => s.volume)
  const muted = usePlayer(s => s.muted)
  const setVolume = usePlayer(s => s.setVolume)
  const toggleMute = usePlayer(s => s.toggleMute)
  const level = muted ? 0 : volume
  const off = level === 0
  const label = off ? '恢复音量' : '静音'
  const wheel = useRef({ delta: 0, time: 0 })
  const adjust = (event: React.WheelEvent): void => {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return
    event.stopPropagation()
    // 触控板的小幅连续滚动累积后再调，避免轻扫一次跳到最大音量。
    const w = wheel.current
    if (event.timeStamp - w.time > 250 || event.deltaY * w.delta < 0) w.delta = 0
    w.time = event.timeStamp
    w.delta += event.deltaY * (event.deltaMode === 0 ? 1 : 32)
    if (Math.abs(w.delta) < 32) return
    const step = Math.sign(w.delta) * 2
    w.delta = 0
    const state = usePlayer.getState()
    const from = state.muted ? 0 : state.volume
    if (from === 0 && step > 0) return
    state.setVolume((Math.round(from * 100) - step) / 100)
  }
  return (
    <div className="pb-volume" role="group" aria-label="音量控制" onWheel={adjust}>
      <button type="button" className="icon-btn pb-volume-mute" onClick={toggleMute}
        aria-label={label} title={label + ' · ' + percent(level)} aria-pressed={off}>
        {off ? <IconVolumeMute size={18} /> : <IconVolume size={18} />}
      </button>
      <div className="vol-slider">
        <Slider ariaLabel="音量" value={level} max={1} step={0.01}
          onChange={setVolume} format={percent} />
      </div>
    </div>
  )
}

const percent = (value: number): string => Math.round(value * 100) + '%'

/** 进度条独立子组件：唯一订阅 currentTime（~4Hz）的部分，主组件不再跟着 timeupdate 重渲染 */
const PbProgress = memo(function PbProgress({ seek }: { seek: (t: number) => void }): React.JSX.Element {
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const total = duration || 0
  // 右侧时间在「总时长 / 剩余时间」之间切换，点一下即切
  const [remaining, setRemaining] = useState(false)
  const rem = Math.max(0, total - currentTime)
  return (
    <div className="progress-row" data-long={total >= 600 || currentTime >= 600 ? '1' : undefined}>
      <span className="time">{fmtTime(currentTime)}</span>
      <Slider ariaLabel="播放进度" value={currentTime} max={total} onChange={seek} format={fmtTime} />
      <button type="button" className="time time-toggle"
        title={remaining ? '显示总时长' : '显示剩余时间'}
        onClick={() => setRemaining((r) => !r)}>
        {remaining ? `-${fmtTime(rem)}` : fmtTime(total)}
      </button>
    </div>
  )
})
