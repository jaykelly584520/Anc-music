import type { LibAlbum, LibAudio, LibHome, LibSearch, LibStream, LibTrack } from './library'

// iTunes 公开搜索和试听沿用可用的目录，Apple Music 榜单随用户选择的播放地区。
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

async function results(url: string, chart = false): Promise<Row[]> {
  let response: Response
  try {
    response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8500) })
  } catch {
    throw new Error('Apple Music 暂时无法连接，请检查网络后重试')
  }
  if (response.status === 429) throw new Error('Apple Music 请求过于频繁，请稍后重试')
  if (!response.ok) throw new Error(`Apple Music 请求失败（HTTP ${response.status}）`)
  const doc = obj(await response.json().catch(() => null))
  const list = (chart ? obj(doc.feed) : doc).results
  if (!Array.isArray(list)) throw new Error('Apple Music 返回的数据无法识别，请稍后重试')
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
  return { tracks: found, albums: records, playlists: [] }
}

export async function appleSearch(kw: string): Promise<LibSearch> {
  if (!kw.trim()) return { tracks: [], albums: [], playlists: [] }
  const base = `${BASE}/search?term=${encodeURIComponent(kw.trim())}&country=${APPLE_STOREFRONT}&limit=25`
  return catalog(results(base + '&entity=song'), results(base + '&entity=album'))
}

export async function appleHome(region: 'cn' | 'tw' = 'cn'): Promise<LibHome> {
  const base = `https://rss.applemarketingtools.com/api/v2/${region === 'tw' ? 'tw' : 'cn'}/music/most-played/20/`
  const found = await catalog(
    results(base + 'songs.json', true).then(rows => rows.map(row => ({
      ...row, trackId: row.id, trackName: row.name, kind: 'song'
    }))),
    results(base + 'albums.json', true).then(rows => rows.map(row => ({
      ...row, collectionId: row.id, collectionName: row.name
    })))
  )
  return { songs: found.tracks, playlists: [], albums: found.albums }
}

function lookup(id: string, withSongs = false): Promise<Row[]> {
  if (!idOf(id)) throw new Error('Apple Music 曲目或专辑编号无效')
  return results(`${BASE}/lookup?id=${id}&country=${APPLE_STOREFRONT}${withSongs ? '&entity=song&limit=200' : ''}`)
}

export async function appleAlbumTracks(id: string): Promise<{ name: string; tracks: LibTrack[] }> {
  const rows = await lookup(id, true)
  const head = albums(rows).find(album => album.id === id)
  const list = tracks(rows).filter(song => !song.albumId || song.albumId === id)
  if (!head && !list.length) throw new Error('Apple Music 未找到这张专辑')
  return { name: head?.name || list[0]?.album || 'Apple Music 专辑', tracks: list }
}

export async function appleAlbumMeta(id: string): Promise<{ name: string; cover: string; count: number; artist?: string }> {
  const head = albums(await lookup(id)).find(album => album.id === id)
  if (!head) throw new Error('Apple Music 未找到这张专辑')
  return { name: head.name, cover: head.cover, count: head.count ?? 0, artist: head.artist }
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
