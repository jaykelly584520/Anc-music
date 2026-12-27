import type { LibAlbum, LibAudio, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'

// 榜单只取用户所选地区。公开搜索在当地没有可用结果时可补充台湾目录。
type Region = 'cn' | 'tw'
const regionOf = (region: Region): Region => region === 'tw' ? 'tw' : 'cn'
export const APPLE_STOREFRONT = 'tw'
const BASE = 'https://itunes.apple.com'
type Row = Record<string, unknown>
const obj = (v: unknown): Row => v && typeof v === 'object' ? v as Row : {}
const str = (v: unknown): string => typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
const idOf = (v: unknown): string => /^[1-9]\d*$/.test(str(v)) ? str(v) : ''

// RSS also serves non-square thumbnails such as 100x134bb.jpg. Apple's bb
// transform fits the original aspect ratio inside the requested bounding box.
function art(row: Row): string {
  const url = str(row.artworkUrl600) || str(row.artworkUrl100) || str(row.artworkUrl60) || str(row.artworkUrl30)
  if (!/^https?:\/\/(?:[\w-]+\.)*mzstatic\.com\//i.test(url)) return url
  const path = url.split(/[?#]/, 1)[0]
  const size = /\/(\d+)x(\d+)(?:bb)?\.(jpe?g|png|webp|avif)$/i.exec(path)
  if (!size || Math.max(Number(size[1]), Number(size[2])) >= 1200) return url
  return path.slice(0, size.index) + '/1200x1200bb.' + size[3] + url.slice(path.length)
}

class ChartUnavailableError extends Error {}

// 仅用于公开目录。主进程直连失败时走 Chromium 的系统网络设置，不带账号凭证。
type CatalogFetch = (url: string, init: RequestInit) => Promise<Response>
let systemFetch: CatalogFetch | undefined
export function setAppleCatalogFallback(request: CatalogFetch): void {
  systemFetch = request
}

async function requestCatalog(url: string): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(7000) })
  } catch {
    if (systemFetch) {
      try {
        return await systemFetch(url, { credentials: 'omit', signal: AbortSignal.timeout(5500) })
      } catch { /* 只向界面返回简短错误 */ }
    }
    throw new Error('Apple Music 暂时无法连接，请检查网络后重试')
  }
  return response
}

async function results(url: string, chart = false): Promise<Row[]> {
  const response = await requestCatalog(url)
  if (response.status === 429) throw new Error('Apple Music 请求过于频繁，请稍后重试')
  if (!response.ok) {
    const Failure = chart && (response.status >= 500 || response.status === 404) ? ChartUnavailableError : Error
    throw new Failure(`Apple Music 请求失败（HTTP ${response.status}）`)
  }
  const doc = obj(await response.json().catch(() => null))
  const list = (chart ? obj(doc.feed) : doc).results
  if (!Array.isArray(list)) {
    const Failure = chart ? ChartUnavailableError : Error
    throw new Failure('Apple Music 返回的数据无法识别，请稍后重试')
  }
  return list.map(obj)
}

// A short-lived in-memory cache avoids looking up a preview a second time after search.
const previews = new Map<string, { stream: LibStream; expires: number }>()
function preview(row: Row): LibAudio & { duration: number } {
  const id = idOf(row.trackId)
  const url = str(row.previewUrl)
  const full = Number(str(row.trackTimeMillis))
  // trackTimeMillis is the length of the full recording. The public response
  // doesn't tell us where the excerpt starts, so don't assume a zero offset.
  const info: LibAudio & { duration: number } = { preview: true, duration: 30000 }
  if (Number.isSafeInteger(full) && full > 0) {
    info.fullDurationMs = full
    info.duration = Math.min(info.duration, full)
  }
  if (!id || !/^https:\/\/[\w.-]+\/(?!\/)/i.test(url)) return info
  const file = url.split(/[?#]/, 1)[0].split('/').pop() ?? ''
  const format = /\.(m4a|m4p|mp3|aac|flac|mp4)$/i.exec(file)?.[1].toLowerCase()
  if (format) info.format = format
  // The container alone doesn't identify the codec. Apple uses *.aac.p.m4a
  // for AAC excerpts, but supplies no bitrate, sample rate or bit depth.
  if (format === 'aac' || /\.aac\.p\.m4[ap]$/i.test(file)) info.codec = 'AAC'
  previews.delete(id)
  if (previews.size >= 120) previews.delete(previews.keys().next().value!)
  previews.set(id, { stream: { ...info, url }, expires: Date.now() + 120000 })
  return info
}

function tracks(rows: Row[]): LibTrack[] {
  const unique = new Map<string, LibTrack>()
  for (const row of rows) {
    const id = idOf(row.trackId)
    const title = str(row.trackName)
    if (!id || !title || (row.kind && row.kind !== 'song') || unique.has(id)) continue
    const audio = preview(row)
    unique.set(id, {
      id, title, platform: 'apple', artist: str(row.artistName),
      album: str(row.collectionName), albumId: idOf(row.collectionId) || undefined,
      ...audio, cover: art(row), quality: '试听'
    })
  }
  return [...unique.values()]
}

function albums(rows: Row[]): LibAlbum[] {
  const unique = new Map<string, LibAlbum>()
  for (const row of rows) {
    const id = idOf(row.collectionId)
    const name = str(row.collectionName)
    if (!id || !name || (row.wrapperType && row.wrapperType !== 'collection') || unique.has(id)) continue
    unique.set(id, {
      id, name, platform: 'apple', artist: str(row.artistName), cover: art(row),
      year: Number(str(row.releaseDate).slice(0, 4)) || undefined, count: Number(row.trackCount) || undefined
    })
  }
  return [...unique.values()]
}

async function catalog(songs: Promise<Row[]>, collections: Promise<Row[]>): Promise<LibSearch> {
  const [s, a] = await Promise.allSettled([songs, collections])
  const found = s.status === 'fulfilled' ? tracks(s.value) : []
  const records = a.status === 'fulfilled' ? albums(a.value) : []
  if (!found.length && !records.length) {
    if (s.status === 'rejected') throw s.reason
    if (a.status === 'rejected') throw a.reason
  }
  return {
    tracks: found, albums: records, playlists: [],
    ...(s.status === 'rejected' ? { trackError: s.reason instanceof Error ? s.reason.message : '歌曲加载失败' } : {}),
    ...(a.status === 'rejected' ? { albumError: a.reason instanceof Error ? a.reason.message : '专辑加载失败' } : {})
  }
}

export async function appleSearch(kw: string, region: Region = APPLE_STOREFRONT): Promise<LibSearch> {
  const term = encodeURIComponent(kw.trim())
  if (!term) return { tracks: [], albums: [], playlists: [] }
  const country = regionOf(region)
  let supplemented = false
  const search = async (entity: 'song' | 'album'): Promise<Row[]> => {
    const query = (market: Region) => results(BASE + '/search?term=' + term + '&country=' + market + '&limit=25&entity=' + entity)
    const local = await query(country)
    if (local.length || country === APPLE_STOREFRONT) return local
    const more = await query(APPLE_STOREFRONT)
    if (more.length) supplemented = true
    return more
  }
  const found = await catalog(search('song'), search('album'))
  if (supplemented) found.catalogNote = '含台湾公开目录结果，播放地区仍为中国大陆'
  return found
}

async function chart(region: Region, kind: 'songs' | 'albums' | 'playlists'): Promise<Row[]> {
  const read = (count: number) => results('https://rss.marketingtools.apple.com/api/v2/' + region +
    '/music/most-played/' + count + '/' + kind + '.json', true)
  // 某一份榜单可能独立为空或暂时出错。只在同一地区补取小榜，限流时不追发。
  try {
    const rows = await read(50)
    if (rows.length) return rows
  } catch (e) {
    if (!(e instanceof ChartUnavailableError)) throw e
  }
  return read(20)
}

const playlistId = /^pl\.[a-zA-Z0-9-]{1,100}$/

// Only Apple artwork may be passed from the public playlist page to the renderer.
// Preserve Apple's localization and crop suffix (e.g. 100x100SC.DN02.jpg).
function playlistArt(value: unknown): string {
  const url = str(value)
  return /^https:\/\/(?:[\w-]+\.)+mzstatic\.com\//i.test(url)
    ? url.replace('{w}', '600').replace('{h}', '600').replace('{f}', 'jpg').replace('/100x100', '/600x600')
    : ''
}

export async function appleEditorial(region: Region = 'cn'): Promise<LibPlaylist[]> {
  const rows = await chart(regionOf(region), 'playlists')
  const unique = new Map<string, LibPlaylist>()
  for (const row of rows) {
    const id = str(row.id)
    const name = str(row.name)
    if (!name || !playlistId.test(id) || (row.kind && row.kind !== 'playlists') || unique.has(id)) continue
    unique.set(id, { platform: 'apple', id, name, cover: playlistArt(row.artworkUrl100),
      creator: str(row.artistName) || 'Apple Music' })
  }
  if (!unique.size) throw new Error('Apple Music 暂未返回该地区的热门歌单')
  return [...unique.values()]
}

function pageData(html: string): Row[] {
  const json = html.match(/<script\b[^>]*\bid=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]
  if (!json) return []
  try {
    const pages = obj(JSON.parse(json)).data
    const sections = Array.isArray(pages) && obj(obj(pages[0]).data).sections
    return Array.isArray(sections) ? sections.map(obj) : []
  } catch { return [] }
}

// JSON-LD gives the ordered track IDs. The public track list adds artist, album,
// artwork and precise duration. Never use the page's playback or session data.
export async function applePlaylistTracks(id: string, region: Region = 'cn'): Promise<{ name: string; cover: string; tracks: LibTrack[] }> {
  if (typeof id !== 'string' || !playlistId.test(id)) throw new Error('Apple Music 歌单编号无效')
  const base = 'https://music.apple.com/' + regionOf(region) + '/'
  const response = await requestCatalog(base + 'playlist/' + id)
  if (response.status === 429) throw new Error('Apple Music 请求过于频繁，请稍后重试')
  if (!response.ok) throw new Error('Apple Music 歌单暂时无法读取，请稍后重试')
  const html = await response.text()
  const playlist = [...linkedData(html)].find(row => {
    const url = str(row.url).split(/[?#]/, 1)[0]
    return row['@type'] === 'MusicPlaylist' && url.startsWith(base + 'playlist/') && url.endsWith('/' + id)
  })
  // A region redirect can return HTTP 200 with an entirely unrelated catalogue.
  if (!playlist) throw new Error('Apple Music 未返回该地区的歌单，请检查所选地区')
  const sections = pageData(html)
  const items = (key: string): Row[] => {
    const list = sections.find(s => s.id === key + ' - ' + id)?.items
    return Array.isArray(list) ? list.map(obj) : []
  }
  const artwork = (row: Row) => playlistArt(obj(obj(row.artwork).dictionary).url)
  const cover = artwork(items('playlist-detail-header-section')[0] ?? {}) || playlistArt(playlist.image)
  const details = new Map<string, Row>()
  for (const row of items('track-list')) {
    const desc = obj(row.contentDescriptor)
    const trackId = idOf(obj(desc.identifiers).storeAdamID)
    if (desc.kind !== 'song' || !trackId) continue
    const url = str(desc.url)
    const album = Array.isArray(row.tertiaryLinks) ? obj(row.tertiaryLinks[0]) : undefined
    details.set(trackId, {
      trackName: str(row.title), artistName: str(row.artistName), collectionName: str(album?.title),
      collectionId: url.startsWith(base + 'album/') ? idOf(url.split('?', 1)[0].split('/').pop()) : '',
      artworkUrl100: artwork(row), trackTimeMillis: row.duration
    })
  }
  const records = Array.isArray(playlist.track) ? playlist.track : playlist.tracks
  const rows: Row[] = []
  for (const raw of Array.isArray(records) ? records : []) {
    const song = recording(obj(raw), base)
    if (!song) continue
    const info = details.get(song.trackId)
    rows.push({ ...song, artistName: info?.artistName || song.artistName,
      collectionName: info?.collectionName, collectionId: info?.collectionId,
      trackTimeMillis: info?.trackTimeMillis || song.trackTimeMillis,
      artworkUrl100: info?.artworkUrl100 || playlistArt(obj(raw).image) || cover })
  }
  if (!rows.length) for (const [trackId, info] of details) rows.push({ ...info, trackId })
  const list = tracks(rows)
  if (!list.length) throw new Error('Apple Music 未返回这份歌单的曲目，请稍后重试')
  return { name: str(playlist.name) || 'Apple Music 歌单', cover: cover || list[0].cover, tracks: list }
}

export async function appleHome(region: Region = 'cn', part?: 'songs' | 'albums'): Promise<LibHome> {
  const country = regionOf(region)
  const found = await catalog(
    part === 'albums' ? Promise.resolve([]) : chart(country, 'songs').then(rows => rows.map(row => ({
      ...row, trackId: row.id, trackName: row.name, kind: 'song'
    }))),
    part === 'songs' ? Promise.resolve([]) : chart(country, 'albums').then(rows => rows.map(row => ({
      ...row, collectionId: row.id, collectionName: row.name
    })))
  )
  return { songs: found.tracks, playlists: [], albums: found.albums,
    trackError: found.trackError, albumError: found.albumError }
}

function lookup(id: string, withSongs = false, region: Region = APPLE_STOREFRONT): Promise<Row[]> {
  if (!idOf(id)) throw new Error('Apple Music 曲目或专辑编号无效')
  return results(BASE + '/lookup?id=' + id + '&country=' + regionOf(region) + (withSongs ? '&entity=song&limit=200' : ''))
}

function* linkedData(html: string): Generator<Row> {
  for (const match of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { yield obj(JSON.parse(match[1])) } catch { continue }
  }
}

function artist(row: Row): string {
  return Array.isArray(row.byArtist) ? row.byArtist.map(a => str(obj(a).name)).filter(Boolean).join(' / ') : str(obj(row.byArtist).name)
}

function recording(song: Row, base: string) {
  const href = str(song.url)
  const trackId = idOf(href.split(/[?#]/, 1)[0].split('/').pop())
  if (song['@type'] !== 'MusicRecording' || !href.startsWith(base + 'song/') || !trackId || !str(song.name)) return
  const duration = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(str(song.duration))
  return { kind: 'song', trackId, trackName: str(song.name), artistName: artist(song),
    trackTimeMillis: duration ? Math.round((Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0)) * 1000) : undefined }
}

// iTunes 的部分地区只返回专辑头。此时只读公开专辑页的 MusicAlbum 结构化曲目元数据。
async function albumPage(id: string, region: Region): Promise<Row[]> {
  const base = 'https://music.apple.com/' + region + '/'
  const response = await requestCatalog(base + 'album/' + id)
  if (!response.ok) return []
  for (const album of linkedData(await response.text())) {
    const url = str(album.url).split(/[?#]/, 1)[0]
    if (!url.startsWith(base + 'album/') || !url.endsWith('/' + id) || !Array.isArray(album.tracks)) continue
    const meta = {
      collectionId: id, collectionName: str(album.name), artistName: artist(album),
      artworkUrl100: str(album.image) || str(obj(album.image).url), releaseDate: str(album.datePublished)
    }
    const songs: Row[] = []
    for (const raw of album.tracks) {
      const song = recording(obj(raw), base)
      if (song) songs.push({ ...meta, ...song, wrapperType: 'track', artistName: song.artistName || meta.artistName })
    }
    if (songs.length) return [{ ...meta, wrapperType: 'collection', trackCount: songs.length }, ...songs]
  }
  return []
}

async function fetchAlbum(id: string, region: Region) {
  let rows = await lookup(id, true, region)
  const matching = (items: Row[]) => tracks(items).filter(song => !song.albumId || song.albumId === id)
  let list = matching(rows)
  if (!list.length) {
    const page = await albumPage(id, region)
    if (page.length) rows = [...rows, ...page]
    else if (!rows.length && region !== APPLE_STOREFRONT) rows = await lookup(id, true)
    list = matching(rows)
  }
  const head = albums(rows).find(album => album.id === id)
  if (!head && !list.length) throw new Error('Apple Music 未找到这张专辑')
  return { name: head?.name || list[0]?.album || 'Apple Music 专辑', tracks: list,
    cover: head?.cover || list[0]?.cover || '', count: head?.count || list.length, artist: head?.artist || list[0]?.artist }
}

// 详情页同时读取标题和曲目，共用同一个在途请求。切换地区或重试时不会沿用旧结果。
const pendingAlbums = new Map<string, ReturnType<typeof fetchAlbum>>()
function album(id: string, region: Region) {
  const key = regionOf(region) + ':' + id
  const pending = pendingAlbums.get(key)
  if (pending) return pending
  const job = fetchAlbum(id, regionOf(region)).finally(() => pendingAlbums.delete(key))
  pendingAlbums.set(key, job)
  return job
}

export async function appleAlbumTracks(id: string, region: Region = APPLE_STOREFRONT): Promise<{ name: string; tracks: LibTrack[] }> {
  const { name, tracks } = await album(id, region)
  if (!tracks.length) throw new Error('Apple Music 未返回这张专辑的曲目，请稍后重试')
  return { name, tracks }
}

export async function appleAlbumMeta(id: string, region: Region = APPLE_STOREFRONT) {
  const { name, cover, count, artist } = await album(id, region)
  return { name, cover, count, artist }
}

export async function appleStream(id: string): Promise<LibStream> {
  const cached = previews.get(id)
  if (cached && cached.expires > Date.now()) return { ...cached.stream }
  previews.delete(id)
  const row = (await lookup(id)).find(row => idOf(row.trackId) === id && (!row.kind || row.kind === 'song'))
  if (row) preview(row)
  const found = previews.get(id)
  if (!found) throw new Error('Apple Music 未提供这首歌的试听片段，可在官方页面查看')
  return { ...found.stream }
}
