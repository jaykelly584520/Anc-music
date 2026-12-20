import { useEffect, useMemo, useRef, useState } from 'react'
import { liveAudioPlaying, liveAudioTime } from '../../store'
import {
  bandOf,
  charTimeline,
  chunkLegacy,
  chunkLine,
  foliaWordLayout,
  layoutOf,
  textDirOf,
  timelineFromWords,
  type LyricBand,
  type LyricOpts
} from './lyricEngine'
import type { ImmLyricStyle } from './types'

/* ------------------------------------------------------------------ *
 * 全屏歌词主行（v2.10.83）
 *
 * 与 Folia 的 Visualizer 同构：
 *   1. 一行拆词组块，每块是「整词实心」+ 一个逐字的隐形光晕层（Folia 的
 *      applyShadowLayer：实心层整词直接出现，发光层按字推进）
 *   2. 每块三态：waiting 藏在外面不可见 / active 放大 1.4 倍 / passed 转
 *      passedRotate 停在 0.82 不透明 —— 这是 Folia 真实的行内表现
 *   3. 词间净距、行上下 padding 全部按「放大过且转过」的包围盒实测
 *   4. 整行按容器宽做一次收缩（Folia 的 overlapFit，0.98 阻尼）
 *   竖排档（merge vertical）走整行逐字路径，不拆词块。
 * ------------------------------------------------------------------ */

/** Folia 的 wordLookahead：词在 startTime 前 0.15s 就进入 active */
const LOOKAHEAD = 0.15
/** Folia 的行宽上限 max-w-6xl（1152px）与 p-8（32px 内边距） */
const MAX_LINE_PX = 1152
const LINE_PAD_PX = 64

/**
 * 正文字体族只取一次。
 * v2.10.140：原来每算一次排版就 `getComputedStyle(document.body)` 一次 ——
 * 这是**样式读**，会让 Chrome 先把整页样式重算完。当前行一秒要算几十次，
 * 全屏界面下这一句本身就是几十毫秒/秒的纯浪费。字体族在运行期不会变，
 * 缓存到模块级即可（字体文件晚到也不影响 family 字符串）。
 */
let cachedBodyFamily = ''
/**
 * v2.10.193：`immVar` 原来每次调用都 `getComputedStyle(.imm)` —— 这是**样式读**，
 * 浏览器得先把全屏那一整套样式表重算完才回答。DOM 档（`PacedFolia`）每帧都会
 * 重渲这几个 ImmLyricLine，一次渲染里就要读两三次，等于每秒上百次强制样式重算，
 * 表现就是「时不时卡一下」。这些变量只在「字体 / 字重」面板里改，运行期几乎不变，
 * 所以给 500ms 的短缓存：改完最多半秒生效，逐帧渲染却再也不碰样式。
 */
const immVarCache = new Map<string, { v: string; at: number }>()
const IMM_VAR_TTL_MS = 500
/** 读 `.imm` 根上的变量（「字体」页改的东西都挂在那儿）；取不到回落到传入的默认 */
function immVar(name: string, fallback = ''): string {
  if (typeof document === 'undefined') return fallback
  const now = performance.now()
  const hit = immVarCache.get(name)
  if (hit && now - hit.at < IMM_VAR_TTL_MS) return hit.v || fallback
  const el = document.querySelector('.imm') as HTMLElement | null
  const v = el ? getComputedStyle(el).getPropertyValue(name).trim() : ''
  immVarCache.set(name, { v, at: now })
  return v || fallback
}

function bodyFontFamily(): string {
  /* v2.10.167：「字体」页选的字族优先；没选过才回落到 body 的字体栈 */
  const fromPanel = immVar('--imm-font')
  if (fromPanel) return fromPanel
  if (!cachedBodyFamily) {
    cachedBodyFamily =
      (typeof document !== 'undefined' && getComputedStyle(document.body).fontFamily) || 'system-ui, sans-serif'
  }
  return cachedBodyFamily
}

export default function ImmLyricLine({
  text,
  lineStart,
  nextAt,
  playing,
  currentTime,
  band,
  opts,
  vertical,
  fontScale = 1,
  lyric,
  role = 'active',
  dist = 0,
  index = 0,
  nativeWords
}: {
  text: string
  lineStart: number
  /** 下一句开始时间，用来把 [0,1] 拉满 */
  nextAt: number
  playing: boolean
  currentTime: number
  band: LyricBand
  opts: LyricOpts
  vertical?: boolean
  /** 这一档的字号倍数 */
  fontScale?: number
  /** 这一档自己的排字法 */
  lyric?: ImmLyricStyle
  /** 这一行在 Folia 四行窗口里的身份 */
  role?: 'passed' | 'active' | 'waiting'
  /** 与当前行的距离（1 表示相邻那一行） */
  dist?: number
  /** 窗口内的序号，0 是最上面那行 */
  index?: number
  /** 这一句的原生字级时间戳（QRC / YRC / enhanced-lrc / KRC 才有） */
  nativeWords?: { start: number; end: number; text: string }[]
}): React.JSX.Element {
  const live = role === 'active'
  /* v2.10.140：时间源仍然是 rAF（4Hz 的 timeupdate 太粗），但**只在视觉真的变了**
     才 setState。原来是「每 20ms 一次无脑重渲」≈50Hz，一整行 re-render + 全部
     inline style 重设，4K 下每帧都在触发样式重算；现在只有「亮起一颗字 / 一个词
     换态」才重渲，一句中文歌词大约 8–12 次/句，其余全靠 CSS transition 插值
     （和 Folia 一样：属性翻转 + 声明式动画，而不是逐帧重排 React 树）。 */
  const [now, setNow] = useState(currentTime)
  const clock = useRef({ base: 0, at: 0, playing: false })
  clock.current = { base: currentTime, at: performance.now(), playing }

  const chunks = useMemo(
    () => (vertical ? [] : opts.useLegacyLayout ? chunkLegacy(text) : chunkLine(text)),
    [text, vertical, opts.useLegacyLayout]
  )
  const layout = useMemo(() => layoutOf(lineStart, band), [lineStart, band])
  const rtl = useMemo(() => textDirOf(text) === 'rtl', [text])
  /** 这一档要抖多少：1 是 Folia 默认的散开，0 是一行端端正正 */
  const wobble = lyric?.wobble ?? 1

  /**
   * 字号：clamp(2.25X rem, 6X vw, 4.5X rem) —— 与 CSS、Folia 三方同口径。
   * X = 花字倍数 × 这一档 scale；再用容器宽做一次收缩。
   */
  const metrics = useMemo(() => {
    const lyScale = lyric?.scale ?? 1
    const x = Math.max(0.4, fontScale * lyScale)
    const vw = window.innerWidth / 100
    const baseFs = Math.max(2.25 * x * 16, Math.min(6 * x * vw, 4.5 * x * 16))
    const colW = Math.min(MAX_LINE_PX, window.innerWidth * 0.86) - LINE_PAD_PX
    const family = bodyFontFamily()
    /* 「自动字重」关掉就统一吃 400，开着才用这一档自己的字重 */
    const autoWeight = immVar('--imm-auto-weight', '1') !== '0'
    const weight = autoWeight ? (lyric?.weight ?? 500) : 400
    const track = lyric?.tracking ?? 0

    if (vertical || !opts.avoidOverlap || opts.useLegacyLayout) {
      return { fs: baseFs, fit: 1, reachTop: 0, reachBottom: 0, rowGap: 0, words: [], totalPx: 0 }
    }

    const laid = foliaWordLayout({
      chunks,
      lineStart,
      band,
      opts,
      fontSizePx: baseFs,
      family,
      weight,
      rtl,
      wobble
    })
    // 字距也吃宽：Folia 的 tracking 走 letter-spacing，按字数累加
    const trackingPx = chunks.reduce((a, c) => a + Array.from(c.t).length * track * baseFs, 0)
    const totalPx = laid.totalPx + trackingPx
    // Folia 的 overlapFit：超出容器就等比缩，留 2% 阻尼防止反复触发
    const fit = totalPx > colW ? Math.max(0.5, (colW / totalPx) * 0.98) : 1
    return { ...laid, fs: baseFs * fit, fit, totalPx }
  }, [chunks, lineStart, band, opts, vertical, fontScale, lyric, rtl, wobble])

  const fs = metrics.fs
  const words = metrics.words

  /**
   * 字级时间轴。有原生字级戳就用它（Folia 的真实依据），
   * 没有才退回 lyricEngine 的权重估值 —— 两者结果差得很多，不能混用。
   */
  const timeline = useMemo(() => {
    const native = timelineFromWords(
      text.replace(/\s+/g, ''),
      nativeWords ?? [],
      lineStart,
      Math.max(lineStart + 0.1, nextAt)
    )
    return native ?? charTimeline(text.replace(/\s+/g, ''), lineStart, Math.max(lineStart + 0.1, nextAt))
  }, [text, lineStart, nextAt, nativeWords])

  /** 每个词块的起止时刻 + 它覆盖的字区间 */
  const spans = useMemo(() => {
    let cursor = 0
    return chunks.map((c) => {
      const len = Array.from(c.t).length
      const s = timeline[cursor] ?? lineStart
      const e = cursor + len < timeline.length ? timeline[cursor + len] : nextAt
      const at = cursor
      cursor += len
      return { start: s, end: Math.max(s + 0.05, e), at, len }
    })
  }, [chunks, timeline, lineStart, nextAt])

  /** 已唱到第几字（逐字光晕层用） */
  const litChars = useMemo(() => {
    let n = 0
    for (const s of timeline) {
      if (now >= s) n++
      else break
    }
    return n
  }, [timeline, now])

  /**
   * 整行形态（Folia 的 monetLyricMotion a(state, dist)）：
   *   active  a=1 / s=1 / b=0
   *   passed  a=max(.28,.52-(n-1)*.12) / s=1 / b=1.1+(n-1)*.7
   *   waiting a=max(.36,.72-(n-1)*.18) / s=max(.68,.72*.9^(n-1)) / b=n=1?.7:1.8+(n-2)*.8
   */
  const shape = useMemo(() => {
    const n = Math.max(1, dist)
    if (role === 'active') return { a: 1, s: 1, b: 0 }
    if (role === 'passed') {
      return { a: Math.max(0.28, 0.52 - (n - 1) * 0.12), s: 1, b: 1.1 + (n - 1) * 0.7 }
    }
    return {
      a: Math.max(0.36, 0.72 - (n - 1) * 0.18),
      s: Math.max(0.68, 0.72 * Math.pow(0.9, n - 1)),
      b: n === 1 ? 0.7 : 1.8 + (n - 2) * 0.8
    }
  }, [role, dist])

  /* 时间推进：只在「亮起一颗字」或「某个词换态」时才 setState（见文件头注释） */
  useEffect(() => {
    if (!live) return
    let raf = 0
    let lastLit = -1
    let lastSig = ''
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const c = clock.current
      /* v2.10.199：有真实音频在播就直接读音频时钟。
         原来是 `base + (performance.now() - at)/1000` —— 那是墙钟插值，
         seek / 暂停 / 换曲后要等 250ms 的 timeupdate 才知道跳了，字会先按旧位置走一段，
         这就是「有些样式歌词时间对不上」的直接原因。 */
      const t = c.playing && liveAudioPlaying() ? liveAudioTime() : c.base
      let lit = 0
      for (const s of timeline) {
        if (t >= s) lit += 1
        else break
      }
      let sig = ''
      for (let i = 0; i < spans.length; i += 1) {
        const sp = spans[i]
        if (!sp) continue
        sig += t >= sp.start - LOOKAHEAD && t <= sp.end ? 'a' : t > sp.end ? 'p' : 'w'
      }
      if (lit !== lastLit || sig !== lastSig) {
        lastLit = lit
        lastSig = sig
        setNow(t)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [live, timeline, spans])

  /** 这一档的排字法落到 CSS 变量与 data 属性上，18 档共用一套渲染 */
  const lyVars = {
    '--ly-track': lyric?.tracking != null ? `${lyric.tracking}em` : undefined,
    '--ly-lead': lyric?.leading != null ? String(lyric.leading) : undefined,
    '--ly-scale': lyric?.scale != null ? String(lyric.scale) : undefined,
    '--ly-weight': immVar('--imm-auto-weight', '1') === '0' ? '400' : lyric?.weight != null ? String(lyric.weight) : undefined,
    '--ly-case': lyric?.textCase ?? undefined,
    '--ly-sub-align': lyric?.subAlign ?? undefined,
    '--ly-sub-op': lyric?.subOpacity != null ? String(lyric.subOpacity) : undefined,
    '--ly-enter-ms': lyric?.enterMs != null ? `${lyric.enterMs}ms` : undefined,
    '--ly-a': String(shape.a),
    '--ly-s': String(shape.s),
    '--ly-b': `${shape.b}px`
  } as React.CSSProperties
  const lyAttr = {
    'data-enter': lyric?.enter ?? 'fade',
    'data-sung': lyric?.sung ?? 'light',
    'data-line-enter': lyric?.lineEnter ?? 'fade'
  } as Record<string, string>
  const justify =
    lyric?.align === 'left'
      ? 'flex-start'
      : lyric?.align === 'right'
        ? 'flex-end'
        : lyric?.align === 'center'
          ? 'center'
          : null

  /**
   * 非当前行：整行平铺，不拆词块。
   * Folia 的 waiting / passed 行本来就是整行可见的，只是暗一档、缩一点、虚一点；
   * 这样四行窗口里只有当前那一行在跑逐词动画，4K 下不多出合成层。
   */
  if (!live) {
    const align = justify === 'flex-start' ? 'left' : justify === 'flex-end' ? 'right' : 'center'
    return (
      <p
        className="imm-lyric-line on imm-line-static"
        data-role={role}
        data-index={index}
        data-sung={lyric?.sung ?? 'light'}
        style={{ ...lyVars, fontSize: `${fs.toFixed(2)}px`, textAlign: align } as React.CSSProperties}
      >
        {text}
      </p>
    )
  }

  // 竖排：整行文本，只保留逐字点亮（竖排不适用水平词块）
  if (vertical) {
    const chars = Array.from(text.replace(/\s+/g, ''))
    const lit = Math.min(litChars, chars.length)
    return (
      <p className="imm-lyric-line on imm-words-legacy" key={`l${lineStart}`} style={lyVars} {...lyAttr}>
        {chars.map((c, i) => (
          <span key={i} className={i < lit ? (i === lit - 1 ? 'imm-char on hot' : 'imm-char on') : 'imm-char'}>
            {c}
          </span>
        ))}
      </p>
    )
  }

  const lineBoxStyle: React.CSSProperties = {
    justifyContent: justify ?? (chunks.length <= 2 ? 'center' : layout.justify),
    alignItems: layout.items,
    perspective: `${layout.perspective}px`,
    fontSize: `${fs.toFixed(2)}px`,
    rowGap: `${metrics.rowGap}px`,
    paddingTop: `${metrics.reachTop}px`,
    paddingBottom: `${metrics.reachBottom}px`,
    direction: rtl ? 'rtl' : undefined
  } as React.CSSProperties

  return (
    <p className="imm-lyric-line on" key={`w${lineStart}`} style={lyVars} {...lyAttr} data-words-fit={metrics.fit.toFixed(3)}>
      <span className="imm-words" style={lineBoxStyle}>
        {words.map((w, ci) => {
          const span = spans[ci]
          const state = now >= span.start - LOOKAHEAD && now <= span.end ? 'active' : now > span.end ? 'passed' : 'waiting'
          const chars = Array.from(w.t)
          return (
            <span
              key={`${ci}-${w.t}`}
              className="imm-word"
              data-state={state}
              style={
                {
                  '--w-x': `${w.x.toFixed(2)}px`,
                  '--w-y': `${w.y.toFixed(2)}px`,
                  '--w-rot': `${w.rotate.toFixed(2)}deg`,
                  '--w-passed': `${(w.rotate + w.passedRotate).toFixed(2)}deg`,
                  '--w-sc': w.scale.toFixed(3),
                  marginInlineEnd: `${w.marginPx.toFixed(1)}px`,
                  alignSelf: w.align
                } as React.CSSProperties
              }
            >
              <span className="imm-word-rot">
                {/* 逐字隐形光晕层：词块整词实心显示，只有这层按字推进发光 */}
                <span className="imm-word-glow" aria-hidden="true">
                  {chars.map((c, k) => {
                    const idx = span.at + k
                    const on = idx < litChars
                    const delay = Math.max(0, (timeline[idx] ?? span.start) - span.start)
                    return (
                      <span
                        key={k}
                        className="imm-word-ch"
                        data-on={on ? 1 : 0}
                        style={{ transitionDelay: `${delay.toFixed(2)}s` } as React.CSSProperties}
                      >
                        {c}
                      </span>
                    )
                  })}
                </span>
                <span className="imm-word-body">{w.t}</span>
              </span>
            </span>
          )
        })}
      </span>
    </p>
  )
}

export { bandOf }
