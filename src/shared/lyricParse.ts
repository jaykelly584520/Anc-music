/* ------------------------------------------------------------------ *
 * 歌词解析：一行一句 → 一行若干字，每个字带自己的时间（v2.10.84）
 *
 * Folia 的逐字点亮不是靠「按句时长切分」估出来的，它吃的是**原生字级时间戳**。
 * 这就是 Anc 之前那套 `(currentTime - lineStart) / span` 永远对不齐的原因：
 * 中文歌一句里字与字长度差好几倍，均分必错。
 *
 * 这个文件吃下面这些格式，统一输出 LrcLine.words：
 *   LRC             [mm:ss.xx]整句
 *   enhanced-lrc    [mm:ss.xx]<mm:ss.xx>字<mm:ss.xx>字
 *   QRC / YRC       [startMs,durMs]字(startMs,durMs,0)…   （QQ 音乐 / 网易云同形）
 *   KRC（明文）      [startMs,durMs]字<startMs,durMs,0>…   （酷狗，尖括号）
 *   TTML / VTT      保留字幕起止，TTML 解析 span 上的逐字时标
 *
 * 认不出就退回整句 LRC —— 解析器不会因为格式怪而吐空。
 * ------------------------------------------------------------------ */

export interface LrcWord {
  /** 这个词的起止秒 */
  start: number
  end: number
  text: string
}

export type LyricFormat = 'lrc' | 'enhanced-lrc' | 'qrc' | 'yrc' | 'krc' | 'ttml' | 'vtt'

export interface ParsedLyricLine {
  time: number
  text: string
  endTime?: number
  words?: LrcWord[]
}

/** 制作名单行：真实歌词不会整行只写这些（后面必须跟分隔符，避免误伤「作词家」这类正文） */
const FILLER_PREFIX =
  /^(作词|作曲|编曲|填词|词|曲|演唱|原唱|翻唱|制作人|制作|出品|监制|混音|母带|和声|录音|统筹|策划|校对|翻译|OP|SP)[\s：:·.]/i

/** 平台水印 / 版权声明 / 网址行 */
const FILLER_NOISE =
  /@migu\s*music@|@网易云音乐|@QQ音乐|@酷狗音乐|未经许可[^，。]*翻唱|歌词制作|www\.|https?:\/\//i

/** 还像歌词的正文行数（剔掉制作名单、水印、纯符号行） */
export function lyricBodyCount(lines: { text?: string }[]): number {
  let n = 0
  for (const l of lines) {
    const t = String(l.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!t) continue
    if (FILLER_PREFIX.test(t)) continue
    if (FILLER_NOISE.test(t)) continue
    if (!/\p{L}/u.test(t)) continue
    n += 1
  }
  return n
}

/**
 * null = 可以用；否则给出不能用的理由。
 * 阈值都留了余量：宁可放过一份可疑的词，也不要把能读的词误杀。
 */
export function disqualifyLocalLyric(
  lines: ParsedLyricLine[],
  durationSec: number
): null | 'short' | 'filler' | 'stale' {
  if (lines.length < 3) return 'short'
  if (lyricBodyCount(lines) < 3) return 'filler'
  if (!(durationSec >= 30)) return null
  const first = Math.max(0, lines[0]?.time ?? 0)
  const last = Math.max(0, lines[lines.length - 1]?.time ?? 0)
  /* 末句排到音频之外 5% + 5 秒以上：这是另一首/另一个版本的时间轴 */
  if (last > durationSec * 1.05 + 5) return 'stale'
  /* 第一句就过了半首：前面的时间戳整体被推后了 */
  if (first > durationSec * 0.5) return 'stale'
  /* 只覆盖到前 40%：整份词是残篇（4 分钟的歌只排到 1 分半） */
  const tail = lines.at(-1)
  const end = Math.max(last, tail?.endTime ?? 0, tail?.words?.at(-1)?.end ?? 0)
  if (end < durationSec * 0.4) return 'stale'
  return null
}

// 主进程筛选候选、读取旧的磁盘缓存时，按实际可显示的时间轴判断，避免逐字试听残片挤掉完整歌词。
export function usableOnlineLyric(raw: string, durationSec: number): boolean {
  return disqualifyLocalLyric(parseLyricText(raw).lines, durationSec) === null
}

const LINE_STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
const MS_STAMP = /^\[(\d+),(\d+)\]/
const INLINE_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g
const META = /^\[(ti|ar|al|by|offset|length|re|ve|krc|qq|hash|total|id|sign|mid):/i
const TTML_P = /<p\b([^>]*)>([\s\S]*?)<\/p\s*>/gi
const VTT_CUE = /([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]*?)(?:\n\s*\n|$)/g

/** 「mm:ss.frac」或「hh:mm:ss.frac」或纯秒 → 秒 */
function stampToSec(text: string): number {
  const stamp = text.trim().replace(',', '.')
  const absolute = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/i.exec(stamp)
  if (absolute) {
    const unit = absolute[2]?.toLowerCase()
    return Number(absolute[1]) * (unit === 'ms' ? .001 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 1)
  }
  if (!/^(?:\d+:){1,2}\d+(?:\.\d+)?$/.test(stamp)) return NaN
  return stamp.split(':').reduce((sum, value) => sum * 60 + Number(value), 0)
}

function cueRange(attrs: string): { time: number; endTime?: number } | undefined {
  const time = stampToSec(/\bbegin\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '')
  if (!Number.isFinite(time)) return
  const end = /\bend\s*=\s*["']([^"']+)["']/i.exec(attrs)
  const endTime = end ? stampToSec(end[1])
    : time + stampToSec(/\bdur\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '')
  return Number.isFinite(endTime) && endTime > time ? { time, endTime } : { time }
}

function parseTtmlLine(attrs: string, body: string): ParsedLyricLine | undefined {
  const text = cleanText(body.replace(/<br\s*\/?>/gi,' '))
  if (!text) return
  const words: LrcWord[] = []
  for (const span of body.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span\s*>/gi)) {
    const range = cueRange(span[1])
    const part = cleanText(span[2])
    if (part && range?.endTime) words.push({ text: part, start: range.time, end: range.endTime })
  }
  const row = cueRange(attrs) ?? (words.length ? { time: words[0].start, endTime: words.at(-1)?.end } : undefined)
  if (!row) return
  // 有些字幕只给个别字加标记，不能因此丢失未标记的正文。
  const joined = words.map(w => w.text).join('').replace(/\s/g, '')
  const complete = joined === text.replace(/\s/g, '') && words.every((w, i) =>
    w.start >= row.time - .2 && (!i || w.start >= words[i - 1].start))
  return { ...row, text, ...(complete ? { words } : {}) }
}

function toSec(min: string, sec: string, frac?: string): number {
  const f = frac ? Number(frac.padEnd(3, '0')) / 1000 : 0
  return Number(min) * 60 + Number(sec) + f
}

function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    // QRC / YRC 的字级标记是圆括号，剔不干净就会连着时间数字一起唱到屏幕上
    .replace(/\(\d+,\d+(?:,\d+)?\)/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

/** 这一行有没有行内时间（决定是 enhanced-lrc 还是普通 LRC） */
function hasInlineStamp(line: string): boolean {
  INLINE_TAG.lastIndex = 0
  return INLINE_TAG.test(line)
}

/** enhanced-lrc：[00:12.00]<00:12.00>你<00:12.40>好 */
function parseEnhancedLine(raw: string, lineStart: number, lineEnd: number): LrcWord[] | undefined {
  const textStart = (LINE_STAMP.exec(raw)?.[0].length ?? 0)
  const body = raw.slice(textStart)
  INLINE_TAG.lastIndex = 0
  const marks: { at: number; from: number; to: number }[] = []
  let m: RegExpExecArray | null
  while ((m = INLINE_TAG.exec(body)) !== null) {
    marks.push({ at: toSec(m[1], m[2], m[3]), from: m.index, to: m.index + m[0].length })
  }
  if (!marks.length) return undefined
  if (body.slice(0, marks[0].from).trim()) marks.unshift({ at: lineStart, from: 0, to: 0 })
  const words: LrcWord[] = []
  for (let i = 0; i < marks.length; i++) {
    const tail = i + 1 < marks.length ? body.slice(marks[i].to, marks[i + 1].from) : body.slice(marks[i].to)
    const chunk = cleanText(tail)
    if (!chunk) continue
    const start = marks[i].at
    const end = i + 1 < marks.length ? marks[i + 1].at : Math.min(start + 3, Math.max(start + 0.15, lineEnd))
    words.push({ start, end, text: chunk })
  }
  return words.length ? words : undefined
}

/**
 * QRC / YRC / KRC 的字级标记。写法按 Folia 的 lyricsParser.worker 对齐：
 *   QRC、YRC   字(1000,300,0)    起点是**绝对**毫秒
 *   KRC（酷狗）<0,300,0>字        起点是**相对行首**的毫秒，要加行起点
 *
 * 括号在字前还是字后不靠猜 —— Folia 也是切完再看：
 *   首片有字、末片空 → 字在前；首片空、末片有字 → 标记在前。
 * 每个字用「起点 + 时长」收尾（不是拿下一字的起点），这才是原生字级时间。
 */
function parseMilliWords(
  body: string,
  lineStartSec: number,
  mode: 'paren' | 'angle',
  forceRelative: boolean
): LrcWord[] | undefined {
  const re = mode === 'paren' ? /\((\d+),(\d+)(?:,\d+)?\)/g : /<(\d+),(\d+)(?:,\d+)?>/g
  re.lastIndex = 0
  const hits: { at: number; dur: number; from: number; to: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    hits.push({ at: Number(m[1]), dur: Number(m[2]), from: m.index, to: m.index + m[0].length })
  }
  if (!hits.length) return undefined

  // 按标记切 n+1 片：slices[i] 是第 i 个标记之前的字，slices[n] 是最后一个标记之后的
  const slices: string[] = []
  let cursor = 0
  for (const h of hits) {
    slices.push(body.slice(cursor, h.from))
    cursor = h.to
  }
  slices.push(body.slice(cursor))

  const tail = slices[slices.length - 1].trim()
  const head = slices[0].trim()
  const textBefore = head.length > 0 && tail.length === 0
  const textAfter = head.length === 0 && tail.length > 0

  const lineStartMs = Math.round(lineStartSec * 1000)
  const relative = forceRelative || hits.every((h) => h.at < lineStartMs - 200)

  const words: LrcWord[] = []
  for (let i = 0; i < hits.length; i++) {
    const before = slices[i] ?? ''
    const after = slices[i + 1] ?? ''
    const pick = textBefore ? before : textAfter ? after : after.trim() ? after : before
    const chunk = cleanText(pick)
    if (!chunk) continue

    const at = (relative ? lineStartMs + hits[i].at : hits[i].at) / 1000
    const nextAt =
      i + 1 < hits.length ? (relative ? lineStartMs + hits[i + 1].at : hits[i + 1].at) / 1000 : 0
    // 「起点 + 时长」收尾；时长缺失才退到下一字起点，再不行给 200ms
    const durMs =
      hits[i].dur > 0 ? hits[i].dur : nextAt > at ? Math.round((nextAt - at) * 1000) : 200
    const end = at + durMs / 1000
    words.push({ start: at, end, text: chunk })
  }
  return words.length ? words : undefined
}

/** 猜格式，给面板/调试用，也给「优先取字级条目」用 */
export function detectLyricFormat(raw: string): LyricFormat {
  if (!raw) return 'lrc'
  if (/<p\b[^>]*\bbegin=/i.test(raw) || /<tt\b/i.test(raw)) return 'ttml'
  if (/^WEBVTT/im.test(raw) || /-->/m.test(raw)) return 'vtt'
  const lines = raw.split(/\r?\n/).filter((l) => l.trim())
  let ms = 0
  let enhanced = 0
  let paren = 0
  let angle = 0
  for (const l of lines.slice(0, 40)) {
    if (MS_STAMP.test(l)) ms += 1
    /* v2.10.193：字级标记不再跟着「行首是毫秒」这一条走。
       网易云的逐字歌词（klyric）行首是 `[mm:ss.xx]`，字级标记才是尖括号
       `<起始ms,时长ms,0>`；以前只统计毫秒行，这类歌词全被判成普通 LRC，
       于是白丢一份字级时间戳（这也是「在线歌词拿到了却还是逐字不对」的原因）。 */
    if (hasInlineStamp(l)) enhanced += 1
    if (/<\d+,\d+/.test(l)) angle += 1
    if (/\(\d+,\d+/.test(l)) paren += 1
  }
  if (angle >= 1) return 'krc'
  if (paren >= 1) {
    // QRC 与 YRC 行形一致（都 `(startMs,durMs)`），靠 `[krc]`/`[qq]`/`[hash]` 头部或来源区分；判不出就按 QRC
    return 'qrc'
  }
  if (enhanced >= 1) return 'enhanced-lrc'
  if (ms >= 1) return 'yrc'
  return 'lrc'
}

/** 主入口：任意歌词文本 → 带字级时间的行 */
export function parseLyricText(raw: string): { format: LyricFormat; lines: ParsedLyricLine[] } {
  raw = unwrapJsonLrc(raw)
  if (!raw || !raw.trim()) return { format: 'lrc', lines: [] }
  const format = detectLyricFormat(raw)

  if (format === 'ttml') {
    const lines: ParsedLyricLine[] = []
    TTML_P.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TTML_P.exec(raw)) !== null) {
      const line = parseTtmlLine(m[1], m[2])
      if (line) lines.push(line)
    }
    if (lines.length) return { format, lines: stripNoise(dedupe(lines.sort((a,b) => a.time - b.time))) }
  }

  if (format === 'vtt') {
    const lines: ParsedLyricLine[] = []
    VTT_CUE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = VTT_CUE.exec(raw)) !== null) {
      const text = cleanText(m[3])
      if (!text) continue
      const time = stampToSec(m[1])
      const endTime = stampToSec(m[2])
      if (Number.isFinite(time) && Number.isFinite(endTime) && endTime > time) lines.push({ time, endTime, text })
    }
    if (lines.length) return { format, lines: stripNoise(dedupe(lines.sort((a,b) => a.time - b.time))) }
  }

  const rows = raw.split(/\r?\n/)
  const out: ParsedLyricLine[] = []
  /** 先收一遍，为了知道「下一句从哪开始」好给最后那个字收尾 */
  const staged: (ParsedLyricLine & { raw: string })[] = []

  for (const line of rows) {
    const t = line.trim()
    if (!t || META.test(t)) continue

    // 毫秒行：[start,dur] 后面可能挂字级标记
    const mms = MS_STAMP.exec(t)
    if (mms) {
      const start = Number(mms[1]) / 1000
      const body = t.slice(mms[0].length)
      const endTime = start + Number(mms[2]) / 1000
      staged.push({ time: start, raw: body, text: cleanText(body), ...(endTime > start ? { endTime } : {}) })
      continue
    }

    // 标准 / enhanced：[mm:ss] 可能一次挂多个时间（同一句重复唱）
    const stamps = [...t.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]
    if (!stamps.length) continue
    const body = t.slice((stamps[stamps.length - 1].index ?? 0) + stamps[stamps.length - 1][0].length)
    const text = cleanText(body)
    // 空时间行是上一句的收尾标记，不作为独立的可见歌词输出。
    for (const s of stamps) {
      staged.push({ time: toSec(s[1], s[2], s[3]), raw: body, text })
    }
  }

  staged.sort((a, b) => a.time - b.time)

  for (let i = 0; i < staged.length; i++) {
    const row = staged[i]
    if (!row.text) continue
    const next = staged[i + 1]
    const endTime = row.endTime ?? (next && !next.text && next.time > row.time ? next.time : undefined)
    const nextAt = endTime ?? next?.time ?? row.time + 4
    let words: LrcWord[] | undefined

    // 注意：row.raw 已经不含行时间戳了，别再补一个 [12.34] 上去 —— 补了第一个「词」会变成时间数字
    if (hasInlineStamp(row.raw)) words = parseEnhancedLine(row.raw, row.time, nextAt)
    if (!words && format === 'qrc') words = parseMilliWords(row.raw, row.time, 'paren', false)
    if (!words && format === 'yrc') words = parseMilliWords(row.raw, row.time, 'paren', false)
    if (!words && format === 'krc') words = parseMilliWords(row.raw, row.time, 'angle', true)
    // 格式判错时的兜底：括号（绝对）→ 尖括号相对 → 尖括号绝对，依次试
    if (!words) words = parseMilliWords(row.raw, row.time, 'paren', false)
    if (!words) words = parseMilliWords(row.raw, row.time, 'angle', true)


    out.push({ time: row.time, text: row.text, ...(endTime !== undefined ? { endTime } : {}), ...(words ? { words } : {}) })
  }

  return { format, lines: stripNoise(dedupe(out)) }
}

function dedupe<T extends { time: number; text: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const l of list) {
    const k = `${l.time.toFixed(2)}|${l.text}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(l)
  }
  return out
}

/**
 * 把行级译词挂到主歌词上（v2.10.193）
 *
 * 网易云 tlyric / QQ trans 都是 `[mm:ss.xx]译文` 的行级 LRC，与主歌词同一时间轴。
 * 但两边的秒数常差几十毫秒（翻译是另一次人工对轴），精确匹配会大面积落空，
 * 所以按「最近的未占用行，且差值 ≤ 0.6s」配对。
 */
export function attachTranslation<T extends { time: number; text: string }>(
  lines: T[],
  translationRaw: string
): (T & { translation?: string })[] {
  const raw = (translationRaw ?? '').trim()
  if (!raw || !lines.length) return lines.map((l) => ({ ...l }))
  const pairs: { time: number; text: string }[] = []
  for (const row of raw.split(/\r?\n/)) {
    const t = row.trim()
    if (!t || META.test(t)) continue
    const m = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(t)
    if (!m) continue
    const body = cleanText(t.slice(m[0].length))
    if (!body) continue
    pairs.push({ time: toSec(m[1], m[2], m[3]), text: body })
  }
  if (!pairs.length) return lines.map((l) => ({ ...l }))

  const used = new Set<number>()
  return lines.map((l) => {
    let best = -1
    let bestGap = 0.6
    for (let i = 0; i < pairs.length; i += 1) {
      if (used.has(i)) continue
      const p = pairs[i]
      if (!p) continue
      const gap = Math.abs(p.time - l.time)
      if (gap <= bestGap) {
        best = i
        bestGap = gap
      }
    }
    if (best < 0) return { ...l }
    used.add(best)
    return { ...l, translation: pairs[best]?.text }
  })
}


const CREDIT_HEAD = /^(?:词|詞|曲|词曲|詞曲|作词|作詞|作曲|编曲|編曲|填词|填詞|演唱|原唱|翻唱|制作人|製作人|监制|監製|出品人|出品|发行|發行|混音|录音|錄音|和声|和聲|吉他|贝斯|貝斯|鼓|键盘|鍵盤|弦乐|弦樂|母带|母帶|统筹|統籌|企划|企劃|策划|策劃|校对|校對|翻译|翻譯|美术|美術|设计|設計|编配|編配|OP|SP|Publisher|Composer|Lyricist|Arranger|Editor|Mixing|Mastering|Remix|Copyright|Lyrics|Composed|Arranged|Producer|Mixed|Guitar|Bass|Drums|Piano|Vocals)[\s:：·.．]/i

const NOISE_ANY = /版权所有|All rights reserved|©|℗|未经许可|未经著作权人|未經著作權人|翻唱翻录|翻唱翻錄|仅供试听|僅供試聽|纯音乐|純音樂|此歌曲为|此歌曲為|@migu|@网易云音乐|@QQ音乐|@酷狗音乐|歌词制作|歌詞製作|www\.|https?:\/\//

/** 「纯音乐，请欣赏」这类器乐占位行：它不是噪音，而是整首歌词的全部内容，必须留下。 */
function isInstPlaceholder(t: string): boolean {
  return /(纯音乐|純音樂)/.test(t) && t.length <= 30
}

function stripNoise<T extends { time: number; text: string }>(list: T[]): T[] {
  const kept: T[] = []
  const inst: T[] = []
  for (const l of list) {
    const t = String(l.text ?? '').replace(/\s+/g, ' ').trim()
    if (!t) continue
    if (CREDIT_HEAD.test(t)) continue
    if (NOISE_ANY.test(t)) {
      /* 占位行不丢，先存着：整首只有它时才作为「纯音乐」呈现 */
      if (isInstPlaceholder(t)) inst.push({ ...l, text: t })
      continue
    }
    kept.push({ ...l, text: t })
  }
  if (kept.length) return kept
  if (inst.length) return [{ ...inst[0], text: '纯音乐，请欣赏' }]
  return []
}

/**
 * v2.11.39：在线源把歌词当 JSON/repr 数组原样返回（`["[00:01.35]xx\n[00:06.01]yy"]`
 * 或 Python repr 的 `['[00:01.35]xx\n[00:06.01]yy']`），旧版只认双引号 JSON，
 * 单引号会被当成「纯文本歌词」整串上屏。这里把三种形态一起收掉。
 */
function unwrapJsonLrc(raw: string): string {
  const t = (raw ?? "").trim()
  if (!t) return raw
  const HAS_TAG = /\[\d{1,3}:\d{1,2}/.test(t)
  if (t.startsWith("[") && t.endsWith("]")) {
    /* ① 标准 JSON 数组 */
    if (t.includes('"')) {
      try {
        const arr = JSON.parse(t)
        if (Array.isArray(arr)) {
          const joined = arr.filter((x) => typeof x === "string").join("\n")
          if (joined && /\[\d{1,3}:\d{1,2}/.test(joined)) return joined
        }
      } catch {}
    }
    /* ② Python repr 单引号数组 */
    if (t.includes("'")) {
      const items = t.match(/'((?:[^'\\]|\\.)*)'/g)
      if (items && items.length) {
        const joined = items
          .map((s) =>
            s
              .slice(1, -1)
              .replace(/\\n/g, "\n")
              .replace(/\\t/g, " ")
              .replace(/\\'/g, "'")
              .replace(/\\"/g, '"')
              .replace(/\\\\/g, "\\")
          )
          .join("\n")
        if (joined && /\[\d{1,3}:\d{1,2}/.test(joined)) return joined
      }
    }
  }
  /* ③ 没包数组、但换行被写成字面 \n 的一整串 */
  if (t.includes("\\n") && HAS_TAG) {
    return t.replace(/\\n/g, "\n").replace(/\\t/g, " ").replace(/\\"/g, '"').replace(/\\'/g, "'")
  }
  return raw
}
