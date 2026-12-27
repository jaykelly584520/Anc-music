/**
 * The signed Folium 2 source owns its protocol. Only these main-process services
 * are wired, with no generic mod loader, browser session or raw renderer RPC.
 */
import activateBackend from '../../../../vendor/folium-qishui-1.0.2/qishui/index.cjs'
import activateSource from '../../../../vendor/folium-qishui-1.0.2/qishui/client.mjs'
import type { ApiSessions } from './sessions'

export interface FoliumSong {
  id: string
  title: string
  artists: { id?: string; name: string }[]
  album?: { id?: string; name?: string; coverUrl?: string }
  durationMs: number
}
export interface FoliumCollection {
  id: string
  name: string
  isLiked?: boolean
  creator?: { nickname: string }
  trackCount?: number
  coverUrl?: string
}
interface Page<T> { items: T[]; hasMore?: boolean; nextOffset?: number }
interface User { id: string; nickname?: string; avatarUrl?: string }
interface TrackText {
  format: 'lrc' | 'krc'
  text: string
  translationText?: string
  translationFormat?: 'lrc' | 'krc'
}
export interface FoliumCapabilities {
  'mutations@1': {
    likeSong(id: string, liked: boolean): Promise<void>
  }
  'search@1': {
    searchSongs(q: string, limit: number, offset: number): Promise<Page<FoliumSong>>
    searchPlaylists(q: string, limit: number, offset: number): Promise<Page<FoliumCollection>>
  }
  'songs@1': { getSong(id: string): Promise<FoliumSong | null> }
  'auth@1': {
    getLoginStatus(): Promise<User | null>
    startLogin(): Promise<string>
    createQr(key: string): Promise<string>
    checkLogin(key: string): Promise<{ state: string; transient?: boolean }>
    cancelLogin(key: string): Promise<void>
    logout(): Promise<void>
  }
  'playback.audio@1': {
    getAudioSource(song: Pick<FoliumSong, 'id'>, quality: 'standard' | 'high' | 'lossless' | 'hires'): Promise<{
      url: string; preview?: boolean; clipStartMs?: number; expiresAt?: number
    } | null>
  }
  'lyrics@1': {
    getLyrics(song: Pick<FoliumSong, 'id'>): Promise<{ main?: TrackText; wordByWord?: TrackText } | null>
  }
  'library@1': {
    getUserPlaylists(userId: string, limit: number, offset: number): Promise<Page<FoliumCollection>>
    getLikedSongIds(userId: string): Promise<{ ids: string[]; whole: boolean }>
  }
  'catalog@1': {
    getPlaylistTracks(id: string, limit: number, offset: number, collection?: FoliumCollection): Promise<Page<FoliumSong>>
    getPlaylistDetail(id: string, collection?: FoliumCollection): Promise<FoliumCollection | null>
    getArtistDetail(id: string): Promise<FoliumCollection | null>
    getArtistSongs(id: string, limit: number, offset: number): Promise<Page<FoliumSong>>
  }
  'explore@1': { getFeed(): Promise<{ sections: { items: { kind: string; song?: FoliumSong }[] }[] }> }
  'recommendations@1': {
    getPersonalFmCatalog(): Promise<{
      categories?: { id: string; label: string }[]
      scenes: { id: string; label: string; category?: string }[]
    }>
    getPersonalFm(options: { mode: string; submode: string }): Promise<FoliumSong[]>
  }
}
type Store = Pick<ApiSessions, 'get' | 'set' | 'clear'>
export interface Seal {
  available(): boolean
  seal(text: string): string
  open(data: string): string
}
const API_ORIGINS = new Set([
  'https://open.qishui.com', 'https://open.douyin.com',
  'https://open-client.douyin.com', 'https://vod-luna.douyin.com'
])
const CALLS = new Set([
  'feed', 'feed_modes', 'search', 'search_playlists', 'song_detail', 'check_tracks',
  'lyrics', 'audio', 'playlist_tracks', 'playlist_detail', 'artist_songs', 'artist_detail',
  'user_playlists', 'liked_songs', 'like_song', 'recent_played', 'login_status', 'login_qr_key', 'login_qr_create',
  'login_qr_check', 'login_qr_cancel', 'logout'
])
const slots = new Map([
  ['QISHUI_DEVICE_ID', 'qishui:device'],
  ['QISHUI_SESSION_V1', 'qishui:session']
])
const words: Record<string, string> = {
  recentPlayed: '汽水最近播放', recommended: '为你推荐', 'name.short': '汽水', 'name.lyrics': '汽水音乐'
}
type Request = (op: string, params: unknown) => Promise<unknown>

export function connectFoliumQishui(store: Store, seal: Seal, transport: typeof fetch = fetch) {
  const issued = new Set<string>()
  // Folium 的场景目录只暴露名称和分类。保留同一次 feed_modes 的图片，跟随目录一起更新。
  const sceneIcons = new Map<string, unknown>()
  let request: Request | undefined
  let capabilities: FoliumCapabilities | undefined
  const entry = (key: string): string => {
    const slot = slots.get(key)
    if (!slot) throw new Error('无效的汽水存储位置')
    return slot
  }
  activateBackend({
    legacy: {
      store: {
        get: (k: string) => store.get(entry(k)) || undefined,
        set(k: string, v: string) {
          if (typeof v !== 'string' || (k === 'QISHUI_SESSION_V1' && !seal.available())) return
          store.set(entry(k), v)
        },
        delete: (k: string) => store.clear(entry(k))
      }
    },
    seal,
    net: {
      fetch(input: string, options: RequestInit = {}) {
        const url = new URL(input)
        if (!API_ORIGINS.has(url.origin) || url.username || url.password) throw new Error('无效的汽水地址')
        const timeout = AbortSignal.timeout(12_000)
        return transport(url, {
          ...options, redirect: 'error', credentials: 'omit',
          signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
        })
      }
    },
    media: {
      allow: () => ({
        add(url: string) {
          if (issued.size >= 50) issued.delete(issued.values().next().value!)
          issued.add(url)
        }
      })
    },
    rpc: { handle(name: string, handler: Request) { if (name === 'request') request = handler } }
  })
  const label = (key: string): string => words[key] ?? key
  activateSource({
    sources: {
      register(source: { id: string; capabilities: FoliumCapabilities }) {
        if (source.id === 'qishui') capabilities = source.capabilities
      },
      error: (code: string, message: string, details?: unknown) => Object.assign(new Error(message), { code, details })
    },
    i18n: { key: label, text: label },
    rpc: {
      call(name: string, op: string, params?: unknown) {
        if (name !== 'request' || !CALLS.has(op) || !request) throw new Error('汽水不支持这项操作')
        const result = request(op, params)
        if (op !== 'feed_modes') return result
        return result.then(reply => {
          const rows = (reply as { data?: unknown } | null)?.data
          if (Array.isArray(rows)) {
            sceneIcons.clear()
            for (const row of rows) {
              if (typeof row?.id === 'string' && row.name && !sceneIcons.has(row.id)) {
                sceneIcons.set(row.id, row.coverUrl)
              }
            }
          }
          return reply
        })
      }
    }
  })
  if (!capabilities || !request) throw new Error('汽水音源初始化失败')
  return {
    capabilities: capabilities as FoliumCapabilities,
    sceneIcon: (id: string) => sceneIcons.get(id),
    hasAccount: () => !!store.get('qishui:session'),
    forget: () => { issued.clear(); sceneIcons.clear(); store.clear('qishui:session') },
    takeMedia(url: string) {
      if (!issued.delete(url)) return false
      try {
        const u = new URL(url)
        return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
          /\.(?:365yg\.com|douyinvod\.com|douyin\.com|douyincdn\.com|bytecdn\.cn|volces\.com|byteimg\.com)$/i.test(u.hostname)
      } catch { return false }
    }
  }
}
