import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import HeartButton from './HeartButton'
import { delegatesApple, useAppleMode } from '../applePlayback'
import { TrackCredits } from './TrackCredits'
import LyricsView from './LyricsView'
import { usePlayer } from '../store'
import { recordStyle, RECORD_STYLES as STYLES } from '../../../shared/recordStyles'
import { useRecordArt } from './useRecordArt'
import { fmtTime, qualityIsHiRes, qualityLabel } from '../utils'
import { RecordBackground, RecordStage } from './RecordStage'
import FxMenu from './FxMenu'
import PlayingIndicator from './PlayingIndicator'
import Slider from './Slider'
import PlayModeButton from './PlayModeButton'
import {
  IconBack,
  IconMaximize,
  IconMinimize,
  IconMore,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconRestore,
  IconVolume,
  IconVolumeMute
} from './Icons'

// 按按钮占位后剩下的宽度实测，避免用字符数推断中英文混排宽度。
const SongTitle = memo(function SongTitle({ title }: { title: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let width = -1
    const fit = (): void => {
      if (width === el.clientWidth) return
      width = el.clientWidth
      if (!width) return
      el.style.removeProperty('font-size')
      el.style.whiteSpace = 'nowrap'
      const base = parseFloat(getComputedStyle(el).fontSize)
      const need = el.scrollWidth
      if (need > width) {
        el.style.fontSize = Math.max(12, Math.floor(base * (width - 2) / need * 2) / 2) + 'px'
      }
      if (el.scrollWidth > width) el.style.whiteSpace = 'normal'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [title])
  return <div ref={ref} className="np-bigtitle" dir="auto" title={title}>{title}</div>
})

/** 普通播放页的封面效果共享同一套队列、歌词和控制。 */
export default function NowPlaying(): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const pendingPlay = usePlayer((s) => s.pendingPlay)
  const setLyricsVisible = usePlayer((s) => s.setLyricsVisible)
  const seek = usePlayer((s) => s.seek)
  const toggle = usePlayer((s) => s.toggle)
  const next = usePlayer((s) => s.next)
  const prev = usePlayer((s) => s.prev)
  const style = usePlayer(s => recordStyle(s.config.nowPlayingStyle))
  const openCtx = usePlayer((s) => s.openCtx)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)

  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    void window.fn.window.isMaximized().then(setMaximized)
  }, [])

  const track = index >= 0 ? queue[index] : undefined

  const { cover, slots: cfSlots } = useRecordArt()
  const [appleMode] = useAppleMode()
  const official = delegatesApple(track, appleMode) && !playing && !pendingPlay
  const badge = official ? 'Apple Music' : track ? qualityLabel(track) : ''

  return (
    <div className={`nowplaying np-${style}`} data-playing={playing ? '1' : '0'}>
      <RecordBackground kind={style} cover={cover} />

      <div className="np-top">
        <FxMenu current={STYLES.find(s => s.key === style)?.label ?? '黑胶'} />
        <div className="np-top-right">
          <div className="np-winbtns">
            <button
              className="np-winbtn"
              title="最小化"
              onClick={() => void window.fn.window.minimize()}
            >
              <IconMinimize size={15} />
            </button>
            <button
              className="np-winbtn"
              title={maximized ? '还原' : '最大化'}
              onClick={() => void window.fn.window.toggleMaximize().then(setMaximized)}
            >
              {maximized ? <IconRestore size={14} /> : <IconMaximize size={14} />}
            </button>
          </div>
          <button className="icon-btn np-close" title="收起" onClick={() => setLyricsVisible(false)}>
            <IconBack />
          </button>
        </div>
      </div>

      <div className="np-body">
        <div className="np-left">
          <div className="np-visual">
            <RecordStage kind={style} cover={cover} slots={cfSlots} />
          </div>

          <div className="np-info">
            {badge && track && (
              <div className="np-format-top">
                <span className={`np-format np-format-sm${qualityIsHiRes(track) ? ' hires' : ''}`}>{badge}</span>
              </div>
            )}
            <div className="np-titlerow">
              <SongTitle title={track?.title ?? '未在播放'} />
              {track && (
                <div className="np-title-actions">
                  {track && (
                    <HeartButton track={track} size={18} className="np-taction" />
                  )}
                  <button
                    className="np-taction"
                    title="更多操作"
                    onClick={(e) =>
                      openCtx({
                        x: e.clientX - 180,
                        y: e.clientY + 10,
                        track,
                        list: queue,
                        index
                      })
                    }
                  >
                    <IconMore size={18} />
                  </button>
                </div>
              )}
            </div>
            <div className="np-bigmeta">
              <PlayingIndicator size={13} className="np-eq" />
              {track && <TrackCredits key={track.guid} track={track} />}
            </div>
          </div>

          {/* 播放控制：进度 + 播放模式 / 上一首 / 播放暂停 / 下一首 */}
          <div className="np-controls">
            <div className="np-progress">
              {official ? <button type="button" className="np-time" onClick={toggle}>{appleMode === 'browser' ? 'Apple Music ↗' : '内置 Apple Music'}</button> : <NpProgress seek={seek} />}
            </div>
            <div className="np-ctrl-btns">
              <PlayModeButton className="np-ctrl np-ctrl-side" size={17} />
              <div className="np-ctrl-center">
                <button className="np-ctrl" title="上一首" onClick={prev}>
                  <IconPrev size={22} />
                </button>
                <button className="np-ctrl np-ctrl-play" title={official ? '在 Apple Music 中打开' : pendingPlay ? '取消自动播放' : playing ? '暂停' : '播放'} onClick={toggle}>
                  {playing || pendingPlay ? <IconPause size={20} /> : <IconPlay size={20} />}
                </button>
                <button className="np-ctrl" title="下一首" onClick={() => next(false)}>
                  <IconNext size={22} />
                </button>
              </div>
              <div className="np-vol">
                <button className="np-ctrl np-vol-btn" title={muted || volume === 0 ? '恢复音量' : '静音'} onClick={toggleMute}>
                  {muted || volume === 0 ? <IconVolumeMute size={16} /> : <IconVolume size={16} />}
                </button>
                <div className="np-vol-slider">
                  <Slider ariaLabel="音量" step={0.01} value={muted ? 0 : volume} max={1} onChange={(v) => setVolume(v)} format={(v) => `${Math.round(v * 100)}%`} />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="np-right">
          <LyricsView key={track?.guid} seek={seek} />
        </div>
      </div>
    </div>
  )
}

/** 进度行独立子组件：唯一订阅 currentTime/duration（~4Hz）的部分，全屏页主组件不再跟随 timeupdate 重渲染 */
const NpProgress = memo(function NpProgress({ seek }: { seek: (t: number) => void }): React.JSX.Element {
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  return (
    <>
      <span className="np-time">{fmtTime(currentTime)}</span>
      <Slider ariaLabel="播放进度" value={currentTime} max={duration || 1} onChange={seek} format={(v) => fmtTime(v)} />
      <span className="np-time">{fmtTime(duration || 0)}</span>
    </>
  )
})
