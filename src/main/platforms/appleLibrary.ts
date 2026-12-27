import type { LibPlaylist, LibTrack } from './api/library'
import type { AppleTrackEvent } from '../../shared/applePanel'

export const libraryId = /^(?:p|pl)\.[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/
const clean = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, 300) : ''
function cover(v: unknown): string {
  if (typeof v !== 'string' || v.length > 1800) return ''
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      u.hostname.endsWith('.mzstatic.com') ? u.href : ''
  } catch { return '' }
}

export interface AppleLibrary {
  name: string
  cover: string
  playlists: LibPlaylist[]
  tracks: LibTrack[]
}
export function readAppleLibrary(raw: string, id: string): AppleLibrary {
  if (!raw || raw.length > 2_000_000) throw new Error('歌单内容异常，请刷新')
  const data = JSON.parse(Buffer.from(raw,'base64').toString('utf8'))
  if (data?.status === 'signin') throw new Error('请先在 Anc 内登录 Apple Music')
  if (data?.status !== 'ok' && data?.status !== 'empty') throw new Error('暂时无法读取个人歌单')
  const playlists: LibPlaylist[] = []
  const tracks: LibTrack[] = []
  const seen = new Set<string>()
  if (!id && Array.isArray(data.playlists)) for (const row of data.playlists.slice(0,500)) {
    if (!row || typeof row.id !== 'string' || !libraryId.test(row.id) || seen.has(row.id) || !clean(row.name)) continue
    seen.add(row.id)
    playlists.push({ id:row.id, platform:'apple', name:clean(row.name), cover:cover(row.cover) })
  }
  if (id && Array.isArray(data.tracks)) for (const row of data.tracks.slice(0,500)) {
    if (!row || typeof row.id !== 'string' || !/^[1-9]\d{0,18}$/.test(row.id) || !clean(row.title)) continue
    tracks.push({id:row.id, platform:'apple', title:clean(row.title), artist:clean(row.artist),
      album:'', cover:cover(row.cover), duration:30000, preview:true})
  }
  return { name:clean(data.name), cover:cover(data.cover), playlists, tracks }
}

export function readAppleTrack(line: string, request: number): AppleTrackEvent | null {
  if (line.length > 82 || !request) return null
  const match = /^track (\d+) (playing|paused|ended|signin|restricted|manual|failed)(?: (\d{1,8}) (\d{1,8}))?$/.exec(line)
  if (!match || Number(match[1]) !== request) return null
  const event: AppleTrackEvent = { request, state:match[2] as AppleTrackEvent['state'] }
  const duration = Number(match[4])
  const position = Number(match[3])
  if (duration > 0 && position <= duration) {
    event.position = position / 1000
    event.duration = duration / 1000
  }
  return event
}
