import type { Album, Artist, LrcLine, Track } from './types'
import { parseLyricText } from './lyricParse'
import { stationArtwork } from './stationArtwork'

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const s = Math.floor(sec)
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m >= 60) {
    const h = Math.floor(m / 60)
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  }
  return `${m}:${String(r).padStart(2, '0')}`
}

/** 接口里的时长单位是毫秒 */
export function trackDuration(track: Track): number {
  const d = track.audioSpec?.duration
  if (typeof d === 'number' && d > 0) return d > 100000 ? d : d * 1000
  const fallback = track.duration
  if (typeof fallback === 'number' && fallback > 0) return fallback > 100000 ? fallback : fallback * 1000
  return 0
}

export function artistNames(item: { artists?: Artist[]; artistName?: string } | Track | Album): string {
  const list = item.artists
  if (Array.isArray(list) && list.length) return list.map((a) => a.name).filter(Boolean).join(' / ')
  if ('artistName' in item && typeof item.artistName === 'string' && item.artistName) return item.artistName
  return '未知艺人'
}

export function albumName(track: Track): string {
  return track.album?.name ?? '未知专辑'
}

/** 封面标识：优先 coverId，其次 coverGuid，最后退回 guid */
export function coverKey(item: { coverId?: string; coverGuid?: string; guid?: string }): string | null {
  return item.coverId || item.coverGuid || item.guid || null
}

/** 优先定位到专辑中的原曲，榜单只有曲目编号时直达歌曲。 */
export function appleMusicUrl(track: Track, region: 'cn' | 'tw' = 'cn'): string {
  const base = 'https://music.apple.com/' + region
  const g = track.album?.guid ?? ''
  const cid = g.startsWith('pl:apple:a:') ? g.slice('pl:apple:a:'.length) : ''
  const id = track.platformId || track.guid.match(/^pl:apple:t:(\d+)$/)?.[1]
  if (id && /^[1-9]\d*$/.test(id)) {
    return /^[1-9]\d*$/.test(cid) ? base + '/album/' + cid + '?i=' + id : base + '/song/' + id
  }
  const term = `${track.title} ${track.artists?.[0]?.name ?? ''}`.trim()
  return base + '/search?term=' + encodeURIComponent(term.slice(0, 250))
}

export function pickStr(src: unknown, keys: string[]): string | undefined {
  if (!src || typeof src !== 'object') return undefined
  const obj = src as Record<string, unknown>
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'string' && v.trim()) return v
  }
  return undefined
}

/** 歌词条目：{guid, source, content, isLRC, offset} */
interface LyricItem {
  guid?: string
  content?: unknown
  isLRC?: boolean
  offset?: number
}

/**
 * 歌词接口实测返回 { list: LyricItem[], preferred: guid }。
 * 优先取 preferred 指向的条目 —— 但如果别的条目带**字级时间**（QRC/YRC/KRC/
 * enhanced-lrc），那一条更值钱，先给它：Folia 的逐字点亮就是靠这个。
 */
export function extractLrc(data: unknown): string {
  if (!data) return ''
  if (typeof data === 'string') return data
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>
    if (Array.isArray(obj.list)) {
      const items = (obj.list as LyricItem[]).filter(
        (i): i is LyricItem & { content: string } => typeof i.content === 'string' && Boolean(i.content.trim())
      )
      const preferred =
        typeof obj.preferred === 'string' ? items.find((i) => i.guid === obj.preferred) : undefined
      // 字级优先：哪怕不是 preferred，只要有逐字时间就比整句 LRC 好
      const wordLevel = items.find((i) => looksWordLevel(i.content))
      if (wordLevel) return wordLevel.content
      const item = preferred ?? items[0]
      if (item && typeof item.content === 'string') return item.content
      return ''
    }
    for (const key of ['lrc', 'lyric', 'lyrics', 'content', 'text', 'lyricText']) {
      const v = obj[key]
      if (typeof v === 'string' && v.trim()) return v
    }
    if (obj.data) return extractLrc(obj.data)
  }
  return ''
}

/** 粗判：这份歌词里有没有逐字时间（不解析，只看特征，用于在多个候选里挑） */
function looksWordLevel(content: string): boolean {
  return /<\d{1,3}:\d{1,2}[.:]\d{1,3}>/.test(content) || /^\[\d{1,5},\d{1,5}\]/m.test(content) || /<\d+,\d+,\d+>/.test(content)
}

/**
 * 整句 LRC 的老入口 —— 保留是因为还有别处（滚动歌词、搜索页）在用。
 * 新代码走 lyricParse.parseLyricText，那一套能吃字级时间。
 */
export function parseLrc(lrc: string): LrcLine[] {
  return parseLyricText(lrc).lines
}

export function activeLineIndex(lines: LrcLine[], time: number): number {
  if (!lines.length) return -1
  let lo = 0
  let hi = lines.length - 1
  let idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= time) {
      idx = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return idx
}

export function qualityLabel(track: Track, compact = false): string {
  const spec = track.audioSpec
  if (!spec) return ''
  const fmt = String(spec.format ?? '').toUpperCase()
  const enc = String(spec.codec ?? '').toUpperCase()
  const format = /DSD|^DSF$|^DFF$/.test(fmt) ? 'DSD' : fmt
  const name = format && enc && !format.includes(enc) && !enc.includes(format)
    ? (compact ? enc : `${format}/${enc}`) : format || enc
  const lossless = /FLAC|ALAC|WAV|PCM|DSD|APE|AIFF/.test(name)
  const rate = spec.sampleRate ? `${Number((spec.sampleRate / 1000).toFixed(3))}kHz` : ''
  const bits = spec.bitDepth ? `${spec.bitDepth}bit` : ''
  const kbps = spec.bitRate ? `${spec.estimatedBitRate ? '≈' : ''}${Math.round(spec.bitRate / 1000)}kbps` : ''
  const resolution = [bits, rate].filter(Boolean).join('/')
  const detail = (lossless || bits) && resolution ? resolution : kbps || rate
  const label = [name, detail, !compact && !lossless && !bits && kbps && rate].filter(Boolean).join(' · ')
  if (spec.preview) return label ? `${label} · 试听` : '试听'
  if (spec.catalogOnly && label) return `最高 ${label}`
  return label
}

/** 无损高规格（24bit 及以上 / DSD）用金色徽章区分 */
export function qualityIsHiRes(track: Track): boolean {
  const spec = track.audioSpec
  if (!spec || spec.catalogOnly || spec.preview) return false
  const fmt = String(spec.format ?? '').toUpperCase()
  if (fmt.includes('DSD') || fmt === 'DSF' || fmt === 'DFF') return true
  return Boolean(spec.bitDepth && spec.bitDepth >= 24)
}

/** 走主进程本地代理，才能带上 Cookie 与签名 */
export function streamUrl(port: number, guid: string): string {
  return `http://127.0.0.1:${port}/stream?guid=${encodeURIComponent(guid)}`
}

export function coverUrl(port: number, key: string | null, size?: number): string | null {
  if (!key) return null
  if (key.startsWith('pl:qishui:p:scene-')) return stationArtwork(key)
  if (!port) return null
  // 网页策略只允许 HTTPS 和本机图片。已知公共图床优先 HTTPS，内网服务器沿用本机转发。
  if (/^https:\/\//i.test(key)) return key
  if (/^http:\/\//i.test(key)) {
    try {
      const url = new URL(key)
      if (url.hostname === '127.0.0.1' && url.port === String(port)) return key
      if (/(^|\.)(126\.net|kugou\.com|gtimg\.cn|qpic\.cn|kuwo\.cn|kgimg\.com)$/i.test(url.hostname)) {
        url.protocol = 'https:'
        return url.href
      }
      return `http://127.0.0.1:${port}/remote/stream?u=${encodeURIComponent(url.href)}`
    } catch { return null }
  }
  /**
   * 平台曲目没拿到封面时 coverKey 会退回 `pl:` 前缀的 guid，
   * 这种不能塞给 NAS 封面代理（那是为 /cover?coverId= 设计的），否则请求会挂住不动、
   * 把封面并发池的 6 个槽位全占死，别的封面永远排不上。
   */
  if (key.startsWith('pl:') || key.startsWith('local:')) return null
  const params = new URLSearchParams({ coverId: key })
  if (size) params.set('size', String(size))
  return `http://127.0.0.1:${port}/cover?${params.toString()}`
}
