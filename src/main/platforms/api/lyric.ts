import type { LyricLine } from './types'

/**
 * 歌词解析（v2.10.134）
 *
 * Anc 全屏歌词本来就是逐字引擎，所以这里同时支持：
 *  - LRC（行级）/ 带翻译
 *  - KRC（酷狗逐字，行内 <偏移,时长,0> 分段）
 * 输出统一成 { time, text, translation, words? }，时间单位毫秒。
 */

const TIME = /^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/

const msOf = (m: RegExpExecArray): number => {
  const min = Number(m[1] ?? 0)
  const sec = Number(m[2] ?? 0)
  const fracRaw = m[3] ?? '0'
  const frac = Number(fracRaw.padEnd(3, '0').slice(0, 3))
  return min * 60_000 + sec * 1000 + frac
}

export function parseLrc(text: string, translation = ''): LyricLine[] {
  const transMap = new Map<number, string>()
  if (translation) {
    for (const raw of translation.split(/\r?\n/)) {
      const line = raw.trim()
      const m = TIME.exec(line)
      if (!m) continue
      const t = msOf(m)
      const body = line.slice(m[0].length).trim()
      if (body) transMap.set(t, body)
    }
  }
  const out: LyricLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue
    if (/^\[(ti|ar|al|by|offset|length|kana|language):/i.test(line)) {
      // 元信息：只取翻译/罗马音以外的内容，直接跳过
      continue
    }
    const stamps: number[] = []
    let m = TIME.exec(line)
    while (m) {
      stamps.push(msOf(m))
      line = line.slice(m[0].length)
      m = TIME.exec(line)
    }
    if (stamps.length === 0) continue
    const body = line.trim()
    if (!body) continue
    for (const t of stamps) {
      out.push({ time: t, text: body, translation: transMap.get(t) })
    }
  }
  return out.sort((a, b) => a.time - b.time)
}

export function parseKrc(text: string): LyricLine[] {
  const out: LyricLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('[krc:') || line.startsWith('[id:') || line.startsWith('[ar:') ||
        line.startsWith('[ti:') || line.startsWith('[al:') || line.startsWith('[by:') ||
        line.startsWith('[hash:') || line.startsWith('[total:') || line.startsWith('[sign:') ||
        line.startsWith('[language:') || line.startsWith('[offset:')) {
      continue
    }
    const head = /^\[(\d+),(\d+)\](.*)$/.exec(line)
    if (!head) continue
    const start = Number(head[1] ?? 0)
    const rest = head[3] ?? ''
    const words: { text: string; time: number; duration: number }[] = []
    const re = /<(\d+),(\d+),(\d+)>([^<]*)/g
    let m = re.exec(rest)
    while (m) {
      const text2 = m[4] ?? ''
      if (text2) {
        words.push({
          text: text2,
          time: start + Number(m[1] ?? 0),
          duration: Number(m[2] ?? 0)
        })
      }
      m = re.exec(rest)
    }
    const plain = words.map((w) => w.text).join('') || rest.replace(/<\d+,\d+,\d+>/g, '')
    if (!plain.trim()) continue
    out.push({
      time: start,
      text: plain,
      words: words.length > 0 ? words : undefined
    })
  }
  return out.sort((a, b) => a.time - b.time)
}
