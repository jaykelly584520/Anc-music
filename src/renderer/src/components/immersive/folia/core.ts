/**
 * Folia 歌词样式内核（2.10.97 起）
 *
 * 与 Folia 的对应关系（逐个搬，不近似）：
 *   runtime-BnUv9gPb.js        → recentCompletedOf / nextLinesOf
 *   wordColoring-BBDjeB1Z.js   → wordColorAt / collectWordRanges
 *   subtitleFontSizes-*.js     → subtitleFontSizes
 *   playerOverlayLayout 的 `_`/`g` → fontStackOf / fontWeightOf
 *
 * 行模型也按 Folia 的 `fullText / translation / startTime / endTime` 对齐，
 * 这样 18 档的渲染函数拿到的数据形状与 Folia 完全一致。
 */
import { effectSyllables } from '../../../lyricTiming'
import type { LrcLine } from '../../../types'
import type { FoliumTheme } from '../folium/theme'
import { foliumFontFamily } from '../folium/theme'

/** Folia 的行模型（`foliaLyricDocument` 里那一份的最小可用子集） */
export interface FoliaLine {
  text: string
  startTime: number
  endTime: number
  translation?: string
  /**
   * 原生字级时间（v2.10.199）
   *
   * 以前这里只搬 text/startTime/endTime，把逐字时间戳丢了 —— 于是 18 档全按
   * 「行时长按权重均摊」估字位。歌里一句的唱法从来不是均速的，估出来的字位
   * 与真实演唱必然错开（这就是「有些样式歌词时间对不上」）。原生时间带下来，
   * 能拿到就按真的走，拿不到才回落估值。
   */
  words?: { start: number; end: number; text: string }[]
}

/** Anc 的 LrcLine → Folia 行模型。endTime 取下一行起点，末行取全曲时长 */
export function toFoliaLines(lines: LrcLine[], duration: number): FoliaLine[] {
  const out: FoliaLine[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const cur = lines[i]
    if (!cur) continue
    const next = lines[i + 1]
    const fallback = duration > 0 ? duration : cur.time + 4
    const end = next ? next.time : fallback
    out.push({
      text: cur.text ?? '',
      startTime: cur.time,
      endTime: Math.max(end, cur.time + 0.2),
      ...(cur.translation ? { translation: cur.translation } : {}),
      ...(cur.words && cur.words.length ? { words: cur.words } : {})
    })
  }
  return out
}

/** Folia 的 `words` 单元（`ie(e,t,n,r,i)` 里的 syllable） */
export interface FoliaWord {
  text: string
  startTime: number
  endTime: number
  /** 词尾标记：`ie` 只在 “不是词尾 且 两边都是 CJK” 时把音节并成一个词 */
  endsWithSpace?: boolean
}

const CJK_ONE = /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/

// 生成时间片时保留每个字的结束时间，停顿不能并入前一个字。
export function toFoliaWords(
  text: string,
  startTime: number,
  endTime: number,
  native?: { start: number; end: number; text: string }[]
): FoliaWord[] {
  return effectSyllables({ text: text ?? '', time: startTime, words: native }, endTime)
}

/**
 * 音节 → Folia 的「词」：照 `ie(e,t,n,r,i)` 的分组 —— 相邻且都是 CJK、
 * 前一个没有词尾标记时才继续累积，否则收束成一个词。
 * 词里挂 `syllables`（逐字对象），Pixi 档拿 syllables 做逐字动画，
 * React 档（tempera / sonnet / diorama）按词排版，两边都吃这一份。
 */
function groupWords(syls: FoliaWord[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  let bucket: FoliaWord[] = []
  const flush = (): void => {
    if (bucket.length === 0) return
    const text = bucket.map((s) => s.text).join('')
    if (text.length > 0) {
      out.push({
        text,
        startTime: bucket[0]?.startTime ?? 0,
        endTime: bucket[bucket.length - 1]?.endTime ?? 0,
        syllables: bucket.map((s) => ({ ...s }))
      })
    }
    bucket = []
  }
  for (let i = 0; i < syls.length; i += 1) {
    const cur = syls[i]
    const next = syls[i + 1]
    if (!cur) continue
    bucket.push(cur)
    if (!next || cur.endsWithSpace || !CJK_ONE.test(cur.text) || !CJK_ONE.test(next.text)) flush()
  }
  flush()
  return out
}

/**
 * 一行 → 排字用的「语义词块」（`{t, gap}`，与 lyricEngine 的 Chunk 同形）。
 *
 * Folia 的 React 档（流光 classic 的 `_`/`v`、云阶 partita 的 `C(e.words)`）排的是
 * **词**，不是固定长度的字块。分组规则就是上面 groupWords 那一套（词尾标记驱动）：
 *   · 带空格的句子 → 空格处收束（「只是 我怕 眼泪 撑不住」= 4 块）
 *   · 无空格中文整行 → 整行 1 块（相邻 CJK 且前一项无词尾标记就一直合并）
 * 之前用 lyricEngine 的 chunkLine（中文两字一刀）切出来的是机械字块，
 * 块数与 Folia 不同，视觉密度、换行位置、逐块姿态全都不一样 —— 这就是
 * 「复刻了却不像」的直接原因。
 */
export function semanticChunksOf(
  text: string,
  startTime: number,
  endTime: number
): { t: string; gap: boolean }[] {
  const words = groupWords(toFoliaWords(text, startTime, endTime))
  return words.map((w) => {
    const syls = (w.syllables as FoliaWord[] | undefined) ?? []
    const last = syls[syls.length - 1]
    return { t: String(w.text ?? ''), gap: !!last?.endsWithSpace }
  })
}

/**
 * Anc 行表 → Folia program 吃的行对象。
 * 五档（lumiere / hanabi / tempera / sonnet / diorama）共用同一份，避免各档自己切词
 * 切出不同边界 —— Folia 里这些档拿的是同一份 foliaLyricDocument。
 */
export function foliaLinesOf(lines: FoliaLine[]): Record<string, unknown>[] {
  return lines.map((l) => {
    const text = l.text ?? ''
    const syls = text ? toFoliaWords(text, l.startTime, l.endTime, l.words) : []
    const out: Record<string, unknown> = {
      text,
      fullText: text,
      startTime: l.startTime,
      endTime: l.endTime,
      words: groupWords(syls),
      syllables: syls.map((s) => ({ ...s }))
    }
    // Folia 的 app 侧 payload 带这些可选字段（bootstrap 的调试快照可证）：
    // `translation` 有就带，缺字段时不能塞 null 之外的占位。
    if (l.translation) {
      out.translation = l.translation
      out.romanization = null
      out.alternateTexts = null
      out.isChorus = false
    }
    return out
  })
}

/** 相对亮度（0=黑 1=白）：只认 #rgb / #rrggbb / rgb() / rgba()，认不出按暗底算 */
function lumaOf(color: string): number {
  const s = (color || '').trim()
  let r = 0
  let g = 0
  let b = 0
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    r = parseInt(s[1] + s[1], 16)
    g = parseInt(s[2] + s[2], 16)
    b = parseInt(s[3] + s[3], 16)
  } else if (/^#[0-9a-f]{6}$/i.test(s)) {
    r = parseInt(s.slice(1, 3), 16)
    g = parseInt(s.slice(3, 5), 16)
    b = parseInt(s.slice(5, 7), 16)
  } else if (/^rgba?\(/i.test(s)) {
    const nums = s.match(/[\d.]+/g)
    if (nums && nums.length >= 3) {
      r = Number(nums[0])
      g = Number(nums[1])
      b = Number(nums[2])
    }
  } else {
    return 0.2
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

/** 主题：三色 → Folia theme（Anc 的 palette 是 c1 强调 / c2 主 / c3 底）
 *
 *  Folia 的 theme.primaryColor 是「压在背景上能读的字色」，不是封面主色本身。
 *  Anc 的 palette.c2/c3 是从封面抽的三个色，深色居多，也不代表全屏背景的真实明度
 *  （背景档可以是空/隐现这类深底）——直接拿来当字色就会和背景糊成一片。
 *  这里按 Folia 默认 colorScheme 走：主体字固定白，强调色取 c1，若 c1 太暗就用暖白。 */
export function themeOfPalette(p: { c1: string; c2: string; c3: string }): FoliumTheme {
  /* v2.10.118：底色改回 Folia 的深页面底（AI Dark 的 #0f172a 一档），
     不再拿封面第三色当全屏底色 —— 那是五个 shader 背景与几何层取色偏离 Folia 的根因。
     secondaryColor 用 Folia AI Dark 的浅石板（#cbd5e1），几何描边/装饰线才是同一支灰。
     强调色仍跟封面走：每首歌有自己的味道，而 Folia 的 theme.accentColor 也是主题里的强调色。 */
  const accent = lumaOf(p.c1) >= 0.45 ? p.c1 : '#7dd3fc'
  return {
    name: 'palette',
    backgroundColor: '#0f172a',
    primaryColor: '#f8fafc',
    accentColor: accent,
    secondaryColor: '#cbd5e1',
    fontStyle: 'sans',
    animationIntensity: 'normal'
  }
}

/* ------------------------------------------------------------------ *
 * 字体 / 字重（Folia playerOverlayLayout 的 `g(theme)` 与 `_(theme, weight)`)
 * ------------------------------------------------------------------ */

export function fontStackOf(theme: FoliumTheme): string {
  return foliumFontFamily(theme)
}

export function fontWeightOf(theme: FoliumTheme, fallback: number): number {
  return typeof theme.fontWeight === 'number' ? theme.fontWeight : fallback
}

/* ------------------------------------------------------------------ *
 * 字号（Folia subtitleFontSizes-BVg3v6tT.js，一字不差）
 *   clamp(a*scale rem, b*scale vw, c*scale rem)
 * ------------------------------------------------------------------ */

function clampFont(a: number, b: number, c: number, r: number): string {
  return `clamp(${(a * r).toFixed(3)}rem, ${(b * r).toFixed(3)}vw, ${(c * r).toFixed(3)}rem)`
}

export function subtitleFontSizes(scale = 1): { translationFontSize: string; upcomingFontSize: string } {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  return {
    translationFontSize: clampFont(1.125, 2.6, 1.25, s),
    upcomingFontSize: clampFont(0.875, 2, 1, s)
  }
}

/* ------------------------------------------------------------------ *
 * 行窗口（Folia runtime-BnUv9gPb.js）
 * ------------------------------------------------------------------ */

/** currentLineIndex === -1（前奏/间奏）时，往回找最后一条已经唱完的行 */
export function recentCompletedOf(lines: FoliaLine[], activeIndex: number, t: number): FoliaLine | null {
  if (activeIndex !== -1 || lines.length === 0) return null
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]
    if (line && t > line.endTime) return line
  }
  return null
}

/** 后面两条（Folia 默认 n=2） */
export function nextLinesOf(lines: FoliaLine[], activeIndex: number, n = 2): FoliaLine[] {
  if (activeIndex < 0) return []
  return lines.slice(activeIndex + 1, activeIndex + 1 + n)
}

/* ------------------------------------------------------------------ *
 * 词色（Folia wordColoring-BBDjeB1Z.js）
 *   CJK 按短语整段匹配；拉丁按"去符号小写后的词"匹配；同区间取优先级高的
 * ------------------------------------------------------------------ */

const CJK_RE = /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/

export function isCjk(text: string): boolean {
  return CJK_RE.test(text)
}

function latinKey(word: string): string {
  return word.toLowerCase().replace(/[^\w]/g, '')
}

export interface WordColorEntry {
  word: string
  color: string
}

interface Range {
  startOffset: number
  endOffset: number
  color: string
  priority: number
}

/** 在整行文本里找出被词色覆盖的区间（按 offset 升序、互不重叠） */
export function collectWordRanges(text: string, entries: WordColorEntry[] | undefined): Range[] {
  if (!entries || entries.length === 0) return []
  const ranges: Range[] = []
  const latin = new Map<string, { color: string; priority: number }>()

  for (const entry of entries) {
    const word = (entry.word ?? '').trim()
    if (!word || !entry.color) continue
    if (isCjk(word)) {
      let at = 0
      while (at < text.length) {
        const hit = text.indexOf(word, at)
        if (hit < 0) break
        ranges.push({ startOffset: hit, endOffset: hit + word.length, color: entry.color, priority: word.length })
        at = hit + Math.max(word.length, 1)
      }
    } else {
      const words = word.split(/\s+/).map(latinKey).filter(Boolean)
      if (words.length === 0) continue
      const priority = Math.max(...words.map((w) => w.length))
      for (const w of words) {
        const prev = latin.get(w)
        if (!prev || priority > prev.priority) latin.set(w, { color: entry.color, priority })
      }
    }
  }

  if (latin.size > 0) {
    const re = /\w+/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const hit = latin.get(latinKey(m[0]))
      if (hit) {
        ranges.push({ startOffset: m.index, endOffset: m.index + m[0].length, color: hit.color, priority: hit.priority })
      }
    }
  }

  const sorted = [...ranges].sort(
    (a, b) => b.priority - a.priority || a.startOffset - b.startOffset || a.endOffset - b.endOffset
  )
  const kept: Range[] = []
  for (const r of sorted) {
    if (kept.some((k) => r.startOffset < k.endOffset && k.startOffset < r.endOffset)) continue
    kept.push(r)
  }
  return kept.sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset)
}

/** 单个字/词该用的颜色：命中词色则用词色，否则用强调色 */
export function wordColorAt(
  text: string,
  entries: WordColorEntry[] | undefined,
  accentColor: string
): string {
  const trimmed = text.trim()
  if (!trimmed || !entries || entries.length === 0) return accentColor
  for (const entry of entries) {
    const word = (entry.word ?? '').trim()
    if (!word) continue
    if (isCjk(trimmed)) {
      if (word.includes(trimmed)) return entry.color
    } else {
      const words = word.split(/\s+/).map(latinKey).filter(Boolean)
      if (words.includes(latinKey(trimmed))) return entry.color
    }
  }
  return accentColor
}

/* ------------------------------------------------------------------ *
 * 档位共用的 props（每个样式组件都收到这一份，与 Folia 的 props 同名）
 * ------------------------------------------------------------------ */

export interface FoliaStyleProps {
  lines: FoliaLine[]
  activeIndex: number
  currentTime: number
  theme: FoliumTheme
  subtitleTheme?: FoliumTheme
  lyricsFontScale?: number
  subtitleFontScale?: number
  hideTranslationSubtitle?: boolean
  isDaylight?: boolean
  showText?: boolean
  /** 是否暂停（Folia 的 paused：runtime 用它停 RAF 时钟，联动 setPaused） */
  paused?: boolean
  /** 曲名（Folia 的 songTitle，群唱档第一个气泡用它） */
  songTitle?: string
  /** 歌手名（Folia 的 songArtist，莫奈档左栏抬头） */
  songArtist?: string
  /** 专辑名（Folia 的 songAlbum，莫奈档歌名下面一行） */
  songAlbum?: string
  /** 封面图 URL（Folia 的 coverUrl，群唱档默认拿它当头像） */
  coverUrl?: string
  /** 跳到某秒（Folia 的 onLyricLineSeek，莫奈档滚轮/触摸翻页与点行跳转都走它） */
  onSeek?: (t: number) => void
}
