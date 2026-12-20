import type { LrcLine } from './types'

/** Renderers that build their own text need literal spaces as well as timing, in seconds. */
export function timedEffectLines(lines: LrcLine[], duration: number) {
  return lines.map((line, i) => {
    const endTime = Math.max(line.time + .2, lines[i + 1]?.time ?? (duration || line.time + 4))
    const { parts } = lyricTiming(line, endTime)
    return {
      fullText: line.text, startTime: line.time, endTime,
      words: parts.map(({ text, start, end }) => ({ text, startTime: start, endTime: end }))
    }
  })
}

export interface LyricPart {
  text: string
  start: number
  end: number
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const latin = /^[\p{Script=Latin}\p{Number}’'-]/u
const punctuation = /^[\p{P}\p{Z}]/u

// 连写的英文保留词形，中文与韩文按字，组合音标和 emoji 始终保留为一个字素。
function units(text: string): string[] {
  const out: string[] = []
  for (const { segment } of graphemes.segment(text)) {
    const prev = out.at(-1)
    if (prev && latin.test(prev) && latin.test(segment) && prev.length < 14) out[out.length - 1] += segment
    else out.push(segment)
  }
  return out
}

function weight(text: string): number {
  if (!text.trim()) return 0
  if (punctuation.test(text)) return .15
  if (!latin.test(text)) return 1
  // 按元音组近似音节，避免英语里拼写长的单音节词拖慢后面的词。
  const ascii = text.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z]/g, '')
  const syllables = ascii.replace(/([^l])e$/, '$1').match(/[aeiouy]+/g)?.length || 1
  return Math.min(4, syllables * .8 + .2 + Math.min(.25, ascii.length * .035))
}

// 仅为整句时间或原生时间片内部补间。原生词与词之间的停顿留空。
function distribute(parts: string[], start: number, end: number): LyricPart[] {
  const total = parts.reduce((sum, p) => sum + weight(p), 0) || 1
  let cursor = start
  return parts.map(text => {
    const from = cursor
    cursor += weight(text) / total * (end - start)
    return { text, start: from, end: cursor }
  })
}

// 句级歌词没有演唱时长。用相邻句的字速估计，避免把伴奏间隔平摊给每个字。
// 不改行首，也不写入 words。界面仍明确标注「估算」，换页、回拖不会重新算一套。
export function paceLyricLines(lines: LrcLine[]): LrcLine[] {
  if (!lines.some(l => !l.words?.length && l.endTime === undefined)) return lines
  const stats = lines.map((line, i) => {
    const parts = units(line.text)
    const beats = parts.reduce((sum, p) => sum + weight(p), 0)
    const gap = (lines[i + 1]?.time ?? Infinity) - line.time
    const western = parts.some(p => latin.test(p)) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(line.text)
    const speed = gap / beats
    const pace = beats >= 3 && speed >= .105 && speed <= (western ? .68 : .95) ? speed : 0
    return { beats, gap, pace, western }
  })
  return lines.map((line, i) => {
    const { beats, gap, western } = stats[i]
    if (line.words?.length || line.endTime !== undefined || gap <= 0 || !beats) return line
    const nearby = stats.slice(Math.max(0, i - 5), i + 6)
      .filter(s => s.western === western && s.pace > 0).map(s => s.pace).sort((a, b) => a - b)
    // 第一个四分位数避开间奏。前一句紧接着唱完时，保留连唱的节奏。
    const local = nearby.length >= 3 ? nearby[Math.floor(nearby.length / 4)] : western ? .37 : .52
    const prev = stats[i - 1]
    const linked = prev?.western === western && prev.pace > 0 && prev.pace < local * .72 && gap > beats * local * 1.45
    const pace = linked ? Math.max(local * .72, prev.pace * 1.12) : local
    const natural = Math.max(1.15, beats * pace + Math.min(.5, pace))
    const span = Math.min(gap * .94, natural)
    return { ...line, endTime: line.time + span }
  })
}

export function offsetLines(lines: LrcLine[], off: number): LrcLine[] {
  if (!off) return lines
  const shift = (t: number): number => Math.max(0, t + off)
  return lines.map(l => ({
    ...l, time: shift(l.time),
    ...(l.endTime !== undefined && { endTime: shift(l.endTime) }),
    words: l.words?.map(w => ({ ...w, start: shift(w.start), end: shift(w.end) }))
  }))
}

export function lyricTiming(line: LrcLine, until?: number): { parts: LyricPart[]; native: boolean } {
  const plain = (): { parts: LyricPart[]; native: boolean } => {
    const parts = units(line.text)
    const beats = parts.reduce((sum, p) => sum + weight(p), 0)
    const gap = until !== undefined && until > line.time ? until - line.time : Infinity
    const span = line.endTime !== undefined && Number.isFinite(line.endTime) && line.endTime > line.time
      ? Math.min(gap, line.endTime - line.time)
      : Math.min(Math.max(1.35, beats * .52), Number.isFinite(gap) ? gap : 5) * .94
    return { parts: distribute(parts, line.time, line.time + span), native: false }
  }
  if (!line.words?.length) return plain()
  const parts: LyricPart[] = []
  let pos = 0
  for (const { text, start, end } of line.words) {
    if (!text.trim()) continue
    const at = line.text.indexOf(text, pos)
    if (at < 0 || !Number.isFinite(start) || !Number.isFinite(end) || end < start ||
        start < line.time - .2 || start < (parts.at(-1)?.start ?? -Infinity)) return plain()
    if (at > pos) {
      const gap = line.text.slice(pos, at)
      if (/[\p{L}\p{N}]/u.test(gap)) return plain()
      const edge = parts.at(-1)?.end ?? start
      parts.push({ text: gap, start: edge, end: edge })
    }
    parts.push(...distribute(units(text), start, end))
    pos = at + text.length
  }
  const last = parts.at(-1)
  const tail = line.text.slice(pos)
  if (!last || /[\p{L}\p{N}]/u.test(tail)) return plain()
  if (tail) parts.push({ text: tail, start: last.end, end: last.end })
  return { parts, native: true }
}

// 只有明确唱完且离下一句足够远时才提示间奏，保留原始拖音。
export function lyricRestStart(line: LrcLine | undefined, next: number | undefined): number | null {
  if (next === undefined) return null
  if (!line) return next >= 4 ? 0 : null
  if (next - line.time < 6) return null
  const { parts } = lyricTiming(line, next)
  const end = parts.reduce((last, part) => Math.max(last, part.end), line.time)
  return next - end >= 4 ? end + .5 : null
}

// 特效渲染器用词尾标记保留空格，起止时间和普通播放页保持一致。
export function effectSyllables(line: LrcLine, until: number): {
  text: string; startTime: number; endTime: number; endsWithSpace?: boolean
}[] {
  const { parts } = lyricTiming(line, until)
  const syllables: { text: string; startTime: number; endTime: number; endsWithSpace?: boolean }[] = []
  for (const part of parts) {
    const prev = syllables.at(-1)
    if (!part.text.trim()) {
      if (prev) prev.endsWithSpace = true
      continue
    }
    // 词间的标点附在前一个音节，避免零时长的独立动画。
    if (prev && !prev.endsWithSpace && punctuation.test(part.text) && part.start === part.end) {
      prev.text += part.text
      continue
    }
    syllables.push({ text: part.text, startTime: part.start, endTime: Math.max(part.start + .001, part.end) })
  }
  return syllables
}
