import { req, UA } from './http'
import type { LibAlbum, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'
import type { PlatformId } from '../types'
import { refreshSession, type ServerConfig } from './servers'

/**
 * Emby / Jellyfin 适配器（v2.10.194）
 *
 * 两家同一套 API（Jellyfin 是 Emby 的分叉，鉴权头、/Items、/Audio/{id}/stream 都兼容）：
 *   POST /Users/AuthenticateByName  头 X-Emby-Authorization: MediaBrowser Client=...
 *        body {Username, Pw} → {AccessToken, User:{Id,Name}}
 *   GET  /Items?...&api_key=<token>   IncludeItemTypes=Audio / MusicAlbum / Playlist
 *   GET  /Items/{albumId}/Images/Primary?maxHeight=  → 封面
 *   GET  /Audio/{id}/stream?static=true&api_key=     → 音频直出
 *
 * 本机没有 Emby / Jellyfin 实例，以下按官方接口文档写死，未在真机上点过播放。
 */

type Obj = Record<string, unknown>
const dict = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

const AUTH_HEAD =
  `MediaBrowser Client="Anc", Device="Anc Desktop", DeviceId="anc-music-desktop", Version="${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'}"`

// 其他曲目属性是基础 DTO 字段，不在 Jellyfin 的 ItemFields 枚举中。
const FIELDS = 'ChildCount'
const AUDIO_FIELDS = 'MediaSources,MediaStreams'

function audioInfo(item: Obj) {
  const source = dict(arr(item.MediaSources)[0])
  const audio = [...arr(source.MediaStreams), ...arr(item.MediaStreams)].map(dict)
    .filter(stream => str(stream.Type).toLowerCase() === 'audio')
  const stream = audio.find(s => s.IsDefault === true) ?? audio[0] ?? {}
  const positive = (value: unknown) => {
    const n = num(value)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  return {
    format: (str(source.Container) || str(item.Container)).trim().toLowerCase(),
    codec: str(stream.Codec).trim().toLowerCase() || undefined,
    bitrate: positive(stream.BitRate) ?? positive(source.Bitrate),
    sampleRate: positive(stream.SampleRate),
    bitDepth: positive(stream.BitDepth)
  }
}

const qs = (o: Record<string, string | number | boolean | undefined>): string =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')

async function authenticate(cfg: ServerConfig): Promise<{ token: string; userId: string; name: string }> {
  let r
  try {
    r = await req(`${cfg.baseUrl}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': UA,
        'X-Emby-Authorization': AUTH_HEAD
      },
      body: JSON.stringify({ Username: cfg.username, Pw: cfg.password }),
      timeout: 15000
    })
  } catch (e) {
    throw new Error(`连不上 ${cfg.baseUrl}（${e instanceof Error ? e.message : '网络错误'}）`)
  }
  if (r.status === 401 || r.status === 403) throw new Error('账号或密码被服务器拒绝（401）')
  if (r.status >= 400) throw new Error(`登录接口返回 HTTP ${r.status}，确认地址是不是服务器根路径`)
  const j = dict(r.json)
  const token = str(j.AccessToken)
  const user = dict(j.User)
  if (!token) throw new Error('登录成功响应里没有 AccessToken（可能不是 Emby/Jellyfin）')
  const name = str(user.Name) || cfg.username
  const userId = str(user.Id)
  if (!userId) throw new Error('登录响应缺少用户 ID')
  return { token, userId, name }
}

async function login(cfg: ServerConfig, rejected?: string) {
  const session = await refreshSession(cfg, () => authenticate(cfg), rejected)
  if (!session.userId) throw new Error('登录响应缺少用户 ID')
  return { ...session, userId: session.userId }
}

/** 有缓存 token 就直接用；被服务器踢掉（401）再重登一次 */
async function call(
  cfg: ServerConfig,
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
  retry = true
): Promise<Record<string, unknown>> {
  const s = cfg.token && cfg.userId
    ? { token: cfg.token, userId: cfg.userId, name: cfg.username }
    : await login(cfg)
  const url = `${cfg.baseUrl}${path}?${qs({ ...params, userId: s.userId })}`
  let r
  try {
    r = await req(url, {
      headers: {
        'User-Agent': UA, Accept: 'application/json',
        'X-Emby-Authorization': `${AUTH_HEAD}, Token="${s.token}"`,
        'X-Emby-Token': s.token
      },
      timeout: path.endsWith('/Lyrics') ? 3500 : 15000
    })
  } catch (e) {
    throw new Error(`请求 ${path} 失败（${e instanceof Error ? e.message : '网络错误'}）`)
  }
  if ((r.status === 401 || r.status === 403) && retry) {
    await login(cfg, s.token)
    return call(cfg, path, params, false)
  }
  if (r.status >= 400) throw new Error(`${path} 返回 HTTP ${r.status}`)
  if (path.endsWith('/Lyrics') && (!r.json || typeof r.json === 'string')) {
    return { Lyrics: r.json || r.text }
  }
  if (!r.json) throw new Error(`${path} 返回的不是 JSON：地址可能填到了网页版，而不是服务器根路径`)
  return dict(r.json)
}

const img = (cfg: ServerConfig, token: string, itemId: string, size: number): string =>
  itemId
    ? `${cfg.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/Primary?maxHeight=${size}&quality=90&api_key=${encodeURIComponent(cfg.token || token)}`
    : ''

function artistOf(o: Obj): string {
  const names = arr(o.Artists).map(str).filter(Boolean)
  if (names.length) return names.join(' / ')
  const albumArtists = arr(o.AlbumArtists).map((a) => str(dict(a).Name)).filter(Boolean)
  if (albumArtists.length) return albumArtists.join(' / ')
  return str(o.AlbumArtist)
}

function toTrack(cfg: ServerConfig, token: string, platform: PlatformId, raw: unknown): LibTrack | null {
  const o = dict(raw)
  const id = str(o.Id)
  if (!id) return null
  const albumId = str(o.AlbumId)
  return {
    id,
    platform,
    title: str(o.Name) || '未命名',
    artist: artistOf(o),
    album: str(o.Album),
    albumId: albumId || undefined,
    // Emby 的时间单位是 100ns ticks
    duration: Math.round(num(o.RunTimeTicks) / 10000),
    ...audioInfo(o),
    cover: img(cfg, token, albumId || id, 400)
  }
}

function toAlbum(cfg: ServerConfig, token: string, platform: PlatformId, raw: unknown): LibAlbum | null {
  const o = dict(raw)
  const id = str(o.Id)
  if (!id) return null
  return {
    id,
    platform,
    name: str(o.Name) || '未命名专辑',
    artist: artistOf(o) || str(o.AlbumArtist),
    cover: img(cfg, token, id, 400),
    year: num(o.ProductionYear) || undefined,
    count: num(o.ChildCount) || num(o.RecursiveItemCount) || undefined
  }
}

function toPlaylist(cfg: ServerConfig, platform: PlatformId, raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = str(o.Id)
  if (!id) return null
  return {
    id,
    platform,
    name: str(o.Name) || '未命名歌单',
    cover: img(cfg, cfg.token!, id, 400),
    count: num(o.ChildCount) || undefined
  }
}

export async function embyFavorites(cfg: ServerConfig, platform: PlatformId, offset: number) {
  await ensureToken(cfg)
  const result = await call(cfg, '/Items', {
    Recursive: true, IncludeItemTypes: 'Audio', Filters: 'IsFavorite', IsFavorite: true,
    Fields: AUDIO_FIELDS, StartIndex: offset, Limit: 200, EnableTotalRecordCount: true
  })
  if (!Array.isArray(result.Items)) throw new Error('服务器未返回收藏列表')
  if (result.Items.some(row => dict(dict(row).UserData).IsFavorite === false))
    throw new Error('服务器没有按收藏条件筛选歌曲')
  const tracks = result.Items.map(row => toTrack(cfg, cfg.token!, platform, row)).filter((t): t is LibTrack => !!t)
  const end = offset + result.Items.length
  const total = typeof result.TotalRecordCount === 'number' ? result.TotalRecordCount : undefined
  if (tracks.length !== result.Items.length || (!tracks.length && (total ?? 0) > offset)) throw new Error('服务器收藏列表不完整，请刷新')
  const more = total === undefined ? result.Items.length === 200 : end < total
  return { tracks, total, next: more ? end : undefined }
}

export async function embySetFavorite(cfg: ServerConfig, id: string, liked: boolean) {
  let session = await ensureToken(cfg)
  for (let attempt = 0; attempt < 2; attempt++) {
    const url = cfg.baseUrl + '/Users/' + encodeURIComponent(session.userId) + '/FavoriteItems/' + encodeURIComponent(id)
    const r = await req(url, {
      method: liked ? 'POST' : 'DELETE', timeout: 12000,
      headers: { 'X-Emby-Token': session.token, 'X-Emby-Authorization': AUTH_HEAD + ', Token="' + session.token + '"' },
      sessionFetch: (input, init) => fetch(input, {...init, redirect: 'error'})
    })
    if (!attempt && (r.status === 401 || r.status === 403)) {
      session = await login(cfg, session.token)
      continue
    }
    if (r.status < 200 || r.status >= 300 || (r.status !== 204 && dict(r.json).IsFavorite !== liked)) {
      throw new Error('服务器未确认收藏状态，请刷新后重试')
    }
    return
  }
}

export async function embySearch(
  cfg: ServerConfig,
  platform: PlatformId,
  kw: string
): Promise<LibSearch> {
  const s = await ensureToken(cfg)
  const token = s.token
  const base = {
    userId: s.userId,
    searchTerm: kw,
    Recursive: true,
    Fields: FIELDS
  }
  const [songs, albums, playlists] = await Promise.all([
    call(cfg, '/Items', { ...base, IncludeItemTypes: 'Audio', Fields: AUDIO_FIELDS, Limit: 30 })
      .then((j) => arr(dict(j).Items).map((x) => toTrack(cfg, token, platform, x))),
    call(cfg, '/Items', { ...base, IncludeItemTypes: 'MusicAlbum', Limit: 12 })
      .then((j) => arr(dict(j).Items).map((x) => toAlbum(cfg, token, platform, x)))
      .catch(() => [] as (LibAlbum | null)[]),
    call(cfg, '/Items', { ...base, IncludeItemTypes: 'Playlist', Limit: 8 })
      .then((j) => arr(dict(j).Items).map((x) => toPlaylist(cfg, platform, x)))
      .catch(() => [] as (LibPlaylist | null)[])
  ])
  return {
    tracks: songs.filter((t): t is LibTrack => Boolean(t)),
    albums: albums.filter((a): a is LibAlbum => Boolean(a)),
    playlists: playlists.filter((p): p is LibPlaylist => Boolean(p))
  }
}

export async function embyHome(cfg: ServerConfig, platform: PlatformId): Promise<LibHome> {
  const s = await ensureToken(cfg)
  const base = { userId: s.userId, Recursive: true, Fields: FIELDS }
  const [songs, albums, playlists] = await Promise.all([
    call(cfg, '/Items', { ...base, IncludeItemTypes: 'Audio', Fields: AUDIO_FIELDS, SortBy: 'Random', Limit: 18 })
      .then((j) => arr(dict(j).Items).map((x) => toTrack(cfg, s.token, platform, x))),
    call(cfg, '/Items', {
      ...base,
      IncludeItemTypes: 'MusicAlbum',
      SortBy: 'DateCreated',
      SortOrder: 'Descending',
      Limit: 12
    })
      .then((j) => arr(dict(j).Items).map((x) => toAlbum(cfg, s.token, platform, x)))
      .catch(() => [] as (LibAlbum | null)[]),
    call(cfg, '/Items', { ...base, IncludeItemTypes: 'Playlist', SortBy: 'SortName', Limit: 8 })
      .then((j) => arr(dict(j).Items).map((x) => toPlaylist(cfg, platform, x)))
      .catch(() => [] as (LibPlaylist | null)[])
  ])
  return {
    songs: songs.filter((t): t is LibTrack => Boolean(t)),
    albums: albums.filter((a): a is LibAlbum => Boolean(a)),
    playlists: playlists.filter((p): p is LibPlaylist => Boolean(p))
  }
}

const PAGE_SIZE = 500
const MAX_PAGES = 200

async function pagedItems<T extends { id: string }>(
  cfg: ServerConfig,
  path: string,
  params: Record<string, string | boolean>,
  convert: (raw: unknown) => T | null
): Promise<T[]> {
  const items: T[] = []
  const seen = new Set<string>()
  let offset = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await call(cfg, path, {
      ...params, StartIndex: offset, Limit: PAGE_SIZE, EnableTotalRecordCount: true
    })
    if (!Array.isArray(response.Items)) throw new Error('服务器没有返回媒体列表')
    const previous = items.length
    for (const raw of response.Items) {
      const item = convert(raw)
      if (!item) continue
      // 歌单允许同一首歌出现在不同位置，优先按条目 ID 判断重复。
      const entry = str(dict(raw).PlaylistItemId)
      const key = entry ? 'entry:' + entry : item.id
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
    }
    if (previous === items.length) return items
    // 服务端可能另设每页上限，按实际返回的原始记录数推进。
    offset += response.Items.length
    const total = num(response.TotalRecordCount)
    if (total > 0 ? offset >= total : response.Items.length < PAGE_SIZE) return items
  }
  throw new Error('媒体列表分页超出上限，请缩小曲库范围后重试')
}

export async function embyCatalog(
  cfg: ServerConfig,
  platform: PlatformId,
  kind: 'songs' | 'albums' | 'playlists'
): Promise<LibTrack[] | LibAlbum[] | LibPlaylist[]> {
  const base = { Recursive: true, SortBy: 'SortName', SortOrder: 'Ascending', Fields: FIELDS }
  if (kind === 'songs') {
    return pagedItems(cfg, '/Items', { ...base, IncludeItemTypes: 'Audio', Fields: AUDIO_FIELDS },
      row => toTrack(cfg, cfg.token!, platform, row))
  }
  if (kind === 'albums') {
    return pagedItems(cfg, '/Items', { ...base, IncludeItemTypes: 'MusicAlbum' },
      row => toAlbum(cfg, cfg.token!, platform, row))
  }
  return pagedItems(cfg, '/Items', { ...base, IncludeItemTypes: 'Playlist' },
    row => toPlaylist(cfg, platform, row))
}

export async function embyAlbumTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  albumId: string
): Promise<{ name: string; tracks: LibTrack[] }> {
  const s = await ensureToken(cfg)
  const [meta, tracks] = await Promise.all([
    embyAlbumMeta(cfg, albumId).catch(() => ({ name: '专辑' })),
    pagedItems(cfg, '/Items', {
      ParentId: albumId, Recursive: true, IncludeItemTypes: 'Audio',
      Fields: AUDIO_FIELDS, SortBy: 'ParentIndexNumber,IndexNumber,SortName'
    }, row => toTrack(cfg, s.token, platform, row))
  ])
  return { name: meta.name, tracks }
}

export async function embyAlbumMeta(
  cfg: ServerConfig,
  albumId: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const s = await ensureToken(cfg)
  const j = await call(cfg, '/Items', { userId: s.userId, Ids: albumId, Fields: FIELDS })
  const o = dict(arr(dict(j).Items)[0])
  return {
    name: str(o.Name) || '专辑',
    cover: img(cfg, s.token, albumId, 640),
    count: num(o.ChildCount) || num(o.RecursiveItemCount) || 0,
    artist: artistOf(o) || undefined,
    year: num(o.ProductionYear) || undefined
  }
}

export async function embyPlaylistTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  pid: string
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const s = await ensureToken(cfg)
  const [meta, tracks] = await Promise.all([
    embyPlaylistMeta(cfg, pid).catch(() => ({ name: '歌单' })),
    pagedItems(cfg, `/Playlists/${encodeURIComponent(pid)}/Items`, { Fields: AUDIO_FIELDS },
      row => toTrack(cfg, s.token, platform, row))
  ])
  return { name: meta.name, tracks }
}

export async function embyPlaylistMeta(
  cfg: ServerConfig,
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const s = await ensureToken(cfg)
  const j = await call(cfg, '/Items', { userId: s.userId, Ids: pid, Fields: FIELDS })
  const o = dict(arr(dict(j).Items)[0])
  return {
    name: str(o.Name) || '歌单',
    cover: img(cfg, s.token, pid, 640),
    count: num(o.ChildCount) || num(o.RecursiveItemCount) || 0
  }
}

export async function embyLyrics(cfg: ServerConfig, trackId: string) {
  const id = encodeURIComponent(trackId)
  let response: Obj
  try {
    response = await call(cfg, `/Audio/${id}/Lyrics`)
  } catch (error) {
    if (!(error instanceof Error) || !/HTTP 404$/.test(error.message)) throw error
    if (cfg.id !== 'emby') return ''
    response = await call(cfg, `/Items/${id}/Lyrics`)
  }
  if (typeof response.Lyrics === 'string') return response.Lyrics
  const meta = dict(response.Metadata)
  if (meta.IsSynced === false) return ''
  // Jellyfin 的时间戳和偏移均为 100 纳秒 ticks，未指定 Start 的普通歌词不能当作 0 秒。
  return arr(response.Lyrics).map(dict)
    .filter(line => typeof line.Start === 'number' && Number.isFinite(line.Start))
    .map(line => ({ start: (num(line.Start) - num(meta.Offset)) / 10000, text: str(line.Text) }))
}

export async function embyStream(cfg: ServerConfig, trackId: string): Promise<LibStream> {
  const s = await ensureToken(cfg)
  let item: Obj = {}
  try {
    const j = await call(cfg, '/Items', { userId: s.userId, Ids: trackId, Fields: AUDIO_FIELDS })
    item = arr(j.Items).map(dict).find(o => str(o.Id) === trackId) ?? {}
  } catch (e) {
    if (e instanceof Error && /401|403|登录|密码/.test(e.message)) throw e
    /* 拿不到容器信息不影响出声 */
  }
  const sources = arr(item.MediaSources)
  const params = qs({
    static: true, api_key: cfg.token || s.token,
    mediaSourceId: sources.length > 1 ? str(dict(sources[0]).Id) : undefined
  })
  return {
    url: `${cfg.baseUrl}/Audio/${encodeURIComponent(trackId)}/stream?${params}`,
    ...audioInfo(item)
  }
}

async function ensureToken(cfg: ServerConfig): Promise<{ token: string; userId: string; name: string }> {
  if (cfg.token && cfg.userId) return { token: cfg.token, userId: cfg.userId, name: cfg.username }
  return login(cfg)
}

/** 设置页「测试连接」：登录 + 拿服务器名 */
export async function embyTest(cfg: ServerConfig): Promise<{ name: string; detail: string }> {
  const s = await login(cfg)
  await call(cfg, '/Items', { Recursive: true, IncludeItemTypes: 'Audio', Limit: 1, Fields: FIELDS })
  let serverName = ''
  try {
    const r = await req(`${cfg.baseUrl}/System/Info/Public`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      timeout: 10000
    })
    serverName = str(dict(r.json).ServerName)
  } catch {
    /* 名字拿不到不算失败，登录已经过了 */
  }
  return {
    name: s.name,
    detail: serverName ? `已连上「${serverName}」，账号 ${s.name}` : `登录成功，账号 ${s.name}`
  }
}
