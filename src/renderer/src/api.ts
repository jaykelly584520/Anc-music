import type { Album, Artist, Paged, Playlist, Track, User } from './types'
import { getSource, sourceRevision } from './source'
import { appleRegion } from './applePlayback'
import { appleCollection, isSelfHosted, serverCatalog, parseGuid, platformArtist, platformLibrary, toTrack, type PlatformSource } from './platformLibrary'

export class ApiError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

interface CallOptions {
  method?: string
  body?: unknown
  /** 本请求的超时毫秒数；搜索这类「用户正盯着等」的接口用短超时，别让它拖 20 秒 */
  timeout?: number
}

/** 搜索超时：宁可少几条结果，也不要把输入框按在转圈里等 20 秒 */
const SEARCH_TIMEOUT = 8000

/**
 * 平台曲库分派（v2.10.137）
 *
 * 设置里把曲库来源切到某个平台后，页面照样调 api.xxx()，
 * 这里按来源决定是打飞牛还是打该平台的真实接口，页面一行都不用改。
 * 搜索结果一次拉三家（歌/专辑/歌单），页面通常会连着问三次，做 20 秒缓存。
 */
type LibraryPage = Awaited<ReturnType<typeof platformLibrary.search>>
export type LibrarySeed = { source: PlatformSource; page?: LibraryPage; albums?: Paged<Album> }
const requests = new Map<string, { at: number; data: Promise<LibraryPage> }>()
let firstAlbums: Paged<Album> | undefined
const regionFor = (id: string) => id === 'apple' ? appleRegion() : undefined
const homeKey = (id: PlatformSource) => id === 'apple' ? id + ':' + appleRegion() : id
// 两份 Apple 榜单各自返回，专辑接口超时也不阻塞切换音源和歌曲列表。
const readHome = (id: PlatformSource, part: 'songs' | 'albums' = 'songs') =>
  platformLibrary.home(id, regionFor(id), part)

function chartTracks(page: LibraryPage): Paged<Track> {
  if (!page.tracks.list.length) throw new Error(page.trackError || 'Apple Music 暂未返回歌曲榜，请重试或切换榜单地区')
  return page.tracks
}

// 验证目标音源时不切换全局 source。成功后首页直接复用这次返回的数据。
export async function prepareLibrary(source: PlatformSource): Promise<LibrarySeed> {
  if (source === 'fnos') {
    const albums = unwrap<Album>(await call('/album/list', { page: 1, size: 12 }))
    return { source, albums }
  }
  const key = homeKey(source)
  const page = await readHome(source)
  if (source === 'apple') {
    if (homeKey(source) !== key) throw new Error('榜单地区已更改，请重新检查连接')
    chartTracks(page)
  }
  return { source, page }
}

export function primeLibrary(seed: LibrarySeed): void {
  if (getSource() !== seed.source) return
  firstAlbums = seed.albums
  if (seed.page) requests.set(homeKey(seed.source), { at: Date.now(), data: Promise.resolve(seed.page) })
}

// 同一页会并行请求歌曲、专辑、歌单，复用尚未返回的请求。失败后允许立即重试。
function libraryPage(kw?: string, part: 'songs' | 'albums' = 'songs'): Promise<LibraryPage> {
  const src = getSource()
  const albumChart = src === 'apple' && part === 'albums'
  const key = homeKey(src) + (albumChart ? ':albums' : kw === undefined ? '' : '|' + kw)
  const hit = requests.get(key)
  if (hit && Date.now() - hit.at < 20_000) return hit.data
  const data = kw === undefined ? readHome(src, part) : platformLibrary.search(src, kw, regionFor(src))
  if (requests.size >= 32) requests.delete(requests.keys().next().value!)
  requests.set(key, { at: Date.now(), data })
  const discard = () => { if (requests.get(key)?.data === data) requests.delete(key) }
  void data.then(page => {
    const empty = albumChart ? !page.albums.list.length : !page.tracks.list.length
    if (page.trackError || page.albumError || (src === 'apple' && empty)) discard()
  }, discard)
  return data
}

export function resetLibraryCache(): void {
  requests.clear()
  firstAlbums = undefined
  recentAddedCache = null
}

function relatedArtists(tracks: Track[]): Paged<Artist> {
  const refs = new Map<string, Artist>()
  for (const song of tracks) for (const artist of song.artists ?? []) {
    if (!artist.guid?.startsWith('pl:qishui:r:')) continue
    const old = refs.get(artist.guid)
    if (old) old.trackCount = (old.trackCount ?? 0) + 1
    else refs.set(artist.guid, { ...artist, coverId: song.coverId, trackCount: 1 })
  }
  const list = [...refs.values()]
  return { list, total: list.length }
}

const emptyPage = <T>(): Paged<T> => ({ list: [], total: 0 })

// 平台首页接口一次返回整个结果，本地分页以免探测和翻页反复拿到第一页。
function librarySlice<T>(result: Paged<T>, page: number, size: number): Paged<T> {
  const count = Math.max(1, Math.floor(size))
  const start = Math.max(0, Math.floor(page) - 1) * count
  return { list: result.list.slice(start, start + count), total: result.list.length }
}

export function canEditNas(...guids: string[]): boolean {
  return getSource() === 'fnos' && guids.every(id => Boolean(id) && !/^(pl|local):/.test(id))
}

async function call<T>(path: string, query?: Record<string, unknown>, opts?: CallOptions): Promise<T> {
  if (opts?.method === 'POST') {
    const body = opts.body as { guid?: string; trackGUID?: string; trackGUIDs?: string[] }
    const ids = [body?.guid, body?.trackGUID, ...(body?.trackGUIDs ?? [])].filter((v): v is string => v !== undefined)
    if (!canEditNas(...ids)) {
      throw new ApiError(-1, '此操作仅支持飞牛曲库')
    }
  }
  const res = await window.fn.call({
    path,
    method: opts?.method ?? 'GET',
    query,
    body: opts?.body,
    timeout: opts?.timeout
  })
  if (!res.ok) throw new ApiError(res.code, res.msg)
  return res.data as T
}

/** 兼容不同版本：list 字段可能是 items / rows */
function unwrap<T>(data: unknown): Paged<T> {
  if (Array.isArray(data)) return { list: data as T[], total: data.length }
  const obj = (data ?? {}) as Record<string, unknown>
  const list = (obj.list ?? obj.items ?? obj.rows ?? []) as T[]
  const total = typeof obj.total === 'number' ? obj.total : list.length
  return { list, total }
}

/**
 * 已从飞牛删除的曲目，在飞牛音乐索引还没重算时，
 * 服务端仍会把这行返回。先在客户端剔掉，保证「删完立刻少一首」。
 * 索引重算后服务端自己就没有这行了，集合留着也无害。
 */
const removedGuids = new Set<string>()

export function markTrackRemoved(guid: string): void {
  if (guid) removedGuids.add(guid)
}

/** 重新扫描过 NAS 曲库后，服务端索引已是准的，清掉本地剔除记录（回收站还原的歌才会重新出现） */
export function clearTrackRemovals(): void {
  removedGuids.clear()
}

function live(p: Paged<Track>): Paged<Track> {
  if (removedGuids.size === 0) return p
  const list = p.list.filter((t) => !removedGuids.has(t.guid))
  return { list, total: Math.max(0, p.total - (p.list.length - list.length)) }
}

/** 「最新加入」缓存：键是 nasRev，曲库重扫后 rev 变，自然失效重拉 */
let recentAddedCache: { rev: number; promise: Promise<Track[]> } | null = null

async function readCatalog<T>(fetchRows: (src: PlatformSource) => Promise<T[]>): Promise<T[]> {
  const revision = sourceRevision()
  const rows = await fetchRows(getSource())
  return revision === sourceRevision() ? rows : []
}

export const api = {
  appleSearch: async (kw: string): Promise<LibraryPage> => {
    if (getSource() !== 'apple') throw new Error('请先切换到 Apple Music')
    return libraryPage(kw)
  },
  // One snapshot retains the complete scene catalog and all personal lists.
  sodaHome: async () => {
    if (getSource() !== 'qishui') throw new Error('请先切换到汽水音乐')
    const { tracks, playlists } = await libraryPage()
    return { tracks: tracks.list, playlists: playlists.list }
  },
  me: () => call<User>('/user/me'),

  tracks: async (page = 1, size = 300) => {
    const src = getSource()
    if (src !== 'fnos') return librarySlice((await libraryPage()).tracks, page, size)
    return live(unwrap<Track>(await call('/track/list', { page, size })))
  },

  /** 分页循环拉取全部曲目（服务端单页有上限，直到拿满 total） */
  allTracks: async (): Promise<Track[]> => {
    const src = getSource()
    if (isSelfHosted(src)) return readCatalog(serverCatalog.songs)
    if (src === 'apple') return chartTracks(await libraryPage()).list
    if (src !== 'fnos') return (await libraryPage()).tracks.list
    const atStart = sourceRevision()
    const out: Track[] = []
    const pageSize = 500
    for (let page = 1; page <= 40; page++) {
      const res = live(unwrap<Track>(await call('/track/list', { page, size: pageSize })))
      if (atStart !== sourceRevision()) return []
      out.push(...res.list)
      if (res.total <= out.length || res.list.length === 0) break
    }
    return out
  },
  /**
   * 最新加入：全库按入库时间倒序，首页区块与「最近加入」页共用一份结果。
   * 全库要翻好几页，同一 nasRev（曲库没重扫）只拉一次，后续点「查看全部」直接命中缓存。
   */
  recentAdded: async (rev: number, limit = 12): Promise<Track[]> => {
    if (!recentAddedCache || recentAddedCache.rev !== rev) {
      const promise = api
        .allTracks()
        .then((all) => all.slice().sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0)))
        .catch(() => [] as Track[])
      recentAddedCache = { rev, promise }
    }
    return (await recentAddedCache.promise).slice(0, limit)
  },

  allAlbums: async (): Promise<Album[]> => {
    if (isSelfHosted(getSource())) return readCatalog(serverCatalog.albums)
    const revision = sourceRevision()
    const first = await api.albums(1, 300)
    const all = [...first.list]
    for (let page = 2; all.length < first.total && page <= 60; page++) {
      if (revision !== sourceRevision()) return []
      const next = await api.albums(page, 300)
      if (!next.list.length) break
      all.push(...next.list)
    }
    return revision === sourceRevision() ? all : []
  },
  allPlaylists: async (): Promise<Playlist[]> => {
    if (isSelfHosted(getSource())) return readCatalog(serverCatalog.playlists)
    return (await api.playlists(1, 300)).list
  },
  albums: async (page = 1, size = 100) => {
    const src = getSource()
    if (src !== 'fnos') {
      const catalog = await libraryPage(undefined, 'albums')
      if (catalog.albumError) throw new Error(catalog.albumError)
      return librarySlice(catalog.albums, page, size)
    }
    if (firstAlbums && page === 1 && size === 12) {
      const result = firstAlbums
      firstAlbums = undefined
      return result
    }
    return unwrap<Album>(await call('/album/list', { page, size }))
  },
  artists: async (page = 1, size = 300) => {
    if (getSource() === 'qishui') return librarySlice(relatedArtists((await libraryPage()).tracks.list), page, size)
    if (getSource() !== 'fnos') return emptyPage<Artist>()
    return unwrap<Artist>(await call('/artist/list', { page, size }))
  },
  playlists: async (page = 1, size = 100) => {
    const src = getSource()
    if (src !== 'fnos') return librarySlice((await libraryPage()).playlists, page, size)
    return unwrap<Playlist>(await call('/playlist/list', { page, size }))
  },

  albumDetail: (guid: string) => {
    const p = parseGuid(guid)
    if (p) {
      /** 平台专辑：真去查一次专辑头信息，标题/封面/曲目数都是真的 */
      return window.fn.platforms
        .libAlbumMeta(p.platform, p.id, regionFor(p.platform))
        .then((r) => {
          if (!r || r.ok !== true) throw new ApiError(r && 'code' in r ? r.code : -1, r && 'msg' in r ? r.msg : '专辑详情没拿到')
          const m = r.data as unknown as { name: string; cover: string; count: number; artist: string; year?: number }
          return {
            guid,
            name: m.name,
            coverId: m.cover,
            trackCount: m.count,
            year: m.year,
            artists: m.artist ? [{ guid: 'pl-ar-0', name: m.artist }] : [],
            sourcePlatform: p.platform
          } as unknown as Album
        })
    }
    return call<Album>('/album/detail', { guid })
  },
  artistDetail: async (guid: string) => {
    if (parseGuid(guid)?.kind === 'r') return (await platformArtist(guid)).artist
    if (guid.startsWith('pl') && /^pl(?:-ar-|:)/.test(guid)) throw new ApiError(-1, '此音源暂无艺人详情')
    return call<Artist>('/artist/detail', { guid })
  },
  playlistDetail: (guid: string) => {
    if (guid.startsWith('pl:apple:p:')) return appleCollection(guid, appleRegion()).then(c=>c.detail)
    const p = parseGuid(guid)
    if (p) {
      return window.fn.platforms
        .libPlaylistMeta(p.platform, p.id)
        .then((r) => {
          if (!r || r.ok !== true) throw new ApiError(r && 'code' in r ? r.code : -1, r && 'msg' in r ? r.msg : '歌单详情没拿到')
          const m = r.data as unknown as { name: string; cover: string; count: number; creator?: string }
          return {
            guid,
            name: m.name,
            coverId: m.cover,
            trackCount: m.count,
            description: m.creator ? `by ${m.creator}` : undefined,
            sourcePlatform: p.platform
          } as unknown as Playlist
        })
    }
    return call<Playlist>('/playlist/detail', { guid })
  },

  /** 实测确认：专辑曲列表参数为 albumGUID，艺人曲列表为 artistGUID，歌单曲列表 guid 即可 */
  albumTracks: async (guid: string) => {
    const p = parseGuid(guid)
    if (p) return platformLibrary.albumTracks(p.platform as PlatformSource, p.id, regionFor(p.platform))
    return live(unwrap<Track>(await call('/track/album-detail/list', { albumGUID: guid, page: 1, size: 500 })))
  },
  artistTracks: async (guid: string) => {
    if (parseGuid(guid)?.kind === 'r') return (await platformArtist(guid)).songs
    if (/^pl(?:-ar-|:)/.test(guid)) throw new ApiError(-1, '此音源暂无艺人详情')
    return live(unwrap<Track>(await call('/track/artist-detail/list', { artistGUID: guid, page: 1, size: 500 })))
  },
  playlistTracks: async (guid: string) => {
    if (guid.startsWith('pl:apple:p:')) return (await appleCollection(guid, appleRegion())).songs
    const p = parseGuid(guid)
    if (p) return platformLibrary.playlistTracks(p.platform as PlatformSource, p.id)
    return live(unwrap<Track>(await call('/track/playlist-detail/list', { guid, page: 1, size: 500 })))
  },

  searchTracks: async (q: string) => {
    if (getSource() !== 'fnos') return (await libraryPage(q)).tracks
    return live(unwrap<Track>(await call('/search/track', { q, page: 1, size: 30 }, { timeout: SEARCH_TIMEOUT })))
  },
  searchAlbums: async (q: string) => {
    if (getSource() !== 'fnos') return (await libraryPage(q)).albums
    return unwrap<Album>(await call('/search/album', { q, page: 1, size: 15 }, { timeout: SEARCH_TIMEOUT }))
  },
  searchArtists: async (q: string) => {
    if (getSource() === 'qishui') return relatedArtists((await libraryPage(q)).tracks.list)
    if (getSource() !== 'fnos') return emptyPage<Artist>()
    return unwrap<Artist>(await call('/search/artist', { q, page: 1, size: 15 }, { timeout: SEARCH_TIMEOUT }))
  },
  searchPlaylists: async (q: string) => {
    if (getSource() !== 'fnos') return (await libraryPage(q)).playlists
    return unwrap<Playlist>(await call('/search/playlist', { q, page: 1, size: 15 }, { timeout: SEARCH_TIMEOUT }))
  },

  favorites: async (offset = 0): Promise<Paged<Track> & { next?: number; note?: string }> => {
    const source = getSource()
    const rev = sourceRevision()
    if (source !== 'fnos') {
      const result = await window.fn.platforms.favorites(source, offset)
      if (rev !== sourceRevision()) throw new Error('音源已切换，收藏已停止加载')
      if (!result?.ok) throw new Error(result?.msg || '未能读取账号收藏')
      const data = result.data as { tracks: Parameters<typeof toTrack>[0][]; total?: number; next?: number; note?: string }
      if (!Array.isArray(data?.tracks) || data.tracks.some(row => row?.platform !== source || !row.id)) {
        throw new Error('收藏来源无效，请刷新')
      }
      return { list: data.tracks.map(toTrack), total: data.total ?? data.tracks.length, next: data.next, note: data.note }
    }
    const raw = unwrap<Track>(await call('/favorite-track/list', { page: Math.floor(offset / 300) + 1, size: 300 }))
    if (rev !== sourceRevision()) throw new Error('音源已切换，收藏已停止加载')
    const page = live(raw)
    return { ...page, list: page.list.map(track => ({ ...track, isFavorite: true })),
      next: raw.list.length && offset + raw.list.length < raw.total ? offset + 300 : undefined }
  },
  /** 实测验证：POST /favorite-track/create { trackGUID } */
  favoriteAdd: async (trackGUID: string) =>
    call('/favorite-track/create', undefined, { method: 'POST', body: { trackGUID } }),
  /** 实测验证：POST /favorite-track/delete { trackGUID } */
  favoriteRemove: async (trackGUID: string) =>
    call('/favorite-track/delete', undefined, { method: 'POST', body: { trackGUID } }),
  /** 实测验证：POST /playlist/create { name }，返回新歌单 { guid, name, coverId... } */
  playlistCreate: async (name: string) =>
    call<{ guid: string; name: string }>('/playlist/create', undefined, { method: 'POST', body: { name } }),
  /** 实测验证：POST /playlist/delete { guid } */
  playlistDelete: async (guid: string) =>
    call('/playlist/delete', undefined, { method: 'POST', body: { guid } }),
  /** 实测验证：POST /playlist/add-track { guid, trackGUIDs } */
  playlistAddTracks: async (guid: string, trackGUIDs: string[]) =>
    call('/playlist/add-track', undefined, { method: 'POST', body: { guid, trackGUIDs } }),
  history: async () => {
    if (getSource() !== 'fnos') return emptyPage<Track>()
    return live(unwrap<Track>(await call('/play-history/list', { page: 1, size: 50 })))
  },

  /**
   * 播放记录上报（同步到飞牛官方「最近播放」）。
   * 逆向自官方 web 播放器：POST /event/report，
   * body = { events: [{ eventType: 'track_play', occurredAt: <毫秒时间戳>, payload: { trackGUID } }] }
   */
  reportPlay: async (trackGUID: string) => {
    /** 平台曲库的歌不属于飞牛，别往飞牛上报（会把本地最近播放写脏） */
    if (getSource() !== 'fnos' || /^(pl|local):/.test(trackGUID)) return null
    return call('/event/report', undefined, {
      method: 'POST',
      body: { events: [{ eventType: 'track_play', occurredAt: Date.now(), payload: { trackGUID } }] }
    })
  },

  /** 实测确认：参数名为 trackGUID（大写），返回 { list, preferred } */
  lyricRaw: (guid: string): Promise<unknown> => {
    const p = parseGuid(guid)
    /** 平台曲目：先拿歌名走该平台的歌词接口（统一 lrc / krc 逐字模型） */
    if (p) {
      return Promise.resolve({ platformLyricQuery: p.platform })
    }
    return call('/lyric/list', { trackGUID: guid })
  }
}
