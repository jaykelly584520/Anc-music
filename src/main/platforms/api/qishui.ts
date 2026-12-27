import { isSodaStation } from '../../../shared/sodaRadio'
import { randomUUID } from 'node:crypto'
import { connectFoliumQishui } from './foliumQishui'
import type { FoliumSong, FoliumCollection, Seal } from './foliumQishui'
import type { ApiSessions } from './sessions'
import type { FavoriteResult, LibHome, LibPlaylist, LibSearch, LibStream, LibTrack } from './library'
import type { LyricLine, LyricResult, QrStart, QrState } from './types'
import { parseKrc, parseLrc } from './lyric'

const errors: Record<string, string> = {
  'auth-required': '此内容需要先用抖音扫码登录汽水音乐',
  'subscription-required': '当前账号没有这首歌的播放权限',
  'not-public': '此歌单没有公开',
  'not-playable': '汽水未提供可播放的音频，请在官方客户端查看',
  'preview-only': '此曲仅开放试听',
  'region-restricted': '当前地区无法播放这首歌曲',
  'unavailable': '汽水暂未提供此内容',
  'network': '汽水音乐连接失败，稍后可重试',
  'invalid-response': '汽水返回的数据不完整，请稍后重试'
}

async function read<T>(task: Promise<T>): Promise<T> {
  try { return await task }
  catch (err) {
    const code = String((err as { code?: string } | null)?.code ?? '')
    throw new Error(Object.hasOwn(errors, code) ? errors[code] : '汽水音乐暂时无响应，请稍后重试')
  }
}
const validId = (id: string): boolean => /^\d{1,30}$/.test(id)
function requireId(id: string): string {
  // 汽水 ID 超出安全整数范围，始终原样传递。
  if (!validId(id)) throw new Error('汽水音乐编号无效')
  return id
}
function image(raw?: string): string {
  if (!raw) return ''
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
      /\.(byteimg\.com|douyinpic\.com|douyinstatic\.com|pstatp\.com)$/i.test(u.hostname) ? u.href : ''
  } catch { return '' }
}
function sceneImage(info: unknown): string {
  if (typeof info === 'string') return image(info)
  if (!info || typeof info !== 'object') return ''
  const { urls, uri, template_prefix: prefix } = info as { urls?: unknown; uri?: unknown; template_prefix?: unknown }
  if (!Array.isArray(urls)) return ''
  for (const raw of urls) {
    const base = typeof raw === 'string' && image(raw)
    if (!base) continue
    if (!base.endsWith('/')) return base
    if (typeof uri === 'string' && uri) {
      const suffix = typeof prefix === 'string' && prefix ? '~' + prefix + '-image.image' : ''
      return image(base + uri + suffix)
    }
  }
  return ''
}
export function sodaTrack(song: FoliumSong): LibTrack {
  const artists = song.artists.filter(a => a.name)
  const duration = Number.isFinite(song.durationMs) && song.durationMs > 0 ? song.durationMs : 0
  return {
    id: requireId(song.id), platform: 'qishui', title: song.title || '未命名歌曲',
    artist: artists.map(a => a.name).join(' / '),
    artistRefs: artists.map(a => ({ name: a.name, id: a.id && validId(a.id) ? a.id : undefined })),
    album: song.album?.name || '', cover: image(song.album?.coverUrl),
    duration, fullDurationMs: duration || undefined
  }
}
function playlist(p: FoliumCollection): LibPlaylist {
  return { platform: 'qishui', id: p.id, name: p.name, cover: image(p.coverUrl),
    creator: p.creator?.nickname, count: p.trackCount, ...(p.isLiked ? { isLiked: true } : {}) }
}
function distinct<T extends { id: string }>(rows: T[]): T[] {
  return Array.from(new Map(rows.map(row => [row.id, row])).values())
}

/** A short page can still have a successor. Trust the cursor, never round 64-bit song IDs. */
export async function collectSodaPages<T extends { id: string }>(
  next: (offset: number) => Promise<{ items: T[]; hasMore?: boolean; nextOffset?: number }>
): Promise<T[]> {
  let offset = 0
  const result = new Map<string, T>()
  for (let n = 0; n < 100; n++) {
    const page = await read(next(offset))
    const size = result.size
    for (const row of page.items) if (!result.has(row.id)) result.set(row.id, row)
    if (!page.hasMore || !page.items.length || size === result.size) return [...result.values()]
    const cursor = page.nextOffset ?? offset + page.items.length
    if (!Number.isSafeInteger(cursor) || cursor <= offset) throw new Error('汽水歌单分页异常，请重新打开')
    offset = cursor
  }
  throw new Error('汽水歌单页数过多，请使用搜索或较小的歌单')
}

/** Match Chinese translations by timestamp, never by array index (intros and credits differ). */
export function sodaLines(
  track: { format: 'lrc' | 'krc'; text: string; translationText?: string; translationFormat?: 'lrc' | 'krc' }
): LyricLine[] {
  const parse = (text: string, fmt?: string): LyricLine[] =>
    fmt === 'krc' ? parseKrc(text) : parseLrc(text)
  if (!track.text || track.text.length > 1_048_576) return []
  const lines = parse(track.text, track.format)
  if (!track.translationText || track.translationText.length > 1_048_576) return lines
  const translated = parse(track.translationText, track.translationFormat)
  let j = 0
  for (const line of lines) {
    while (j < translated.length && translated[j].time < line.time - 300) j++
    while (j + 1 < translated.length && Math.abs(translated[j + 1].time - line.time) <
      Math.abs(translated[j].time - line.time)) j++
    if (translated[j] && Math.abs(translated[j].time - line.time) <= 300) {
      const text = translated[j++].text.trim()
      if (text && text !== line.text.trim()) line.translation = text
    }
  }
  return lines
}

export function makeSodaLibrary(bridge: ReturnType<typeof connectFoliumQishui>) {
  const caps = bridge.capabilities
  const search = caps['search@1']
  const catalog = caps['catalog@1']
  const auth = caps['auth@1']
  const fm = caps['recommendations@1']
  const known = new Map<string, FoliumCollection>()
  const remember = (p: FoliumCollection): LibPlaylist => {
    if (known.size >= 500) known.delete(known.keys().next().value!)
    known.set(p.id, p)
    return playlist(p)
  }
  let loggedIn = bridge.hasAccount()
  let generation = 0
  let homeJob: Promise<LibHome> | undefined
  let favoriteJob: { offset: number; promise: Promise<FavoriteResult> } | undefined
  let likedIndex: { ids: string[]; whole: boolean } | undefined
  let login: { token: string; key: string; expires: number } | undefined
  let revision = 0
  function resetAccount(on: boolean): void {
    generation++
    loggedIn = on
    known.clear()
    homeJob = undefined
    favoriteJob = undefined
    likedIndex = undefined
  }
  async function profile() {
    const user = await read(auth.getLoginStatus())
    if (!user?.id) return null
    return { account: user.nickname || '汽水用户', detail: '汽水音乐 · 抖音授权', avatar: image(user.avatarUrl) || undefined }
  }
  async function cancel(token?: string) {
    if (token !== undefined && token !== login?.token) return
    revision++
    const prior = login
    login = undefined
    if (prior) await auth.cancelLogin(prior.key).catch(() => undefined)
  }
  async function qrStart(): Promise<QrStart> {
    const previous = cancel()
    const mine = revision
    await previous
    const key = await read(auth.startLogin())
    try {
      const img = await read(auth.createQr(key))
      if (mine !== revision) throw new Error('二维码已更新')
      if (!/^data:image\/(?:png|jpe?g|webp);base64,[\w+/=]+$/.test(img) || img.length > 512_000)
        throw new Error('汽水登录二维码无效，请刷新')
      login = { token: randomUUID(), key, expires: Date.now() + 300_000 }
      return { key: login.token, url: '', img, expireIn: 300 }
    } catch (e) {
      await auth.cancelLogin(key).catch(() => undefined)
      throw e
    }
  }
  async function qrPoll(token: string): Promise<QrState> {
    const expired: QrState = { state: 'expired', code: 410, message: '二维码已过期' }
    const ticket = login
    if (!token || !ticket || ticket.token !== token || ticket.expires <= Date.now()) {
      if (ticket?.token === token) await cancel(token)
      return expired
    }
    const result = await read(auth.checkLogin(ticket.key))
    if (ticket !== login) return expired
    if (result.state === 'confirmed') {
      const user = await profile()
      if (ticket !== login) return expired
      login = undefined
      if (!user) return { state: 'fail', code: -1, message: '未能确认汽水账号，请重新扫码' }
      resetAccount(true)
      return { state: 'ok', code: 200, message: '已登录', ...user }
    }
    if (result.state === 'waiting' || result.transient) return { state: 'waiting', code: 0, message: '等待扫码' }
    if (result.state === 'scanned') return { state: 'scanned', code: 1, message: '请在抖音确认授权' }
    await cancel(token)
    return result.state === 'expired' ? expired : { state: 'fail', code: -1, message: '扫码未完成，请刷新二维码' }
  }
  async function logout() {
    resetAccount(false)
    await cancel()
    try { await auth.logout() } finally { bridge.forget() }
  }
  async function scenes(): Promise<LibPlaylist[]> {
    const { scenes, categories } = await read(fm.getPersonalFmCatalog())
    const groups = new Map(categories?.map(c => [c.id, c.label]))
    return scenes.map(scene => ({ id: 'scene-' + requireId(scene.id), name: scene.label,
      cover: sceneImage(bridge.sceneIcon?.(scene.id)), platform: 'qishui',
      creator: '汽水电台', radioGroup: groups.get(scene.category ?? '') }))
  }
  // Each FM call asks the platform for a fresh batch, independent of the home snapshot.
  async function radio(station: unknown): Promise<LibTrack[]> {
    if (!isSodaStation(station)) throw new Error('汽水电台类型无效')
    const mine = generation
    const scene = station.startsWith('scene-')
    const rows = await read(fm.getPersonalFm({
      mode: scene ? 'SCENE_RCMD' : station,
      submode: scene ? requireId(station.slice(6)) : ''
    }))
    if (mine !== generation) throw new Error('汽水账号已切换')
    return distinct(rows.filter(song => validId(song.id)).map(sodaTrack))
  }
  async function loadHome(): Promise<LibHome> {
    const mine = generation
    const [feed, personal, radios] = await Promise.all([
      read(caps['explore@1'].getFeed()),
      loggedIn ? collectSodaPages(offset => caps['library@1'].getUserPlaylists('', 100, offset))
        .catch(() => []) : [],
      scenes().catch(() => [])
    ])
    if (mine !== generation) throw new Error('汽水账号已切换，请刷新')
    const songs = distinct(feed.sections.flatMap(s => s.items.flatMap(i => i.kind === 'song' && i.song ? [sodaTrack(i.song)] : [])))
    return { songs, playlists: [...personal.map(remember), ...radios], albums: [] }
  }
  function home(): Promise<LibHome> {
    if (!homeJob) {
      const job = loadHome().finally(() => { if (homeJob === job) homeJob = undefined })
      homeJob = job
    }
    return homeJob
  }
  // 汽水自己的红心歌单是账号相关的 type 1。不能按标题猜测，也不能取最近播放。
  async function loadFavorites(offset: number): Promise<FavoriteResult> {
    if (!loggedIn) throw new Error('请先在「音源与账号」登录汽水音乐')
    const mine = generation
    const guard = () => {
      if (mine !== generation || !loggedIn) throw new Error('汽水账号已切换，请刷新')
    }
    const library = caps['library@1']
    if (!offset) {
      likedIndex = undefined
      try {
        const personal = await collectSodaPages(cursor => {
          guard()
          return library.getUserPlaylists('', 100, cursor)
        })
        guard()
        const liked = personal.find(p => p.isLiked === true && validId(p.id))
        if (liked) {
          const songs = await collectSodaPages(cursor => {
            guard()
            return catalog.getPlaylistTracks(liked.id, 100, cursor, liked)
          })
          guard()
          const tracks = songs.map(sodaTrack)
          // 普通歌单接口偶尔返回空列表，须用专门的红心接口复核。
          if (tracks.length && (!liked.trackCount || tracks.length >= liked.trackCount)) {
            return { tracks, total: tracks.length }
          }
        }
      } catch {
        guard()
      }
      const result = await read(library.getLikedSongIds(''))
      guard()
      likedIndex = { ids: Array.from(new Set(result.ids.map(requireId))), whole: result.whole }
    }
    const snapshot = likedIndex
    if (!snapshot || offset > snapshot.ids.length) throw new Error('收藏已更新，请刷新')
    // 只在站方未给完整歌单时逐页补详情，限制并发，按红心顺序还原。
    const ids = snapshot.ids.slice(offset, offset + 36)
    const rows: (LibTrack | undefined)[] = []
    let cursor = 0
    await Promise.all(Array.from({length: Math.min(3, ids.length)}, async () => {
      while (cursor < ids.length) {
        guard()
        if (snapshot !== likedIndex) throw new Error('收藏已更新，请刷新')
        const i = cursor++
        try {
          const row = await caps['songs@1'].getSong(ids[i])
          if (row?.id === ids[i]) rows[i] = sodaTrack(row)
        } catch { /* 已下架的歌曲不阻塞同页的其他歌曲 */ }
      }
    }))
    guard()
    if (snapshot !== likedIndex) throw new Error('收藏已更新，请刷新')
    const tracks = rows.filter((t): t is LibTrack => !!t)
    const end = offset + ids.length
    const partial = !snapshot.whole || tracks.length !== ids.length
    if (!tracks.length && !offset && end === snapshot.ids.length && partial) {
      throw new Error('汽水未返回完整的收藏详情，请刷新或验证账号')
    }
    return { tracks, total: snapshot.ids.length, next: end < snapshot.ids.length ? end : undefined,
      note: partial ? '汽水只返回了部分收藏，部分歌曲可能已下架或暂时不可用。' : undefined }
  }
  function favorites(offset = 0): Promise<FavoriteResult> {
    if (favoriteJob?.offset === offset) return favoriteJob.promise
    const promise = loadFavorites(offset).finally(() => {
      if (favoriteJob?.promise === promise) favoriteJob = undefined
    })
    favoriteJob = { offset, promise }
    return promise
  }
  async function setFavorite(id: string, liked: boolean): Promise<void> {
    if (!loggedIn) throw new Error('请先在「音源与账号」登录汽水音乐')
    if (typeof liked !== 'boolean') throw new Error('无效的收藏状态')
    const mine = generation
    // false 是取消红心。不要调用 dislike_song，后者会改变推荐偏好。
    await read(caps['mutations@1'].likeSong(requireId(id), liked))
    if (mine !== generation) throw new Error('汽水账号已切换，请刷新')
    homeJob = undefined
    favoriteJob = undefined
    likedIndex = undefined
    known.clear()
    // 写入仅一次。只读复核真正的红心集合，允许平台有很短的索引延迟。
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve,450))
      if (mine !== generation) throw new Error('汽水账号已切换，请刷新')
      const result = await read(caps['library@1'].getLikedSongIds(''))
      if (mine !== generation) throw new Error('汽水账号已切换，请刷新')
      if (liked ? result.ids.includes(id) : result.whole && !result.ids.includes(id)) return
    }
    throw new Error('汽水音乐暂未确认红心状态，请刷新收藏核对')
  }
  async function find(q: string): Promise<LibSearch> {
    const text = q.trim().slice(0, 180)
    if (!text) return { tracks: [], playlists: [], albums: [] }
    const mine = generation
    const [songs, lists] = await Promise.allSettled([
      read(search.searchSongs(text, 40, 0)), read(search.searchPlaylists(text, 15, 0))
    ])
    if (mine !== generation) throw new Error('汽水账号已切换，请重试')
    if (songs.status === 'rejected' && (lists.status === 'rejected' || !lists.value.items.length)) throw songs.reason
    return {
      tracks: songs.status === 'fulfilled' ? distinct(songs.value.items.map(sodaTrack)) : [],
      playlists: lists.status === 'fulfilled' ? distinct(lists.value.items.map(remember)) : [],
      albums: []
    }
  }
  async function playlistMeta(id: string) {
    if (id.startsWith('scene-')) {
      const scene = (await scenes()).find(p => p.id === id)
      if (!scene) throw new Error('汽水电台已更新，请刷新歌单')
      return { name: scene.name, cover: scene.cover, count: 0, creator: scene.creator }
    }
    if (id !== 'recent-played') requireId(id)
    const item = known.get(id) ?? await read(catalog.getPlaylistDetail(id))
    if (!item) throw new Error('没有找到这个汽水歌单')
    const p = remember(item)
    return { name: p.name, cover: p.cover, count: p.count || 0, creator: p.creator }
  }
  async function playlistTracks(id: string) {
    const mine = generation
    const meta = await playlistMeta(id)
    if (mine !== generation) throw new Error('汽水账号已切换')
    if (id.startsWith('scene-')) return { name: meta.name, cover: meta.cover, tracks: await radio(id) }
    const rows = await collectSodaPages(offset => {
      if (mine !== generation) throw new Error('汽水账号已切换')
      return catalog.getPlaylistTracks(id, 100, offset, known.get(id))
    })
    if (mine !== generation) throw new Error('汽水账号已切换')
    return { name: meta.name, cover: meta.cover, tracks: distinct(rows.map(sodaTrack)) }
  }
  async function artist(id: string) {
    const [detail, songs] = await Promise.all([
      read(catalog.getArtistDetail(requireId(id))).catch(() => null),
      read(catalog.getArtistSongs(id, 80, 0))
    ])
    return { name: detail?.name || '', cover: image(detail?.coverUrl), tracks: distinct(songs.items.map(sodaTrack)) }
  }
  async function lyrics(query: string, trackId?: string): Promise<LyricResult> {
    const found = trackId ? null : (await read(search.searchSongs(query, 1, 0))).items[0]
    if (!trackId && !found) throw new Error('汽水没有匹配的歌曲')
    const info = await read(caps['lyrics@1'].getLyrics({ id: requireId(trackId || found!.id) }))
    const candidates = [info?.wordByWord, info?.main]
    for (const track of candidates) {
      if (!track) continue
      const lines = sodaLines({ ...track,
        translationText: track.translationText || info?.main?.translationText,
        translationFormat: track.translationText ? track.translationFormat : info?.main?.translationFormat
      })
      if (!lines.length) continue
      return { platform: 'qishui', query, title: found?.title ?? query,
        artist: found?.artists.map(a => a.name).join(' / ') ?? '',
        format: track.format, lines, lineCount: lines.length,
        wordLevel: lines.some(l => !!l.words?.length), hasTranslation: lines.some(l => !!l.translation) }
    }
    throw new Error('汽水没有提供这首歌的同步歌词')
  }
  async function stream(id: string): Promise<LibStream> {
    const mine = generation
    // The adapter treats this as a ceiling. It prefers full tracks and falls back
    // to the best available bitrate within the highest playable tier.
    const media = await read(caps['playback.audio@1'].getAudioSource({ id: requireId(id) }, 'hires'))
    if (mine !== generation) throw new Error('汽水账号已切换，请重新播放')
    if (!media?.url || !bridge.takeMedia(media.url)) throw new Error('汽水没有提供可用的播放地址')
    if (media.expiresAt && media.expiresAt < Date.now()) throw new Error('汽水播放地址已失效，请重新播放')
    const clip = media.clipStartMs
    return { url: media.url, preview: !!media.preview,
      ...(media.preview && typeof clip === 'number' && Number.isFinite(clip) && clip >= 0 && clip < 86_400_000
        ? { clipStartMs: clip } : {}) }
  }
  return {
    home, radio, favorites, setFavorite, search: find, playlistMeta, playlistTracks, artist, stream, lyrics, qrStart, qrPoll,
    cancel, logout, profile, hasAccount: () => loggedIn,
    song: async (id: string) => {
      const row = await read(caps['songs@1'].getSong(requireId(id)))
      return row ? sodaTrack(row) : null
    }
  }
}

let instance: ReturnType<typeof makeSodaLibrary> | undefined
let init: (() => ReturnType<typeof makeSodaLibrary>) | undefined
export function setupQishui(store: ApiSessions, seal: Seal): void {
  instance = undefined
  init = () => makeSodaLibrary(connectFoliumQishui(store, seal))
}
export function hasQishuiAccount(store: ApiSessions): boolean {
  return instance?.hasAccount() ?? !!store.get('qishui:session')
}

export function qishui() {
  if (!init) throw new Error('汽水音乐还未初始化')
  return instance ??= init()
}
