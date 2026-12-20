/**
 * Folia「流光 / 通用档」—— 1:1 对齐 `Visualizer-DGB1Ki1Y.js`
 *
 * 与 Folia 同构的关键一点：**词块是行容器的直接子项**。
 *   Folia：`<div className="flex flex-wrap w-full max-w-6xl content-center ${justify} ${items}">`
 *          里面直接 map `words`，每个词一个 `motion.span`（带 x/y/rotate/scale/marginRight）。
 *   所以 flex-wrap 的换行、justify 的五种轮换、items 的三种对齐，作用在**词块**上。
 *   把整行包成单个子项（旧写法）会让这些全部失效 —— 一行只剩一个词的位置对。
 *
 * 其余真值：
 *   · 呼吸浮动 y [0,-d,0,d*.45,0] / scale [1,1+.01,1,1-.005,1]，距离与时长 10/8.5、14/7、18/5.8
 *   · justify 按 floor(startTime)%5，items 按 floor(startTime*2)%3，calm 两轴固定 center
 *   · 字号 clamp(2.25X rem, 6X vw, 4.5X rem)，超容器按 overlapFit 缩一次再重排
 *   · 未唱字不是不可见：整行一起入场，未唱用 secondaryColor，唱到才变 primary + 发光
 *   · `......` 纯点行：整行居中、每块 scale 1.5
 */
import { useEffect, useMemo, useState } from 'react'
import { SungText } from '../../../SungText'
import { useVisualizerValues } from '../../folium/visualizerStore'
import {
  charTimeline,
  foliaWordLayout,
  textDirOf,
  timelineFromWords
} from '../../lyricEngine'
import type { Chunk, LyricBand, LyricOpts } from '../../lyricEngine'
import { semanticChunksOf } from '../core'
import type { FoliaStyleProps } from '../core'

const BREATH = {
  calm: { distance: 10, duration: 8.5 },
  normal: { distance: 14, duration: 7 },
  chaotic: { distance: 18, duration: 5.8 }
} as const

const JUSTIFY = ['flex-start', 'center', 'flex-end', 'space-around', 'space-between'] as const
const ALIGN = ['flex-start', 'center', 'flex-end'] as const

export default function FoliaClassic(props: FoliaStyleProps): React.JSX.Element {
  const { lines, activeIndex, currentTime, theme, lyricsFontScale = 1, showText = true } = props
  const line = activeIndex >= 0 ? lines[activeIndex] : undefined
  const band: LyricBand = theme.animationIntensity ?? 'normal'
  const settings = useVisualizerValues('classic')
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const resize = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  const opts: LyricOpts = useMemo(
    () => ({
      enableWordRotation: settings.enableWordRotation !== false,
      breathingFloatMultiplier: Number(settings.breathingFloatMultiplier ?? 1),
      useLegacyLayout: settings.useLegacyLayout === true,
      wordSpacing: Number(settings.wordSpacing ?? .7),
      avoidOverlap: settings.avoidOverlap !== false
    }),
    [settings]
  )

  const isDots = (line?.text ?? '').trim() === '......'

  const laid = useMemo(() => {
    if (!line) return null
    const text = line.text
    const vw = width / 100
    const x = Math.max(0.4, lyricsFontScale)
    const baseFs = Math.max(2.25 * x * 16, Math.min(6 * x * vw, 4.5 * x * 16))
    const family =
      (typeof document !== 'undefined' && getComputedStyle(document.body).fontFamily) || 'system-ui, sans-serif'
    const colW = Math.min(1040, width * .79) - 24
    const chunks = semanticChunksOf(text, line.startTime, line.endTime) as Chunk[]
    const rtl = textDirOf(text) === 'rtl'

    const arrange = (fontSizePx: number) =>
      foliaWordLayout({
        chunks,
        lineStart: line.startTime,
        band,
        opts,
        fontSizePx,
        family,
        weight: 400,
        rtl
      })

    let fs = baseFs
    let layout = arrange(fs)
    if (layout.totalPx > colW) {
      const fit = Math.max(0.5, (colW / layout.totalPx) * 0.98)
      fs = baseFs * fit
      layout = arrange(fs)
    }

    const flat = text.replace(/\s+/g, '')
    /* v2.10.199：原来这里恒传空数组 —— 明明拿到了原生逐字时间（kugou KRC / 网易 klyric /
       enhanced-lrc），还是按行时长均摊估字位，于是唱到第 3 个字时字位已经跑到第 5 个。
       现在把本行的原生字级时间带进来，对不上字数它会自己回落估值。 */
    const tl =
      timelineFromWords(flat, line.words ?? [], line.startTime, Math.max(line.startTime + 0.1, line.endTime)) ??
      charTimeline(flat, line.startTime, Math.max(line.startTime + 0.1, line.endTime))

    let cursor = 0
    const words = layout.words.map((w) => {
      const len = Array.from(w.t).length
      const at = cursor
      cursor += len
      return { ...w, at, len }
    })

    return { fs, layout, words, tl, dots: isDots }
  }, [line, band, opts, lyricsFontScale, isDots, width])

  const align = useMemo(() => {
    if (!line) return { justify: 'center', items: 'center', perspective: 1000 }
    const st = line.startTime
    const calm = band === 'calm'
    const chaotic = band === 'chaotic'
    return {
      justify: calm || isDots ? 'center' : (JUSTIFY[Math.floor(st) % JUSTIFY.length] ?? 'center'),
      items: calm || isDots ? 'center' : (ALIGN[Math.floor(st * 2) % ALIGN.length] ?? 'center'),
      perspective: chaotic ? 500 + (st % 500) : 1000
    }
  }, [line, band, isDots])

  const breath = BREATH[band]

  return (
    <div
      className="imm-folia-canvas imm-folia-classic"
      style={
        {
          '--fl-primary': theme.primaryColor ?? '#ffffff',
          '--fl-secondary': theme.secondaryColor ?? 'rgba(255,255,255,0.72)'
        } as React.CSSProperties
      }
    >
      <div
        className="imm-folia-breath"
        style={
          {
            '--fl-bd': `${breath.distance * opts.breathingFloatMultiplier}px`,
            '--fl-bt': `${breath.duration}s`
          } as React.CSSProperties
        }
      >
        {showText && line && laid && (laid.layout.totalPx > Math.min(1040, width * .78) ||
          line.text.length > 18 || laid.words.some(w => /^[，。！？、：；…,.!?:;]+$/u.test(w.t))) ? (
          <div className="classic-wrapped" style={{
            '--classic-size': Math.min(1.35, Math.max(.55, lyricsFontScale)),
            wordSpacing: `${opts.wordSpacing * .24}em`
          } as React.CSSProperties}>
            <SungText text={line.text} time={line.startTime} words={line.words} until={line.endTime} />
          </div>
        ) : <div
          className="imm-folia-line imm-folia-line-words"
          style={{
            justifyContent: align.justify,
            alignItems: align.items,
            perspective: `${align.perspective}px`,
            minHeight: 300,
            rowGap: `${laid?.layout.rowGap ?? 0}px`,
            paddingTop: `${laid?.layout.reachTop ?? 0}px`,
            paddingBottom: `${laid?.layout.reachBottom ?? 0}px`,
            fontSize: `${(laid?.fs ?? 48).toFixed(2)}px`
          }}
        >
          {showText && laid
            ? laid.words.map((w, ci) => (
                <span
                  key={`${ci}-${w.t}`}
                  className="imm-fw"
                  style={
                    {
                      '--w-x': `${w.x.toFixed(2)}px`,
                      '--w-y': `${w.y.toFixed(2)}px`,
                      '--w-rot': `${w.rotate.toFixed(2)}deg`,
                      '--w-sc': (laid.dots ? w.scale * 1.5 : w.scale).toFixed(3),
                      marginInlineEnd: `${w.marginPx.toFixed(1)}px`,
                      alignSelf: w.align
                    } as React.CSSProperties
                  }
                >
                  <span className="imm-fw-rot">
                    {Array.from(w.t).map((c, k) => {
                      const idx = w.at + k
                      const on = currentTime >= (laid.tl[idx] ?? Number.POSITIVE_INFINITY)
                      return (
                        <span
                          key={k}
                          className="imm-fc"
                          data-on={on ? 1 : 0}
                        >
                          {c}
                        </span>
                      )
                    })}
                  </span>
                </span>
              ))
            : null}
        </div>}
      </div>
    </div>
  )
}
