import { appleAlbumMeta, appleAlbumTracks, appleHome, appleSearch, appleStream } from './apple'
export { APPLE_STOREFRONT } from './apple'
import { qishui } from './qishui'
import { req, UA, type SessionFetch } from './http'
import { searchCatalog as qqCatalog } from './qq'
import {
  isServerPlatform,
  shAlbumMeta,
  shAlbumTracks,
  shHome,
  shPlaylistMeta,
  shPlaylistTracks,
  shSearch,
  shStream
} from './selfhosted'
import type { PlatformId } from '../types'

/**
 * 平台曲库接口层（v2.10.137）
 *
 * 「设置里选哪个平台，主界面就展示哪个平台的歌曲」靠这一层供数据。
 * 和 Folia 的结构对齐：登录（扫码 / 官方登录页）在上层 web.ts + api/*，
 * 曲库读写全部落在各平台自己的真实接口上，不编造、不本地造假歌。
 *
 * 已真机验证（2026-11-17）：
 *   netease  搜索 /api/search/get/web、歌单详情 /api/v6/playlist/detail、
 *            首页推荐 /api/personalized/{playlist,newsong} 全部 200
 *   kugou    搜索 mobilecdn.kugou.com/api/v3/search/song（必须 http，https 证书错配）
 *           播放 m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash= → 免费曲给 sharefs mp3 直链
 *   qq       搜索 c.y.qq.com/soso/fcgi-bin/client_search_cp
 *           播放 u.y.qq.com musicu CgiGetVkey 的 sip+purl → 免费曲免登录可播
 *   apple    搜索/专辑/首页走 itunes.apple.com + Apple 榜单 feed，播放是 30 秒官方试听
 *
 * 付费/会员曲目一律不返回假 url：kugou 回 error:"需要付费"、qq 回空 purl 时，
 * 直接抛出中文说明，界面原样显示。
 */

const NET_BASE = 'https://music.163.com'
const NET_HEAD: Record<string, string> = {
  Referer: `${NET_BASE}/`,
  Origin: NET_BASE,
  'User-Agent': UA
}

export interface LibAudio {
  fullDurationMs?: number
  clipStartMs?: number
  format?: string
  codec?: string
  bitrate?: number
  bitDepth?: number
  sampleRate?: number
  preview?: boolean
  catalogOnly?: boolean
  channels?: number
}

export interface LibTrack extends LibAudio {
  id: string
  platform: PlatformId
  title: string
  artist: string
  artistRefs?: { name: string; id?: string }[]
  album: string
  albumId?: string
  /** 毫秒 */
  duration: number
  cover: string
  /** 接口给的音质描述（有就说，没有就空） */
  quality?: string
}

export interface LibAlbum {
  id: string
  platform: PlatformId
  name: string
  artist: string
  cover: string
  year?: number
  count?: number
}

export interface LibPlaylist {
  id: string
  platform: PlatformId
  name: string
  cover: string
  count?: number
  creator?: string
}

export interface LibSearch {
  tracks: LibTrack[]
  albums: LibAlbum[]
  playlists: LibPlaylist[]
}

export interface FavoriteResult {
  tracks: LibTrack[]
  total?: number
  next?: number
  note?: string
}

export interface LibHome {
  /** 首页推荐歌曲（「歌曲」页在没有搜索词时展示这个） */
  songs: LibTrack[]
  playlists: LibPlaylist[]
  albums: LibAlbum[]
}

export interface LibStream extends LibAudio {
  url: string
  /** 时长（毫秒） */
  duration?: number
}

/* ------------------------------------------------------------------ *
 * 各平台的解码小工具：接口返回的字段名各家都不一样，统一在这里吃掉
 * ------------------------------------------------------------------ */
type Obj = Record<string, unknown>
const dict = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

/* -------------------------------- 网易云 -------------------------------- */

const netCookie = (cookie: string): string => cookie

interface NetSong {
  id: number
  name: string
  ar?: { id?: number; name?: string }[]
  artists?: { id?: number; name?: string }[]
  al?: { id?: number; name?: string; picUrl?: string }
  album?: { id?: number; name?: string; picUrl?: string }
  dt?: number
  duration?: number
  fee?: number
}

/** 网易云、酷狗、QQ 的音频字段。只读取本次返回的文件，不用申请的音质或会员权限推测。 */
function cnAudio(file: Obj, url = ''): LibAudio {
  const audio: LibAudio = {}
  const positive = (v: unknown): number => {
    const n = Number(str(v))
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const ext = url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]
  const format = [file.extName, file.extname, file.extension, file.format, file.type, ext]
    .map(v => str(v).trim().toLowerCase().replace(/^\./, ''))
    .find(v => /^(?:mp3|m4a|aac|ogg|opus|flac|wav|ape|alac|mp4|webm|wma|aiff|dsf|dff)$/.test(v))
  if (format) audio.format = format
  const codec = str(file.codec) || str(file.encodeType)
  if (/^[a-z][a-z0-9._-]{1,16}$/i.test(codec) && !/^(unknown|null|none)$/i.test(codec)) audio.codec = codec.toLowerCase()
  const br = positive(file.br) || positive(file.bitRate) || positive(file.bitrate)
  if (br) audio.bitrate = Math.round(br < 8000 ? br * 1000 : br)
  const sr = positive(file.sr) || positive(file.sampleRate) || positive(file.samplerate) || positive(file.sample_rate)
  if (sr >= 8) audio.sampleRate = Math.round(sr < 1000 ? sr * 1000 : sr)
  const depth = positive(file.bitDepth) || positive(file.bitdepth) || positive(file.bit_depth) || positive(file.bitsPerSample)
  if ([8, 16, 20, 24, 32, 64].includes(depth)) audio.bitDepth = depth
  if (positive(file.channels)) audio.channels = positive(file.channels)
  if (Object.keys(dict(file.freeTrialInfo)).length ||
      [file.isPreview, file.is_preview, file.isTry, file.is_free_part].some(v => v === true || v === 1 || v === '1')) {
    audio.preview = true
  }
  return audio
}

function netCatalogAudio(song: Obj): LibAudio {
  for (const name of ['hrMusic', 'hr', 'sqMusic', 'sq', 'hMusic', 'h', 'mMusic', 'm', 'lMusic', 'l', 'bMusic']) {
    const file = dict(song[name])
    if (file.size != null && num(file.size) <= 0) continue
    const audio = cnAudio(file)
    if (audio.format || audio.bitrate || audio.sampleRate) return { ...audio, catalogOnly: true }
  }
  return {}
}

function netTrack(raw: unknown): LibTrack | null {
  const o = dict(raw)
  /** personalized/newsong 把歌塞在 .song 里，search 直接铺平 */
  const s = dict(o.song)
  const src: Obj = Object.keys(s).length > 0 ? s : o
  const id = num(src.id) || num(o.id)
  if (!id) return null
  const ars = arr(src.ar).length > 0 ? arr(src.ar) : arr(src.artists)
  const artist = ars.map((a) => str(dict(a).name)).filter(Boolean).join(' / ')
  const albumObj = dict(src.al ?? src.album)
  return {
    id: String(id),
    platform: 'netease',
    title: str(src.name),
    artist,
    album: str(albumObj.name),
    albumId: albumObj.id ? String(albumObj.id) : undefined,
    duration: num(src.dt) || num(src.duration) || num(o.dt),
    cover: str(albumObj.picUrl) || str(o.picUrl),
    ...netCatalogAudio(src)
  }
}

function netPlaylist(raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = num(o.id)
  if (!id) return null
  return {
    id: String(id),
    platform: 'netease',
    name: str(o.name),
    cover: str(o.coverImgUrl) || str(o.picUrl),
    count: num(o.trackCount) || num(o.playCount) || num(o.songCount) || undefined,
    creator: str(dict(o.creator).nickname) || undefined
  }
}

function netAlbum(raw: unknown): LibAlbum | null {
  const o = dict(raw)
  const id = num(o.id)
  if (!id) return null
  return {
    id: String(id),
    platform: 'netease',
    name: str(o.name),
    artist: arr(o.artists)
      .map((a) => str(dict(a).name))
      .filter(Boolean)
      .join(' / '),
    cover: str(o.picUrl) || str(o.blurPicUrl),
    year: num(o.publishTime) ? new Date(num(o.publishTime)).getFullYear() : undefined,
    count: num(o.size) || num(o.songCount) || undefined
  }
}

async function netSection(path: string, field: string): Promise<Obj | null> {
  const r = await req(NET_BASE + path, { headers: NET_HEAD, timeout: 6000 }).catch(() => null)
  if (r?.status !== 200) return null
  const data = dict(r.json)
  if (num(data.code) && num(data.code) !== 200) return null
  return data[field] != null && typeof data[field] === 'object' ? data : null
}

async function netHome(): Promise<LibHome> {
  const [news, pls, releases] = await Promise.all([
    netSection('/api/personalized/newsong?limit=18', 'result'),
    netSection('/api/personalized/playlist?limit=8', 'result'),
    netSection('/api/album/new?limit=8', 'albums')
  ])
  if (!news && !pls && !releases) throw new Error('网易云推荐暂不可用')
  const songs = arr(news?.result)
    .map(netTrack)
    .filter((t): t is LibTrack => Boolean(t))
  const playlists = arr(pls?.result)
    .map(netPlaylist)
    .filter((p): p is LibPlaylist => Boolean(p))
  const albums = arr(releases?.albums).map(netAlbum).filter((a): a is LibAlbum => Boolean(a))
  return { songs, playlists, albums }
}

async function netSearch(kw: string): Promise<LibSearch> {
  const q = encodeURIComponent(kw)
  const [a, b, c] = await Promise.all([
    netSection(`/api/search/get/web?csrf_token=&s=${q}&type=1&offset=0&limit=30`, 'result'),
    netSection(`/api/search/get/web?csrf_token=&s=${q}&type=10&offset=0&limit=12`, 'result'),
    netSection(`/api/search/get/web?csrf_token=&s=${q}&type=1000&offset=0&limit=12`, 'result')
  ])
  if (!a && !b && !c) throw new Error('网易云搜索暂不可用')
  return {
    tracks: arr(dict(a?.result).songs)
      .map(netTrack)
      .filter((t): t is LibTrack => Boolean(t)),
    albums: arr(dict(b?.result).albums)
      .map(netAlbum)
      .filter((x): x is LibAlbum => Boolean(x)),
    playlists: arr(dict(c?.result).playlists)
      .map(netPlaylist)
      .filter((x): x is LibPlaylist => Boolean(x))
  }
}

async function netPlaylistTracks(id: string): Promise<{ name: string; tracks: LibTrack[]; cover: string }> {
  const r = await req(`${NET_BASE}/api/v6/playlist/detail?id=${encodeURIComponent(id)}`, { headers: NET_HEAD })
  const pl = dict(dict(r.json).playlist)
  // 歌单详情只回前 10 首，完整曲目要按 trackIds 再批量拉一遍 song/detail（真机验证 200）
  const ids = arr(pl.trackIds)
    .map((x) => num(dict(x).id))
    .filter(Boolean)
  if (!pl.name) throw new Error('网易云歌单不可用，请检查访问权限')
  const included = arr(pl.tracks).map(netTrack).filter((t): t is LibTrack => Boolean(t))
  const tracks = ids.length > 0 ? await netSongsByIds(ids, included) : included
  return { name: str(pl.name), tracks, cover: str(pl.coverImgUrl) }
}

/** 歌单元信息：只取名字/封面/曲目数，给详情页头部用（不拉 100+ 首） */
async function netPlaylistMeta(id: string): Promise<{ name: string; cover: string; count: number; creator: string }> {
  const r = await req(`${NET_BASE}/api/v6/playlist/detail?id=${encodeURIComponent(id)}`, { headers: NET_HEAD })
  const pl = dict(dict(r.json).playlist)
  return {
    name: str(pl.name),
    cover: str(pl.coverImgUrl),
    count: num(pl.trackCount) || arr(pl.trackIds).length,
    creator: str(dict(pl.creator).nickname)
  }
}

/** 专辑元信息（/api/v1/album 同时能拿到专辑头信息，顺手复用一次请求） */
async function netAlbumMeta(id: string): Promise<{ name: string; cover: string; count: number; artist: string }> {
  const r = await req(`${NET_BASE}/api/v1/album/${encodeURIComponent(id)}`, { headers: NET_HEAD })
  const a = dict(dict(r.json).album)
  return {
    name: str(a.name),
    cover: str(a.picUrl),
    count: arr(dict(r.json).songs).length,
    artist: arr(a.artists)
      .map((x) => str(dict(x).name))
      .filter(Boolean)
      .join(' / ')
  }
}

/** 批量取曲目详情：/api/song/detail?ids=[...]，每批 100 首，顺序按传入的 id 序列 */
async function netSongsByIds(ids: number[], included: LibTrack[] = []): Promise<LibTrack[]> {
  const byId = new Map(included.map((t) => [t.id, t]))
  const missing = ids.filter((id) => !byId.has(String(id)))
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100)
    const url = `${NET_BASE}/api/song/detail?ids=${encodeURIComponent(`[${chunk.join(',')}]`)}`
    const r = await req(url, { headers: NET_HEAD })
    const songs = arr(dict(r.json).songs)
    for (const s of songs) {
      const t = netTrack(s)
      if (t) byId.set(t.id, t)
    }
  }
  return ids.map((id) => byId.get(String(id))).filter((t): t is LibTrack => Boolean(t))
}

/** 只用本人的登录会话读取红心，匿名推荐与普通歌单都不能代替红心。 */
async function netLikes(cookie: string, sessionFetch?: SessionFetch) {
  if (!cookie && !sessionFetch) throw new Error('请先登录网易云音乐')
  const get = async (path: string) => {
    const response = await req(NET_BASE + path, {
      headers: NET_HEAD, cookie: netCookie(cookie),
      sessionFetch: sessionFetch ?? ((url, init) => fetch(url, { ...init, redirect: 'error' }))
    })
    const body = dict(response.json)
    if (response.status !== 200 || body.code !== 200) throw new Error('网易云未返回账号收藏，请验证登录状态')
    return body
  }
  const user = await get('/api/nuser/account/get')
  const uid = str(dict(user.profile).userId)
  if (!/^\d+$/.test(uid)) throw new Error('请先验证网易云音乐账号')
  const likes = await get('/api/song/like/get?uid=' + uid)
  if (!Array.isArray(likes.ids) || likes.ids.some(id => !/^\d+$/.test(str(id)) || !Number.isSafeInteger(Number(id)))) {
    throw new Error('网易云没有返回完整的红心列表')
  }
  return {uid,ids:[...new Set(likes.ids.map(Number))]}
}

export async function netSetFavorite(id: string, liked: boolean, cookie: string, sessionFetch?: SessionFetch,
  current: () => boolean = () => true): Promise<void> {
  if (!/^[1-9]\d{0,18}$/.test(id) || !Number.isSafeInteger(Number(id)) || typeof liked !== 'boolean') {
    throw new Error('网易云歌曲编号无效')
  }
  const before = await netLikes(cookie,sessionFetch)
  if (!current()) throw new Error('网易云账号已变更，请刷新')
  if (before.ids.includes(Number(id)) === liked) return
  const r = await req(NET_BASE + '/api/radio/like', {
    method: 'POST', headers: { ...NET_HEAD, 'Content-Type': 'application/x-www-form-urlencoded' },
    cookie: netCookie(cookie), body: new URLSearchParams({alg:'itembased', trackId:id, like:String(liked), time:'3'}).toString(),
    sessionFetch: sessionFetch ?? ((url, init) => fetch(url, { ...init, redirect: 'error' }))
  })
  if (r.status !== 200 || dict(r.json).code !== 200) throw new Error('网易云没有确认修改，请检查登录状态或稍后重试')
  if (!current()) throw new Error('网易云账号已变更，请刷新')
  const after = await netLikes(cookie,sessionFetch)
  if (before.uid !== after.uid || after.ids.includes(Number(id)) !== liked) throw new Error('网易云尚未确认红心状态，请刷新核对')
}

export async function netFavorites(cookie: string, sessionFetch: SessionFetch | undefined, offset: number): Promise<FavoriteResult> {
  const {ids} = await netLikes(cookie, sessionFetch)
  const slice = ids.slice(offset, offset + 200)
  const tracks = await netSongsByIds(slice)
  if (slice.length && !tracks.length) throw new Error('网易云没有返回收藏歌曲详情，请重试')
  return { tracks, total: ids.length, next: offset + slice.length < ids.length ? offset + slice.length : undefined,
    note: tracks.length < slice.length ? '部分歌曲暂时无法获取详情。' : undefined }
}

async function netAlbumTracks(id: string): Promise<{ name: string; tracks: LibTrack[] }> {
  // 真机验证：/api/album/<id> 与 /api/album/detail 都被 -462 风控；/api/v1/album/<id> 正常（200 + songs）
  const r = await req(`${NET_BASE}/api/v1/album/${encodeURIComponent(id)}`, { headers: NET_HEAD })
  const body = dict(r.json)
  const code = num(body.code)
  if (code && code !== 200) throw new Error(`网易云专辑接口 ${code}（${str(body.message) || '风控'}）`)
  const album = dict(body.album)
  const tracks = arr(body.songs).map(netTrack).filter((t): t is LibTrack => Boolean(t))
  if (tracks.length === 0) throw new Error('网易云没返回这张专辑的曲目')
  return { name: str(album.name), tracks }
}

async function netStream(id: string, cookie: string, sessionFetch?: SessionFetch): Promise<LibStream> {
  const url = `${NET_BASE}/api/song/enhance/player/url?id=${encodeURIComponent(id)}&ids=[${encodeURIComponent(id)}]&br=999000`
  const r = await req(url, { headers: NET_HEAD, cookie: netCookie(cookie), sessionFetch })
  const body = dict(r.json)
  const one = dict(arr(body.data)[0])
  const link = str(one.url)
  if (link) {
    return {
      url: link.replace(/^http:/, 'https:'),
      ...cnAudio(one, link),
      duration: num(one.time) || undefined
    }
  }
  // 未登录时 enhance 接口恒 url:null；免费曲目仍可从 outer/url 拿到 302 → CDN 直链（真机验证可用）
  const outer = await netOuterUrl(id)
  if (outer) return { url: outer, ...cnAudio({}, outer) }
  const fee = num(one.fee)
  throw new Error(
    fee === 1 || fee === 4
      ? '这首歌要会员或已经下架，网易云不给直链（先在设置里登录网易云再试）'
      : '这首歌没拿到直链（先在设置里登录网易云，或换一首免费的）'
  )
}

/** 免费曲目的兜底直链：/song/media/outer/url 会 302 到 CDN 的 mp3 */
async function netOuterUrl(id: string): Promise<string> {
  try {
    const r = await fetch(`${NET_BASE}/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`, {
      headers: NET_HEAD,
      redirect: 'manual',
      signal: AbortSignal.timeout(12000)
    })
    const loc = r.headers.get('location') ?? ''
    if (loc.startsWith('http')) return loc.replace(/^http:/, 'https:')
  } catch {
    /* 兜底失败就走下面的诚实话术 */
  }
  return ''
}

/* --------------------------------- 酷狗 --------------------------------- */

const KUGOU_SEARCH = 'http://mobilecdn.kugou.com/api/v3/search/song'
/** 手机站播放信息接口：免签名、免登录给免费曲的直链（实测 206 audio/mpeg） */
const KUGOU_M_PLAY = 'https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash='
const KUGOU_M_HEAD = {
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
  Referer: 'http://m.kugou.com/'
}

const KUGOU_API = 'http://mobilecdn.kugou.com/api/v3'
const KUGOU_HEAD = { 'User-Agent': UA }

/** 酷狗的图片地址带 {size} 占位；且接口回的多是 http，换成 https 才不被渲染层 CSP 拦 */
const kgImg = (u: string, fallback = ''): string => {
  const s = str(u).replace('{size}', '400').replace(/^http:/, 'https:')
  return s || fallback
}

/**
 * 酷狗曲目：搜索接口给拆好的 songname/singername，专辑与歌单接口给 "歌手 - 歌名" 的 filename，
 * 两种形态都在这里吃掉（真机验证：album/song、special/song 都是 filename）。
 */
export function kugouTrack(raw: unknown): LibTrack | null {
  const o = dict(raw)
  const hash = str(o.hash)
  if (!hash) return null
  const filename = str(o.filename) || str(o.file_name)
  const seg = filename.split(' - ')
  const title = (seg.length > 1 ? seg.slice(1).join(' - ') : str(o.songname) || filename).replace(/<[^>]+>/g, '')
  const artist = seg.length > 1 ? seg[0] : str(o.singername)
  const albumId = str(o.album_id) || str(o.albumid)
  /** 酷狗真正的封面在 trans_param.union_cover（带 {size} 占位），比按 album_id 拼更准 */
  const unionCover = str(dict(o.trans_param).union_cover)
  if (!title) return null
  const audio = cnAudio(o)
  return {
    id: /^[a-f0-9]{32}$/i.test(hash) ? hash.toUpperCase() : hash,
    ...(Object.keys(audio).length ? { ...audio, catalogOnly: true } : {}),
    platform: 'kugou' as PlatformId,
    title,
    artist,
    album: str(o.album_name) || str(o.albumname),
    albumId: albumId || undefined,
    duration: num(o.duration) * 1000,
    cover: unionCover
      ? kgImg(unionCover)
      : albumId
        ? `https://imge.kugou.com/stdmusic/240/${albumId}.jpg`
        : ''
  }
}

function kugouAlbumRef(raw: unknown): LibAlbum | null {
  const o = dict(raw)
  const id = str(o.albumid) || str(o.album_id)
  if (!id) return null
  return {
    id,
    platform: 'kugou' as PlatformId,
    name: str(o.albumname),
    artist: str(o.singername),
    cover: kgImg(str(o.imgurl), `https://imge.kugou.com/stdmusic/240/${id}.jpg`),
    year: num(str(o.publishtime).slice(0, 4)) || undefined,
    count: num(o.songcount) || undefined
  }
}

function kugouPlaylistRef(raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = str(o.specialid)
  if (!id) return null
  const name = str(o.specialname)
  if (!name) return null
  return {
    id,
    platform: 'kugou' as PlatformId,
    name,
    cover: kgImg(str(o.imgurl)),
    count: num(o.songcount) || undefined,
    creator: str(o.nickname) || undefined
  }
}

async function kugouSearch(kw: string): Promise<LibSearch> {
  const q = encodeURIComponent(kw)
  const [songs, albums, specials] = await Promise.all([
    req(`${KUGOU_SEARCH}?format=json&keyword=${q}&page=1&pagesize=20&showtype=1`, { headers: KUGOU_HEAD }).catch(() => null),
    req(`${KUGOU_API}/search/album?format=json&keyword=${q}&page=1&pagesize=12&showtype=1`, { headers: KUGOU_HEAD }).catch(() => null),
    req(`${KUGOU_API}/search/special?format=json&keyword=${q}&page=1&pagesize=12&showtype=1`, { headers: KUGOU_HEAD }).catch(() => null)
  ])
  if (![songs, albums, specials].some((r) => r?.status === 200 && Array.isArray(dict(dict(r.json).data).info))) {
    throw new Error('酷狗搜索暂不可用')
  }
  const info = arr(dict(dict(songs?.json).data).info)
  const tracks = info.map(kugouTrack).filter((t): t is LibTrack => Boolean(t))
  const albs = arr(dict(dict(albums?.json).data).info)
    .map(kugouAlbumRef)
    .filter((a): a is LibAlbum => Boolean(a))
  const pls = arr(dict(dict(specials?.json).data).info)
    .map(kugouPlaylistRef)
    .filter((p): p is LibPlaylist => Boolean(p))
  return { tracks, albums: albs, playlists: pls }
}

/** 专辑 / 歌单曲目：同一套 info[] 形态，分页拉到 total 为止（最多 5 页 × 100 首） */
async function kugouSongList(path: string, idKey: string, id: string): Promise<LibTrack[]> {
  const out: LibTrack[] = []
  for (let page = 1; page <= 5; page++) {
    const r = await req(
      `${KUGOU_API}/${path}?format=json&${idKey}=${encodeURIComponent(id)}&page=${page}&pagesize=100&showtype=1`,
      { headers: KUGOU_HEAD }
    )
    const body = dict(dict(r.json).data)
    const info = arr(body.info)
    out.push(...info.map(kugouTrack).filter((t): t is LibTrack => Boolean(t)))
    const total = num(body.total)
    if (info.length === 0 || (!total && info.length < 100) || (total && page * 100 >= total)) break
  }
  return out
}

async function kugouAlbumTracks(aid: string): Promise<{ name: string; tracks: LibTrack[] }> {
  const tracks = await kugouSongList('album/song', 'albumid', aid)
  if (tracks.length === 0) throw new Error('酷狗没返回这张专辑的曲目')
  return { name: '', tracks }
}

async function kugouAlbumMeta(
  aid: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const r = await req(`${KUGOU_API}/album/info?format=json&albumid=${encodeURIComponent(aid)}`, {
    headers: KUGOU_HEAD
  })
  const d = dict(dict(r.json).data)
  /** album/info 的 songcount 恒 0，真实曲目数以 album/song 的 total 为准 */
  const count = await req(
    `${KUGOU_API}/album/song?format=json&albumid=${encodeURIComponent(aid)}&page=1&pagesize=1&showtype=1`,
    { headers: KUGOU_HEAD }
  )
  const name = str(d.albumname)
  if (!name) throw new Error('酷狗查不到这张专辑')
  return {
    name,
    cover: kgImg(str(d.imgurl), `https://imge.kugou.com/stdmusic/240/${aid}.jpg`),
    count: num(dict(dict(count.json).data).total) || num(d.songcount),
    artist: str(d.singername) || undefined,
    year: num(str(d.publishtime).slice(0, 4)) || undefined
  }
}

async function kugouPlaylistTracks(pid: string): Promise<{ name: string; tracks: LibTrack[] }> {
  const tracks = await kugouSongList('special/song', 'specialid', pid)
  if (tracks.length === 0) throw new Error('酷狗没返回这个歌单的曲目')
  return { name: '', tracks }
}

async function kugouPlaylistMeta(
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const r = await req(`${KUGOU_API}/special/info?format=json&specialid=${encodeURIComponent(pid)}`, {
    headers: KUGOU_HEAD
  })
  const d = dict(dict(r.json).data)
  const name = str(d.specialname)
  if (!name) throw new Error('酷狗查不到这个歌单')
  return {
    name,
    cover: kgImg(str(d.imgurl)),
    count: num(d.songcount),
    creator: str(d.nickname) || undefined
  }
}

/** 首页：酷狗没有匿名推荐接口，歌用「热歌」搜索兜底，歌单用手机站 plist 首页的真歌单 */
async function kugouHome(): Promise<LibHome> {
  const songs = (await kugouSearch('热歌')).tracks
  let playlists: LibPlaylist[] = []
  let albums: LibAlbum[] = []
  try {
    const r = await req('http://m.kugou.com/plist/index&json=true', { headers: KUGOU_M_HEAD })
    const list = dict(dict(dict(r.json).plist).list)
    playlists = arr(list.info)
      .slice(0, 6)
      .map(kugouPlaylistRef)
      .filter((p): p is LibPlaylist => Boolean(p))
  } catch {
    /* 手机站挂了就只给歌，不编歌单 */
  }
  /** 专辑卡直接从热歌里按 album_id 收，封面是真的（不另外请求专辑接口） */
  const seen = new Set<string>()
  for (const t of songs) {
    const aid = t.albumId
    if (!aid || !t.album || seen.has(aid)) continue
    seen.add(aid)
    albums.push({
      id: aid,
      platform: 'kugou' as PlatformId,
      name: t.album,
      artist: t.artist,
      cover: t.cover
    })
  }
  return { songs, playlists, albums: albums.slice(0, 12) }
}

/**
 * 酷狗直链：手机站 getSongInfo（cmd=playInfo）
 * 免费曲直接给 sharefs 的 mp3；付费/会员曲只回 error:"需要付费"，不返回 url。
 * 带登录 cookie 时再试一次，vip 账号的曲目也能出 url。
 */
async function kugouStream(hash: string, cookie: string, sessionFetch?: SessionFetch): Promise<LibStream> {
  const r = await req(`${KUGOU_M_PLAY}${encodeURIComponent(hash)}`, {
    headers: KUGOU_M_HEAD,
    sessionFetch,
    cookie
  })
  const j = dict(r.json)
  const url = str(j.url)
  if (url) {
    return {
      url: url.replace(/^http:/, 'https:'),
      ...cnAudio(j, url),
      duration: num(j.timeLength) ? num(j.timeLength) * 1000 : undefined
    }
  }
  const err = str(j.error)
  if (err.includes('付费') || err.includes('Vip') || err.includes('会员')) {
    throw new Error('这首歌在酷狗是付费/会员曲目：免费接口不给直链，登录酷狗会员账号后再播')
  }
  throw new Error(`酷狗没给播放地址（${err || r.status}）`)
}

/* --------------------------------- QQ ---------------------------------- */

/** 文件大小非零表示曲库有该版本。旧式 size320/128 仅说明码率档位。 */
function qqCatalogAudio(o: Obj): LibAudio {
  const file = dict(o.file)
  const versions: [string, string, number?][] = [
    ['size_flac', 'flac'], ['sizeflac', 'flac'], ['size_ape', 'ape'], ['sizeape', 'ape'],
    ['size_320mp3', 'mp3', 320000], ['size320', '', 320000], ['size_192ogg', 'ogg', 192000],
    ['size_128mp3', 'mp3', 128000], ['size128', '', 128000], ['size_96aac', 'aac', 96000]
  ]
  for (const [key, format, bitrate] of versions) {
    if (num(file[key]) > 0 || num(o[key]) > 0) return { format: format || undefined, bitrate, catalogOnly: true }
  }
  return {}
}

/** QQ 曲目：搜索（songmid/songname/albummid）与 musicu（mid/name/album.mid）两种形态统一 */
export function qqTrack(raw: unknown): LibTrack | null {
  const o = dict(raw)
  const mid = str(o.mid) || str(o.songmid)
  if (!mid) return null
  const album = dict(o.album)
  const albumMid = str(album.mid) || str(o.albummid)
  const title = str(o.name) || str(o.title) || str(o.songname)
  if (!title) return null
  const singers = arr(o.singer).length ? arr(o.singer) : arr(o.singers)
  return {
    id: mid,
    ...qqCatalogAudio(o),
    platform: 'qq' as PlatformId,
    title,
    artist: singers
      .map((s) => str(dict(s).name))
      .filter(Boolean)
      .join(' / '),
    album: str(album.name) || str(o.albumname),
    albumId: albumMid || undefined,
    duration: (num(o.interval) || num(o.songInterval)) * 1000,
    cover: albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` : ''
  }
}

const QQ_HEAD = { Referer: 'https://y.qq.com/portal/player.html', 'User-Agent': UA }

async function qqSearch(kw: string): Promise<LibSearch> {
  const list = await qqCatalog(kw, 20)
  const tracks = list.map(qqTrack).filter((t): t is LibTrack => Boolean(t))
  /** QQ 搜索不给专辑实体，就从命中的曲目里按 albummid 去重收专辑卡（名称/封面/艺人都来自真数据） */
  const seen = new Set<string>()
  const albums: LibAlbum[] = []
  for (const t of tracks) {
    const aid = t.albumId
    if (!aid || !t.album || seen.has(aid)) continue
    seen.add(aid)
    albums.push({
      id: aid,
      platform: 'qq' as PlatformId,
      name: t.album,
      artist: t.artist,
      cover: t.cover
    })
  }
  return { tracks, albums: albums.slice(0, 12), playlists: [] }
}

const QQ_VKEY = 'https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='

/** musicu 统一入口：把 req_0 的 data 取出来 */
async function qqMusicu(body: Obj, cookie = ''): Promise<Obj> {
  const r = await req(QQ_VKEY + encodeURIComponent(JSON.stringify(body)), { headers: QQ_HEAD, cookie })
  return dict(dict(dict(r.json).req_0).data)
}

/** QQ 专辑曲目：music.musichallAlbum.AlbumSongList（真机验证：叶惠美 albumMid → 11 首） */
async function qqAlbumTracks(albumMid: string): Promise<{ name: string; tracks: LibTrack[] }> {
  const data = await qqMusicu({
    comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    req_0: {
      module: 'music.musichallAlbum.AlbumSongList',
      method: 'GetAlbumSongList',
      param: { albumMid, begin: 0, num: 200, order: 2 }
    }
  })
  const tracks = arr(data.songList)
    .map((x) => qqTrack(dict(dict(x).songInfo)))
    .filter((t): t is LibTrack => Boolean(t))
  if (tracks.length === 0) throw new Error('QQ 没返回这张专辑的曲目')
  return { name: '', tracks }
}

async function qqAlbumMeta(
  albumMid: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  /** fcg_v8_album_info_cp 必须带 uin/loginUin/hostUin，否则 1101 para error（已实测） */
  const r = await req(
    `https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?albummid=${encodeURIComponent(albumMid)}` +
      '&g_tk=5381&uin=0&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0',
    { headers: QQ_HEAD }
  )
  const d = dict(dict(r.json).data)
  const name = str(d.name)
  if (!name) throw new Error('QQ 查不到这张专辑')
  return {
    name,
    cover: `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`,
    count: num(d.cur_song_num) || num(d.total_song_num),
    artist: str(d.singername) || undefined,
    year: num(str(d.aDate).slice(0, 4)) || undefined
  }
}

/** QQ 歌单数据：music.srfDissInfo.DissInfo / CgiGetDiss（dirinfo + songlist 都在一次请求里） */
async function qqDissData(disstid: string): Promise<Obj> {
  const data = await qqMusicu({
    comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    req_0: {
      module: 'music.srfDissInfo.DissInfo',
      method: 'CgiGetDiss',
      param: {
        disstid: Number(disstid) || disstid,
        dirid: 0,
        tag: 1,
        song_begin: 0,
        song_num: 200,
        userinfo: 1,
        pic_dpi: 800
      }
    }
  })
  if (num(data.code) !== 0) throw new Error(`QQ 歌单接口 ${num(data.code) || '异常'}（${str(data.msg) || '拿不到数据'}）`)
  return data
}

/**
 * QQ 巅峰榜：榜单本身就是一份「歌单」，走 fcg_v8_toplist_cp。
 * 实测 topid 26/27/4/62/58 都有真数据（songlist + topinfo.ListName）。
 * 榜单 id 在曲库层统一写成 `top:<topid>`，避免和真的 disstid 混淆（disstid 26 会报 -100006）。
 */
const QQ_TOP_PREFIX = 'top:'

async function qqToplist(
  topId: string,
  num = 40
): Promise<{ name: string; cover: string; tracks: LibTrack[] }> {
  const r = await req(
    `https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=${encodeURIComponent(topId)}&format=json&` +
      `inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&tpl=3&page=detail&type=top&` +
      `song_begin=0&song_num=${num}`,
    { headers: QQ_HEAD }
  )
  const root = dict(r.json)
  const inner = dict(root.data)
  const body = arr(inner.songlist).length > 0 ? inner : root
  const topinfo = dict(body.topinfo)
  const list = arr(body.songlist).length > 0 ? arr(body.songlist) : arr(body.list)
  const tracks = list
    .map((x) => {
      const raw = dict(x)
      /** 榜单条目把歌裹在 data 里 */
      const song = dict(raw.data)
      return qqTrack(str(song.mid) || str(song.songmid) ? song : raw)
    })
    .filter((t): t is LibTrack => Boolean(t))
  const name = str(topinfo.ListName) || str(topinfo.title) || `QQ 榜单 ${topId}`
  /** 榜单头图就是这份「歌单」的封面（http → https，否则会被 CSP 拦） */
  const cover = (str(topinfo.headPic_v12) || str(topinfo.MacDetailPicUrl) || str(topinfo.MacListPicUrl)).replace(
    /^http:/,
    'https:'
  )
  return { name, cover, tracks }
}

async function qqPlaylistTracks(disstid: string): Promise<{ name: string; tracks: LibTrack[] }> {
  if (disstid.startsWith(QQ_TOP_PREFIX)) {
    const top = await qqToplist(disstid.slice(QQ_TOP_PREFIX.length))
    if (top.tracks.length === 0) throw new Error('QQ 榜单没返回曲目')
    return { name: top.name, tracks: top.tracks }
  }
  const data = await qqDissData(disstid)
  const tracks = arr(data.songlist).map(qqTrack).filter((t): t is LibTrack => Boolean(t))
  if (tracks.length === 0) throw new Error('QQ 没返回这个歌单的曲目')
  return { name: str(dict(data.dirinfo).title), tracks }
}

async function qqPlaylistMeta(
  disstid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  if (disstid.startsWith(QQ_TOP_PREFIX)) {
    const top = await qqToplist(disstid.slice(QQ_TOP_PREFIX.length))
    return { name: top.name, cover: top.cover || (top.tracks[0]?.cover ?? ''), count: top.tracks.length }
  }
  const data = await qqDissData(disstid)
  const dir = dict(data.dirinfo)
  const name = str(dir.title)
  if (!name) throw new Error('QQ 查不到这个歌单')
  const first = qqTrack(arr(data.songlist)[0])
  return {
    name,
    /** dirinfo.picurl 常为空，退回第一首的专辑封面（真图，不是占位图） */
    cover: str(dir.picurl) || first?.cover || '',
    count: num(dir.songnum) || num(data.songlist_size),
    creator: str(dir.host_nick) || undefined
  }
}

/** QQ 巅峰榜：榜单本身就是「歌单」，id 用 top: 前缀走 qqToplist */
const QQ_TOPLISTS: { id: string; name: string }[] = [
  { id: '26', name: '巅峰榜·热歌' },
  { id: '27', name: '巅峰榜·新歌' },
  { id: '4', name: '巅峰榜·流行指数' },
  { id: '62', name: '飙升榜' },
  { id: '58', name: '说唱榜' }
]

async function qqHome(): Promise<LibHome> {
  const songs = (await qqSearch('热门')).tracks
  const seen = new Set<string>()
  const albums: LibAlbum[] = []
  for (const t of songs) {
    const aid = t.albumId
    if (!aid || !t.album || seen.has(aid)) continue
    seen.add(aid)
    albums.push({ id: aid, platform: 'qq' as PlatformId, name: t.album, artist: t.artist, cover: t.cover })
  }
  /** 榜单卡片的名字与海报都从榜单接口取真值（只取 1 首，响应很小），取不到才退回本地静态名 */
  const playlists: LibPlaylist[] = await Promise.all(
    QQ_TOPLISTS.map(async (x) => {
      try {
        const top = await qqToplist(x.id, 1)
        return {
          id: `${QQ_TOP_PREFIX}${x.id}`,
          platform: 'qq' as PlatformId,
          name: top.name || x.name,
          cover: top.cover || top.tracks[0]?.cover || ''
        }
      } catch {
        return { id: `${QQ_TOP_PREFIX}${x.id}`, platform: 'qq' as PlatformId, name: x.name, cover: '' }
      }
    })
  )
  return { songs, playlists, albums: albums.slice(0, 12) }
}

/**
 * QQ 直链：musicu 的 CgiGetVkey 会给每首歌下发 purl（服务器侧的 vkey 打包结果）。
 * 免费曲免登录就有 purl；付费曲 purl 为空 —— 这时如实报「要会员/登录」，
 * 不拼 ws/isure/dl 那几个 403 的老地址（实测全 403）。
 */
async function qqStream(mid: string, cookie: string, sessionFetch?: SessionFetch): Promise<LibStream> {
  const uin = (cookie.match(/(?:^|;\s*)uin=o?0*(\d+)/)?.[1] ?? '0') || '0'
  const body = {
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        guid: '10000',
        songmid: [mid],
        songtype: [0],
        uin,
        loginflag: 1,
        platform: '20'
      }
    },
    loginUin: uin,
    comm: { uin, format: 'json', ct: 24, cv: 0 }
  }
  const r = await req(QQ_VKEY + encodeURIComponent(JSON.stringify(body)), {
    headers: { Referer: 'https://y.qq.com/', 'User-Agent': UA },
    sessionFetch,
    cookie
  })
  const data = dict(dict(dict(r.json).req_0).data)
  const info = dict(arr(data.midurlinfo)[0])
  const purl = str(info.purl)
  if (!purl) {
    throw new Error('QQ 音乐未返回播放地址，请检查网络、登录状态或歌曲权限')
  }
  const sip = arr(data.sip)
    .map(str)
    .find((s) => s.includes('aqqmusic')) ?? str(arr(data.sip)[0])
  const base = (sip || 'https://aqqmusic.tc.qq.com/').replace(/^http:/, 'https:')
  const url = new URL(purl, base).href.replace(/^http:/, 'https:')
  if (!url.startsWith('https://')) throw new Error('QQ 音乐播放地址无效')
  const audio = cnAudio(info, url)
  if (!audio.format && info.filename) audio.format = cnAudio({}, str(info.filename)).format
  return { url, ...audio }
}

/* ------------------------------- 对外入口 ------------------------------- */

/** 支持站内曲库的来源，登录和权限仍由各音源决定。 */
export const LIBRARY_PLATFORMS: PlatformId[] = [
  'netease',
  'kugou',
  'qq',
  'apple',
  'qishui',
  'navidrome',
  'subsonic',
  'audiostation',
  'emby',
  'jellyfin'
]

export async function search(id: PlatformId, kw: string, cookie = ''): Promise<LibSearch> {
  const q = kw.trim()
  if (!q) return { tracks: [], albums: [], playlists: [] }
  if (isServerPlatform(id)) return shSearch(id, q)
  if (id === 'netease') return netSearch(q)
  if (id === 'kugou') return kugouSearch(q)
  if (id === 'qq') return qqSearch(q)
  if (id === 'apple') return appleSearch(q)
  if (id === 'qishui') return qishui().search(q)
  throw new Error(`${id} 的曲库接口还没接（Folia 侧走它自己的 SDK）`)
}

export async function home(id: PlatformId, cookie = '', region?: 'cn' | 'tw'): Promise<LibHome> {
  if (isServerPlatform(id)) return shHome(id)
  if (id === 'netease') return netHome()
  if (id === 'apple') return appleHome(region)
  if (id === 'kugou') return kugouHome()
  if (id === 'qq') return qqHome()
  if (id === 'qishui') return qishui().home()
  throw new Error(`${id} 的曲库接口还没接`)
}

export async function playlistTracks(
  id: PlatformId,
  pid: string,
  cookie = ''
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  if (isServerPlatform(id)) return shPlaylistTracks(id, pid)
  if (id === 'netease') return netPlaylistTracks(pid)
  if (id === 'kugou') return kugouPlaylistTracks(pid)
  if (id === 'qq') return qqPlaylistTracks(pid)
  if (id === 'qishui') return qishui().playlistTracks(pid)
  throw new Error(`${id} 的歌单曲目接口还没接`)
}

export async function playlistMeta(
  id: PlatformId,
  pid: string,
  cookie = ''
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  if (isServerPlatform(id)) return shPlaylistMeta(id, pid)
  if (id === 'netease') return netPlaylistMeta(pid)
  if (id === 'kugou') return kugouPlaylistMeta(pid)
  if (id === 'qq') return qqPlaylistMeta(pid)
  if (id === 'qishui') return qishui().playlistMeta(pid)
  throw new Error(`${id} 的歌单详情接口还没接`)
}

export async function albumMeta(
  id: PlatformId,
  aid: string,
  cookie = ''
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  if (isServerPlatform(id)) return shAlbumMeta(id, aid)
  if (id === 'netease') return netAlbumMeta(aid)
  if (id === 'apple') return appleAlbumMeta(aid)
  if (id === 'kugou') return kugouAlbumMeta(aid)
  if (id === 'qq') return qqAlbumMeta(aid)
  throw new Error(`${id} 的专辑详情接口还没接`)
}

export async function albumTracks(
  id: PlatformId,
  aid: string,
  cookie = ''
): Promise<{ name: string; tracks: LibTrack[] }> {
  if (isServerPlatform(id)) return shAlbumTracks(id, aid)
  if (id === 'netease') return netAlbumTracks(aid)
  if (id === 'apple') return appleAlbumTracks(aid)
  if (id === 'kugou') return kugouAlbumTracks(aid)
  if (id === 'qq') return qqAlbumTracks(aid)
  throw new Error(`${id} 的专辑曲目接口还没接`)
}

export async function stream(id: PlatformId, trackId: string, cookie = '', sessionFetch?: SessionFetch): Promise<LibStream> {
  if (isServerPlatform(id)) return shStream(id, trackId)
  if (id === 'netease') return netStream(trackId, cookie, sessionFetch)
  if (id === 'kugou') return kugouStream(trackId, cookie, sessionFetch)
  if (id === 'qq') return qqStream(trackId, cookie, sessionFetch)
  if (id === 'apple') return appleStream(trackId)
  if (id === 'qishui') return qishui().stream(trackId)
  throw new Error(`${id} 还不支持在线播放`)
}
