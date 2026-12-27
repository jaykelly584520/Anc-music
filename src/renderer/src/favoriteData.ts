import { isSelfHosted, parseGuid } from './platformLibrary.ts'
import { canSwitchSource } from './source.ts'
import type { Track } from './types'

/** 本机收藏只存展示信息。播放时重新取流，本地文件按编号回查当前曲库。 */
export function savedTrack(track: Track, source: string): Track | null {
  const guid = track?.guid
  if (typeof guid !== 'string' || !guid || guid.length > 1024) return null
  if (source === 'local') return guid.startsWith('local:') ? { guid, title: '' } : null
  const ref = parseGuid(guid)
  if (!ref?.id || ref.kind !== 't' || ref.platform !== source || !canSwitchSource(source) || source === 'fnos' ||
      track.sourcePlatform !== source || track.localPath || /[/?#\\]/.test(ref.id)) return null
  const clean = (s: unknown): string => typeof s === 'string' ? s.slice(0, 500) : ''
  let cover: string | undefined
  if (track.coverId?.startsWith('https://') && !isSelfHosted(source)) {
    try {
      const url = new URL(track.coverId)
      if (!url.username && !url.password) cover = url.origin + url.pathname
    } catch { /* 未提供可持久化的封面 */ }
  }
  return {
    guid, title: clean(track.title), sourcePlatform: source, platformId: ref.id, onlineOnly: true,
    artists: Array.isArray(track.artists) ? track.artists.map(a => ({ name: clean(a.name), guid: clean(a.guid) })) : [],
    album: track.album ? { name: clean(track.album.name), guid: clean(track.album.guid), coverId: cover } : undefined,
    coverId: cover, duration: Number(track.duration) || 0,
    audioSpec: { preview: track.audioSpec?.preview === true, fullDurationMs: Number(track.audioSpec?.fullDurationMs) || undefined }
  }
}

export function storedLikes(raw: string | null, source: string): Track[] {
  try {
    const rows: Track[] = JSON.parse(raw || '[]')
    if (!Array.isArray(rows)) return []
    const result = new Map<string, Track>()
    for (const row of rows) {
      const track = savedTrack(row, source)
      if (track && !result.has(track.guid)) result.set(track.guid, track)
    }
    return [...result.values()]
  } catch { return [] }
}

// 从分享链接只取歌单编号，绝不请求用户粘贴的任意地址。
export function favoritePlaylistId(platform: string, value: string): string | undefined {
  const raw = value.trim()
  const hosts: Record<string, string> = { qq: 'qq.com', kugou: 'kugou.com', netease: '163.com' }
  if (!Object.hasOwn(hosts, platform) || raw.length > 2048) return
  if (/^[1-9]\d{0,19}$/.test(raw)) return raw
  try {
    const url = new URL(raw)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        (url.hostname !== hosts[platform] && !url.hostname.endsWith('.' + hosts[platform]))) return
    const path = url.hash.startsWith('#/') ? url.hash.slice(1) : url.pathname + url.search
    const id = /\/(?:playlist(?:_detail)?|songlist|playsquare|special|play_detail_list)\/(\d+)(?:\.html)?(?:$|[/?#])/i.exec(path)?.[1]
      ?? /[?&](?:disstid|pid|specialid|playlistid)=(\d+)(?:$|[&#])/i.exec(path)?.[1]
      ?? (/\/(?:playlist|songlist|playsquare|special)(?:\.html)?\?/i.test(path) ? /[?&]id=(\d+)(?:$|&)/.exec(path)?.[1] : undefined)
    return id && /^[1-9]\d{0,19}$/.test(id) ? id : undefined
  } catch { return }
}
