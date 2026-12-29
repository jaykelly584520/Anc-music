import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { StageBoundary } from './immersive/StageBoundary'
import type { PreviewScale } from './immersive/renderBudget'
import PreviewLoading from './immersive/PreviewLoading'
import { ExtensionStage } from './immersive/StagePreview'
import { usesFocus } from './immersive/FocusLyrics'
import type { OriginalStageProps } from '../../stage/OriginalStage'
import { lyricRestStart } from '../lyricTiming'
import { api } from '../api'
import { activeLineIndex, artistNames, coverKey, coverUrl, qualityIsHiRes, qualityLabel } from '../utils'
import PlayerBar from './PlayerBar'
import QuickTuning from './immersive/QuickTuning'
import { watchEffectIdle } from './immersive/effectTransport'
import { queueControls } from '../playModes'
import QueuePanel from './QueuePanel'
import { Seg, StylePanel } from './immersive/panels/ImmPanels'
import { liveAudioPlaying, liveAudioTime, usePlayer } from '../store'
import { useStagePalette } from './LyricStage'
import CoverRing from './immersive/shared/CoverRing'
import ImmFrame from './immersive/shared/ImmFrame'
import CreditsCard from './immersive/shared/CreditsCard'
import AmbientFx from './immersive/shared/AmbientFx'
import ImmLyricLine from './immersive/ImmLyricLine'
import { bandOf, breathOf } from './immersive/lyricEngine'
import { toggleEffectsFullscreen } from './immersive/enterMode'
import { useClickOutside } from '../hooks/useClickOutside'
import { exitLyricsToHome } from '../hooks/useLyricsEscape'
import { useLyricPresentation } from '../useLyricPresentation'
import { useOverlayLayer } from '../hooks/overlayStack'
import { paramsOf } from './immersive/styleParams'
import { CoverPaint } from './immersive/background/CoverPaint'
import { boolOf, numOf, useVisualizerValue, useVisualizerValues } from './immersive/folium/visualizerStore'
import { playbackTime, shouldToggleLyrics } from './immersive/lyricPlayback'

import { themeOfPalette } from './immersive/folia/core'
import { GeometricBg } from './immersive/background/GeometricBg'
import { CoverWashBg } from './immersive/background/CoverWashBg'
import { WallpaperBg } from './immersive/WallpaperBg'
import { SPACE_LABEL, STYLE_LABEL, STYLE_ORDER, STYLE_SWATCH, loadStyle, spaceDef, styleDef } from './immersive/registry'
import type { ImmStyleDef } from './immersive/types'
import { focusTrack, startBeatClock, stopBeatClock } from '../beat/analysis'
import { useRenderBudget } from './immersive/useRenderBudget'
import { BRAVAIS_DENSITY, type BravaisItem } from './BravaisWall'
import FrostGL from './immersive/gl/FrostGL'
import FoliumFx from './immersive/folium/FoliumFx'
import { fxVars } from './immersive/folium/fxVars'
import { setFxRenderScale } from './immersive/folia/fxScale'
import { attachBeatDriver } from './immersive/folium/beatDriver'
import { bakeMonet } from './immersive/background/bakeMonet'
import PaperBg from './immersive/background/PaperBg'
import { IconBack, IconClose, IconExpand, IconMaximize, IconMinimize, IconQueue, IconRestore } from './Icons'
import type { Track } from '../types'

import { SungText } from './SungText'

const OriginalStage = lazy(() => import('../../stage/OriginalStage.jsx'))

/**
 * Folia「字体」页那四个字族（v2.10.167）。
 * 无衬线 / 衬线 / 等宽各给一条带中文回退的栈；「自定义字体」Anc 还没做字体文件选择，
 * 先跟无衬线同栈（面板上有注明）。
 */
const FACE_CSS: Record<string, string> = {
  sans: '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',  serif: '"Source Han Serif SC", "Songti SC", "SimSun", Georgia, serif',
  mono: '"JetBrains Mono", "Sarasa Mono SC", "Consolas", monospace',
  custom: '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
}
export default function Immersive(): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const pendingPlay = usePlayer((s) => s.pendingPlay)
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const proxyPort = usePlayer((s) => s.proxyPort)
  const styleKey = usePlayer((s) => s.immersiveStyle)
  /**
   * v2.10.87：每档是一个独立 chunk（Folia 的 Visualizer<Name>-*.js 同构）。
   * 首帧先拿 meta 骨架撑住排版，chunk 到了再补 Deco / Scene / lyric —— 本地读取 <30ms，
   * 入场动画本来就是 600ms 虚化，画面上看不到这次替换。
   */
  const [loadedDef, setDef] = useState<ImmStyleDef>(() => styleDef(styleKey))
  // A different extension must never render with the newly selected style's settings.
  const def = loadedDef.key === styleKey ? loadedDef : styleDef(styleKey)
  /**
   * v2.11.7：进全屏沉浸时把主界面队列收掉。
   * 以前可以先在主界面开队列再按 F 进来，结果两个 QueuePanel 实例同时在、两套
   * 「点外部关闭」监听一起挂 —— 点一下舞台会同时改两个状态，属于脏状态。
   */
  useEffect(() => {
    if (usePlayer.getState().showQueue) usePlayer.setState({ showQueue: false })
  }, [])

  useEffect(() => {
    let alive = true
    const dbg = location.search.includes('ancDebug=1')
    const t0 = performance.now()
    void loadStyle(styleKey).then((d) => {
      if (dbg) {
        const w = window as unknown as { __ancSwitch?: { k: string; ms: number }[] }
        w.__ancSwitch = [...(w.__ancSwitch ?? []), { k: styleKey, ms: Math.round(performance.now() - t0) }]
      }
      if (alive) setDef(d)
    })
    return () => {
      alive = false
    }
  }, [styleKey])

  /**
   * v2.10.191 切档预加载：档是懒 chunk，切过去要现下载（本地 10–40ms，机械盘更久）。
   * 当前档稳定 1.2s 后，把左右相邻两档的 chunk 预取回内存 —— 模块缓存命中后切档就是换 DOM。
   * 放在空闲里做，不抢首帧；切档太快时 clearTimeout，不会堆任务。
   */
  useEffect(() => {
    const i = STYLE_ORDER.indexOf(styleKey)
    if (i < 0) return
    const dbg = location.search.includes('ancDebug=1')
    const id = window.setTimeout(() => {
      for (const k of [STYLE_ORDER[i + 1], STYLE_ORDER[i - 1]]) {
        if (!k) continue
        const w0 = performance.now()
        void loadStyle(k).then(() => {
          if (!dbg) return
          const w = window as unknown as { __ancWarm?: { k: string; ms: number; at: number }[] }
          const done = performance.now()
          w.__ancWarm = [...(w.__ancWarm ?? []), { k, ms: Math.round(done - w0), at: Math.round(done) }]
        })
      }
    }, 1200)
    return () => window.clearTimeout(id)
  }, [styleKey])
  /** 二维的另一半：空间场景（影院 / 铺满）。它跟样式互不影响，随便组合 */
  const spaceKey = usePlayer((s) => s.immersiveSpace)
  const space = spaceDef(spaceKey)
  /** 第三维：背景类型 + 它的参数；以及图三底部那行歌词参数 */
  const bgMode = usePlayer((s) => s.immersiveBgMode)
  const bgTuning = usePlayer((s) => s.immersiveBgTuning)
  const lyricOpts = usePlayer((s) => s.immersiveLyric)
  /* 每档背景开关取自 Folia registry 的注册对象本身（v2.10.120）：
     - machi / still 写死 `background:!1` —— 这两档自带画面，不铺通用背景；
     - nebbia 的 `background:Zl` + `showsBackground:Ql` 只在 tuning.behind==='backdrop'（幕布）时
       才用通用背景，否则把通用背景置 transparent，露出它自己的窗外夜景；
     - fume 的 `background:$s` 会把 common.disableGeometricBackground 强制并上它的同名开关。
     这三条是「背景一模一样」的最后一块，之前我们任何档都无条件铺背景。 */
  const fumeGeoKey = useVisualizerValue('fume', 'disableGeometricBackground')
  // 老配置里可能还留着已改名的 key，取不到就退回默认，绝不让整层因为一个参数崩掉
  const tuning = usePlayer((s) => s.immersiveTuning[s.immersiveStyle]) ?? {
    intensity: 1,
    fontScale: 1,
    presentation: 'motion' as const,
    layout: 'center' as const
  }
  /** Folia「字体」「字幕」两页：17 档共用的那一份 */
  const textCfg = usePlayer((s) => s.immersiveText)
  const lyrics = useLyricPresentation(usePlayer((s) => s.lyrics))
  const setImmersive = usePlayer((s) => s.setImmersive)
  const mode = usePlayer((s) => s.immersive)
  const fullscreen = mode === 'fullscreen' || mode === 'expanded'
  const selectLyricsStyle = usePlayer((s) => s.selectLyricsStyle)
  const toggle = usePlayer((s) => s.toggle)
  const next = usePlayer((s) => s.next)
  const prev = usePlayer((s) => s.prev)
  const seek = usePlayer((s) => s.seek)
  const jumpTo = usePlayer((s) => s.jumpTo)
  const playQueue = usePlayer((s) => s.playQueue)
  const nasRev = usePlayer((s) => s.nasRev)

  const track = index >= 0 ? queue[index] : undefined
  const cover = track ? coverUrl(proxyPort, coverKey(track), bgMode === 'nomand' ? 1600 : 640) : null
  /**
   * 磁贴墙的封面池：整个曲库每一首歌各一张封面（歌曲级，不按专辑去重），
   * 墙面因此有几千种图案；图片按需加载 + 最近 260 张 LRU，几千张也不会一次性拉爆带宽。
   */
  const [lib, setLib] = useState<{ rev: number; list: Track[] } | null>(null)
  useEffect(() => {
    if (!def.needsLibrary) return undefined
    if (lib && lib.rev === nasRev) return undefined
    let alive = true
    void api
      .allTracks()
      .then((list) => {
        if (alive) setLib({ rev: nasRev, list })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [def.needsLibrary, nasRev, lib])
  /** 磁贴密度（密 / 中 / 大）：跟着这一档的取图尺寸走，重开软件仍然记住 */
  const [density, setDensity] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('anc-brava-density')
      return saved === 'dense' || saved === 'mid' || saved === 'large' ? saved : 'large'
    } catch {
      return 'large'
    }
  })
  const setDensityBoth = (d: string): void => {
    setDensity(d)
    try {
      localStorage.setItem('anc-brava-density', d)
    } catch {
      // 存不进就只影响下次进墙的默认档，不影响这一轮
    }
  }
  const bravaisPool = useMemo<{ items: BravaisItem[]; tracks: Track[]; currentIndex: number }>(() => {
    if (!def.needsLibrary) return { items: [], tracks: [], currentIndex: -1 }
    const poolTracks = lib?.rev === nasRev && lib.list.length ? lib.list : queue
    const size = BRAVAIS_DENSITY[density as keyof typeof BRAVAIS_DENSITY]?.size ?? 228
    const items: BravaisItem[] = []
    const tracks: Track[] = []
    let currentIndex = -1
    for (let i = 0; i < poolTracks.length; i++) {
      const k = coverKey(poolTracks[i])
      if (!k) continue
      const url = coverUrl(proxyPort, k, size)
      if (!url) continue
      if (track && currentIndex < 0 && poolTracks[i].guid === track.guid &&
          (poolTracks[i].sourcePlatform ?? 'fnos') === (track.sourcePlatform ?? 'fnos')) currentIndex = items.length
      items.push({ url })
      tracks.push(poolTracks[i])
    }
    if (currentIndex < 0 && track && coverKey(track) && cover) {
      currentIndex = items.length
      items.push({ url: cover })
      tracks.push(track)
    }
    return { items, tracks, currentIndex }
  }, [def.needsLibrary, lib, nasRev, queue, proxyPort, track, cover, density])
  /** 点磁贴：这首在队列里就直接跳过去，不在队列里就以整个曲库作队列、从这首开始播 */
  const pickBravais = useMemo(() => {
    return (i: number): void => {
      const t = bravaisPool.tracks[i]
      if (!t) return
      const qi = queue.findIndex((q) => q.guid === t.guid && (q.sourcePlatform ?? 'fnos') === (t.sourcePlatform ?? 'fnos'))
      if (qi >= 0) jumpTo(qi)
      else playQueue(bravaisPool.tracks, i)
    }
  }, [bravaisPool, queue, jumpTo, playQueue])
  /* 活时钟的「当前句」（v2.10.199）：state 的 currentTime 只有 4Hz，换句最晚要等 250ms，
     窗口四行的强调/滚动会慢半拍。这里每帧拿真实 audio.currentTime 算，只在换句时 setState。 */
  useLiveActiveLine(playing, lyrics)
  const active = activeLineIndex(lyrics, playbackTime(currentTime, playing && liveAudioPlaying() ? liveAudioTime() : undefined))
  /**
   * 歌词区照 Folia 的 Visualizer 做成「四行窗口」：上一句 + 当前句 + 接下来两句。
   * 每行的透明度/缩放/模糊由 monetLyricMotion 的 a(state, dist) 算出：
   *   active        1 / 1 / 0
   *   passed(n)     max(.28,.52-(n-1)*.12) / 1 / 1.1+(n-1)*.7
   *   waiting(n)    max(.36,.72-(n-1)*.18) / max(.68,.72*.9**(n-1)) / n=1?.7:1.8+(n-2)*.8
   * 这才是 Folia 播放页真实的样子，单行 + 灰副行不是。
   */
  const windowLines = useMemo(() => {
    if (!lyrics.length || active < 0) return []
    /* 「字幕」页的三项直接决定这四行窗口的形状（v2.10.167）：
       隐藏底部字幕层 = 只留当前这一行；行数 = 往后多显示几行。 */
    const rows = textCfg.subHidden ? 0 : textCfg.subRows
    const from = textCfg.subHidden ? active : Math.max(0, active - 1)
    const to = Math.min(lyrics.length - 1, active + Math.max(0, rows))
    const out: { text: string; time: number; at: number; role: 'passed' | 'active' | 'waiting' }[] = []
    for (let i = from; i <= to; i++) {
      const text = (lyrics[i]?.text ?? '').trim()
      if (!/[\p{L}\p{N}]/u.test(text)) continue
      out.push({
        text,
        time: lyrics[i]?.time ?? 0,
        at: i,
        role: i < active ? 'passed' : i === active ? 'active' : 'waiting'
      })
    }
    return out
  }, [lyrics, active, textCfg.subHidden, textCfg.subRows])
  /** 强度滑杆 → Folia 的三档动效（calm / normal / chaotic） */
  const band = bandOf(tuning.intensity)
  const vertical = Boolean(def.vertical)

  const [idle, setIdle] = useState(false)
  /** 沉浸层自己的队列浮层状态放在 store 里 —— App 的 Esc 快捷键要能先判断它 */
  const queueOpen = usePlayer((s) => s.immQueueOpen)
  const setQueueOpen = usePlayer((s) => s.setImmQueueOpen)
  /** v2.11.7：队列浮层改成「点面板以外任意处就关」，不靠遮罩（遮罩会被顶栏/舞台压住收不到点击） */
  const queueBox = useRef<HTMLDivElement>(null)
  // 播放控制不收起队列；打开样式或背景时再关闭。
  useClickOutside(queueBox, queueOpen, () => setQueueOpen(false), queueControls)
  const [cinema, setCinema] = useState(false)
  useEffect(() => {
    const toggleLyrics = (e: KeyboardEvent): void => {
      const el = e.target instanceof HTMLElement ? e.target : null
      if (el?.closest('dialog[open]')) return
      if (!shouldToggleLyrics(e, !!(el?.isContentEditable || el?.closest('input,textarea,select')))) return
      e.preventDefault()
      setCinema(value => !value)
    }
    window.addEventListener('keydown', toggleLyrics, true)
    return () => window.removeEventListener('keydown', toggleLyrics, true)
  }, [])
  useEffect(() => setCinema(false), [styleKey])
  const cineRef = useRef<HTMLDivElement>(null)
  // 普通播放页和沉浸页共用同一个编辑器、预览时钟与设置。返回只退一层。
  const [panel, setPanel] = useState<'none' | 'style'>(() => mode === 'editor' ? 'style' : 'none')
  const panelOpen = panel === 'style'
  const closePanel = (): void => {
    if (mode === 'editor') {
      setImmersive(false)
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.np-fx-btn')?.focus({ preventScroll: true }))
    } else setPanel('none')
  }
  useOverlayLayer('imm-panel', panelOpen, exitLyricsToHome)
  useOverlayLayer('imm-queue', queueOpen, () => setQueueOpen(false))
  // A single surface moves into the settings preview without starting a second video, frame or shader.
  const [backdrop] = useState(() => {
    const node = document.createElement('div')
    node.className = 'anc-live-backdrop'
    return node
  })
  const dockBackdrop = useMemo(() => (node: HTMLDivElement | null) => {
    if (node) node.appendChild(backdrop)
  }, [backdrop])
  // Keep the live renderer, its shadow root, clock and WebGL context when
  // applying a preview. A sample or an ordinary-lyrics page owns no live canvas.
  const [liveStage] = useState(() => document.createElement('div'))
  const [livePreview, setLivePreview] = useState<PreviewScale | null>(null)
  const dockStage = useCallback((node: HTMLDivElement | null) => {
    if (node && node !== liveStage.parentNode) node.appendChild(liveStage)
  }, [liveStage])
  const dockPreview = useCallback((node: HTMLDivElement | null, scale: PreviewScale) => {
    dockStage(node)
    setLivePreview(node ? scale : null)
  }, [dockStage])
  /** 窗口是否最大化：右上角那组窗口按钮里 □ / ⧉ 要跟着换图标 */
  const [winMax, setWinMax] = useState(false)
  useEffect(() => {
    void window.fn.window.isMaximized().then((v) => setWinMax(Boolean(v)))
  }, [])
  /** 换样式时的软过渡：记录「从哪一档来」，用来铺那层旧色 veil */
  const [swap, setSwap] = useState<{ from: string; seq: number } | null>(null)
  /** 首帧就绪门控：新样式先画出一帧，再放过渡，避免黑闪 */
  const [enter, setEnter] = useState(false)
  const prevStyleRef = useRef(styleKey)
  const seqRef = useRef(0)

  useEffect(() => {
    const from = prevStyleRef.current
    if (from === styleKey) return
    prevStyleRef.current = styleKey
    seqRef.current += 1
    setSwap({ from, seq: seqRef.current })
    setEnter(false)
    // 双 rAF：第一帧等新样式挂载并完成绘制，第二帧才放开入场动画
    let r1 = 0
    let r2 = 0
    r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setEnter(true))
    })
    // 换档时面板不关（Folia 就是开着面板连着试 18 档，关掉反而要重新点一次）
    const timer = window.setTimeout(() => {
      setSwap(null)
      setEnter(false)
    }, 680)
    return () => {
      cancelAnimationFrame(r1)
      cancelAnimationFrame(r2)
      window.clearTimeout(timer)
    }
  }, [styleKey])

  // 仅响应显式全屏请求。选择样式、切歌和普通挂载均不改变系统窗口状态。
  useEffect(() => {
    if (!fullscreen) return
    let active = true
    void window.fn.window.setFullscreen(true).catch(() => {
      if (active && !document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined)
    })
    return () => {
      active = false
      void window.fn.window.setFullscreen(false).catch(() => {
        if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined)
      })
    }
  }, [fullscreen])

  // 影院歌词：当前行始终滚到画面中间
  useEffect(() => {
    const box = cineRef.current
    if (!cinema || !box) return
    const center = (behavior: ScrollBehavior): void => {
      const on = box.querySelector<HTMLElement>('.cine-line.on')
      if (on) box.scrollTo({ top: on.offsetTop - (box.clientHeight - on.clientHeight) / 2, behavior })
    }
    center('smooth')
    let width = box.clientWidth
    let height = box.clientHeight
    const resize = new ResizeObserver(() => {
      if (width === box.clientWidth && height === box.clientHeight) return
      width = box.clientWidth
      height = box.clientHeight
      center('instant')
    })
    resize.observe(box)
    return () => resize.disconnect()
  }, [active, cinema, lyrics.length, tuning.fontScale, tuning.layout, textCfg.fontSize])

  useEffect(() => watchEffectIdle(window, setIdle), [])


  const badge = track ? qualityLabel(track) : ''

  const art = cover
  /**
   * 「嵌入」档（v2.10.94 起照 Folia 的 url_background_list 模型）：
   * 从列表里取选中项（没有选中就取第一项），把它铺成一个 iframe 当背景。
   */
  const urlPick =
    bgMode === 'url'
      ? bgTuning.immBgUrls.find((u) => u.id === bgTuning.immBgUrlSel) ?? bgTuning.immBgUrls[0] ?? null
      : null
  const embedSrc = urlPick?.url ?? ''
  const bgSrc = embedSrc || art
  /**
   * v2.10.125：舞台底改成 Folia 那套分层（封面只当 opacity .3 的氛围底 + 主题色 .8 +
   * 三团 radial 灯 + overlay 渐变），不再需要一整张 4K 的 WebGL 后处理 pass，
   * glDead / glTex 两个状态只留作 data-gl 的兼容位，恒为 0。
   */
  const glDead = true
  const glTex = false
  /** 顶层颗粒/晕影那层 canvas 起来没有：起来了就把 CSS 那两层让位，避免双份 */
  const [frostOk, setFrostOk] = useState(false)
  /**
   * 换歌交接：旧封面那层配色先化开退场（900ms），新的一套从同一处落定，不再硬切。
   * 只动背景这一层（合成器动画），封面与歌词还按原来的入场走，主线程不多花一帧。
   */
  const [hand, setHand] = useState<{ from: string; seq: number } | null>(null)
  const handSeq = useRef(0)
  const prevArtRef = useRef<string | null>(null)
  useEffect(() => {
    const from = prevArtRef.current
    prevArtRef.current = art
    if (!art || !from || from === art) return undefined
    handSeq.current += 1
    setHand({ from, seq: handSeq.current })
    const timer = window.setTimeout(() => setHand(null), 920)
    return () => window.clearTimeout(timer)
  }, [art])
  // 歌词舞台：用封面主色驱动整套舞台配色（一首歌一套色）
  // 哪些档需要跟封面走，由档自己在 def 里声明（paletteArt），壳不认识档名
  const palette = useStagePalette(def.paletteArt ? art : null)

  const FoliaStyle = !['bravais', 'rings', 'aurora'].includes(styleKey)
  const nativeStage = FoliaStyle && !cinema
  const quality = useRenderBudget({
    style: styleKey, guid: track?.guid, playing: playing && !cinema && !panelOpen && !pendingPlay,
    enabled: textCfg.autoQuality, requested: textCfg.renderScale
  })

  const stageTheme = useMemo(() => themeOfPalette(palette), [palette])

  /** 莫奈背景自己一套取色：Folia 的莫奈跟封面走，不看这一档的 paletteArt 声明 */
  const monetPal = useStagePalette(!nativeStage && bgMode === 'monet' ? art : null)
  /** Folia 的莫奈背景是一张烘出来的 1920×1080 图，不是 CSS 多层叠 —— 换封面/改参数才重烘 */
  const [monetArt, setMonetArt] = useState<string | null>(null)
  /* 自选全局背景图换了或清了，重烘一次（对应 Folia 的 uploaded-global） */
  const [monetStamp, setMonetStamp] = useState(0)
  useEffect(() => window.fn.monetImage.onChanged(() => setMonetStamp((s) => s + 1)), [])
  /* v2.10.93：漫游的「自定义图片」也要这张全局图，进 shader 纹理用 dataURL */
  const [uploadedBg, setUploadedBg] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const v = await window.fn.monetImage.get()
        if (alive) setUploadedBg(v)
      } catch {
        if (alive) setUploadedBg(null)
      }
    })()
    return () => {
      alive = false
    }
  }, [monetStamp])
  useEffect(() => {
    if (nativeStage || bgMode !== 'monet') {
      setMonetArt(null)
      return undefined
    }
    if (!art && bgTuning.monetSource !== 'uploaded-global') {
      setMonetArt(null)
      return undefined
    }
    let alive = true
    /* 空闲时才烘，别跟换歌那一下抢帧 */
    const run = async (): Promise<void> => {
      /* Folia 是把图读成 DataURL 再进 canvas 的。Anc 的封面走 http://127.0.0.1 代理，
         直接贴进 canvas 会被判跨源、getImageData 抛错，逐像素那步就白做 ——
         所以统一让主进程把图取成 dataURL（自选全局背景图本身就是 dataURL）。 */
      let src: string | null = null
      if (bgTuning.monetSource === 'uploaded-global') {
        src = await window.fn.monetImage.get()
      }
      if (!src && art) src = await window.fn.imageDataUrl(art).catch(() => null)
      if (!src) src = art /* 兜底：取不到仍用原 URL，只是逐像素那步会被跳过 */
      if (!alive || !src) {
        if (alive && !src) setMonetArt(null)
        return
      }
      const url = await bakeMonet(
        src,
        { accent: monetPal.c1, background: monetPal.c3, primary: monetPal.c2 },
        {
          blurPx: bgTuning.monetBlurPx,
          overlayOpacity: bgTuning.monetOverlayOpacity,
          grayscale: bgTuning.monetGrayscale,
          saturation: bgTuning.monetSaturation,
          wash: bgTuning.monetWash,
          washColorMode: bgTuning.monetWashColorMode,
          washCustomColor: bgTuning.monetWashCustomColor,
          streaks: bgTuning.monetStreaks
        }
      )
      if (alive) setMonetArt(url)
    }
    const idle = window.setTimeout(() => {
      void run().catch(() => { if (alive) setMonetArt(null) })
    }, 120)
    return () => {
      alive = false
      window.clearTimeout(idle)
    }
  }, [
    nativeStage,
    bgMode,
    art,
    bgTuning.monetSource,
    monetStamp,
    monetPal.c1,
    monetPal.c2,
    monetPal.c3,
    bgTuning.monetBlurPx,
    bgTuning.monetOverlayOpacity,
    bgTuning.monetGrayscale,
    bgTuning.monetSaturation,
    bgTuning.monetWash,
    bgTuning.monetWashColorMode,
    bgTuning.monetWashCustomColor,
    bgTuning.monetStreaks
  ])

  // 只读模式不重复请求音频，关闭时也不启动分析任务。
  useEffect(() => {
    startBeatClock()
    return () => stopBeatClock()
  }, [])

  useEffect(() => {
    focusTrack(track, proxyPort, textCfg.beatMode)
  }, [track, proxyPort, textCfg.beatMode])

  /**
   * v2.10.169：把拍点脉冲每帧写进 --fx-bk 等变量。
   * beatPulse 由 beat/analysis.ts 的时钟更新，这里只负责搬到 CSS 上；
   * 全屏退出时立刻解绑，不留后台 rAF。
   */
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    return attachBeatDriver(el)
  }, [])

  /**
   * v2.10.128：Folia 的「自选图当舞台底」分支 —— 用户在背景面板把图片来源切成
   * 「自定义图片」（Folia 的 backgroundSource = uploaded-global）时，舞台底不再是封面
   * 手绘 canvas，而是一张 <img>：`scale(1.28)` / `opacity .94`，叠色只到 .2 且用 normal
   * 混合。源码位置：`Ot` 容器里 `w = n && !!r` 那条分支。
   */
  const useCustom = (bgMode === 'nomand' && bgTuning.nomandSource === 'uploaded-global') ||
    (bgMode === 'monet' && bgTuning.monetSource === 'uploaded-global')
  const stageCustom = useCustom && uploadedBg ? uploadedBg : ''

  /** 这一档的子菜单参数：11 个 Folia 通用键 + 档自己的分组，有 v 的落到 CSS 变量上 */
  const styleParams = usePlayer((s) => s.immersiveParams)
  const paramVars = useMemo(() => {
    const out: Record<string, string> = {}
    for (const g of paramsOf(styleKey)) {
      for (const p of g.params) {
        if (!p.v) continue
        const raw = styleParams[`${styleKey}.${p.key}`] ?? p.def
        out[`--${p.v}`] = typeof raw === 'boolean' ? (raw ? '1' : '0') : String(raw)
      }
    }
    return out
  }, [styleKey, styleParams])

  /**
   * Folia 档位参数（v2.10.90）：这一档 schema 里的键，面板改的值就从这里流进渲染。
   * 只认 GEOMETRY_KEYS 里那些真能改变排字的量 —— 其余键先在 paramStore 里存着，
   * 等某一档自己的视觉消费接上来再用（面板上照实列，不假装它们已经生效）。
   */
  const folia = useVisualizerValues(styleKey)
  /* 渲染倍率是模块级值（fxScale），子组件渲染时直接读；改完必须再触发一次渲染，
     否则那一帧读到的还是旧值 —— 这里用一个计数 state 把它推下去 */
  const [scaleTick, bumpScaleTick] = useState(0)
  /**
   * 「歌词画布分辨率」：Folia 是画布渲染，这一档直接决定 canvas 像素密度。
   * Anc 的歌词字走 DOM，但特效档（光影/雾笺/时计…）自己画在 canvas 上，
   * 所以这个倍率真能改它们的出图清晰度 —— auto 跟随全局（1x），1/1.5/2 照选。
   */
  useEffect(() => {
    const raw = folia.lyricCanvasResolution
    setFxRenderScale(raw === '1' ? 1 : raw === '1.5' ? 1.5 : raw === '2' ? 2 : 1)
    /* 各档的 canvas 尺寸在 resize 时重算，这里补一次让它立刻按新倍率出图 */
    window.dispatchEvent(new Event('resize'))
    bumpScaleTick((n) => n + 1)
  }, [folia.lyricCanvasResolution])
  /* scaleTick 变了就重渲一次，让子组件读到新的 fxRenderScale() */
  void scaleTick
  /**
   * 本档全部参数写成 CSS 变量 `--fp-<kebab>`（v2.10.91）。
   * 挂在 .imm 根上而不是某个 Deco 上：有 Deco 的档、没有 Deco 的档都能在样式表里
   * 直接消费，加参数时不必再改组件。数值布尔各按类型给出。
   */
  const fpVars = useMemo(() => {
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(folia)) {
      const name = '--fp-' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
      out[name] = typeof v === 'boolean' ? (v ? '1' : '0') : String(v)
    }
    return out
  }, [folia])
  const geo = useMemo(() => {
    const fontScale = numOf(folia, 'fontScale', 1)
    const ls = numOf(folia, 'letterSpacingOffset', 0)
    const lsls = numOf(folia, 'translationLetterSpacingOffset', ls)
    const subScale = numOf(folia, 'translationScale', 1)
    const dx = numOf(folia, 'positionX', 0)
    const dy = numOf(folia, 'positionY', 0)
    const mirror = boolOf(folia, 'mirrorLayout', false)
    const showSub = boolOf(folia, 'showTranslation', true)
    return { fontScale, ls, lsls, subScale, dx, dy, mirror, showSub }
  }, [folia])

  /**
   * 11 键里只有 motionScale 要在这里算：它是整套动效的总倍数，乘进 --imm-fx。
   * 其余 10 键由上面的 paramVars 直接写成 CSS 变量；cameraScale / caScale 由
   * StageGL 自己从 params 表读（见它 uniformsOf 里的 zoom / split）。
   */
  const motionScale = useMemo(() => {
    const raw = styleParams[`${styleKey}.motionScale`] ?? 1
    const v = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(v) && v > 0 ? v : 1
  }, [styleKey, styleParams])

  /**
   * 顶层颗粒 / 晕影（v2.10.85，v2.10.91 换 Folia 键）。
   * sonnet / tempera 的 postProcess* 是这一档的后处理组：能进 GL 的是颗粒、晕影、
   * 总开关；对比 / RGB 位移 / 半调 / 畸变 / 色散要采样整屏，CSS 做不到 ——
   * 那几项在面板上标「仅存值」，不假装生效。
   */
  const post = useMemo(() => {
    const enabled = boolOf(folia, 'postProcessEnabled', true)
    const has = 'postProcessGrain' in folia || 'postProcessVignette' in folia
    let grain = 0.05
    let vignette = 0
    if (has) {
      grain = numOf(folia, 'postProcessGrain', 0.35) * 0.5
      vignette = numOf(folia, 'postProcessVignette', 0.5) * 0.5
    } else {
      // 没有后处理组的档：沿用旧参数表的 grain / vignette
      for (const g of paramsOf(styleKey)) {
        for (const p of g.params) {
          if (p.key !== 'grain' && p.key !== 'vignette') continue
          const raw = styleParams[`${styleKey}.${p.key}`] ?? p.def
          const v = typeof raw === 'number' ? raw : Number(raw)
          if (!Number.isFinite(v)) continue
          if (p.key === 'grain') grain = v
          else vignette = v
        }
      }
    }
    return { enabled, grain, vignette }
  }, [folia, styleKey, styleParams])

  /** 呼吸浮动：Folia 三档幅度 × 面板上的倍数（0 = 不呼吸） */
  const breath = breathOf(band, lyricOpts.breathingFloatMultiplier)
  /** 智能动感模式关掉时，呼吸与节拍起伏一起停（「只用已分析 / 开启」才跟拍） */
  const beatK = textCfg.beatMode === 'off' ? 0 : 1
  const rootStyle = {
    // Folia 的 motionScale 是整套动效的总倍数，落到原来的 --imm-fx 上
    '--imm-fx': String(tuning.intensity * motionScale * (beatK ? 1 : 0.9)),
    '--imm-beat-k': String(beatK),
    /* 动感效果的拍点周期：智能动感模式关掉时拉长到近乎静止，相当于停拍 */
    '--fx-beat-dur': beatK ? '0.62s' : '9s',
    // 字号 = 「字体」页的字号 × 本档 fontScale（Folia 每个 visualizer 都有这个键）
    '--imm-fs': String(textCfg.fontSize * (cinema ? tuning.fontScale : geo.fontScale)),
    '--imm-light': tuning.intensity,
    // Only grade the effect foreground. Cover colors, text in the player and timing stay independent.
    '--imm-foreground': tuning.intensity === 1 || usesFocus(tuning, lyrics) ? 'none' :
      `brightness(${1 + (tuning.intensity - 1) * (tuning.intensity < 1 ? .35 : .085)}) saturate(${.7 + .3 * tuning.intensity})`,
    /* Folia「字体」页（v2.10.167）：字族 / 自动字重 / 整体透明度 */
    '--imm-font': textCfg.fontFace === 'custom' && textCfg.fontFamily.trim()
      ? `"${textCfg.fontFamily.trim()}", ${FACE_CSS.sans}` : FACE_CSS[textCfg.fontFace] ?? FACE_CSS.sans,
    '--imm-auto-weight': textCfg.autoWeight ? '1' : '0',
    '--imm-text-op': String(textCfg.textOpacity),
    /* Folia「字幕」页（v2.10.167）：显隐 / 行数 / 透明度 / 衬底 / 模糊 / 和声 / 字族 */
    '--imm-sub-hidden': textCfg.subHidden ? '1' : '0',
    '--imm-sub-opacity': String(textCfg.subOpacity),
    '--imm-sub-bg': textCfg.subBg ? '1' : '0',
    '--imm-sub-blur-k': textCfg.subBlur ? '1' : '0',
    '--imm-sub-rows': String(textCfg.subRows),
    '--imm-sub-inherit': textCfg.subInheritFont ? '1' : '0',
    '--imm-harmony': textCfg.harmonyShow ? '1' : '0',
    '--imm-harmony-bg': textCfg.harmonyBg ? '1' : '0',
    // 图三那行参数落到 CSS 变量：词距 0.70x → 0.22em（跟 Folia 的默认同一套刻度）
    '--imm-word-gap': `${(lyricOpts.wordSpacing * 0.3143).toFixed(3)}em`,
    '--imm-float': lyricOpts.breathingFloatMultiplier * beatK,
    '--imm-breath': `${((breath?.distance ?? 0) * beatK).toFixed(1)}px`,
    '--imm-breath-dur': `${(breath?.duration ?? 8).toFixed(2)}s`,
    // 本档几何：字距 / 水平垂直位移 / 左右镜像 / 译文倍率
    '--imm-ls': `${geo.ls}px`,
    '--imm-lsls': `${geo.lsls}px`,
    '--imm-dx': `${geo.dx}px`,
    '--imm-dy': `${geo.dy}px`,
    '--imm-mx': geo.mirror ? '-1' : '1',
    '--imm-sub': geo.showSub ? '1' : '0',
    '--imm-sub-scale': String(textCfg.subScale * geo.subScale),
    // 本档全部参数（v2.10.91）：样式表里按 --fp-* 消费，组件不必逐个接线
    ...fpVars,
    // 参数翻译成装饰层变量（v2.10.92）：网格 / 光晕 / 尘点 / 画框 / 暗场 / 速度
    ...fxVars(folia),
    // 每档子菜单的参数（v2.10.83）：带 v 字段的写成 CSS 变量，其余面板上置灰
    ...paramVars
  } as React.CSSProperties

  // Only use a confirmed instrumental outro. Don't cover a final sung line.
  const outro = useMemo(() => {
    const last = [...lyrics].reverse().find(line => line.text.trim())
    return last ? lyricRestStart(last, duration) : 0
  }, [lyrics, duration])
  const creditsOn = !FoliaStyle && !cinema && !usesFocus(tuning, lyrics) && Boolean(track) && duration > 12 && outro !== null &&
    currentTime >= Math.max(duration - 5, outro)

  const sceneCtx = {
    track,
    art,
    useCoverFog: bgMode === 'common' && !bgTuning.bgCommonCoverColor,
    useCoverVignette: bgMode === 'common' && !bgTuning.bgCommonDisableVignette,
    playing,
    fx: tuning.intensity,
    fontScale: tuning.fontScale * textCfg.fontSize,
    lines: lyrics,
    active,
    currentTime,
    duration,
    palette,
    onSeek: seek,
    onToggle: toggle,
    onNext: () => next(false),
    onPrev: prev,
    covers: bravaisPool.items,
    renderLevel: quality.level,
    renderScale: quality.scale,
    currentCover: bravaisPool.currentIndex,
    onPickCover: pickBravais,
    density,
    setDensity: setDensityBoth
  }

  const effBg = bgMode

  /** 隐现 / 漫游 / 空 / 通用：底图完全由自己那套层画，不再铺那张 img，也不进 StageGL
      （通用档 v2.10.118 起画的是 Folia 的「封面洗色 + 几何层 + 晕影」，不是封面本身） */
  const shaderBg =
    effBg === 'latent' ||
    effBg === 'nomand' ||
    effBg === 'sora' ||
    effBg === 'common' ||
    effBg === 'wallpaper'

  // These styles supply their own scene. Scrolling lyrics can still use all seven backgrounds.
  const independent = ['tune', 'metaphor', 'machi', 'still', 'bravais'].includes(styleKey)
  const nativePage = nativeStage || (panelOpen && FoliaStyle)
  const bgSuppressed = (independent && (!cinema || panelOpen)) ||
    (nativePage && bgMode !== 'url' && bgMode !== 'wallpaper')

  /* fume 的 `background:$s` 会把 common.disableGeometricBackground 与它自己的同名开关取或 */
  const fumeGeoOff = styleKey === 'fume' && !!fumeGeoKey
  const original: OriginalStageProps | undefined = FoliaStyle ? {
    mode: styleKey, trackId: track?.guid || track?.title || 'idle',
    lyrics, active, position: currentTime, duration, playing, idle, panelOpen,
    text: textCfg, layout: lyricOpts, tuning, settings: folia, quality,
    songTitle: track?.title, songArtist: track ? artistNames(track) : undefined,
    songAlbum: track?.album?.name, coverUrl: cover ?? undefined, onSeek: seek,
    backgroundMode: bgMode, background: bgTuning, customImage: stageCustom || undefined
  } : undefined

  return (
    <div
      ref={rootRef}
      className={`imm imm-style-${styleKey}${space.rootClass ? ` ${space.rootClass}` : ''}${def.rootClass ? ` ${def.rootClass}` : ''}${idle ? ' idle' : ''}`}
      style={rootStyle}
      data-playing={playing ? '1' : '0'}
      data-style={styleKey}
      data-space={spaceKey}
      data-bg={bgSuppressed ? 'own' : bgMode}
      data-rot={lyricOpts.enableWordRotation ? '1' : '0'}
      data-legacy={lyricOpts.useLegacyLayout ? '1' : '0'}
      data-overlap={lyricOpts.avoidOverlap ? '1' : '0'}
      data-layout={tuning.layout}
      data-native-stage={nativeStage ? '1' : '0'}
      data-quality-level={quality.level}
      data-quality-scale={quality.scale}
      data-quality-fps={quality.fps || undefined}
      data-enter={!nativeStage && enter && swap ? '1' : '0'}
      data-credits={creditsOn ? '1' : '0'}
      data-gl={glTex && !glDead ? '1' : '0'}
      data-frost={frostOk && quality.level === 0 ? '1' : '0'}
      data-fullscreen={fullscreen ? '1' : '0'}
      data-panel-open={panelOpen ? '1' : '0'}
    >
      {/* v2.10.169：智能节拍视觉层 —— 六个通道各自吃一组 --fx-beat-* 变量，
          哪一档开了哪条效果，就由对应通道显出动作。全关时整层透明、零开销。 */}
      <div className="imm-beat-layer" aria-hidden="true">
        <i className="imm-beat-glow" />
        <i className="imm-beat-ink" />
        <i className="imm-beat-ripple" />
        <i className="imm-beat-burst" />
        <i className="imm-beat-flash" />
        <i className="imm-beat-drift" />
      </div>
      <div ref={dockBackdrop} className="anc-backdrop-dock" aria-hidden="true" />
      {createPortal(<>
      {/* 未选择嵌入页面时，回退到封面底色。 */}
      {!bgSuppressed && (
        <div
          className="imm-bg"
          data-handoff={hand ? '1' : '0'}
          data-embed={embedSrc ? '1' : '0'}
          data-shader={shaderBg ? '1' : '0'}
          data-bg={effBg}
        >
          {effBg === 'wallpaper' ? (
            /* v2.10.177：第 7 档「壁纸引擎」—— 本机 Wallpaper Engine 的壁纸铺满整屏，
               场景壁纸实时渲染，视频/网页/静态各按各的铺法（见 WallpaperBg.tsx）。
               这一档不铺封面手绘底、不压 .imm-stage-veil，所以上面把它并进了 shaderBg。 */
            <WallpaperBg
              tuning={bgTuning}
              playing={playing}
              trackKey={track ? `${track.guid ?? ''}|${track.title ?? ''}` : 'idle'}
            />
          ) : embedSrc ? (
            /* Folia 的嵌入档就是把一整页网页铺成背景：iframe + 底部 15%→35% 压暗，
               指针事件全关，页面只当画面用。 */
            <>
              <iframe
                key={embedSrc}
                className="imm-bg-url"
                src={embedSrc}
                title={urlPick?.note || embedSrc}
                referrerPolicy="no-referrer"
                sandbox="allow-scripts"
                tabIndex={-1}
              />
              <div className="imm-bg-url-veil" />
            </>
          ) : shaderBg ? null : stageCustom ? (
            /* v2.10.128：Folia 的「自选图当舞台底」分支 —— 一张 img，scale(1.28) / opacity .94，
               下面不再垫主题色、上面也不再有 .28 和灯。 */
            <img className="imm-stage-custom" src={stageCustom} alt="" aria-hidden="true" />
          ) : bgSrc ? (
            /* v2.10.126：封面不再是一张 CSS 模糊的整屏大图，改成 Folia `Ot` 的
               小 canvas 手绘底（cover 放大 1.5 → 320px 宽 → blur → 双色 overlay 渐变）。
               v2.10.127：底下再垫一层主题色 .8 —— Folia 的 `Ot` 容器里就是这么排的，
               手绘底半透明时（换歌交叉淡入的空档）露出来的就是这层色。 */
            <>
              {!stageCustom && (
                <div
                  className="imm-stage-base"
                  style={{
                    backgroundColor: stageTheme.backgroundColor,
                    opacity: 0.8
                  }}
                />
              )}
              <CoverPaint
                src={bgSrc}
                primary={stageTheme.primaryColor}
                secondary={stageTheme.secondaryColor}
              />
            </>
          ) : (
            <div className="imm-bg-empty" />
          )}
          {/* v2.10.128：舞台底的层序与 Folia `Ot` 容器对齐 ——
             · 自选图（stageCustom）：只有 img(1.28/.94) + 渐变 .2、normal 混合；
             · 有封面：主题色 .8（底）→ 手绘底 → 同图 1.36 倍 .12 柔光 → 主题色 .28
                       → 三团 radial 灯 .7 → 双色 overlay 渐变 .4；
             · 没封面：主题色 .8 → 同一条渐变 .4。 */}
          {!shaderBg && !embedSrc && (
            <div className="imm-stage-veil" aria-hidden="true">
              {bgSrc && !stageCustom && (
                <img className="imm-cover-echo" src={bgSrc} alt="" aria-hidden="true" />
              )}
              {!stageCustom && (
                <div
                  className="imm-stage-theme"
                  style={{
                    backgroundColor: stageTheme.backgroundColor,
                    opacity: bgSrc ? 0.28 : 0.8
                  }}
                />
              )}
              {bgSrc && !stageCustom && (
                <div
                  className="imm-stage-lights"
                  style={{
                    backgroundImage:
                      `radial-gradient(circle at 20% 20%, ${stageTheme.accentColor}55 0%, transparent 42%),` +
                      `radial-gradient(circle at 80% 28%, ${stageTheme.secondaryColor}50 0%, transparent 44%),` +
                      `radial-gradient(circle at 50% 78%, ${stageTheme.primaryColor}28 0%, transparent 52%)`
                  }}
                />
              )}
              <div
                className="imm-stage-grad"
                style={{
                  backgroundImage: `linear-gradient(to bottom right, ${stageTheme.primaryColor}, transparent, ${stageTheme.secondaryColor})`,
                  opacity: stageCustom ? 0.2 : 0.4,
                  mixBlendMode: stageCustom ? 'normal' : 'overlay'
                }}
              />
            </div>
          )}
        </div>
      )}
      {/* 上一首那层还在，从上面化开退掉，露出下面已经落定的新配色 */}
      {hand && !bgSuppressed && !shaderBg && !embedSrc && !stageCustom && (
        <div className="imm-bg-ghost" key={hand.seq} aria-hidden="true">
          <img className="imm-bg-img" src={hand.from} alt="" />
        </div>
      )}
      {!bgSuppressed && <div className="imm-veil" />}
      {/* 子菜单的「暗场强度」真压一层，参数在 0 时完全不出现 */}
      {!bgSuppressed && <div className="imm-dark-veil" aria-hidden="true" />}
      {/* v2.10.93：背景类型的专属层全部换成 Folia 同款 shader ——
          隐现 = 流体和像素，漫游 = 六种效果任选，
          空 = 底色。参数名与 Folia 的 tuning 一一对应，不再是 CSS 近似。 */}
      {!bgSuppressed && (effBg === 'latent' || effBg === 'nomand' || effBg === 'sora') && (
        <PaperBg
          className="imm-bg-shader"
          mode={effBg}
          tuning={bgTuning}
          cover={art}
          uploaded={uploadedBg}
          colors={palette}
          playing={playing}
        />
      )}
      {/* 通用档：Folia 的 common 就是这三层 —— 封面洗色（可选）→ 主题底色 → 几何层 + 晕影。
          之前这一档什么都不画，所以「背景」页签空、画面也空。v2.10.118 补齐。 */}
      {!bgSuppressed && effBg === 'common' && (
        <>
          {bgTuning.bgCommonCoverColor && <CoverWashBg coverUrl={art} theme={stageTheme} />}
          <div
            className="imm-bg-common-tint"
            aria-hidden="true"
            style={{
              backgroundColor: stageTheme.backgroundColor,
              opacity: bgTuning.bgCommonCoverColor ? bgTuning.bgCommonCoverOpacity : 1
            }}
          />
          <GeometricBg
            theme={stageTheme}
            seed={art ?? null}
            playing={playing}
            hideShapes={bgTuning.bgCommonDisableGeo || fumeGeoOff}
            disableVignette={bgTuning.bgCommonDisableVignette}
          />
        </>
      )}
      {/* 莫奈背景：Folia monetBackground 的同构烘焙图。烘不出来就退回原来那层 CSS */}
      {!bgSuppressed &&
        bgMode === 'monet' &&
        (monetArt ? (
          <img
            className="imm-bg-monet"
            src={monetArt}
            alt=""
            data-layout={bgTuning.monetLayout}
            data-drift={bgTuning.monetDriftEnabled ? '1' : '0'}
            style={
              {
                '--monet-drift': bgTuning.monetDriftStrength,
                '--monet-offset': `${bgTuning.monetHalfPaneOffsetX}px`
              } as React.CSSProperties
            }
            aria-hidden="true"
          />
        ) : (
          <div className="imm-bg-art" data-mode="monet" aria-hidden="true" />
        ))}
      </>, backdrop)}
      {/* v2.10.141：Folia 档的尘点让位 —— Folia 每档的粒子（moteAmount / 花火星点 /
          光尘）都在它自己的 runtime 里画，这层 CSS/2D 尘点是重复的。 */}
      {def.dust && !FoliaStyle && quality.level === 0 && (
        <AmbientFx dust={def.dust} falling={def.dustFall} playing={playing} fx={tuning.intensity} />
      )}
      {quality.level === 0 && <div className="imm-grain" />}
      {/* v2.10.85：颗粒 / 晕影搬进 GPU，且单独一层放在最上面 ——
          塞进背景 canvas 会被 96–130px 的 CSS 模糊糊掉，只有放在最终像素上才清晰。
          这层起来之后 `data-frost='1'`，CSS 的 .imm-grain 与 .imm::after 自动让位。
          veil（全屏压暗）仍留在 CSS：它要压在内容之下，而这一层在最上面。
          v2.10.141：Folia 档不再挂 —— 4K 下这是第 5 个全屏合成层，实测 lumiere
          只要少任意一个全屏层（frost / fx-canvas / grain）就从 43 跳到 55；
          Folia 的宿主里本来就只有「Pixi 画布 + 背景 + 控制条」。颗粒退回 CSS 层
          （静态纹理，不占每帧合成），下层 .imm-grain / .imm::after 自动接管。 */}
      {!FoliaStyle && quality.level === 0 && (
        <FrostGL
          grain={post.grain}
          vignette={post.vignette}
          veil={0}
          enabled={post.enabled}
          playing={playing}
          onReady={setFrostOk}
        />
      )}

      {/* 空间层：影院在这里铺放映厅（内容之下 z2 / 内容之上 z12，中间夹住下面那套舞台） */}
      {space.Shell?.(sceneCtx)}

      {/* Folia 自绘装饰层，避免重复叠加。 */}

      {FoliaStyle || quality.level > 1 ? null : def.Deco?.(sceneCtx)}

      {/* 参数驱动的原子装饰（网格 / 光晕 / 尘点 / 画框 / 暗场）：全部读 --fx-*}
          Folia 档同样让位：它的 overlayFrame / 粒子 / 几何层都在 runtime 里画 */}
      {FoliaStyle || quality.level > 0 ? null : <FoliumFx />}

      {/* 画框：四角装订线 + 正心细十字（Folia 档的画框来自 tuning.overlayFrame） */}
      {FoliaStyle ? null : <ImmFrame cross={!def.plainFrame} />}

      {!cinema && !nativeStage && <div className="imm-reading-shade" aria-hidden="true" />}
      {/* 旧样式那层颜色先虚化退场，新内容再自虚化落定 */}
      {!nativeStage && swap && <div className="imm-swap-veil" key={swap.seq} data-from={swap.from} />}

      <header className="imm-top">

        <div className="imm-top-left">
          <button className="imm-winbtn" onClick={exitLyricsToHome}
            title="返回首页"
            aria-label="返回首页">
            <IconBack size={17} />
          </button>
          {/* 左上角那颗圆钮：直接开「歌词样式」大面板 */}
          <button
            className={`imm-gear${panel === 'style' ? ' on' : ''}`}
            onClick={(event) => {
              // dialog 关闭时会恢复打开前的焦点。鼠标点开后让空格继续控制播放，
              // 用键盘打开时则保留按钮焦点，方便接着按 Tab 操作。
              if (event.detail > 0) event.currentTarget.blur()
              setPanel('style')
            }}

            title="歌词样式设置"
            aria-label="歌词样式设置"
            aria-haspopup="dialog"
            aria-expanded={panel === 'style'}
          >
            <svg viewBox="0 0 22 14" width="20" height="13" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="5.4" cy="3.8" r="2.3" />
              <path d="M9.6 3.8H18.6" />
              <path d="M2.4 10.2H11.4" />
              <circle cx="15.6" cy="10.2" r="2.3" />
            </svg>
          </button>
          <div className="imm-brand">
            <span className="imm-brand-dot" />
            Anc
            <span className="imm-brand-sub">
              {spaceKey !== 'flat' ? SPACE_LABEL[spaceKey] : fullscreen ? '全屏沉浸' : '特效歌词'} · {STYLE_LABEL[styleKey]}
            </span>
          </div>
        </div>
        <div className="imm-top-actions">
          <button className={`imm-chip${cinema ? ' on' : ''}`} aria-pressed={cinema}
            title="切换滚动歌词 (Ctrl+L)" aria-keyshortcuts="Control+L" onClick={() => setCinema(value => !value)}>
            {cinema ? '返回特效' : '滚动歌词'}
          </button>
          {/* 场景 / 歌词样式 / 背景 三项已收进「歌词样式」面板：场景在返回条右侧，
             样式墙与背景参数在面板里。这一排留队列，右边照 Folia 摆一组窗口按钮。 */}
          <button
            className={`imm-chip${queueOpen ? ' on' : ''}`}
            onClick={() => setQueueOpen(!queueOpen)}
            title="播放队列"
            aria-haspopup="dialog"
            aria-expanded={queueOpen}
            data-queue-toggle
          >
            <IconQueue size={15} />
            队列 {queue.length}
          </button>
          <div className="imm-winbtns" role="group" aria-label="窗口控制">
            <button
              className="imm-winbtn"
              onClick={() => setImmersive(toggleEffectsFullscreen(mode))}
              title={fullscreen ? '退出全屏（F）' : '全屏（F）'}
              aria-label={fullscreen ? '退出全屏' : '全屏'}
              aria-pressed={fullscreen}
            >
              <IconExpand size={15} />
            </button>
            <button
              className="imm-winbtn"
              onClick={() => void window.fn.window.minimize()}
              title="最小化"
              aria-label="最小化"
            >
              <IconMinimize size={15} />
            </button>
            <button
              className="imm-winbtn"
              onClick={() => void window.fn.window.toggleMaximize().then(setWinMax)}
              disabled={fullscreen}
              title={winMax ? '向下还原' : '最大化'}
              aria-label={winMax ? '向下还原' : '最大化'}
            >
              {winMax ? <IconRestore size={14} /> : <IconMaximize size={14} />}
            </button>
            <button
              className="imm-winbtn danger"
              onClick={() => void window.fn.window.close()}
              title="关闭"
              aria-label="关闭"
            >
              <IconClose size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* 队列就地展开成右侧浮层，不再退回主界面 —— 沉浸层里点歌才连得上 */
      queueOpen && (
        <aside className="imm-queue" role="dialog" aria-label="播放队列" ref={queueBox}>
          <button className="imm-queue-x" onClick={() => setQueueOpen(false)} title="关闭队列" aria-label="关闭队列">
            <IconClose size={13} />
          </button>
          <QueuePanel />
        </aside>
      )}

      {/* 这一档自己接管舞台（歌词舞台 / 磁贴墙）；已搬成 Folia 同构组件的档由 folia/registry 接管 */}
      {FoliaStyle || cinema || panel === 'style' ? null : def.Scene && <ExtensionStage scene={def.Scene} ctx={sceneCtx} />}

      <PlayerBar effect />


      {cinema && (
        <section className="imm-cinema">
          <div className="cine-head">
            <h2 className="cine-title">{track?.title ?? '未在播放'}</h2>
            <span className="cine-artist">{track ? artistNames(track) : ''}</span>
          </div>
          <div className="cine-lines" ref={cineRef} onDoubleClick={() => setImmersive(false)}>
            {lyrics.length === 1 && /纯音乐|純音樂/.test(lyrics[0]?.text ?? '') ? (
              <p className="cine-line on">{lyrics[0]?.text ?? '纯音乐，请欣赏'}</p>
            ) : lyrics.length ? (
              lyrics.map((l, i) => {
                return (
                  <p
                    key={`${i}-${l.time}`}
                    className={`cine-line${i === active ? ' on' : ''}${i < active ? ' past' : ''}`}
                    onClick={() => seek(l.time)}
                  >
                    {i === active ? <SungText text={l.text} time={l.time} endTime={l.endTime} words={l.words} until={lyrics[i+1]?.time ?? duration} /> : l.text || ' '}
                  </p>
                )
              })
            ) : (
              <p className="cine-line on">这首歌还没有歌词</p>
            )}
          </div>
        </section>
      )}

      {!panelOpen && <div className="anc-stage-dock" ref={dockStage} />}
      {original && (panelOpen ? livePreview : !cinema) && createPortal(
        <div className="anc-stage-viewport" onDoubleClick={event => {
          if (panelOpen) return
          if (!event.nativeEvent.composedPath().some(el => el instanceof Element &&
            el.matches('button,input,select,[role="slider"]'))) setImmersive(false)
        }}>
          {/* Only a style change gets a fresh renderer. Applying keeps the preview canvas and clock. */}
          <StageBoundary key={styleKey} mode={styleKey} fallback={lyrics[active]?.text || track?.title}>
            <Suspense fallback={panelOpen ? <PreviewLoading mode={styleKey} /> : <div className="anc-stage-arriving">{lyrics[active]?.text || track?.title || '音乐播放中'}</div>}>
              <OriginalStage {...original} panelOpen={false} preview={panelOpen} previewScale={panelOpen ? livePreview ?? undefined : undefined} idle={panelOpen || idle} />
            </Suspense>
          </StageBoundary>
        </div>, liveStage
      )}
      {!def.Scene && !FoliaStyle && !cinema && (
        <main className="imm-stage" data-folia="0" onDoubleClick={e => {
          if (!(e.target as Element).closest('button, input, [role="slider"], .imm-info')) setImmersive(false)
        }}>

          <div className="imm-cover-wrap">
            <div className="imm-halo" />
            <CoverRing playing={playing} fx={tuning.intensity} />
            <div className={`imm-cover${playing ? ' spin' : ''}`} key={track?.guid}>
              {art ? <img src={art} alt="" /> : <div className="imm-cover-empty" />}
            </div>
          </div>

          {!FoliaStyle && <div className="imm-info">

            <div className="imm-kicker">
              {badge && <span className={`imm-badge${track && qualityIsHiRes(track) ? ' hires' : ''}`}>{badge}</span>}
              <span>正在播放</span>
              <span className="imm-kicker-sep">/</span>
              <span className="imm-kicker-muted">{track ? artistNames(track) : ''}</span>
            </div>
            <h1 className="imm-title" key={track?.guid}>
              {track?.title ?? '未在播放'}
            </h1>
            <div className="imm-lyric">
              {windowLines.length ? (
                windowLines.map((l, i) => (
                  <ImmLyricLine
                    key={`${l.at}-${l.time}`}
                    text={l.text}
                    lineStart={l.time}
                    nextAt={lyrics[l.at + 1]?.time ?? (duration > 0 ? duration : l.time + 4)}
                    playing={playing}
                    currentTime={currentTime}
                    band={band}
                    opts={lyricOpts}
                    vertical={vertical}
                    fontScale={tuning.fontScale}
                    lyric={def.lyric}
                    role={l.role}
                    dist={Math.abs(l.at - active)}
                    index={i}
                    nativeWords={lyrics[l.at]?.words}
                  />
                ))
              ) : (
                <p className="imm-lyric-line">{track ? '♪' : ''}</p>
              )}
            </div>

          </div>}

        </main>
      )}

      {/* 片尾：最后 5 秒歌词退场，只留曲名 / 艺人 / 署名 */}
      {creditsOn && track && (
        <CreditsCard
          title={track.title}
          artist={artistNames(track)}
          album={track.album?.name}
          year={track.album?.year ? String(track.album.year) : undefined}
        />
      )}

      {!def.hideFoot && (
        <footer className="imm-foot">
          <span className="imm-hint">F {fullscreen ? '退出全屏' : '全屏'} · Esc 返回首页 · Ctrl+L 滚动歌词</span>
          <span className="imm-count">{queue.length ? `${index + 1} / ${queue.length}` : ''}</span>
        </footer>
      )}

      {panel === 'style' && (
        <StylePanel
          dockPreview={dockPreview}
          backdrop={backdrop}
          independent={independent}
          hasBackgroundImage={!!uploadedBg}
          current={styleKey}
          loadingStyle={loadedDef.key !== styleKey && !FoliaStyle}
          quality={quality}
          order={STYLE_ORDER}
          label={STYLE_LABEL}
          swatch={STYLE_SWATCH}
          onPick={key => {
            setCinema(false)
            selectLyricsStyle({ lyricsView: 'effect', immersiveStyle: key })
          }}
          onBack={closePanel}
          playing={playing || pendingPlay}
          onTogglePlay={toggle}
          preview={{
            line: lyrics[active],
            next: lyrics[active + 1],
            title: track?.title,
            empty: !track ? '未在播放' : !lyrics.length ? '暂无歌词' : '前奏'
          }}

          original={original}
          extension={!FoliaStyle && def.Scene ? { scene: def.Scene, ctx: sceneCtx } : undefined}
          extras={
            def.needsLibrary ? (
              <div className="imm-pn-row">
                <span className="imm-pn-row-label">封面密度</span>
                <Seg
                  value={density}
                  options={[
                    { key: 'dense', label: '密' },
                    { key: 'mid', label: '中' },
                    { key: 'large', label: '大' }
                  ]}
                  onPick={(k) => setDensityBoth(k)}
                />
              </div>
            ) : null
          }
        />
      )}

      {!panelOpen && !queueOpen && (
        <QuickTuning key={styleKey + ':' + cinema} label={STYLE_LABEL[styleKey]} cinema={cinema}
          tuning={tuning} hasLyrics={lyrics.length > 0} />
      )}
    </div>
  )
}


/**
 * 每帧用真实音频时钟算「当前句」，只在换句那一刻 setState 一次（v2.10.199）。
 * Only trigger a render at boundaries. Never reuse the previous index after a seek.
 */
function useLiveActiveLine(playing: boolean, lines: readonly { time: number }[]): void {
  const [, setIndex] = useState(-1)
  useEffect(() => {
    if (!playing) {
      setIndex(-1)
      return
    }
    let raf = 0
    let last = -2
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const snap = usePlayer.getState()
      const t = playbackTime(snap.currentTime, snap.playing && liveAudioPlaying() ? liveAudioTime() : undefined)
      const idx = activeLineIndex(snap.lyrics, t)
      if (idx !== last) {
        last = idx
        setIndex(idx)
      }
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [playing, lines])
}
