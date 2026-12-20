import { timedEffectLines } from '../../../lyricTiming'
import { activeLineOf } from '../lyricPlayback'
/**
 * 虹光（aurora）—— Folia 官方示例 mod `sample-aurora-visualizer@1.0.1` 原样搬进 Anc
 *
 * 这是 Folia 维护者写的「最小可运行样例」：只有 client 入口，纯 DOM + CSS，
 * 没有 PixiJS、没有 shader、也没有 vendor 文件（整包 98.9 KB 里 96 KB 是预览图）。
 * 所以这一档几乎零成本 —— 一个 div 里按字排 span，逐字按色相扫光。
 *
 * 效果（照 mod 源码，不做自行发挥）：
 *   - 当前句居中单行展示，上一句/下一句不出现；
 *   - 每个字按 `hue = (start%4*70 + 进度*40) % 360` 取色，进度 0→1 时亮度 58%→72%；
 *   - 正在唱的那个字带 8–22px 同色光晕并上浮 2px，只在该字正在唱的那一瞬；
 *   - 还没唱到的字是 `--aurora-dim`（深底取 rgba(255,255,255,.28)）。
 *
 * 与 52Hz 同一套的三处对齐：
 *   1. 时间单位：mod 的 `currentTime` / `startTime` 都是秒，Anc 的 LrcLine 是毫秒 → 折算；
 *   2. 时钟：mod 没有自己的循环，只在 `ctx.currentTime.on('change')` 里重画，
 *      所以这里用 rAF 驱动 smoothClock 往外推事件，不推就永远定格在第一帧；
 *   3. 逐字：`words` 喂 syllables（逐字/逐音节），不用 groupWords 合并后的词。
 */
import { useEffect, useMemo, useRef } from 'react'
import { STYLE_SWATCH } from '../../immSwatch'
import type { ImmSceneCtx, ImmStyleDef } from '../types'
import { fontStackOf, fontWeightOf, themeOfPalette } from '../folia/core'
import { createSmoothClock } from '../folia/smoothClock'
import type { FoliumTheme } from '../folium/theme'
import { useVisualizerValues } from '../folium/visualizerStore'

/** mod 认的行模型：`fullText` / 起止 / 逐字词时间（秒） */
interface AuroraLine {
  fullText: string
  startTime: number
  endTime: number
  words: { text: string; startTime: number; endTime: number }[]
}

type AuroraMount = (container: HTMLElement, ctx: unknown) => () => void


function AuroraStage({ ctx }: { ctx: ImmSceneCtx }): React.JSX.Element {
  const settings = useVisualizerValues('aurora')
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const hostRef = useRef<HTMLDivElement | null>(null)

  /* 给 mod 每帧读的活值：props 一变就原地更新，不重挂 mod */
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx

  /* 深底主题：mod 用 `theme.isDaylight` 决定未唱到的字是暗白还是暗黑，
     这一档底色恒为封面深调，所以固定 false（暗白 0.28） */
  const theme = useMemo<FoliumTheme>(
    () => ({ ...themeOfPalette(ctx.palette), isDaylight: false }),
    [ctx.palette.c1, ctx.palette.c2, ctx.palette.c3]
  )
  const themeRef = useRef(theme)
  themeRef.current = theme

  const timeRef = useRef(ctx.currentTime)
  timeRef.current = ctx.currentTime
  const pausedRef = useRef(!ctx.playing)
  pausedRef.current = !ctx.playing || !!ctx.samplePreview
  const clock = useRef(createSmoothClock(() => timeRef.current, () => pausedRef.current))

  const lines = useMemo<AuroraLine[]>(
    () => timedEffectLines(ctx.lines, ctx.duration), [ctx.lines, ctx.duration]
  )
  const linesRef = useRef(lines)
  linesRef.current = lines

  /* mod 的 ctx.subscribe：字体 / 字色 / 字号变了要重排字形（mod 自己在回调里重画） */
  const listeners = useRef(new Set<() => void>())
  const bump = (): void => {
    listeners.current.forEach((fn) => fn())
  }

  const artistName = ctx.track?.artists?.map((a) => a.name).filter(Boolean).join(' / ') ?? ''
  const title = ctx.track?.title ?? ''
  const cover = ctx.covers[ctx.currentCover]?.url ?? ctx.art ?? ''
  const remountKey = `${ctx.track?.guid ?? ''}|${lines.length > 0 ? 'lyrics' : 'instrumental'}`

  useEffect(() => {
    const host = hostRef.current
    if (!host || ctx.hideLyrics) return
    let stop: (() => void) | null = null
    let raf = 0
    let cancelled = false

    /* mod 的入口是 `activate(folium)`，它把 mount 注册进 folium 的 registry；
       这里截下那个 mount，自己拿容器调它（Folia 也是这么调） */
    let mountFn: AuroraMount | null = null

    const folium = {
      theme: {
        resolveFontStack: (t: FoliumTheme) => fontStackOf(t),
        resolveFontWeight: (t: FoliumTheme, fallback: number) => fontWeightOf(t, fallback)
      },
      log: {
        warn: (...args: unknown[]) => console.warn('[aurora]', ...args)
      },
      env: { context: 'main' },
      host: { folium: { major: 1, minor: 3 } },
      registries: {
        visualizers: {
          register: (entry: { mount: AuroraMount }) => {
            mountFn = entry.mount
            return () => {}
          }
        }
      }
    }

    /* mod 只在 currentTime 的 change 事件里重画，所以时间必须主动推 */
    const changeCbs = new Set<(t: number) => void>()
    const emit = (t: number): void => {
      changeCbs.forEach((cb) => cb(t))
    }

    const modCtx = {
        getSettings: () => settingsRef.current,
        getDisplay: () => ({ lyricsFontScale: ctxRef.current.fontScale }),
      getTheme: () => themeRef.current,
      get lines() {
        return linesRef.current
      },
      get song() {
        return { title: title || undefined, artist: artistName || undefined }
      },
      staticMode: false,
      staticLineIndex: null,
      getLineIndex: () => activeLineOf(linesRef.current, clock.current.get()),
      currentTime: {
        get: () => clock.current.get(),
        on: (_: 'change', cb: (t: number) => void) => {
          changeCbs.add(cb)
          return () => {
            changeCbs.delete(cb)
          }
        }
      },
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
        // @ts-expect-error 虹光样例 mod，无类型声明
        const mod = await import('./aurora/client.mjs')
        if (cancelled) return
        ;(mod.default as (f: unknown) => void)(folium)
        if (!mountFn) throw new Error('mod 未注册 visualizer')
        stop = (mountFn as AuroraMount)(host, modCtx)

        /* rAF 推时钟：只在时间真的走了才 emit，暂停时只是空转一次比较 */
        let last = -1
        const tick = (): void => {
          raf = requestAnimationFrame(tick)
          const t = clock.current.get()
          if (Math.abs(t - last) < 0.0005) return
          last = t
          emit(t)
        }
        raf = requestAnimationFrame(tick)
      } catch (error) {
        console.error('[aurora] 挂载失败', error)
      }
    })()

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      changeCbs.clear()
      stop?.()
      listeners.current.clear()
    }
    // title / artistName / remountKey 都是重挂条件；其余活值走 ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remountKey, lines, ctx.hideLyrics])

  useEffect(() => {
    bump()
  }, [theme])
  useEffect(() => {
    bump()
  }, [ctx.fontScale, settings])

  return (
    <div
      className="imm-aurora"
      /* v2.12.5：这一档是 def.Scene，不像其它档活在 .imm-stage(z-index:10) 里。
         不给 z-index 时它落在 auto 层，被 .imm-bg-monet(2) / .imm-grain(3) 整个盖住 ——
         字明明已经渲染出来（span 尺寸正常、颜色正常），画面上却一个字看不到。 */
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: 'transparent', zIndex: 6 }}
    >
      {ctx.useCoverFog && cover ? (
        /* 封面模糊铺底：mod 只画字，背景归宿主；这样逐字虹光才有对比度 */
        <img
          src={cover}
          alt=""
          draggable={false}
          style={{
            position: 'absolute',
            inset: '-12%',
            width: '124%',
            height: '124%',
            objectFit: 'cover',
            filter: 'blur(52px) saturate(1.2) brightness(0.44)',
            opacity: 0.8
          }}
        />
      ) : null}
          {/* 暗角：把四周压下去，单行字才立得住（别压成纯黑，底下还有用户选的背景） */}
          {ctx.useCoverVignette && <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(120% 120% at 50% 50%, rgba(5,7,10,0.05) 0%, rgba(5,7,10,0.22) 55%, rgba(5,7,10,0.52) 100%)'
            }}
          />}
      <div ref={hostRef} className="aurora-verse" style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}

const auroraStyle: ImmStyleDef = {
  key: 'aurora',
  /* 中文名取 mod 清单里的「虹光」 */
  label: '虹光',
  order: 160,
  swatch: STYLE_SWATCH.aurora,
  /* 这一档自己排字（mod 的 DOM span），壳不再画通用歌词层 */
  Scene: (ctx) => <AuroraStage ctx={ctx} />
}

export default auroraStyle
