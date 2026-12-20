/**
 * 壁纸引擎背景 · 渲染层（v2.10.177）
 *
 * 移植自 Folia 插件「壁纸引擎背景 / wallpaper-engine-bg 1.2.3」（作者 飛.，MIT）。
 * 原插件在 Folia 里注册成第 7 个背景档（order 120，排在「空」后面），
 * 这里保持同样的位置和同一份参数表（见 folium/backgrounds.ts 的 WALLPAPER）。
 *
 * 四种壁纸各有各的铺法，跟插件 client.mjs 一致：
 *   · video   —— <video> 循环播放，暂停跟着播放器走（syncPause）
 *   · web     —— 主进程起一个临时 origin 的只读服务，iframe 铺满
 *   · scene   —— 主进程用 WebWallGL 跑 SceneScript，iframe 出现成的画面
 *   · 静态图  —— 预览图直接铺（application / text 这类没法实时渲染的也走这条）
 *
 * 文件本身不经过渲染端拼路径：主进程扫描时给每张壁纸一个 id，
 * 这里只拿 `${base}/i/<id>/r/<相对路径>`，路径穿越由主进程那侧挡掉。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { readAudioBands } from '../../analyser'
import type { ImmBgTuning } from '../../store'
import { desktopWallpaper } from './wallpaperSelection'

interface WeItem {
  id: string
  title: string
  kind: string
  live: string | null
  source: string
  workshopId: string | null
  file: string | null
  preview: string | null
  absFile: string | null
  absPreview: string | null
  tags?: string[]
}

interface WeLibrary {
  ok: boolean
  base: string | null
  error: string | null
  currentId: string | null
  engineDir: string | null
  desktopFile: string | null
  items: WeItem[]
}

/** 壁纸 id + 相对路径 → 只读服务地址；file 里的子目录逐段编码 */
function fileUrl(base: string | null, item: WeItem, rel: string | null | undefined): string | null {
  if (!base || !rel) return null
  const parts = rel.split(/[\\/]/).filter(Boolean).map(encodeURIComponent).join('/')
  return `${base}/i/${encodeURIComponent(item.id)}/r/${parts}`
}

function hash32(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 动态壁纸判定：视频 / 网页 / 场景算动态，静态图与 application 不算 */
function isLive(item: WeItem): boolean {
  return item.live === 'video' || item.live === 'web' || item.kind === 'scene'
}

interface WallpaperBgProps {
  tuning: ImmBgTuning
  playing: boolean
  /** 当前曲目标识：伪随机按「种子 + 歌曲」取图，同一首歌永远是同一张 */
  trackKey: string
}

const sessionSeed = Math.random().toString(36).slice(2)

/** Every mounted iframe holds one reference to the local host, including during crossfade. */
function WallpaperFrame({ item, still, fit, fps }: {
  item: WeItem
  still: string | null
  fit: ImmBgTuning['wpFit']
  fps: number
}): React.JSX.Element {
  const [url, setUrl] = useState('')
  const [ready, setReady] = useState(false)
  const timer = useRef(0)
  const web = item.live === 'web'
  const scene = item.kind === 'scene'
  const id = item.id
  useEffect(() => {
    if (!web && !scene) return
    let alive = true
    let acquired = false
    const wall = window.fn.wallpaper
    const release = () => {
      if (!acquired) return
      acquired = false
      void (web ? wall.releaseWebFrame(id) : wall.releaseSceneFrame(id)).catch(() => undefined)
    }
    void (web ? wall.webFrame(id) : wall.sceneFrame({ id, fit, fps }))
      .then(result => {
        acquired = !!result?.ok
        if (!alive) return release()
        if (acquired && result.url) setUrl(String(result.url))
      })
      .catch(() => undefined)
    return () => {
      alive = false
      window.clearTimeout(timer.current)
      release()
    }
  }, [web, scene, id, fit, fps])
  return <>
    {still && !ready && <img className="imm-wp-still" src={still} alt="" onError={e => { e.currentTarget.hidden = true }} />}
    {url ? (
      <iframe
        className="imm-wp-frame"
        src={url}
        title={item.title}
        allow="autoplay"
        tabIndex={-1}
        data-ready={ready ? '1' : '0'}
        onLoad={() => {
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => setReady(true), scene ? 1400 : 150)
        }}
      />
    ) : !still ? <div className="imm-wp-fallback" /> : null}
  </>
}


export function WallpaperBg({ tuning, playing, trackKey }: WallpaperBgProps): React.JSX.Element {
  const { lib, loading } = useWallpaperLibrary(tuning.wpLibrary === 'we')
  /** 交叉淡入用两条槽：新壁纸进第二条、旧的留第一条淡出 240ms */
  const [slots, setSlots] = useState<WeItem[]>([])
  const rootRef = useRef<HTMLDivElement | null>(null)
  /**
   * 「我的图片与视频」：主进程只读服务回给我们的 URL。
   * 配置里只存绝对路径（wpCustomId），URL 里的 token 与端口每次启动都变，所以要重新要一次。
   */
  const [custom, setCustom] = useState<{ id: string; url: string; kind: 'video' | 'image'; name: string } | null>(null)
  const [customError, setCustomError] = useState<string | null>(null)
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3600000))
  const customMedia = custom && custom.id === tuning.wpCustomId && tuning.wpLibrary === 'custom' ? custom : null

  useEffect(() => {
    if (tuning.wpLibrary !== 'custom' || !tuning.wpCustomId) {
      setCustom(null)
      setCustomError(null)
      return undefined
    }
    let alive = true
    const id = tuning.wpCustomId
    setCustomError(null)
    void window.fn.wallpaper
      .customMedia(tuning.wpCustomId)
      .then((result: { ok: boolean; url?: string; kind?: string; name?: string; error?: string }) => {
        if (!alive) return
        if (result?.ok && result.url) {
          setCustom({
            id,
            url: String(result.url),
            kind: result.kind === 'video' ? 'video' : 'image',
            name: String(result.name ?? '')
          })
          setCustomError(null)
        } else {
          setCustom(null)
          setCustomError('文件不可用，请重新选择。')
        }
      })
      .catch(() => {
        if (alive) {
          setCustom(null)
          setCustomError('文件不可用，请重新选择。')
        }
      })
    return () => {
      alive = false
    }
  }, [tuning.wpLibrary, tuning.wpCustomId])

  useEffect(() => {
    if (tuning.wpLibrary !== 'we' || tuning.wpMode !== 'random' || tuning.wpReshuffle !== 'hour') return
    let timer = 0
    const roll = () => {
      const now = Date.now()
      setHour(Math.floor(now / 3600000))
      timer = window.setTimeout(roll, 3600000 - now % 3600000 + 50)
    }
    roll()
    return () => window.clearTimeout(timer)
  }, [tuning.wpLibrary, tuning.wpMode, tuning.wpReshuffle])

  /** 选哪一张：指定 → 跟随桌面 → 伪随机（custom 档不走壁纸库） */
  const active = useMemo<WeItem | null>(() => {
    if (tuning.wpLibrary === 'custom') return null
    if (!lib?.items.length) return null
    const pool = tuning.wpLiveOnly ? lib.items.filter(isLive) : lib.items
    const usable = pool.length ? pool : lib.items
    const pick = (id: string | null): WeItem | null =>
      id ? usable.find((item) => item.id === id) ?? lib.items.find((item) => item.id === id) ?? null : null

    if (tuning.wpMode === 'fixed') {
      const byId = pick(tuning.wpPickId)
      if (byId) return byId
    }
    if (tuning.wpMode === 'desktop') {
      const current = desktopWallpaper(lib)
      if (current) return current
    }
    const keep = tuning.wpReshuffle === 'song' ? trackKey : tuning.wpReshuffle === 'hour' ? String(hour) : sessionSeed
    const index = hash32(`${tuning.wpSeed}|${keep}`) % usable.length
    return usable[index] ?? null
  }, [lib, tuning.wpLiveOnly, tuning.wpMode, tuning.wpPickId, tuning.wpSeed, tuning.wpReshuffle, tuning.wpLibrary, trackKey, hour])

  useEffect(() => {
    if (!active) {
      setSlots([])
      return
    }
    setSlots(prev => {
      const last = prev[prev.length - 1]
      return last && last.id !== active.id ? [last, active] : [active]
    })
    const timer = window.setTimeout(() => setSlots(prev => prev.length > 1 ? prev.slice(-1) : prev), 290)
    return () => window.clearTimeout(timer)
  }, [active])

  /** 跟随鼓点推拉：照插件的非对称平滑（上升 0.42 快、回落 0.14 慢） */
  useEffect(() => {
    const root = rootRef.current
    if (!root || !playing || tuning.wpMotion <= 0 || tuning.wpFit === 'contain') {
      root?.style.setProperty('--wp-beat', '0')
      return undefined
    }
    let smooth = 0
    let raf = 0
    let before = 0
    const tick = (): void => {
      raf = window.requestAnimationFrame(tick)
      const now = performance.now()
      if (now - before < 66) return
      before = now
      const bands = readAudioBands()
      /* 全频段加权 → 0.55 次方压缩，避免安静段一直贴 0、高潮段一直贴顶 */
      const energy =
        bands.bass * 0.32 + bands.lowMid * 0.24 + bands.mid * 0.24 + bands.vocal * 0.14 + bands.treble * 0.06
      const target = Math.pow(Math.max(0, Math.min(1, energy / 255)), 0.55)
      smooth += (target - smooth) * (target > smooth ? 0.42 : 0.14)
      root.style.setProperty('--wp-beat', smooth.toFixed(3))
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [tuning.wpMotion, tuning.wpFit, playing])

  /** 视频壁纸：暂停跟播放器走、速度按 wpRate */
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const videos = root.querySelectorAll<HTMLVideoElement>('video.imm-wp-video')
    videos.forEach((video) => {
      video.playbackRate = tuning.wpRate
      if (tuning.wpSyncPause) {
        if (playing) void video.play().catch(() => undefined)
        else video.pause()
      } else if (video.paused) {
        void video.play().catch(() => undefined)
      }
    })
  }, [playing, tuning.wpRate, tuning.wpSyncPause, slots, customMedia])

  const empty = (() => {
    if (tuning.wpLibrary === 'custom') return !customMedia
    return !loading && !lib?.items.length
  })()

  /**
   * v2.11.5 · 只在真会改变画面时才挂 filter（龙爷反馈「歌词特效有时候卡顿」的根因之一）
   *
   * 给 <iframe> / <video> 挂 filter，等于让合成器每帧先把整屏内容拷进离屏纹理、
   * 再过一遍 shader；`blur(0px)` 一样走两个 pass，一点都不省。
   * 实测 2560×1440@1.5、场景壁纸 + 绘光档：p95 100ms → 17ms，>50ms 的帧 30 → 1。
   *
   * 所以：blur 是 0 就不写 blur；饱和度贴着 1（±0.08 以内）就当没调。
   * 两个都没有 → `none`，整层回到直接合成，画面一个像素都没变。
   */
  const blurPx = Math.max(0, Number(tuning.wpBlur) || 0)
  const satValue = Number(tuning.wpSaturation)
  const satOn = Number.isFinite(satValue) && Math.abs(satValue - 1) > 0.08
  const filter =
    blurPx > 0 && satOn
      ? `blur(${blurPx}px) saturate(${satValue})`
      : blurPx > 0
        ? `blur(${blurPx}px)`
        : satOn
          ? `saturate(${satValue})`
          : 'none'

  return (
    <div
      ref={rootRef}
      className="imm-wp"
      data-fit={tuning.wpFit}
      data-empty={empty ? '1' : '0'}
      style={
        {
          '--wp-filter': filter,
          '--wp-dim': String(tuning.wpDim),
          '--wp-vignette': String(tuning.wpVignette),
          '--wp-motion': String(tuning.wpMotion / 100),
          '--wp-readability': String(tuning.wpReadability / 100)
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      {slots.map((item, index) => {
        const isCur = index === slots.length - 1
        const base = lib?.base ?? null
        const video = item.live === 'video' ? fileUrl(base, item, item.file) : null
        const still = video
          ? null
          : fileUrl(base, item, item.preview) ??
              (item.kind === 'scene' && base ? `${base}/i/${encodeURIComponent(item.id)}/a` : fileUrl(base, item, item.file))
        return (
          <div className="imm-wp-slot" data-cur={isCur ? '1' : '0'} key={item.id}>
            {video ? (
              <video
                className="imm-wp-video"
                src={video}
                autoPlay={!tuning.wpSyncPause || playing}
                muted
                loop
                playsInline
                disablePictureInPicture
              />
            ) : (
              <WallpaperFrame
                key={item.kind === 'scene' ? tuning.wpFit + '/' + tuning.wpSceneFps : 'web'}
                item={item} still={still}
                fit={item.kind === 'scene' ? tuning.wpFit : 'cover'}
                fps={item.kind === 'scene' ? tuning.wpSceneFps : 30}
              />
            )}
            {tuning.wpShowInfo && isCur && <div className="imm-wp-info">{item.title}</div>}
          </div>
        )
      })}
      {customMedia && (
        <div className="imm-wp-slot" data-cur="1">
          {customMedia.kind === 'video' ? (
            <video
              className="imm-wp-video"
              src={customMedia.url}
              onError={() => { setCustom(null); setCustomError('视频无法播放，请更换文件。') }}
              autoPlay={!tuning.wpSyncPause || playing}
              muted
              loop
              playsInline
              disablePictureInPicture
            />
          ) : (
            <img className="imm-wp-still" src={customMedia.url} alt="" onError={() => { setCustom(null); setCustomError('图片无法显示，请更换文件。') }} />
          )}
          {tuning.wpShowInfo && customMedia.name && <div className="imm-wp-info">{customMedia.name}</div>}
        </div>
      )}
      {/* 压暗 / 可读性 / 暗角三层都挂在这里，不进 slot，切壁纸时不会跟着一起闪 */}
      <div className="imm-wp-dim" />
      <div className="imm-wp-read" />
      <div className="imm-wp-vig" />
      {empty && (
        <div className="imm-wp-hint">
          {tuning.wpLibrary === 'custom'
            ? customError || (tuning.wpCustomId ? '正在读取文件…' : '请在背景设置中选择图片或视频。')
            : lib?.error
              ? '壁纸库暂时不可用，可选择自己的图片或视频。'
              : '未找到壁纸。请重新扫描或选择自己的图片与视频。'}
        </div>
      )}
    </div>
  )
}

/** 面板要用同一份库：单独导出，避免面板再调一次扫描 */
// The editor and the playing stage share one scan. Only the newest response can win.
interface WallpaperSnapshot { lib: WeLibrary | null; loading: boolean }
let snapshot: WallpaperSnapshot = { lib: null, loading: false }
const subscribers = new Set<(result: WallpaperSnapshot) => void>()
let scanId = 0
function publishLibrary(result: WallpaperSnapshot): void {
  snapshot = result
  subscribers.forEach(subscriber => subscriber(result))
}
function loadLibrary(refresh = false): void {
  if (snapshot.loading && !refresh) return
  const id = ++scanId
  publishLibrary({ lib: snapshot.lib, loading: true })
  void window.fn.wallpaper.library({ refresh })
    .then((lib: WeLibrary) => {
      if (id === scanId) publishLibrary({ lib, loading: false })
    })
    .catch(() => {
      if (id !== scanId) return
      publishLibrary({ lib: { ok: false, base: null, error: '壁纸库暂时不可用', currentId: null,
        engineDir: null, desktopFile: null, items: [] }, loading: false })
    })
}

export function useWallpaperLibrary(enabled = true): WallpaperSnapshot & { reload: (refresh?: boolean) => void } {
  const [value, setValue] = useState(snapshot)
  useEffect(() => {
    if (!enabled) return
    subscribers.add(setValue)
    setValue(snapshot)
    if (subscribers.size === 1) loadLibrary()
    return () => { subscribers.delete(setValue) }
  }, [enabled])
  return { ...value, reload: loadLibrary }
}

/** 壁纸选择器：只给「指定壁纸」用，缩略图走同一个只读服务 */
export function WallpaperGrid({
  lib,
  value,
  onPick
}: {
  lib: WeLibrary | null
  value: string | null
  onPick: (id: string) => void
}): React.JSX.Element {
  const items = lib?.items ?? []
  if (!items.length) {
    return <div className="imm-wp-grid-empty">壁纸库是空的，先点上面的「重新扫描」。</div>
  }
  return (
    <div className="imm-wp-grid">
      {items.map((item) => {
        const thumb = fileUrl(lib?.base ?? null, item, item.preview)
        return (
          <button
            key={item.id}
            type="button"
            className="imm-wp-cell"
            data-on={value === item.id}
            aria-pressed={value === item.id}
            title={item.title}
            onClick={() => onPick(item.id)}
          >
            {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="imm-wp-cell-noimg" />}
            <span className="imm-wp-cell-name">{item.title}</span>
          </button>
        )
      })}
    </div>
  )
}
