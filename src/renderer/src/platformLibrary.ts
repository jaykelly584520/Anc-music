import type { Album, Artist, AudioSpec, Paged, Playlist, Track } from './types'

import { validClipStart } from './platformPlayback.ts'
/**
 * 平台曲库适配层（v2.10.137）
 *
 * 主进程已经把各平台的真实接口做成 IPC（platforms:lib-*），这里只做两件事：
 *  1. 把平台曲目/专辑/歌单映射成本项目页面认的 Track / Album / Playlist；
 *  2. 用 guid 前缀记住「这条数据属于哪个平台、原始 id 是多少」，播放和详情页据此回查。
 *
 * guid 约定：pl:<platform>:t:<id> / a:<albumId> / p:<playlistId>
 * 有了它，页面代码完全不用改，只要 api 层按来源分派即可。
 */

export type PlatformSource =
  | 'fnos'
  | 'netease'
  | 'kugou'
  | 'qq'
  | 'apple'
  | 'spotify'
  /** 汽水音乐：主进程的平台 id 是 qishui（不是旧名 soda） */
  | 'qishui'
  | (typeof SELF_HOSTED)[number]

/** 自建服务器：直链是同局域网/内网地址，且不带 CORS 头，播放要经本地代理转一手 */
export const SELF_HOSTED = ['navidrome', 'emby', 'jellyfin'] as const

export const isSelfHosted = (id: string): boolean => SELF_HOSTED.some(server => server === id)

export const PL_PREFIX = 'pl:'

export interface PlatformAudio {
  format?: string
  codec?: string
  bitrate?: number
  sampleRate?: number
  bitDepth?: number
  channels?: number
  preview?: boolean
  fullDurationMs?: number
  clipStartMs?: number
  catalogOnly?: boolean
}

export function platformSpec(data: PlatformAudio, stream = false): AudioSpec {
  const positive = (v?: number): number | undefined => v && Number.isFinite(v) && v > 0 ? v : undefined
  return {
    stream, format: data.format, codec: data.codec, bitRate: positive(data.bitrate),
    bitDepth: positive(data.bitDepth), channels: positive(data.channels), sampleRate: positive(data.sampleRate),
    preview: data.preview, fullDurationMs: positive(data.fullDurationMs), catalogOnly: !stream && data.catalogOnly,
    ...(data.preview && validClipStart(data.clipStartMs, data.fullDurationMs) && { clipStartMs: data.clipStartMs })
  }
}

interface LibTrack extends PlatformAudio {
  id: string
  platform: string
  title: string
  artist: string
  artistRefs?: { name: string; id?: string }[]
  album: string
  albumId?: string
  duration: number
  cover: string
  quality?: string
}

interface LibAlbum {
  id: string
  platform: string
  name: string
  artist: string
  cover: string
  year?: number
  count?: number
}

interface LibPlaylist {
  id: string
  platform: string
  name: string
  cover: string
  count?: number
  creator?: string
  radioGroup?: string
  isLiked?: boolean
}

interface CatalogStatus {
  trackError?: string
  albumError?: string
  catalogNote?: string
}

type CatalogPage = CatalogStatus & { tracks: Paged<Track>; albums: Paged<Album>; playlists: Paged<Playlist> }

interface LibHome extends CatalogStatus {
  songs: LibTrack[]
  playlists: LibPlaylist[]
  albums: LibAlbum[]
}

interface LibSearch extends CatalogStatus {
  tracks: LibTrack[]
  albums: LibAlbum[]
  playlists: LibPlaylist[]
}

type Reply<T> = { ok: true; data: T } | { ok: false; code: number; msg: string }

async function unwrap<T>(p: Promise<Reply<T>>): Promise<T> {
  const r = await p
  if (!r || r.ok !== true) throw new Error(r && 'msg' in r ? r.msg : '平台接口没有响应')
  return r.data
}

export function guidOf(platform: string, kind: 't' | 'a' | 'p' | 'r', id: string): string {
  return `${PL_PREFIX}${platform}:${kind}:${id}`
}

export function parseGuid(guid: string): { platform: string; kind: string; id: string } | null {
  if (!guid.startsWith(PL_PREFIX)) return null
  const parts = guid.slice(PL_PREFIX.length).split(':')
  if (parts.length < 3) return null
  return { platform: parts[0], kind: parts[1], id: parts.slice(2).join(':') }
}

export const isPlatformGuid = (guid: string): boolean => guid.startsWith(PL_PREFIX)

const splitArtist = (s: string): { guid: string; name: string }[] =>
  s
    .split(/\s*\/\s*/)
    .filter(Boolean)
    .map((name, i) => ({ guid: `pl-ar-${i}-${name}`, name }))

/** 平台曲 → 本项目 Track。coverId 直接塞远程地址，coverUrl() 会原样放行。 */
export function toTrack(t: LibTrack): Track {
  const albumGuid = t.albumId ? guidOf(t.platform, 'a', t.albumId) : ''
  return {
    guid: guidOf(t.platform, 't', t.id),
    title: t.title,
    artists: t.artistRefs?.length ? t.artistRefs.map((a, index) => ({
      name: a.name, guid: a.id ? guidOf(t.platform, 'r', a.id) : 'pl-ar-' + index + '-' + a.name
    })) : splitArtist(t.artist),
    album: t.album
      ? ({ guid: albumGuid, name: t.album, coverId: t.cover } as Album)
      : undefined,
    coverId: t.cover || undefined,
    /** 毫秒，trackDuration() 认得 > 100000 的数；短曲（如 Apple 30 秒试听）先降到同口径的秒，否则会被当秒放大成 8:20:00 */
    duration: t.duration > 100000 ? t.duration : Math.round(t.duration / 1000),
    sourcePlatform: t.platform,
    audioSpec: platformSpec(t),
    platformId: t.id,
    onlineOnly: true,
    ...(t.quality ? { tag: t.quality } : {})
  } as Track
}

export function toAlbum(a: LibAlbum): Album {
  return {
    guid: guidOf(a.platform, 'a', a.id),
    name: a.name,
    artists: splitArtist(a.artist),
    coverId: a.cover || undefined,
    trackCount: a.count,
    year: a.year,
    sourcePlatform: a.platform,
    platformId: a.id
  } as Album
}

export function toPlaylist(p: LibPlaylist): Playlist {
  return {
    guid: guidOf(p.platform, 'p', p.id),
    name: p.name,
    coverId: p.cover || undefined,
    trackCount: p.count,
    ...(p.radioGroup ? { radioGroup: p.radioGroup } : {}),
    ...(p.isLiked ? { isLiked: true } : {}),
    description: p.creator ? `by ${p.creator}` : undefined,
    sourcePlatform: p.platform,
    platformId: p.id
  } as Playlist
}
type AppleGroup = 'personal' | 'editorial'
export async function appleLists(section:AppleGroup, region:'cn'|'tw'): Promise<Playlist[]> {
  const result = await unwrap(window.fn.platforms.appleLists(region,section)) as {playlists:LibPlaylist[]}
  return result.playlists.map(list=>toPlaylist({...list, id:section+':'+list.id}))
}

// Detail and play-all request the same song list. Share only a pending request,
// never store an account's private collection in a global catalogue cache.
const applePending = new Map<string,Promise<{detail:Playlist; songs:Paged<Track>}>>()
export function appleCollection(guid:string, region:'cn'|'tw') {
  const key = region + ':' + guid
  const hit = applePending.get(key)
  if (hit) return hit
  const match = /^pl:apple:p:(personal|editorial):((?:p|pl)\.[\w-]+)$/.exec(guid)
  if (!match) throw new Error('Apple Music 歌单编号无效')
  const job = unwrap(window.fn.platforms.appleLists(region,match[1] as AppleGroup,match[2])).then(value=>{
    const record = value as {name:string; cover:string; tracks:LibTrack[]}
    const list = record.tracks.map(toTrack)
    if (!list.length) throw new Error('此歌单没有可在 Anc 中读取的曲目')
    const detail = {guid, name:record.name || 'Apple Music 歌单', coverId:record.cover || list[0].coverId,
      sourcePlatform:'apple', trackCount:list.length} as Playlist
    return {detail, songs:page(list,list.length)}
  }).finally(()=>applePending.delete(key))
  applePending.set(key,job)
  return job
}

const artists = new Map<string, Promise<{ artist: Artist; songs: Paged<Track> }>>()
export function platformArtist(guid: string) {
  const p = parseGuid(guid)
  if (!p || p.platform !== 'qishui' || p.kind !== 'r') return Promise.reject(new Error('该艺人暂无平台页面'))
  const cached = artists.get(guid)
  if (cached) return cached
  const pending = unwrap(window.fn.platforms.libArtist(p.platform, p.id)).then(data => {
    const result = data as { name: string; cover: string; tracks: LibTrack[] }
    const tracks = result.tracks.map(toTrack)
    return { artist: { guid, name: result.name || tracks.flatMap(s => s.artists ?? []).find(a => a.guid === guid)?.name || '汽水艺人',
      coverId: result.cover || tracks[0]?.coverId, trackCount: tracks.length }, songs: page(tracks) }
  }).finally(() => { artists.delete(guid) })
  artists.set(guid, pending)
  return pending
}

const page = <T>(list: T[], total = list.length): Paged<T> => ({ list, total })

// 首页只取预览，用户进入“全部”时才请求个人服务器的完整目录。
export const serverCatalog = {
  songs: async (id: PlatformSource) => (await unwrap<LibTrack[]>(window.fn.platforms.serverCatalog(id, 'songs'))).map(toTrack),
  albums: async (id: PlatformSource) => (await unwrap<LibAlbum[]>(window.fn.platforms.serverCatalog(id, 'albums'))).map(toAlbum),
  playlists: async (id: PlatformSource) => (await unwrap<LibPlaylist[]>(window.fn.platforms.serverCatalog(id, 'playlists'))).map(toPlaylist)
}

export const platformLibrary = {
  sodaRadio: async (station: import('../../shared/sodaRadio').SodaStation): Promise<Track[]> => {
    const rows = await unwrap(window.fn.platforms.sodaRadio(station)) as LibTrack[]
    return rows.map(toTrack)
  },

  home: async (id: PlatformSource, region?: 'cn' | 'tw', part?: 'songs' | 'albums'): Promise<CatalogPage> => {
    const data = await unwrap(id === 'apple' ? window.fn.platforms.libHome(id, region, part) : window.fn.platforms.libHome(id, region))
    const h = data as unknown as LibHome
    return {
      trackError: h.trackError, albumError: h.albumError,
      tracks: page((h.songs ?? []).map(toTrack), (h.songs ?? []).length),
      albums: page((h.albums ?? []).map(toAlbum), (h.albums ?? []).length),
      playlists: page((h.playlists ?? []).map(toPlaylist), (h.playlists ?? []).length)
    }
  },

  search: async (
    id: PlatformSource,
    kw: string,
    region?: 'cn' | 'tw'
  ): Promise<CatalogPage> => {
    const data = await unwrap(region ? window.fn.platforms.libSearch(id, kw, region) : window.fn.platforms.libSearch(id, kw))
    const s = data as unknown as LibSearch
    return {
      trackError: s.trackError, albumError: s.albumError, catalogNote: s.catalogNote,
      tracks: page((s.tracks ?? []).map(toTrack), (s.tracks ?? []).length),
      albums: page((s.albums ?? []).map(toAlbum), (s.albums ?? []).length),
      playlists: page((s.playlists ?? []).map(toPlaylist), (s.playlists ?? []).length)
    }
  },

  playlistTracks: async (id: PlatformSource, pid: string): Promise<Paged<Track>> => {
    const data = await unwrap(window.fn.platforms.libPlaylistTracks(id, pid))
    const r = data as unknown as { name: string; tracks: LibTrack[] }
    return page((r.tracks ?? []).map(toTrack), (r.tracks ?? []).length)
  },

  albumTracks: async (id: PlatformSource, aid: string, region?: 'cn' | 'tw'): Promise<Paged<Track>> => {
    const data = await unwrap(window.fn.platforms.libAlbumTracks(id, aid, region))
    const r = data as unknown as { name: string; tracks: LibTrack[] }
    return page((r.tracks ?? []).map(toTrack), (r.tracks ?? []).length)
  },

  stream: async (id: PlatformSource, trackId: string, requestId: number) => {
    const data = await unwrap(window.fn.platforms.libStream(id, trackId, requestId))
    const r = data as PlatformAudio & { url: string }
    if (!r?.url) throw new Error('平台没有返回可播放的地址')
    return { url: r.url, spec: platformSpec(r, true) }
  }
}
