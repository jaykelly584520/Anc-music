import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, canEditNas } from '../api'
import { delegatesApple, useAppleMode } from '../applePlayback'
import { TrackCredits } from './TrackCredits'
import LyricsView from './LyricsView'
import { usePlayer, type ImmStyleKey } from '../store'
import type { NowPlayingStyle, Track } from '../types'
import { coverKey, fmtTime, qualityIsHiRes, qualityLabel } from '../utils'
import { PagePreview, RecordBackground, RecordStage, type RecordSlot } from './RecordStage'
import FxMenu from './FxMenu'
import { STYLE_LABEL, STYLE_ORDER } from './immersive/registry'
import { STYLE_PREVIEW, STYLE_SWATCH } from './immSwatch'
import PlayingIndicator from './PlayingIndicator'
import Slider from './Slider'
import PlayModeButton from './PlayModeButton'
import {
  IconBack,
  IconHeart,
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

const STYLES: { key: NowPlayingStyle; label: string }[] = [
  { key: 'vinyl', label: '黑胶' },
  { key: 'glass', label: '玻璃' },
  { key: 'aurora', label: '极光' },
  { key: 'prism', label: '棱镜' },
  { key: 'sleeve', label: '唱片墙' }
]

/** 全屏沉浸各档：从注册表派生，不在这里手抄一份（v2.10.85）
    加第 10 档只丢一个文件进 styles/，这里自动跟上，顺序与歌词样式面板一致 */
const IMM_STYLES: { key: ImmStyleKey; label: string }[] = STYLE_ORDER.map((k) => ({
  key: k,
  label: STYLE_LABEL[k]
}))

// 平台曲目可能只有专辑图。不能让不可用的 pl: 曲目编号抢在专辑图之前。
function recordCover(item: Track) {
  return item.coverId || item.coverGuid || item.album?.coverId || item.album?.coverGuid || coverKey(item)
}

/** 普通播放页的五种封面效果共享同一套队列、歌词和控制。 */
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
  const patchConfig = usePlayer((s) => s.patchConfig)
  // 全屏特效：从特效弹窗里选一档就直接进全屏
  const immStyle = usePlayer((s) => s.immersiveStyle)
  const setImmersiveStyle = usePlayer((s) => s.setImmersiveStyle)
  const setImmersive = usePlayer((s) => s.setImmersive)
  const mode = usePlayer((s) => s.mode)
  // 星云已取消：老配置里的 nebula 回退到黑胶
  const rawStyle = usePlayer((s) => s.config.nowPlayingStyle ?? 'vinyl') as string
  const style = STYLES.find(s => s.key === rawStyle)?.key ?? 'vinyl'
  const openCtx = usePlayer((s) => s.openCtx)
  const playOrder = usePlayer((s) => s.playOrder)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)

  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    void window.fn.window.isMaximized().then(setMaximized)
  }, [])

  const track = index >= 0 ? queue[index] : undefined
  const isNas = usePlayer((s) => s.source === 'fnos')
  const nasTrack = isNas && track && !track.localPath && !track.sourcePlatform && canEditNas(track.guid)

  const cover = track ? recordCover(track) : null
  const [appleMode] = useAppleMode()
  const official = delegatesApple(track, appleMode) && !playing && !pendingPlay
  const badge = official ? 'Apple Music' : track ? qualityLabel(track) : ''

  // 只展示真实队列，随机模式下严格按播放顺序排列。
  const SIDE_N = 3
  const orderValid = playOrder.length === queue.length && queue.length > 0
  // 首次进入时 playOrder 可能为空、或长度对得上但里面还没有当前曲目，
  // 这时退回按队列下标直排，保证刚打开播放页就能看到唱片墙，而不是空白等切歌
  const rawPos = orderValid ? playOrder.indexOf(index) : -1
  const useOrder = orderValid && rawPos >= 0
  const curPos = useOrder ? rawPos : index
  const slotLen = useOrder ? playOrder.length : queue.length
  const cfSlots: RecordSlot[] = []
  if (curPos >= 0 && slotLen > 0) {
    const seen = new Set<number>()
    // 短队列先保留中央封面，循环时优先显示距离最近的槽位。
    for (const o of [0, 1, -1, 2, -2, SIDE_N, -SIDE_N]) {
      let p = curPos + o
      if (p < 0 || p >= slotLen) {
        // 循环/随机绕圈；顺序模式到头即止，不给虚假的下一首
        if (mode === 'order') continue
        p = ((p % slotLen) + slotLen) % slotLen
      }
      const queueIndex = useOrder ? playOrder[p] : p
      if (seen.has(queueIndex)) continue
      const t2 = queue[queueIndex]
      if (!t2) continue
      const c = recordCover(t2)
      seen.add(queueIndex)
      cfSlots.push({ index: queueIndex, o, cover: c, title: t2.title })
    }
  }
  // 收藏（与右键菜单同一套接口）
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

  return (
    <div className={`nowplaying np-${style}`} data-playing={playing ? '1' : '0'}>
      <RecordBackground kind={style} cover={cover} />

      <div className="np-top">
        <FxMenu
          current={STYLES.find((s) => s.key === style)?.label ?? '黑胶'}
          groups={[
            {
              key: 'page',
              label: '播放页样式',
              items: STYLES.map(s => ({
                key: s.key,
                label: s.label,
                preview: expanded => <PagePreview kind={s.key} cover={cover} slots={cfSlots} expanded={expanded} />
              })),
              current: style,
              onPick: (k) => void patchConfig({ nowPlayingStyle: k as NowPlayingStyle })
            },
            {
              key: 'imm',
              label: '沉浸式歌词',
              items: IMM_STYLES.map((s) => ({
                key: s.key,
                label: s.label,
                swatch: STYLE_PREVIEW[s.key]
                  ? `url(${STYLE_PREVIEW[s.key]}) center / cover no-repeat`
                  : STYLE_SWATCH[s.key]
              })),
              current: immStyle,
              step: true,
              onPick: (k) => {
                setImmersiveStyle(k as ImmStyleKey)
                setImmersive('window')
              }
            }
          ]}
          tip="悬停预览动效 · 拖动顶部移动面板 · 双击顶部复位"
        />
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
                  {nasTrack && (
                    <button
                      className={`np-taction${track.isFavorite ? ' fav' : ''}`}
                      title={track.isFavorite ? '取消收藏' : '收藏'}
                      onClick={() => void toggleFav()}
                    >
                      <IconHeart size={18} />
                    </button>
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
              {official ? <button type="button" className="np-time" onClick={toggle}>在 Apple Music 播放 ↗</button> : <NpProgress seek={seek} />}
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
      <Slider value={currentTime} max={duration || 1} onChange={seek} format={(v) => fmtTime(v)} />
      <span className="np-time">{fmtTime(duration || 0)}</span>
    </>
  )
})
