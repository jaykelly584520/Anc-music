import * as kugou from './kugou'
import { qishui } from './qishui'
import * as netease from './netease'
import * as qq from './qq'
import type { ApiSessions } from './sessions'
import { parseKrc, parseLrc } from './lyric'
import type { LyricLine, LyricResult, QrState, QrStart } from './types'
import type { PlatformId } from '../types'

// 汽水使用 Folium 模组的抖音扫码授权，会话单独保存在主进程。
export const QR_PLATFORMS: PlatformId[] = ['netease', 'kugou', 'qishui']
export const LYRIC_PLATFORMS: PlatformId[] = ['netease', 'kugou', 'qq', 'qishui']

let sessions: ApiSessions | null = null

export function initApi(s: ApiSessions): void {
  sessions = s
  const dev = s.get('kugou:device')
  if (dev) kugou.setDevice(dev)
  else s.set('kugou:device', kugou.deviceMid())
}

const need = (): ApiSessions => {
  if (!sessions) throw new Error('接口层还没初始化')
  return sessions
}

export async function qrStart(id: PlatformId): Promise<QrStart> {
  if (id === 'qishui') return qishui().qrStart()
  if (id === 'netease') return netease.qrStart()
  if (id === 'kugou') {
    const start = await kugou.qrStart()
    need().set('kugou:device', kugou.deviceMid())
    return start
  }
  throw new Error('这个平台不支持扫码接口')
}

export async function qrPoll(id: PlatformId, key: string): Promise<QrState> {
  if (id === 'qishui') return qishui().qrPoll(key)
  if (!QR_PLATFORMS.includes(id)) throw new Error('当前平台不支持扫码')
  const st = id === 'netease' ? await netease.qrPoll(key) : await kugou.qrPoll(key)
  if (st.state === 'ok' && st.cookie) {
    const s = need()
    s.set(id, st.cookie)
    if (id === 'netease') {
      try {
        const p = await netease.profile(st.cookie)
        st.account = p.account
        st.avatar = p.avatar
        st.detail = p.detail
      } catch {
        /* 账号信息拿不到也保留登录态 */
      }
    }
  }
  return st
}

export async function profileOf(id: PlatformId): Promise<{ account: string; avatar?: string; detail: string } | null> {
  if (id === 'qishui') return qishui().profile()
  const s = need()
  const cookie = s.get(id)
  if (!cookie) return null
  if (id === 'netease') return netease.profile(cookie)
  if (id === 'kugou') {
    const uid = /userid=(\d+)/.exec(cookie)?.[1] ?? ''
    return { account: `酷狗账号 ${uid}`, detail: `酷狗 · ID ${uid || '—'}（扫码登录）` }
  }
  return null
}

// IPC 中行、字均为绝对毫秒，duration 也是毫秒。只有渲染端才换成秒。
const usableLine = (line: LyricLine): boolean =>
  Number.isFinite(line.time) && Boolean(line.text.trim()) &&
  !/^(?:纯音乐[，, ]*请欣赏|暂无歌词|该歌曲暂无歌词|此歌曲暂无歌词|此歌曲为没有填词的纯音乐)[。！! ]*$/i.test(line.text.trim())

export async function lyric(id: PlatformId, query: string, trackId?: string): Promise<LyricResult> {
  const s = need()
  const cookie = s.get(id)
  const q = query.trim()
  const exactId = trackId?.trim()
  if (trackId !== undefined && !exactId) throw new Error('歌曲 ID 为空')
  if (!q && !exactId) throw new Error('先给个歌名再抓歌词')
  if (id === 'qishui') return qishui().lyrics(q, exactId)
  if (id === 'netease') {
    if (exactId && (!/^[1-9]\d*$/.test(exactId) || !Number.isSafeInteger(Number(exactId)))) throw new Error('网易云歌曲 ID 无效')
    const song = exactId ? { id: Number(exactId), name: q, artist: '' } : await netease.searchSong(q, cookie)
    if (!song) throw new Error(`网易云搜不到「${q}」`)
    const doc = await netease.lyricDoc(song.id, cookie)
    const lines = parseLrc(doc.lrc, doc.translation).filter(usableLine)
    if (!lines.length) throw new Error('网易云没有可用的同步歌词')
    return {
      platform: 'netease',
      query: q,
      title: song.name,
      artist: song.artist,
      format: 'lrc',
      lineCount: lines.length,
      wordLevel: false,
      hasTranslation: lines.some((line) => Boolean(line.translation)),
      lines
    }
  }

  if (id === 'kugou') {
    if (exactId && !/^[a-f0-9]{32}$/i.test(exactId)) throw new Error('酷狗歌曲哈希无效')
    const list = await kugou.searchLyric(q, exactId)
    if (list.length === 0) throw new Error(`酷狗搜不到「${q}」的歌词`)
    // 酷狗歌词库里很多词条头部带「此歌曲由××APP制作」的推广行，正文仍是真歌词：
    // 逐条下载、剔掉推广行，选行数最多的一条，避免选中只有几句的伪词条。
    // v2.10.198：改成并行拉（以前 5 条串行，最坏 5 × 5s），取行数最多的那条
    const PROMO = /此歌曲由|未音APP|音乐创作如此简单|下载酷狗|酷狗音乐APP/i
    const docs = await Promise.allSettled(
      list.slice(0, 5).map(async (c) => {
        const doc = await kugou.lyricDoc(c.id, c.accesskey)
        const format: 'krc' | 'lrc' = doc.format === 'krc' || /^\[\d+,\d+\]<\d+,\d+,\d+>/m.test(doc.lrc)
          ? 'krc' : 'lrc'
        const parsed = format === 'krc' ? parseKrc(doc.lrc) : parseLrc(doc.lrc)
        const lines = parsed.filter((l) => !PROMO.test(l.text) && usableLine(l))
        return lines.length ? { title: c.title || q, artist: c.artist || '', format, lines } : null
      })
    )
    let best: { title: string; artist: string; format: 'krc' | 'lrc'; lines: LyricLine[] } | null = null
    for (const d of docs) {
      if (d.status !== 'fulfilled' || !d.value) continue
      if (!best || d.value.lines.length > best.lines.length) best = d.value
      if (exactId) break // 精确匹配时优先使用平台排在首位的可用版本，避免被行数更多的翻唱替代。
    }
    if (!best) throw new Error(`酷狗没有「${q}」的可用歌词`)
    return {
      platform: 'kugou',
      query: q,
      title: best.title,
      artist: best.artist,
      format: best.format,
      lineCount: best.lines.length,
      wordLevel: best.format === 'krc' && best.lines.some((l) => Boolean(l.words)),
      hasTranslation: false,
      lines: best.lines
    }
  }

  if (id === 'qq') {
    if (exactId && !/^[\w-]+$/.test(exactId)) throw new Error('QQ 音乐歌曲 ID 无效')
    const song = exactId ? { songmid: exactId, title: q, artist: '' } : await qq.searchSong(q)
    if (!song) throw new Error(`QQ 音乐搜不到「${q}」`)
    const doc = await qq.lyricDoc(song.songmid)
    const lines = parseLrc(doc.lrc, doc.translation).filter(usableLine)
    if (!lines.length) throw new Error('QQ 音乐没有可用的同步歌词')
    return {
      platform: 'qq',
      query: q,
      title: song.title,
      artist: song.artist,
      format: 'lrc',
      lineCount: lines.length,
      wordLevel: false,
      hasTranslation: lines.some((line) => Boolean(line.translation)),
      lines
    }
  }

  throw new Error('这个平台的歌词接口还没接（Folia 侧是它自己的 SDK）')
}

export function forget(id: PlatformId): void {
  need().clear(id)
}
