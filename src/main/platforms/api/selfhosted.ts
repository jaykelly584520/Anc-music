import type { LibHome, LibSearch, LibStream, LibTrack } from './library'
import type { PlatformId } from '../types'
import { getServer, SERVER_PLATFORMS, type ServerConfig, type ServerPlatformId } from './servers'
import * as sub from './subsonic'
import * as emby from './emby'
import * as syno from './syno'

/**
 * 自建音乐服务器统一入口（v2.10.194）
 *
 * 五种来源归到三套协议：
 *   navidrome / subsonic  → Subsonic REST API
 *   emby / jellyfin       → Emby API
 *   audiostation          → 群晖 Audio Station WebAPI
 *
 * 上层 library.ts 只认 PlatformId，具体走哪套协议在这里分。
 */

const NAME: Record<ServerPlatformId, string> = {
  navidrome: 'Navidrome',
  subsonic: 'Subsonic',
  audiostation: 'Audio Station',
  emby: 'Emby',
  jellyfin: 'Jellyfin'
}

export const isServerPlatform = (id: string): id is ServerPlatformId =>
  (SERVER_PLATFORMS as string[]).includes(id)

export const serverNameOf = (id: PlatformId): string =>
  isServerPlatform(id) ? NAME[id] : String(id)

function cfgOf(id: PlatformId): ServerConfig {
  const cfg = getServer(id)
  if (!cfg) {
    throw new Error(
      `请在设置 → 账号与音源 → ${serverNameOf(id)} 中填写服务器地址和账号密码`
    )
  }
  return cfg
}

export const shPersonalPlaylists = () => syno.synoPersonalPlaylists(cfgOf('audiostation'))

export async function shSetFavorite(id: PlatformId, trackId: string, liked: boolean, playlist?: string) {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicSetFavorite(cfg, trackId, liked)
  if (id === 'emby' || id === 'jellyfin') return emby.embySetFavorite(cfg, trackId, liked)
  if (id === 'audiostation' && playlist) return syno.synoSetFavorite(cfg,playlist,trackId,liked)
  throw new Error('请先指定用于同步的 Audio Station 歌单')
}

export async function shFavorites(id: PlatformId, offset = 0, playlist?: string) {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicFavorites(cfg, id)
  if (id === 'emby' || id === 'jellyfin') return emby.embyFavorites(cfg, id, offset)
  if (id === 'audiostation' && playlist) return syno.synoFavorites(cfg,playlist)
  throw new Error('请关联 Audio Station 上的个人歌单')
}

export async function shSearch(id: PlatformId, kw: string): Promise<LibSearch> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicSearch(cfg, id, kw)
  if (id === 'emby' || id === 'jellyfin') return emby.embySearch(cfg, id, kw)
  return syno.synoSearch(cfg, id, kw)
}

export async function shHome(id: PlatformId): Promise<LibHome> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicHome(cfg, id)
  if (id === 'emby' || id === 'jellyfin') return emby.embyHome(cfg, id)
  return syno.synoHome(cfg, id)
}

export async function shAlbumTracks(
  id: PlatformId,
  aid: string
): Promise<{ name: string; tracks: LibTrack[] }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicAlbumTracks(cfg, id, aid)
  if (id === 'emby' || id === 'jellyfin') return emby.embyAlbumTracks(cfg, id, aid)
  return syno.synoAlbumTracks(cfg, id, aid)
}

export async function shAlbumMeta(
  id: PlatformId,
  aid: string
): Promise<{ name: string; cover: string; count: number; artist?: string; year?: number }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicAlbumMeta(cfg, aid)
  if (id === 'emby' || id === 'jellyfin') return emby.embyAlbumMeta(cfg, aid)
  return syno.synoAlbumMeta(cfg, aid)
}

export async function shPlaylistTracks(
  id: PlatformId,
  pid: string
): Promise<{ name: string; tracks: LibTrack[]; cover?: string }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicPlaylistTracks(cfg, id, pid)
  if (id === 'emby' || id === 'jellyfin') return emby.embyPlaylistTracks(cfg, id, pid)
  return syno.synoPlaylistTracks(cfg, id, pid)
}

export async function shPlaylistMeta(
  id: PlatformId,
  pid: string
): Promise<{ name: string; cover: string; count: number; creator?: string }> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicPlaylistMeta(cfg, pid)
  if (id === 'emby' || id === 'jellyfin') return emby.embyPlaylistMeta(cfg, pid)
  return syno.synoPlaylistMeta(cfg, pid)
}

export async function shStream(id: PlatformId, trackId: string): Promise<LibStream> {
  const cfg = cfgOf(id)
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicStream(cfg, trackId)
  if (id === 'emby' || id === 'jellyfin') return emby.embyStream(cfg, trackId)
  return syno.synoStream(cfg, trackId)
}

/** 服务端只提供纯文本时返回空串，让播放页继续查找可同步的版本。 */
export async function shLyrics(id: PlatformId, trackId: string): Promise<string> {
  if (!isServerPlatform(id) || !trackId?.trim()) return ''
  const cfg = cfgOf(id)
  const lyrics = id === 'navidrome' || id === 'subsonic'
    ? await sub.subsonicLyrics(cfg, trackId)
    : id === 'audiostation'
      ? await syno.synoLyrics(cfg, trackId)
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
  if (id === 'navidrome' || id === 'subsonic') return sub.subsonicTest(cfg)
  if (id === 'emby' || id === 'jellyfin') return emby.embyTest(cfg)
  return syno.synoTest(cfg)
}
