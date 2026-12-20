import { timedEffectLines } from '../../../lyricTiming'
import { activeLineOf } from '../lyricPlayback'
/**
 * 52Hz（rings）—— Folia 官方 mod `visualizer52hz@1.0.1` 原样搬进 Anc（第 19 档）
 *
 * 这一档与其它 18 档的路线不同：它不是 Folia 的 tuning 桥接，而是 mod 自己
 * 用 PixiJS v8 实现的一整套可视化（自带 `vendor/pixi.min.mjs`，不依赖 Folia runtime）：
 *   当前句整句出现并逐字点亮；每个节拍从字形轮廓外发出一圈「年轮」，
 *   响度决定粗细与亮度；纯音乐时从随机髓心（pith）生长。
 *
 * mod 的入口是 `mount52Hz(folium, container, ctx)`，`ctx` 是 Folium 1.2 的宿主接口。
 * 这里写的就是那层适配：把 Anc 的 `ImmSceneCtx` + analyser + paramStore 包成
 * mod 认的 `folium` / `ctx`，mod 源码一行不改（`.mjs` 原样放在 `styles/52hz/`，
 * 将来 mod 升级直接替换文件即可）。
 *
 * 三个口径上的对齐：
 *   1. 逐字时间：mod 吃 `line.words`，而 `foliaLinesOf` 的 `words` 是 groupWords
 *      合并后的词（中文整行会并成一块，逐字精度会丢）。所以喂它的 `words`
 *      用同一份 `syllables`（逐音节/逐字）。
 *   2. 时钟：Anc 的 currentTime 是 audio timeupdate 的 ~4Hz，直接喂会让字级点亮
 *      变成 250ms 一跳；用 smoothClock 在两次更新之间插值。
 *   3. 音频：Anc 的 analyser 只暴露五段 0–255 字节量，没有频谱原语，所以
 *      `getSpectrum()` 返回 null，节拍检测走 mod 自带的 bass/lowMid 涨幅回退分支。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ImmSceneCtx, ImmStyleDef } from '../types'
import type { FoliumTheme } from '../folium/theme'
import { fontStackOf, fontWeightOf, themeOfPalette, toFoliaLines } from '../folia/core'
import { createSmoothClock } from '../folia/smoothClock'
import { numOf, useVisualizerValues } from '../folium/visualizerStore'
import { readAudioBands } from '../../../analyser'
import { STYLE_SWATCH } from '../../immSwatch'
import FoliaClassic from '../folia/styles/Default'
import { PacedFolia } from '../folia/PacedFolia'

/** mod 认的行模型：吃了 `fullText` / 起止 / 逐字词时间 */
interface Hz52Line {
  fullText: string
  startTime: number
  endTime: number
  words: { text: string; startTime: number; endTime: number }[]
}

type Mount52Hz = (folium: unknown, container: HTMLElement, ctx: unknown) => () => void

/** `settings()` 的默认值，与 mod 的 `mod.json` / client 注册的 5 项逐字一致 */
const HZ52_DEFAULTS = {
  reach: 1,
  beatSensitivity: 1,
  sensitivity: 1,
  opacity: 0.8,
  fontScale: 1
}

/** 每帧的音频读数：`readAudioBands()` 给 0–255，mod 的公式按 0–1 标定 */
function audioSource(): Record<string, unknown> {
  return {
    getPower: () => readAudioBands().power / 255,
    getBands: () => {
      const b = readAudioBands()
      return {
        power: b.power / 255,
        bass: b.bass / 255,
        lowMid: b.lowMid / 255,
        mid: b.mid / 255,
        vocal: b.vocal / 255,
        treble: b.treble / 255
      }
    },
    /* Anc 的 AnalyserNode 没有对外暴露 bin 数组；返回 null 让节拍检测走回退分支 */
    getSpectrum: () => null
  }
}

/**
 * 氛围色：把封面主色以 `percent` 比例混成**半透明**，压在用户选的背景之上。
 * 早先这里混的是近黑不透明色，等于把「背景」那一整套盖死 —— 切到年轮连背景都没了。
 * 用 color-mix + transparent 而不是 hex：palette 的字符串格式随采样实现变化。
 */
function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}


function RingsStage({ ctx }: { ctx: ImmSceneCtx }): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  /* v2.11.10：52Hz 的 Pixi 栈挂不起来时（打包后动态 import 失败、WebGL 拿不到），
     以前只打一条 console.error，画面就只剩雾面封面 —— 用户看到的就是「年轮没歌词」。
     这里改成显式降级：用流光那套 DOM 排字顶上，至少词是能读的。 */
  const [mountFailed, setMountFailed] = useState(false)

  /* 下面这些 ref 是「给 mod 每帧读」的活值：props 一变就原地更新，
     不重新挂载 mod（挂载一次 = 一次 WebGL context + 一次距离场重建）。 */
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx

  const params = useVisualizerValues('rings')
  const paramsRef = useRef(params)
  paramsRef.current = params

  /* 字色不从封面取：Folia 原版的 52Hz 不管封面什么颜色，字和年轮都用近白 + 柔光，
     这样压在雾面封面上仍然立得住（取封面色会在亮底上糊成一片灰）。
     背景色仍跟封面走，年轮外圈的色相也从 accentColor 来。 */
  const theme = useMemo<FoliumTheme>(
    () => ({
      ...themeOfPalette(ctx.palette),
      primaryColor: '#fafafa',
      accentColor: 'rgba(163,215,255,0.34)',
      secondaryColor: 'rgba(255,255,255,0.62)',
      isDaylight: false
    }),
    [ctx.palette.c1, ctx.palette.c2, ctx.palette.c3]
  )
  const themeRef = useRef(theme)
  themeRef.current = theme

  const timeRef = useRef(ctx.currentTime)
  timeRef.current = ctx.currentTime
  const pausedRef = useRef(!ctx.playing)
  pausedRef.current = !ctx.playing || !!ctx.samplePreview
  const clock = useRef(createSmoothClock(() => timeRef.current, () => pausedRef.current))

  const lines = useMemo<Hz52Line[]>(
    () => timedEffectLines(ctx.lines, ctx.duration), [ctx.lines, ctx.duration]
  )
  const linesRef = useRef(lines)
  linesRef.current = lines

  /* 降级用：DOM 排字吃的是秒，所以直接用未折时的 toFoliaLines */
  const domLines = useMemo(() => toFoliaLines(ctx.lines, ctx.duration), [ctx.lines, ctx.duration])

  /* 氛围层 = 封面三色的半透明深调光晕：只做「这一档的色调」，底下用户选的背景原样透出来。
     换歌即换调，但不遮挡背景。 */
  const backdrop = useMemo(
    () =>
      `radial-gradient(120% 120% at 50% 46%, ${tint(ctx.palette.c1, 26)} 0%, ${tint(
        ctx.palette.c2,
        16
      )} 44%, ${tint(ctx.palette.c3, 9)} 72%, transparent 100%)`,
    [ctx.palette.c1, ctx.palette.c2, ctx.palette.c3]
  )

  /* mod 的 ctx.subscribe：字体 / 字色 / 字号变了要重绘字形（其余只是 uniform） */
  const listeners = useRef(new Set<() => void>())
  const bump = (): void => {
    listeners.current.forEach((fn) => fn())
  }

  const artistName = ctx.track?.artists?.map((a) => a.name).filter(Boolean).join(' / ') ?? ''
  const title = ctx.track?.title ?? ''
  const cover = ctx.covers[ctx.currentCover]?.url ?? ctx.art ?? ''
  /* 换歌、或歌词从无到有，都要重挂：`hasLyrics` / songSeed 是 mod 挂载时算一次的常量。
     v2.11.10：行数变化也要重挂 —— 歌词是异步补进来的，先挂载时还是空表，
     hasLyrics 会一直停在 false（只画髓心、没有字），这就是「年轮没歌词」的一大来源。 */
  const remountKey = `${ctx.track?.guid ?? ''}|${lines.length > 0 ? 'lyrics' : 'instrumental'}|${lines.length}`

  useEffect(() => {
    const host = hostRef.current
    if (!host || ctx.hideLyrics) return
    let stop: (() => void) | null = null
    let cancelled = false

    const folium = {
      theme: {
        resolveFontStack: (t: FoliumTheme) => fontStackOf(t),
        resolveFontWeight: (t: FoliumTheme, fallback: number) => fontWeightOf(t, fallback)
      },
      log: {
        warn: (...args: unknown[]) => console.warn('[52Hz]', ...args)
      },
      env: { context: 'main' },
      host: { folium: { major: 1, minor: 3 } }
    }

    const modCtx = {
      onError: () => { if (!cancelled) setMountFailed(true) },
      getSettings: () => ({
        reach: numOf(paramsRef.current, 'reach', HZ52_DEFAULTS.reach),
        beatSensitivity: numOf(paramsRef.current, 'beatSensitivity', HZ52_DEFAULTS.beatSensitivity),
        sensitivity: numOf(paramsRef.current, 'sensitivity', HZ52_DEFAULTS.sensitivity),
        opacity: numOf(paramsRef.current, 'opacity', HZ52_DEFAULTS.opacity),
        fontScale: numOf(paramsRef.current, 'fontScale', HZ52_DEFAULTS.fontScale)
      }),
      /* 用户字号（沉浸层「字号」）叠在 mod 自己的字号上，与原版 builtin 的行为一致 */
      getDisplay: () => ({
        lyricsFontScale: ctxRef.current.fontScale,
        renderScale: ctxRef.current.renderScale ?? 1,
        renderLevel: ctxRef.current.renderLevel ?? 0
      }),
      getTheme: () => themeRef.current,
      get lines() {
        return linesRef.current
      },
      get song() {
        return { title: title || undefined, artist: artistName || undefined }
      },
      staticMode: false,
      staticLineIndex: null,
      /* 前奏显示第一句待唱，无歌词时只画年轮。 */
      getLineIndex: () => activeLineOf(linesRef.current, clock.current.get()),
      currentTime: { get: () => clock.current.get() },
      audio: audioSource(),
      subscribe: (cb: () => void) => {
        listeners.current.add(cb)
        return () => {
          listeners.current.delete(cb)
        }
      }
    }

    void (async () => {
      try {
        /* mod 源码是 .mjs，不在 tsconfig 的 include 里，没有类型声明 */
        // @ts-expect-error 52Hz mod，无类型声明
        const mod = await import('./52hz/stage.mjs')
        if (cancelled) return
        const mount = mod.mount52Hz as Mount52Hz
        stop = mount(folium, host, modCtx)
      } catch (error) {
        console.error('[52Hz] 挂载失败', error)
        if (!cancelled) setMountFailed(true)
      }
    })()

    return () => {
      cancelled = true
      stop?.()
      listeners.current.clear()
    }
    // title / artistName / remountKey 都是重挂条件；其余活值走 ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remountKey, lines, ctx.hideLyrics])

  /* 主题三色、字号、本档字号 —— 任何一个变了都要让 mod 重绘字形 */
  useEffect(() => {
    bump()
  }, [theme])
  useEffect(() => {
    bump()
  }, [ctx.fontScale, params, ctx.renderScale, ctx.renderLevel])

  return (
    <div
      className="imm-52hz"
      style={{
        position: 'absolute',
        inset: 0,
        /* v2.12.5：和虹光同一个成因 —— def.Scene 不在 .imm-stage(z-index:10) 里，
           不给 z-index 就被 .imm-bg-monet(2) / .imm-grain(3) 盖住，整档只剩封面。 */
        zIndex: 6,
        overflow: 'hidden',
        /* 封面色深调渐变打底，封面取不到时也不会露出纯黑 */
        background: ctx.useCoverFog ? backdrop : 'transparent'
      }}
    >
      {ctx.useCoverFog && cover ? (
        /* 默认通用底色的柔雾。选择其他背景或自定义洗色后交还给背景层。 */
        <img
          src={cover}
          alt=""
          draggable={false}
          className="imm-52hz-fog"
          style={{
            position: 'absolute',
            inset: '-12%',
            width: '124%',
            height: '124%',
            objectFit: 'cover',
            /* 对齐 Folia 原版：封面是「雾面透出来」，不是压成黑底。
               原版预览里能清楚看出封面画面，只加了一层柔雾。 */
            filter: 'blur(52px) saturate(1.2) brightness(0.48)',
            opacity: 0.78
          }}
        />
      ) : null}
      {/* 暗角：四周轻压，白字与年轮立得住，但别把背景压成纯黑 */}
      {ctx.useCoverVignette && <div
        className="imm-52hz-vig"
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(120% 120% at 50% 46%, rgba(5,7,10,0.05) 0%, rgba(5,7,10,0.22) 55%, rgba(5,7,10,0.52) 100%)'
        }}
      />}
      <div className="rings-verse" ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
      {mountFailed && !ctx.hideLyrics ? (
        <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
          <PacedFolia
            styleKey="classic"
            Comp={FoliaClassic}
            props={{
              lines: domLines,
              activeIndex: -1,
              currentTime: ctx.currentTime,
              theme,
              lyricsFontScale: ctx.fontScale,
              showText: true,
              paused: !ctx.playing
            }}
          />
        </div>
      ) : null}
    </div>
  )
}

const rings52hz: ImmStyleDef = {
  key: 'rings',
  /* 中文名取「年轮」：面板里 18 档都是中文短名，52Hz 是代号不是名字 */
  label: '年轮',
  order: 150,
  swatch: STYLE_SWATCH.rings,
  /* 这一档自己画整台（年轮 + 歌词都在 Pixi 里），壳不再画通用封面/信息列 */
  Scene: (ctx) => <RingsStage ctx={ctx} />
}

export default rings52hz
