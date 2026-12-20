import { parseGuid, type PlatformSource } from './platformLibrary.ts'
import type { Track } from './types'

export type Removal = {
  kind: 'local' | 'nas' | 'queue' | 'unavailable'
  origin: string
  position: number
}

// 来源随歌曲走。切换首页音源后，旧的播放队列仍可能包含另一家平台的歌。
export function trackOrigin(track: Track): string {
  const { guid, localPath, sourcePlatform } = track
  const ref = parseGuid(guid)
  if (ref || guid.startsWith('pl:') || sourcePlatform || track.platformId || track.onlineOnly) {
    if (localPath || guid.startsWith('local:') || (ref && sourcePlatform && ref.platform !== sourcePlatform)) return 'unknown'
    const platform = ref?.platform || sourcePlatform
    return platform && platform !== 'fnos' && platform !== 'local' ? platform : 'unknown'
  }
  if (localPath || guid.startsWith('local:')) return localPath && guid.startsWith('local:') ? 'local' : 'unknown'
  return /^[a-zA-Z0-9_-]+$/.test(guid) ? 'fnos' : 'unknown'
}

export function removalFor(
  ctx: { track: Track; index: number; fromQueue?: boolean },
  queue: Track[], source: PlatformSource
): Removal {
  const track = ctx.track
  const origin = trackOrigin(track)
  const same = (t: Track) => t.guid === track.guid && trackOrigin(t) === origin
  let position = -1
  if (ctx.fromQueue) {
    if (queue[ctx.index] && same(queue[ctx.index])) position = ctx.index
  } else {
    // 列表中同一首歌在队列里有多个副本时，只能由用户在队列里选中具体一项。
    const first = queue.findIndex(same)
    if (first >= 0 && !queue.some((t, i) => i > first && same(t))) position = first
  }
  const kind = origin === 'local' ? 'local'
    : origin === 'fnos' && source === 'fnos' ? 'nas'
    : position >= 0 ? 'queue' : 'unavailable'
  return { kind, origin, position }
}
