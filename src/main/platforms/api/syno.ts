import { req, UA } from './http'
import type { LibAlbum, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'
import type { PlatformId } from '../types'
import { refreshSession, type ServerConfig } from './servers'

/**
 * 群晖 Audio Station 适配器（v2.10.194）
 *
 * Audio Station 不是 Subsonic 兼容协议，走的是群晖自己的 WebAPI：
 *   /webapi/entry.cgi 或旧版 auth.cgi → data.sid
 *   之后每个请求带 _sid
 *   /webapi/AudioStation/song.cgi      SYNO.AudioStation.Song      list
 *   /webapi/AudioStation/album.cgi     SYNO.AudioStation.Album     list
 *   /webapi/AudioStation/playlist.cgi  SYNO.AudioStation.Playlist  list / get
 *   /webapi/AudioStation/stream.cgi    SYNO.AudioStation.Stream    stream
 *   /webapi/AudioStation/cover.cgi     SYNO.AudioStation.Cover     getcover
 *
 * 注意：本机没有群晖设备，这一份**没有真机验证过**。搜索接口各版本 DSM 差异大，
 * 这里按「song.cgi 带 keyword → search.cgi → 拉一批曲目本地过滤」三级兜底，
 * 真机上如果三级都空，界面会如实报「搜索没结果」，不会编歌。
 */

type Obj = Record<string, unknown>
const dict = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

const qs = (o: Record<string, string | number | undefined>): string =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')

/** 群晖错误码里最常见的一个：119 = SID 失效，重登一次 */
const SID_INVALID = new Set([106, 107, 119])

async function authenticate(cfg: ServerConfig, legacy = false): Promise<string> {
  const url = `${cfg.baseUrl}/webapi/${legacy ? 'auth' : 'entry'}.cgi`
  const body = new URLSearchParams({
    api: 'SYNO.API.Auth',
    version: legacy ? '3' : '6',
    method: 'login',
    account: cfg.username,
    passwd: cfg.password,
    session: 'AudioStation',
    format: 'sid'
  }).toString()
  let r
  try {
    r = await req(url, {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      timeout: 15000
    })
  } catch (e) {
    throw new Error(`连不上 ${cfg.baseUrl}（${e instanceof Error ? e.message : '网络错误'}）`)
  }
  const j = dict(r.json)
  if (!j.success) {
    const code = num(dict(j.error).code)
    if (!legacy && (r.status === 404 || [102, 103, 104].includes(code))) return authenticate(cfg, true)
    if (code === 400) throw new Error('账号或密码不对（群晖返回 400）')
    if (code === 403) throw new Error('该账号没有 Audio Station 权限')
    throw new Error(`群晖登录失败${code ? `（错误码 ${code}）` : ''}`)
  }
  const sid = str(dict(j.data).sid)
  if (!sid) throw new Error('群晖登录成功但没返回 SID')
  return sid
}

async function login(cfg: ServerConfig, rejected?: string): Promise<string> {
  const session = await refreshSession(cfg, async () => ({
    token: await authenticate(cfg), name: cfg.username
  }), rejected)
  return session.token
}

async function call(
  cfg: ServerConfig,
  path: string,
  params: Record<string, string | number | undefined>,
  retry = true
): Promise<Obj> {
  const sid = cfg.token || (await login(cfg))
  const url = `${cfg.baseUrl}${path}?${qs({ ...params, _sid: sid })}`
  let r
  try {
    r = await req(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout: params.method === 'getlyrics' ? 3500 : 15000 })
  } catch (e) {
    throw new Error(`请求 ${path} 失败（${e instanceof Error ? e.message : '网络错误'}）`)
  }
  const j = dict(r.json)
  if (j.success === undefined) {
    throw new Error(`${path} 返回的不是群晖 WebAPI（HTTP ${r.status}）：确认地址是 NAS 根地址，且已装 Audio Station`)
  }
  if (!j.success) {
    const code = num(dict(j.error).code)
    if (SID_INVALID.has(code) && retry) {
      await login(cfg, sid)
      return call(cfg, path, params, false)
    }
    throw new Error(`Audio Station 返回错误${code ? `（错误码 ${code}）` : ''}`)
  }
  return dict(j.data)
}

const SONG_PATH = '/webapi/AudioStation/song.cgi'
const SONG_API = 'SYNO.AudioStation.Song'

/** song_audio.duration 有的版本是秒数，有的是 {hours,minutes,seconds} */
function durationMs(o: Obj): number {
  const audio = dict(dict(o.additional).song_audio)
  const d = audio.duration
  if (typeof d === 'number' || typeof d === 'string') return Math.round(num(d) * 1000)
  const dd = dict(d)
  const secs = num(dd.hours) * 3600 + num(dd.minutes) * 60 + num(dd.seconds)
  if (secs) return secs * 1000
  return Math.round(num(audio.duration_sec) * 1000)
}

const coverUrl = (cfg: ServerConfig, albumId: string, sid: string): string =>
  albumId
    ? `${cfg.baseUrl}/webapi/AudioStation/cover.cgi?${qs({
        api: 'SYNO.AudioStation.Cover',
        version: 1,
        method: 'getcover',
        album_id: albumId,
        _sid: cfg.token || sid
      })}`
    : ''

function audioInfo(song: Obj) {
  const audio = dict(dict(song.additional).song_audio)
  const positive = (value: unknown) => {
    const n = num(value)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  return {
    format: (str(audio.container).trim() || /\.([a-z0-9]{2,6})$/i.exec(str(song.path))?.[1] || '').toLowerCase(),
    codec: str(audio.codec).trim().toLowerCase() || undefined,
    bitrate: positive(audio.bitrate),
    sampleRate: positive(audio.frequency),
    bitDepth: positive(audio.bit_depth) ?? positive(audio.bits_per_sample)
  }
}

function toTrack(cfg: ServerConfig, sid: string, platform: PlatformId, raw: unknown): LibTrack | null {
  const o = dict(raw)
  const id = str(o.id)
  if (!id) return null
  const tags = dict(dict(o.additional).song_tag)
  const albumId = str(o.album_id) || str(tags.album_id)
  return {
    id,
    platform,
    title: str(tags.title) || str(o.title) || '未命名',
    artist: str(tags.artist) || str(o.artist) || str(tags.album_artist),
    album: str(tags.album) || str(o.album),
    albumId: albumId || undefined,
    duration: durationMs(o),
    ...audioInfo(o),
    cover: coverUrl(cfg, albumId, sid)
  }
}

function toAlbum(cfg: ServerConfig, sid: string, platform: PlatformId, raw: unknown): LibAlbum | null {
  const o = dict(raw)
  const id = str(o.album_id) || str(o.id)
  if (!id) return null
  return {
    id,
    platform,
    name: str(o.album) || str(o.name) || str(o.title) || '未命名专辑',
    artist: str(o.artist) || str(o.album_artist),
    cover: coverUrl(cfg, id, sid),
    year: num(o.year) || undefined,
    count: num(o.song_count) || undefined
  }
}

function toPlaylist(platform: PlatformId, raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = str(o.id)
  if (!id) return null
  return {
    id,
    platform,
    name: str(o.name) || '未命名歌单',
    cover: '',
    count: num(o.song_count) || arr(o.songs).length || undefined
  }
}

/** 拉一批歌曲（分页），搜索兜底也用这个 */
async function songPage(
  cfg: ServerConfig,
  sid: string,
  extra: Record<string, string | number | undefined>,
  limit: number
): Promise<unknown[]> {
  const data = await call(cfg, SONG_PATH, {
    api: SONG_API,
    version: 3,
    method: 'list',
    library: 'shared',
    limit,
    offset: 0,
    additional: 'song_tag,song_audio',
    ...extra
  })
  return arr(data.songs)
}

export async function synoSearch(
  cfg: ServerConfig,
  platform: PlatformId,
  kw: string
): Promise<LibSearch> {
  const sid = cfg.token || (await login(cfg))
  let songs: unknown[] = []
  // 1) 老版本 DSM：song.cgi 直接吃 keyword
  try {
    songs = await songPage(cfg, sid, { keyword: kw }, 100)
  } catch {
    songs = []
  }
  // 2) 有些版本改成独立的 search.cgi
  if (!songs.length) {
    try {
      const data = await call(cfg, '/webapi/AudioStation/search.cgi', {
        api: 'SYNO.AudioStation.Search',
        version: 1,
        method: 'list',
        keyword: kw,
        library: 'shared',
        limit: 100,
        offset: 0,
        additional: 'song_tag,song_audio'
      })
      songs = arr(data.songs)
    } catch {
      songs = []
    }
  }
  // 3) 最后兜底：拉前 500 首本地过滤（小库够用，大库会慢 —— 界面会如实显示）
  if (!songs.length) {
    const all = await songPage(cfg, sid, {}, 500)
    const q = kw.trim().toLowerCase()
    songs = all.filter((s) => {
      const o = toTrack(cfg, sid, platform, s)
      return o && `${o.title} ${o.artist} ${o.album}`.toLowerCase().includes(q)
    })
  }
  const tracks = songs
    .map((s) => toTrack(cfg, sid, platform, s))
    .filter((t): t is LibTrack => Boolean(t))
  return { tracks, albums: [], playlists: [] }
}

export async function synoHome(cfg: ServerConfig, platform: PlatformId): Promise<LibHome> {
  const sid = cfg.token || (await login(cfg))
  const songsP = songPage(cfg, sid, {}, 18)
    .then((list) => list.map((s) => toTrack(cfg, sid, platform, s)).filter((t): t is LibTrack => Boolean(t)))
  const albumsP = call(cfg, '/webapi/AudioStation/album.cgi', {
    api: 'SYNO.AudioStation.Album',
    version: 1,
    method: 'list',
    library: 'shared',
    limit: 12,
    offset: 0,
    additional: 'song_tag,song_audio'
  })
    .then((data) =>
      arr(data.albums).map((a) => toAlbum(cfg, sid, platform, a)).filter((a): a is LibAlbum => Boolean(a))
    )
    .catch(() => [] as LibAlbum[])
  const playlistsP = call(cfg, '/webapi/AudioStation/playlist.cgi', {
    api: 'SYNO.AudioStation.Playlist',
    version: 1,
    method: 'list',
    library: 'shared',
    limit: 8,
    offset: 0
  })
    .then((data) =>
      arr(data.playlists).map((p) => toPlaylist(platform, p)).filter((p): p is LibPlaylist => Boolean(p))
    )
    .catch(() => [] as LibPlaylist[])
  const [songs, albums, playlists] = await Promise.all([songsP, albumsP, playlistsP])
  return { songs, albums, playlists }
}

export async function synoAlbumTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  albumId: string
): Promise<{ name: string; tracks: LibTrack[] }> {
  const sid = cfg.token || (await login(cfg))
  const [songs, meta] = await Promise.all([
    songPage(cfg, sid, { album_id: albumId }, 500),
    synoAlbumMeta(cfg, albumId).catch(() => ({ name: '专辑', cover: '', count: 0 }))
  ])
  return {
    name: meta.name,
    tracks: songs.map((s) => toTrack(cfg, sid, platform, s)).filter((t): t is LibTrack => Boolean(t))
  }
}

export async function synoAlbumMeta(
  cfg: ServerConfig,
  albumId: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const sid = cfg.token || (await login(cfg))
  const data = await call(cfg, '/webapi/AudioStation/album.cgi', {
    api: 'SYNO.AudioStation.Album',
    version: 1,
    method: 'list',
    library: 'shared',
    limit: 1,
    offset: 0,
    album_id: albumId
  })
  const o = dict(arr(data.albums)[0])
  return {
    name: str(o.album) || str(o.name) || '专辑',
    cover: coverUrl(cfg, albumId, sid),
    count: num(o.song_count) || 0,
    artist: str(o.artist) || undefined,
    year: num(o.year) || undefined
  }
}

const playlistApi = 'SYNO.AudioStation.Playlist'
const playlistPath = '/webapi/AudioStation/playlist.cgi'
const personalId = /^playlist_personal_normal\/[0-9]{1,18}$/

/** 只允许用户明确选中的普通个人歌单。共享、智能、系统歌单不能作写入目标。 */
export async function synoPersonalPlaylists(cfg: ServerConfig) {
  const rows = new Map<string,string>()
  for (let offset = 0; offset < 10000;) {
    const page = await call(cfg,playlistPath,{api:playlistApi,version:2,method:'list',library:'personal',offset,limit:200})
    if (!Array.isArray(page.playlists)) throw new Error('无法读取群晖个人歌单')
    for (const item of page.playlists.map(dict)) {
      const id = str(item.id)
      if (personalId.test(id) && item.library === 'personal' && item.type === 'normal' &&
          (!item.sharing_status || item.sharing_status === 'none')) rows.set(id,str(item.name) || '未命名歌单')
    }
    offset += page.playlists.length
    if (!page.playlists.length || offset >= num(page.total)) break
  }
  return [...rows].map(([id,name]) => ({id,name}))
}

async function readPersonal(cfg: ServerConfig, pid: string) {
  if (!personalId.test(pid) || !(await synoPersonalPlaylists(cfg)).some(p => p.id === pid)) {
    throw new Error('请选择一张可编辑且未共享的群晖个人歌单')
  }
  const all: LibTrack[] = []
  for (let offset = 0; offset < 100000;) {
    const data = await call(cfg,playlistPath,{api:playlistApi,version:2,method:'getinfo',library:'personal',
      id:pid,additional:'songs_song_tag,songs_song_audio',offset,limit:500})
    const first = dict(arr(data.playlists)[0])
    const items = first.songs ?? dict(first.additional).songs ?? data.songs
    if (!Array.isArray(items) || first.id && first.id !== pid || first.library && first.library !== 'personal') {
      throw new Error('群晖歌单已变化，请刷新')
    }
    for (const song of items) {
      const t = toTrack(cfg,cfg.token || '', 'audiostation',song)
      if (!t?.id || !/^music_(?:v_)?\d+$/.test(t.id)) throw new Error('群晖歌单中含有无法确认的曲目，已停止同步')
      all.push(t)
    }
    offset += items.length
    const count = num(first.total ?? first.song_count ?? data.total)
    if (offset >= count) return all
    if (!items.length) break
  }
  throw new Error('群晖未返回完整歌单，请刷新')
}

export async function synoFavorites(cfg: ServerConfig, pid: string) {
  const tracks = await readPersonal(cfg,pid)
  return {tracks,total:tracks.length}
}

export async function synoSetFavorite(cfg: ServerConfig, pid: string, id: string, liked: boolean) {
  if (!/^music_(?:v_)?\d+$/.test(id)) throw new Error('群晖歌曲编号无效')
  const before = (await readPersonal(cfg,pid)).map(t => t.id)
  const index = before.indexOf(id)
  if ((index !== -1) === liked) return
  if (!liked) {
    if (before.lastIndexOf(id) !== index) throw new Error('这首歌出现多次，请先在群晖整理重复项')
    // 群晖按歌单中的位置移除。写之前再核对一次顺序，绝不整单覆盖或清空。
    const check = await readPersonal(cfg,pid)
    if (before.length !== check.length || check.some((t,i) => t.id !== before[i])) {
      throw new Error('群晖歌单顺序已变化，请刷新后再操作')
    }
  }
  const params = new URLSearchParams({api:playlistApi,version:'2',method:'updatesongs',id:pid,library:'personal',
    offset:liked ? '-1' : String(index),limit:liked ? '0' : '1',songs:liked ? id : '',
    _sid:cfg.token || await login(cfg)})
  if (liked) params.set('skip_duplicate','true')
  const res = await req(cfg.baseUrl + playlistPath, {method:'POST', body:params.toString(),
    headers:{'Content-Type':'application/x-www-form-urlencoded'},
    sessionFetch:(url,init) => fetch(url,{...init,redirect:'error'})})
  if (res.status !== 200 || dict(res.json).success !== true) throw new Error('群晖未接受此更改，请检查个人歌单权限')
  const after = (await readPersonal(cfg,pid)).map(t => t.id)
  const expected = liked ? [...before,id] : before.filter(t => t !== id)
  if (after.length !== expected.length || expected.some((t,i) => t !== after[i])) {
    throw new Error('群晖歌单已发生变化，请刷新核对')
  }
}

/** get 返回的曲子可能挂在 playlists[0].songs，也可能直接是 data.songs，两处都看 */
async function playlistSongs(cfg: ServerConfig, sid: string, pid: string): Promise<{ name: string; songs: unknown[] }> {
  const data = await call(cfg, '/webapi/AudioStation/playlist.cgi', {
    api: 'SYNO.AudioStation.Playlist',
    version: 3,
    method: 'getinfo',
    id: pid,
    library: 'shared',
    additional: 'songs_song_tag,songs_song_audio'
  })
  const first = dict(arr(data.playlists)[0])
  return {
    name: str(first.name) || '歌单',
    songs: arr(first.songs ?? dict(first.additional).songs ?? data.songs)
  }
}

export async function synoPlaylistTracks(
  cfg: ServerConfig,
  platform: PlatformId,
  pid: string
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const sid = cfg.token || (await login(cfg))
  const { name, songs } = await playlistSongs(cfg, sid, pid)
  return {
    name,
    tracks: songs.map((s) => toTrack(cfg, sid, platform, s)).filter((t): t is LibTrack => Boolean(t))
  }
}

export async function synoPlaylistMeta(
  cfg: ServerConfig,
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const sid = cfg.token || (await login(cfg))
  const { name, songs } = await playlistSongs(cfg, sid, pid)
  return { name, cover: '', count: songs.length }
}

export async function synoLyrics(cfg: ServerConfig, trackId: string): Promise<string> {
  const data = await call(cfg, '/webapi/AudioStation/lyrics.cgi', {
    api: 'SYNO.AudioStation.Lyrics', version: 2, library: 'all', method: 'getlyrics', id: trackId
  })
  return str(data.lyrics)
}

export async function synoStream(cfg: ServerConfig, trackId: string): Promise<LibStream> {
  const prior = cfg.token || (await login(cfg))
  const songs = await songPage(cfg, prior, { id: trackId }, 1)
  // 部分版本忽略 id 筛选，不能把曲库第一首歌的规格套在正在播放的歌曲上。
  const song = songs.map(dict).find(o => str(o.id) === trackId) ?? {}
  const sid = cfg.token || prior
  return {
    url: `${cfg.baseUrl}/webapi/AudioStation/stream.cgi?${qs({
      api: 'SYNO.AudioStation.Stream',
      version: 2,
      method: 'stream',
      id: trackId,
      _sid: sid
    })}`,
    ...audioInfo(song)
  }
}

/** 设置页「测试连接」：登录 + 数一下曲库有多少首 */
export async function synoTest(cfg: ServerConfig): Promise<{ name: string; detail: string }> {
  const sid = await login(cfg)
  const songs = await songPage(cfg, sid, {}, 3)
  return {
    name: cfg.username || '群晖账号',
    detail: songs.length
      ? `已连上 Audio Station，曲库能取到歌`
      : '已连上，但曲库是空的（Audio Station 可能还没建索引）'
  }
}
