import type { Route, Track } from './types'
import { parseGuid, type PlatformSource } from './platformLibrary.ts'

export type CreditKind = 'artist' | 'album'

/** 只在歌曲所属的曲库解析标识。切源后保留的队列不能把旧曲库的名字发往新音源。 */
export function creditRoute(track: Track, source: PlatformSource, kind: CreditKind, name: string, guid?: string): Route | null {
  const label = name.trim()
  if (!label || /^(未知艺人|未知歌手|未知专辑)$/.test(label)) return null
  if (track.localPath || track.guid.startsWith('local:')) {
    return kind === 'album' && label === '本地音乐'
      ? { name: 'local' } : { name: 'local', filter: { kind, label } }
  }
  const origin = parseGuid(track.guid)?.platform ?? track.sourcePlatform ?? 'fnos'
  if (origin !== source) return null
  const id = guid?.trim()
  if (id) {
    const ref = parseGuid(id)
    if (source === 'fnos' && !/^(pl:|pl-ar-|local[:-])/.test(id)) return { name: kind, guid: id }
    if (ref?.platform === source && ref.id) {
      if (kind === 'artist' && source === 'qishui' && ref.kind === 'r') return { name: 'artist', guid: id }
      if (kind === 'album' && source !== 'qishui' && ref.kind === 'a') return { name: 'album', guid: id }
    }
  }
  // 无页面标识时使用同一音源的搜索。汽水没有专辑列表，部分平台只有歌曲搜索。
  const tab = kind === 'album' ? (source === 'qishui' ? 'tracks' : 'albums')
    : source === 'fnos' || source === 'qishui' ? 'artists' : 'tracks'
  return { name: 'search', q: label, tab }
}
