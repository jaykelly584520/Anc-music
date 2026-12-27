import type { LibHome, LibSearch, LibStream, LibTrack } from './library'
import type { PlatformId } from '../types'
import { getServer, isServerPlatform, type ServerConfig, type ServerPlatformId } from './servers'
import * as sub from './subsonic'
import * as emby from './emby'
export { isServerPlatform }

/** Navidrome 走 Subsonic REST 协议，Emby 和 Jellyfin 走 Emby API。 */
const NAME: Record<ServerPlatformId, string> = {
  navidrome: 'Navidrome',
  emby: 'Emby',
  jellyfin: 'Jellyfin'
}

export const serverNameOf = (id: PlatformId): string =>
  isServerPlatform(id) ? NAME[id] : String(id)

function cfgOf(id: PlatformId): ServerConfig {
  if (!isServerPlatform(id)) throw new Error('不支持的自建音乐服务器')
  const cfg = getServer(id)
  if (!cfg) {
    throw new Error(
      `请在设置 → 账号与音源 → ${serverNameOf(id)} 中填写服务器地址和账号密码`
    )
  }
  return cfg
}

export async function shSetFavorite(id: PlatformId, trackId: string, liked: boolean) {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicSetFavorite(cfg, trackId, liked)
  return emby.embySetFavorite(cfg, trackId, liked)
}

export async function shFavorites(id: PlatformId, offset = 0) {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicFavorites(cfg, id)
  return emby.embyFavorites(cfg, id, offset)
}

export async function shSearch(id: PlatformId, kw: string): Promise<LibSearch> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicSearch(cfg, id, kw)
  return emby.embySearch(cfg, id, kw)
}

export async function shCatalog(id: ServerPlatformId, kind: 'songs' | 'albums' | 'playlists') {
  const cfg = cfgOf(id)
  return id === 'navidrome' ? sub.subsonicCatalog(cfg, id, kind) : emby.embyCatalog(cfg, id, kind)
}

export async function shHome(id: PlatformId): Promise<LibHome> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicHome(cfg, id)
  return emby.embyHome(cfg, id)
}

export async function shAlbumTracks(
  id: PlatformId,
  aid: string
): Promise<{ name: string; tracks: LibTrack[] }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicAlbumTracks(cfg, id, aid)
  return emby.embyAlbumTracks(cfg, id, aid)
}

export async function shAlbumMeta(
  id: PlatformId,
  aid: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicAlbumMeta(cfg, aid)
  return emby.embyAlbumMeta(cfg, aid)
}

export async function shPlaylistTracks(
  id: PlatformId,
  pid: string
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicPlaylistTracks(cfg, id, pid)
  return emby.embyPlaylistTracks(cfg, id, pid)
}

export async function shPlaylistMeta(
  id: PlatformId,
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicPlaylistMeta(cfg, pid)
  return emby.embyPlaylistMeta(cfg, pid)
}

export async function shStream(id: PlatformId, trackId: string): Promise<LibStream> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicStream(cfg, trackId)
  return emby.embyStream(cfg, trackId)
}

/** 服务端只提供纯文本时返回空串，让播放页继续查找可同步的版本。 */
export async function shLyrics(id: PlatformId, trackId: string): Promise<string> {
  if (!isServerPlatform(id) || !trackId?.trim()) return ''
  const cfg = cfgOf(id)
  const lyrics = id === 'navidrome'
    ? await sub.subsonicLyrics(cfg, trackId)
    : await emby.embyLyrics(cfg, trackId)
  if (typeof lyrics === 'string') {
    const lrc = lyrics.trim()
    return /^\s*\[\d{1,3}:[0-5]?\d(?:\.\d{1,3})?\][ \t]*\S/m.test(lrc) ? lrc : ''
  }
  return lyrics
    .filter(line => line.text.trim() && Number.isFinite(line.start))
    .sort((a, b) => a.start - b.start)
    .map(line => {
      const ms = Math.max(0, Math.round(line.start))
      const min = String(Math.floor(ms / 60000)).padStart(2, '0')
      const sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0')
      const fraction = String(ms % 1000).padStart(3, '0')
      return `[${min}:${sec}.${fraction}]${line.text.trim().replace(/[\r\n]+/g, ' ')}`
    })
    .join('\n')
}

/** 设置页「测试连接」用：先落盘再验证，成功后把 checkedAt 记下 */
export async function shTest(id: PlatformId): Promise<{ name: string; detail: string }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome') return sub.subsonicTest(cfg)
  return emby.embyTest(cfg)
}
