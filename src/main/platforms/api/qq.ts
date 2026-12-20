import { req, UA } from './http'
import type { LyricDoc } from './types'

/**
 * QQ 音乐（v2.10.134，v2.10.198 换搜索接口）
 *
 * 登录沿用内嵌官方登录窗（Folia 用的是 ptlogin2 + OAuth + MQTT 一整套，
 * 复现成本极高，这里不假装复刻它）；歌词走它的公开上游接口：
 *
 *  - 搜索：曲库优先使用 client_search_cp，歌词优先使用 musicu，空结果或异常时切换。
 *  - 歌词：GET c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=&format=json&nobase64=1
 *      lyric 字段是 UTF-8 文本的 base64（由 atob+TextDecoder 解码），trans 是翻译
 */

const HEAD: Record<string, string> = {
  Referer: 'https://y.qq.com/portal/player.html',
  Origin: 'https://y.qq.com',
  'User-Agent': UA
}

const MUSICU = 'https://u.y.qq.com/cgi-bin/musicu.fcg'

export interface QqSongHit {
  songmid: string
  title: string
  artist: string
  /** 秒；拿不到为 null */
  durationSec: number | null
}

const unwrap = (text: string): string => {
  const t = text.trim()
  const m = /^[A-Za-z_$][\w$.]*\(([\s\S]*)\)\s*;?\s*$/.exec(t)
  return m?.[1] ?? t
}

const toJson = (text: string): unknown => {
  try {
    return JSON.parse(unwrap(text)) as unknown
  } catch {
    return null
  }
}

interface MusicuSong {
  mid?: string
  songmid?: string
  songname?: string
  name?: string
  title?: string
  interval?: number
  singer?: { name?: string }[]
}

async function searchMusicu(keyword: string, limit: number, timeout: number): Promise<MusicuSong[]> {
  const data = JSON.stringify({
    comm: { cv: 4747474, ct: 24, format: 'json', platform: 'yqq.json', uin: '0' },
    req_1: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicDesktop',
      param: { num_per_page: limit, page_num: 1, search_type: 0, query: keyword, grp: 1 }
    }
  })
  const r = await req(`${MUSICU}?format=json&data=${encodeURIComponent(data)}`, {
    headers: HEAD,
    timeout
  })
  const body = r.json as
    | { req_1?: { code?: number; data?: { body?: { song?: { list?: MusicuSong[] } } } }; code?: number }
    | null
  const list = body?.req_1?.data?.body?.song?.list
  if (r.status !== 200 || Number(body?.code) || Number(body?.req_1?.code) || !Array.isArray(list)) {
    throw new Error(`QQ 音乐搜索暂不可用（${body?.code || body?.req_1?.code || r.status}）`)
  }
  return list.filter(Boolean)
}

export async function searchCatalog(keyword: string, limit = 20, forLyrics = false): Promise<MusicuSong[]> {
  const primary = forLyrics ? searchMusicu : searchLegacy
  const fallback = forLyrics ? searchLegacy : searchMusicu
  const list = await primary(keyword, limit, forLyrics ? 1200 : 4000).catch(() => null)
  if (list?.length) return list
  try {
    return await fallback(keyword, limit, forLyrics ? 900 : 4000)
  } catch (error) {
    if (list || forLyrics) return []
    throw error
  }
}

export async function searchSongList(keyword: string, limit = 10): Promise<QqSongHit[]> {
  const list = await searchCatalog(keyword, limit, true)
  return list
    .map((s) => ({
      songmid: String(s.mid ?? s.songmid ?? ''),
      title: String(s.name || s.title || s.songname || ''),
      artist: (s.singer ?? []).map((x) => String(x.name ?? '')).filter(Boolean).join(' / '),
      durationSec: typeof s.interval === 'number' && s.interval > 0 ? s.interval : null
    }))
    .filter((s) => s.songmid && s.title)
}

async function searchLegacy(keyword: string, limit: number, timeout: number): Promise<MusicuSong[]> {
  const url =
    'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&n=' +
    `${limit}&p=1&t=0&cr=1&g_tk=5381&uin=0&w=${encodeURIComponent(keyword)}`
  const r = await req(url, { headers: HEAD, timeout })
  const body = toJson(r.text) as { code?: number; data?: { song?: { list?: MusicuSong[] } } } | null
  const list = body?.data?.song?.list
  if (r.status !== 200 || Number(body?.code) || !Array.isArray(list)) throw new Error('QQ 音乐搜索暂不可用')
  return list.filter(Boolean)
}

/** 只要第一条（平台曲库「抓歌词」用） */
export async function searchSong(keyword: string): Promise<QqSongHit | null> {
  const list = await searchSongList(keyword, 5)
  return list[0] ?? null
}

const decodeLyric = (raw = ''): string => {
  let text = raw.trim()
  if (/^[A-Za-z0-9+/\s]+={0,2}$/.test(text)) {
    const decoded = Buffer.from(text, 'base64').toString('utf8').trim()
    if (decoded.startsWith('[') || decoded.startsWith('&#91;')) text = decoded
  }
  return text.replace(/&#(10|13|39|91|93);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
}

export async function lyricDoc(songmid: string): Promise<LyricDoc> {
  const url =
    'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg' +
    `?songmid=${encodeURIComponent(songmid)}&format=json&outCharset=utf-8&pcachetime=${Date.now()}` +
    '&g_tk=5381&loginUin=0&hostUin=0&platform=yqq&needNewCode=0&nobase64=1'
  /* v2.10.198：这条以前吃默认 15s 超时，接口抽风时一首歌就卡 15 秒，收到 4s */
  const r = await req(url, { headers: HEAD, timeout: 4000 })
  const body = toJson(r.text) as { lyric?: string; trans?: string; code?: number } | null
  if (!body?.lyric) throw new Error(`QQ 音乐没返回歌词（code ${body?.code ?? '—'}）`)
  const lrc = decodeLyric(body.lyric)
  const trans = decodeLyric(body.trans)
  return { format: 'lrc', lrc, translation: trans }
}
