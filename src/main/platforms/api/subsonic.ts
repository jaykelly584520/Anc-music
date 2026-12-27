import { createHash, randomBytes } from 'node:crypto'
import { req, UA } from './http'
import type { LibAlbum, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'
import type { PlatformId } from '../types'
import type { ServerConfig } from './servers'

/** Navidrome 的 Subsonic REST 适配器。旧服务器缺少 search3 时回落到 search2。 */

type Obj = Record<string, unknown>
const dict = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

const CLIENT = 'Anc-music'
const API_VER = '1.16.1'

const qs = (o: Record<string, string | number | undefined>): string =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')

const auth = (cfg: ServerConfig): Record<string, string> => {
  const salt = randomBytes(5).toString('hex')
  const t = createHash('md5').update(`${cfg.password}${salt}`).digest('hex')
  return { u: cfg.username, s: salt, t, v: API_VER, c: CLIENT, f: 'json' }
}

export function subsonicUrl(
  cfg: ServerConfig,
  view: string,
  extra: Record<string, string | number | undefined> = {}
): string {
  return `${cfg.baseUrl}/rest/${view}.view?${qs({ ...auth(cfg), ...extra })}`
}

async function call(
  cfg: ServerConfig,
  view: string,
  extra: Record<string, string | number | undefined> = {}
): Promise<Obj> {
  const url = subsonicUrl(cfg, view, extra)
  const r = await req(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    timeout: view.startsWith('getLyrics') ? 3500 : 12000
  })
  const root = dict(dict(r.json)['subsonic-response'])
  if (!root || !root.status) {
    throw new Error(
      `不是 Subsonic 接口（HTTP ${r.status}）：地址要填服务器根路径，例如 http://192.168.1.5:4533`
    )
  }
  if (str(root.status) !== 'ok') {
    const err = dict(root.error)
    const code = num(err.code)
    throw new Error(
      `${str(err.message) || '服务器拒绝了请求'}${code ? `（Subsonic 错误码 ${code}）` : ''}`
    )
  }
  return root
}

function audioInfo(song: Obj, playback = false) {
  const suffix = str(song.transcodedSuffix).trim()
  const mime = str(song.transcodedContentType).trim()
  const transcoded = playback && Boolean(suffix || mime)
  const type = transcoded ? mime : str(song.contentType)
  const fallback = /^audio\/(?:x-)?([\w.+-]+)/i.exec(type)?.[1] ?? ''
  const format = ((transcoded ? suffix : str(song.suffix).trim()) || fallback).toLowerCase()
  // 转码后服务端未给出的实际参数不能从源文件推断，即使输出扩展名不变。
  if (transcoded) return { format }
  const positive = (value: unknown) => {
    const n = num(value)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  const kbps = positive(song.bitRate)
  return {
    format,
    codec: str(song.codec).trim().toLowerCase() || undefined,
    bitrate: kbps ? Math.round(kbps * 1000) : undefined,
    sampleRate: positive(song.samplingRate),
    bitDepth: positive(song.bitDepth)
  }
}

function toTrack(cfg: ServerConfig, platform: PlatformId, raw: unknown): LibTrack | null {
  const o = dict(raw)
  const id = str(o.id)
  if (!id) return null
  const coverArt = str(o.coverArt)
  const albumId = str(o.albumId)
  return {
    id,
    platform,
    title: str(o.title) || '未命名',
    artist: str(o.artist) || str(o.displayArtist),
    album: str(o.album),
    albumId: albumId || undefined,
    duration: Math.round(num(o.duration) * 1000),
    ...audioInfo(o),
    cover: coverArt ? subsonicUrl(cfg, 'getCoverArt', { id: coverArt, size: 400 }) : ''
  }
}

function toAlbum(cfg: ServerConfig, platform: PlatformId, raw: unknown): LibAlbum | null {
  const o = dict(raw)
  const id = str(o.id)
  if (!id) return null
  const coverArt = str(o.coverArt)
  return {
    id,
    platform,
    name: str(o.name) || str(o.title) || str(o.album) || '未命名专辑',
    artist: str(o.artist),
    cover: coverArt ? subsonicUrl(cfg, 'getCoverArt', { id: coverArt, size: 400 }) : '',
    year: num(o.year) || undefined,
    count: num(o.songCount) || undefined
  }
}

function toPlaylist(cfg: ServerConfig, platform: PlatformId, raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = str(o.id)
  if (!id) return null
  return {
    id,
    platform,
    name: str(o.name) || '未命名歌单',
    cover: str(o.coverArt) ? subsonicUrl(cfg, 'getCoverArt', { id: str(o.coverArt), size: 400 }) : '',
    count: num(o.songCount) || undefined,
    creator: str(o.owner) || str(o.username) || undefined
  }
}

const songList = (node: Obj): unknown[] => arr(node.song)
const albumList = (node: Obj): unknown[] => arr(node.album)

export async function subsonicFavorites(cfg: ServerConfig, platform: PlatformId) {
  const root = await call(cfg, 'getStarred2')
  if (!root.starred2 || typeof root.starred2 !== 'object') throw new Error('服务器没有返回星标列表')
  const songs = songList(dict(root.starred2))
  const tracks = songs.map(row => toTrack(cfg, platform, row)).filter((t): t is LibTrack => !!t)
  if (songs.length !== tracks.length) throw new Error('服务器返回的星标曲目无法读取')
  return { tracks, total: songs.length }
}

export async function subsonicSetFavorite(cfg: ServerConfig, id: string, liked: boolean) {
  await call(cfg, liked ? 'star' : 'unstar', {id})
}

/* 首页保留歌曲请求错误，专辑和歌单为可选项。 */

export async function subsonicSearch(
  cfg: ServerConfig,
  platform: PlatformId,
  kw: string
): Promise<LibSearch> {
  let root: Obj
  let resultKey = 'searchResult3'
  try {
    root = await call(cfg, 'search3', {
      query: kw,
      songCount: 30,
      albumCount: 12,
      artistCount: 0
    })
  } catch {
    root = await call(cfg, 'search2', { query: kw, songCount: 30, albumCount: 12 })
    resultKey = 'searchResult2'
  }
  const result = dict(root[resultKey])
  return {
    tracks: songList(result)
      .map((s) => toTrack(cfg, platform, s))
      .filter((t): t is LibTrack => Boolean(t)),
    albums: albumList(result)
      .map((a) => toAlbum(cfg, platform, a))
      .filter((a): a is LibAlbum => Boolean(a)),
    playlists: []
  }
}

export async function subsonicHome(cfg: ServerConfig, platform: PlatformId): Promise<LibHome> {
  const songsP = call(cfg, 'getRandomSongs', { size: 18 })
    .then((root) =>
      songList(dict(root.randomSongs))
        .map((s) => toTrack(cfg, platform, s))
        .filter((t): t is LibTrack => Boolean(t))
    )
  const albumsP = call(cfg, 'getAlbumList2', { type: 'newest', size: 12, offset: 0 })
    .then((root) =>
      albumList(dict(root.albumList2))
        .map((a) => toAlbum(cfg, platform, a))
        .filter((a): a is LibAlbum => Boolean(a))
    )
    .catch(() => [] as LibAlbum[])
  const playlistsP = call(cfg, 'getPlaylists')
    .then((root) =>
      arr(dict(root.playlists).playlist)
        .map((p) => toPlaylist(cfg, platform, p))
        .filter((p): p is LibPlaylist => Boolean(p))
    )
    .catch(() => [] as LibPlaylist[])
  const [songs, albums, playlists] = await Promise.all([songsP, albumsP, playlistsP])
  return { songs, albums, playlists }
}

const PAGE_SIZE = 500
const MAX_PAGES = 200

async function catalogPages<T extends { id: string }>(
  fetchPage: (offset: number) => Promise<unknown[]>,
  convert: (raw: unknown) => T | null
): Promise<T[]> {
  const results: T[] = []
  const seen = new Set<string>()
  let offset = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await fetchPage(offset)
    const previous = results.length
    for (const raw of rows) {
      const item = convert(raw)
      if (!item || seen.has(item.id)) continue
      seen.add(item.id)
      results.push(item)
    }
    // 服务端可自行缩小页长，短页也按原始行数前进，空页或重复页才结束。
    if (results.length === previous) return results
    offset += rows.length
  }
  throw new Error('媒体列表分页超出上限，请缩小曲库范围后重试')
}

export async function subsonicCatalog(
  cfg: ServerConfig,
  platform: PlatformId,
  kind: 'songs' | 'albums' | 'playlists'
): Promise<LibTrack[] | LibAlbum[] | LibPlaylist[]> {
  if (kind === 'songs') {
    let legacy = false
    return catalogPages(async songOffset => {
      // Navidrome 的空查询可直接同步全部歌曲，避免逐张专辑请求详情。
      const params = { query: '""', artistCount: 0, albumCount: 0, songCount: PAGE_SIZE, songOffset }
      if (!legacy) {
        try {
          const root = await call(cfg, 'search3', params)
          return songList(dict(root.searchResult3))
        } catch (error) {
          if (songOffset || !(error instanceof Error) || !/HTTP 404|错误码 (?:20|30|70)）/.test(error.message)) throw error
          legacy = true
        }
      }
      const root = await call(cfg, 'search2', params)
      return songList(dict(root.searchResult2))
    }, row => toTrack(cfg, platform, row))
  }
  if (kind === 'albums') {
    return catalogPages(async offset => {
      const result = await call(cfg, 'getAlbumList2', { type: 'alphabeticalByName', size: PAGE_SIZE, offset })
      return albumList(dict(result.albumList2))
    }, row => toAlbum(cfg, platform, row))
  }
  // getPlaylists 一次返回全部歌单，不支持 offset。
  const result = await call(cfg, 'getPlaylists')
  const playlists = new Map<string, LibPlaylist>()
  for (const row of arr(dict(result.playlists).playlist)) {
    const item = toPlaylist(cfg, platform, row)
    if (item && !playlists.has(item.id)) playlists.set(item.id, item)
  }
  return [...playlists.values()]
}

export async function subsonicAlbumTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  albumId: string
): Promise<{ name: string; tracks: LibTrack[] }> {
  const root = await call(cfg, 'getAlbum', { id: albumId })
  const album = dict(root.album)
  return {
    name: str(album.name) || '专辑',
    tracks: songList(album)
      .map((s) => toTrack(cfg, platform, s))
      .filter((t): t is LibTrack => Boolean(t))
  }
}

export async function subsonicAlbumMeta(
  cfg: ServerConfig,
  albumId: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const root = await call(cfg, 'getAlbum', { id: albumId })
  const album = dict(root.album)
  const coverArt = str(album.coverArt)
  return {
    name: str(album.name) || '专辑',
    cover: coverArt ? subsonicUrl(cfg, 'getCoverArt', { id: coverArt, size: 640 }) : '',
    count: songList(album).length,
    artist: str(album.artist) || undefined,
    year: num(album.year) || undefined
  }
}

export async function subsonicPlaylistTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  pid: string
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const root = await call(cfg, 'getPlaylist', { id: pid })
  const pl = dict(root.playlist)
  return {
    name: str(pl.name) || '歌单',
    tracks: arr(pl.entry)
      .map((s) => toTrack(cfg, platform, s))
      .filter((t): t is LibTrack => Boolean(t))
  }
}

export async function subsonicPlaylistMeta(
  cfg: ServerConfig,
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const root = await call(cfg, 'getPlaylist', { id: pid })
  const pl = dict(root.playlist)
  return {
    name: str(pl.name) || '歌单',
    cover: str(pl.coverArt) ? subsonicUrl(cfg, 'getCoverArt', { id: str(pl.coverArt), size: 640 }) : '',
    count: arr(pl.entry).length,
    creator: str(pl.owner) || undefined
  }
}

export async function subsonicLyrics(cfg: ServerConfig, trackId: string) {
  try {
    const root = await call(cfg, 'getLyricsBySongId', { id: trackId })
    const tracks = arr(dict(root.lyricsList).structuredLyrics).map(dict)
    const ranked = tracks.sort((a, b) => Number(!!a.kind && a.kind !== 'main') - Number(!!b.kind && b.kind !== 'main'))
    for (const track of ranked) {
      if (track.synced !== true) continue
      const lines = arr(track.line).map(dict)
        .filter(line => typeof line.start === 'number' && Number.isFinite(line.start) && str(line.value).trim())
        // OpenSubsonic 的正 offset 表示歌词提前，时间单位为毫秒。
        .map(line => ({ start: num(line.start) - num(track.offset), text: str(line.value) }))
      if (lines.length) return lines
    }
    return ''
  } catch (error) {
    // 旧版 Subsonic 不支持按 ID 查询，使用同一台服务器的歌手和标题查询。
    if (!(error instanceof Error) || !/HTTP 404|错误码 (?:0|20|30|70)）/.test(error.message)) throw error
    const song = dict((await call(cfg, 'getSong', { id: trackId })).song)
    const artist = str(song.artist)
    const title = str(song.title)
    if (!artist || !title) return ''
    const root = await call(cfg, 'getLyrics', { artist, title })
    return str(dict(root.lyrics).value)
  }
}

export async function subsonicStream(cfg: ServerConfig, trackId: string): Promise<LibStream> {
  let song: Obj = {}
  try {
    const root = await call(cfg, 'getSong', { id: trackId })
    song = dict(root.song)
  } catch {
    /* 拿不到元信息不影响出声 */
  }
  return {
    url: subsonicUrl(cfg, 'stream', { id: trackId }),
    ...audioInfo(song, true),
    duration: Math.round(num(song.duration) * 1000) || undefined
  }
}

/** 设置页「测试连接」：ping 走通 + 专辑列表能数出条数，才算真的连上 */
export async function subsonicTest(cfg: ServerConfig): Promise<{ name: string; detail: string }> {
  await call(cfg, 'ping')
  const root = await call(cfg, 'getAlbumList2', { type: 'newest', size: 3, offset: 0 })
  const albums = albumList(dict(root.albumList2))
  return {
    name: cfg.username || '服务器账号',
    detail: albums.length ? `已连上，最近专辑拿到 ${albums.length} 张` : '已连上，但专辑列表是空的（服务器可能还没扫描媒体库）'
  }
}
