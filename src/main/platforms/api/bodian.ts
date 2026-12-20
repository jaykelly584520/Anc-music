/**
 * 波点音乐的曲库接口（v2.10.197）
 *
 * 波点走的是酷我（kuwo）体系，所以这里直接用酷我 PC 端的公开接口：
 *   · 搜索      http://search.kuwo.cn/r.s        （老 PC 端接口，返回 JSON-ish）
 *   · 专辑曲目  http://search.kuwo.cn/r.s?stype=albuminfo&albumid=
 *   · 推荐歌单  http://wapi.kuwo.cn/api/pc/classify/playlist/getRcmPlayList
 *   · 歌单曲目  http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=
 *   · 封面      https://img4.kuwo.cn/star/albumcover/<web_albumpic_short>
 *   · 播放      http://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_x
 *
 * 老实说清楚：酷我免费链只给 **11 秒试听片段**（实测 128kbps / 11.31s）。
 * 整曲要酷我会员账号，PC 的 playUrl 接口需要 kw_token，匿名请求一律
 * {"success":false,"message":"The request is illegal!"}。所以这里给的是真数据 + 官方试听，
 * 不会拿假时长糊弄：试听就是试听。
 */

import { req } from './http'
import type { LibAlbum, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'

const KW_HEAD: Record<string, string> = {
  Referer: 'http://www.kuwo.cn/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
}

type Obj = Record<string, unknown>
const dict = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

/** 酷我老接口的返回是「JSON 风格的字符串」：偶尔带单引号、偶尔带 &nbsp; 实体 */
function looseParse(text: string): Obj | null {
  const tries = [text, text.replace(/'/g, '"').replace(/&nbsp;/g, ' ')]
  for (const t of tries) {
    try {
      return JSON.parse(t) as Obj
    } catch {
      /* 继续试 */
    }
  }
  return null
}

const clean = (s: string): string =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * 酷我配图。实测坑：`img1.kwcdn.kuwo.cn` / `img2.sycdn.kuwo.cn` / `img4.kwcdn.kuwo.cn`
 * 的 https 证书是 *.cdn.myqcloud.com 的（证书名不匹配，Electron 里直接 ERR_CERT），
 * 而 `img1.kuwo.cn` / `img3.kuwo.cn` / `img4.kuwo.cn` 的 https 正常且带 ACAO:*。
 * 所以统一把域名换到 img4.kuwo.cn，路径原样保留。
 */
function kwCover(short: string): string {
  const p = clean(short)
  if (!p) return ''
  if (/^https?:\/\//i.test(p)) {
    try {
      const u = new URL(p)
      if (/kuwo\.cn$/i.test(u.hostname)) return `https://img4.kuwo.cn${u.pathname}${u.search}`
      return p
    } catch {
      return ''
    }
  }
  return `https://img4.kuwo.cn/star/albumcover/${p}`
}

/** 一首歌：搜索/歌单/专辑三处字段名不完全一样，统一在这里啃 */
function kwTrack(raw: unknown): LibTrack | null {
  const o = dict(raw)
  const rid = clean(str(o.MUSICRID)) || clean(str(o.musicrid)) || clean(str(o.rid)) || clean(str(o.DC_TARGETID))
  const idNum = rid.replace(/^MUSIC_/i, '') || clean(str(o.id)) || clean(str(o.audio_id))
  if (!idNum) return null
  const title = clean(str(o.SONGNAME)) || clean(str(o.songname)) || clean(str(o.name)) || clean(str(o.displaysongname))
  if (!title) return null
  const artist =
    clean(str(o.ARTIST)) ||
    clean(str(o.artist)) ||
    clean(str(o.displayartistname)) ||
    clean(str(o.FARTIST)) ||
    clean(str(o.aartist))
  const album = clean(str(o.ALBUM)) || clean(str(o.album)) || clean(str(o.FALBUM)) || clean(str(o.displayalbumname))
  const durSec = num(o.DURATION) || num(o.duration)
  const picShort = str(o.web_albumpic_short) || str(o.albumpic) || str(o.pic120) || str(o.musicPic) || str(o.pic)
  return {
    id: idNum,
    platform: 'bodian',
    title,
    artist,
    album,
    albumId: clean(str(o.ALBUMID)) || clean(str(o.albumid)) || clean(str(o.albumId)) || undefined,
    duration: durSec > 0 ? durSec * 1000 : 0,
    cover: kwCover(picShort),
    preview: true
  }
}

/** 酷我歌单：id / name / img / total / uname */
function kwPlaylist(raw: unknown): LibPlaylist | null {
  const o = dict(raw)
  const id = clean(str(o.id))
  if (!id) return null
  const name = clean(str(o.name)) || clean(str(o.title))
  if (!name) return null
  return {
    id,
    platform: 'bodian',
    name,
    cover: kwCover(str(o.img) || str(o.pic)),
    count: num(o.total) || num(o.trackCount) || undefined,
    creator: clean(str(o.uname)) || clean(str(o.creator)) || undefined
  }
}

/** 搜索：歌曲 + 专辑（酷我的歌单搜索接口只回歌曲，所以歌单不给假数据） */
export async function bdSearch(kw: string): Promise<LibSearch> {
  const q = encodeURIComponent(kw)
  const [songRes, albumRes] = await Promise.all([
    req(
      `http://search.kuwo.cn/r.s?client=kt&all=${q}&pn=0&rn=20&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json`,
      { headers: KW_HEAD, timeout: 6000 }
    ).catch(() => null),
    req(
      `http://search.kuwo.cn/r.s?client=kt&all=${q}&pn=0&rn=12&ft=album&cluster=0&strategy=2012&encoding=utf8&rformat=json`,
      { headers: KW_HEAD, timeout: 6000 }
    ).catch(() => null)
  ])

  const sj = songRes?.status === 200 ? looseParse(songRes.text) : null
  const aj = albumRes?.status === 200 ? looseParse(albumRes.text) : null
  if (!Array.isArray(sj?.abslist) && !Array.isArray(aj?.albumlist)) throw new Error('酷我曲库搜索暂不可用')
  const tracks = arr(dict(sj).abslist)
    .map(kwTrack)
    .filter((t): t is LibTrack => Boolean(t))

  const albumRaw = arr(dict(aj).albumlist)
  const albums = albumRaw
    .map((raw): LibAlbum | null => {
      const o = dict(raw)
      const id = clean(str(o.albumid)) || clean(str(o.id))
      const name = clean(str(o.name)) || clean(str(o.title)) || clean(str(o.album))
      if (!id || !name || id === '0') return null
      return {
        id,
        platform: 'bodian' as const,
        name,
        artist: clean(str(o.artist)) || clean(str(o.fartist)),
        cover: kwCover(str(o.img) || str(o.hts_img)),
        year: clean(str(o.pub)) ? Number(clean(str(o.pub)).slice(0, 4)) || undefined : undefined,
        count: num(o.musiccnt) || undefined
      }
    })
    .filter((a): a is LibAlbum => Boolean(a))

  return { tracks, albums, playlists: [] }
}

/** 首页：酷我 PC 的「推荐歌单」，再拿第一张歌单的歌当首页歌曲（都是真数据） */
export async function bdHome(): Promise<LibHome> {
  const res = await req(
    'http://wapi.kuwo.cn/api/pc/classify/playlist/getRcmPlayList?loginUid=0&loginSid=0&appUid=0&pn=0&rn=20',
    { headers: KW_HEAD }
  )
  const j = looseParse(res.text)
  const list = dict(dict(j).data).data
  if (!Array.isArray(list)) throw new Error('酷我推荐歌单暂不可用')
  const playlists = list.map(kwPlaylist).filter((p): p is LibPlaylist => Boolean(p))

  let songs: LibTrack[] = []
  const first = playlists[0]
  if (first) {
    const pt = await bdPlaylistTracks(first.id).catch(() => null)
    songs = pt?.tracks.slice(0, 30) ?? []
  }
  return { songs, playlists, albums: [] }
}

/** 歌单曲目 */
export async function bdPlaylistTracks(pid: string): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const res = await req(
    `http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(pid)}&pn=0&rn=100&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.0_W1&newver=1`,
    { headers: KW_HEAD }
  )
  const j = looseParse(res.text)
  const d = dict(j)
  const tracks = arr(d.musiclist)
    .map(kwTrack)
    .filter((t): t is LibTrack => Boolean(t))
  if (tracks.length === 0) throw new Error('酷我没返回这个歌单的曲目（歌单可能是空/私密）')
  return { name: clean(str(d.title)) || '酷我歌单', tracks, cover: kwCover(str(d.pic)) }
}

/** 歌单详情 */
export async function bdPlaylistMeta(pid: string): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const res = await req(
    `http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(pid)}&pn=0&rn=1&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.0_W1&newver=1`,
    { headers: KW_HEAD }
  )
  const d = dict(looseParse(res.text))
  return {
    name: clean(str(d.title)) || '酷我歌单',
    cover: kwCover(str(d.pic)),
    count: num(d.total),
    creator: clean(str(d.uname)) || undefined
  }
}

/** 专辑详情（stype=albuminfo 同时带曲目） */
async function bdAlbumInfo(aid: string): Promise<{ meta: LibAlbum; tracks: LibTrack[] }> {
  const res = await req(
    `http://search.kuwo.cn/r.s?stype=albuminfo&albumid=${encodeURIComponent(aid)}&vipver=1&encoding=utf8&rformat=json&pn=0&rn=100`,
    { headers: KW_HEAD }
  )
  const d = dict(looseParse(res.text))
  const tracks = arr(d.musiclist)
    .map(kwTrack)
    .filter((t): t is LibTrack => Boolean(t))
  const pub = clean(str(d.pub))
  return {
    meta: {
      id: aid,
      platform: 'bodian',
      name: clean(str(d.name)) || '酷我专辑',
      artist: clean(str(d.artist)) || clean(str(d.aartist)),
      cover: kwCover(str(d.img)),
      year: pub ? Number(pub.slice(0, 4)) || undefined : undefined,
      count: num(d.songnum)
    },
    tracks
  }
}

export async function bdAlbumTracks(aid: string): Promise<{ name: string; tracks: LibTrack[] }> {
  const { meta, tracks } = await bdAlbumInfo(aid)
  if (tracks.length === 0) throw new Error('酷我没返回这张专辑的曲目')
  return { name: meta.name, tracks }
}

export async function bdAlbumMeta(
  aid: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const { meta } = await bdAlbumInfo(aid)
  return { name: meta.name, cover: meta.cover, count: meta.count ?? 0, artist: meta.artist, year: meta.year }
}

/**
 * 播放：走酷我 anti.s 取链。
 * 拿回来的是官方免费试听（11 秒），url 是明文 CDN 地址；直接 <audio> 能放。
 */
export async function bdStream(trackId: string, quality = '128kmp3'): Promise<LibStream> {
  const rid = /^MUSIC_/i.test(trackId) ? trackId : `MUSIC_${trackId}`
  const urls = [
    `http://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=${encodeURIComponent(rid)}&br=${encodeURIComponent(quality)}`,
    `http://antiserver.kuwo.cn/anti.s?type=convert_url3&format=mp3&response=url&rid=${encodeURIComponent(rid)}&br=${encodeURIComponent(quality)}`
  ]
  for (const u of urls) {
    const res = await req(u, { headers: KW_HEAD, timeout: 6000 }).catch(() => null)
    if (res?.status !== 200) continue
    const line = res.text.trim()
    if (/^https?:\/\//i.test(line)) {
      // 请求参数只代表期望的音质，播放流没有明确返回码率。
      const format = line.split(/[?#]/)[0].match(/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i)?.[1]?.toLowerCase()
      return { url: line, format, preview: true }
    }
  }
  throw new Error('酷我没给播放地址：免费链只放 11 秒试听，整曲要酷我会员账号')
}
