import type { PlatformSource } from './platformLibrary'

/**
 * 当前曲库来源（v2.10.137）
 *
 * 「设置里选定哪个平台，主界面就展示哪个平台的歌曲」——
 * 这个状态只存一份在模块里，api 层和页面都读它，避免 store ↔ api 循环依赖。
 * 值会落到 localStorage，重启后仍记得上次选的平台。
 */

const KEY = 'anc:source'

/** 只把真正有原生曲库接口的平台放进音源切换器。 */
export const sourceMode = {
  fnos: 'nas',
  netease: 'library', kugou: 'library', qq: 'library',
  apple: 'subscription', bodian: 'preview',
  ytmusic: 'web', spotify: 'web', qishui: 'library',
  navidrome: 'server', subsonic: 'server', audiostation: 'server',
  emby: 'server', jellyfin: 'server'
} as const satisfies Record<PlatformSource, 'nas' | 'library' | 'subscription' | 'preview' | 'web' | 'server'>

export function canSwitchSource(id: string): id is PlatformSource {
  return Object.hasOwn(sourceMode, id) && sourceMode[id as PlatformSource] !== 'web'
}

let current: PlatformSource = 'fnos'
let revision = 0

export const sourceRevision = (): number => revision

export function loadSource(): PlatformSource {
  try {
    const v = localStorage.getItem(KEY)
    current = v && canSwitchSource(v) ? v : 'fnos'
    if (v && current !== v) localStorage.removeItem(KEY)
  } catch {
    /* localStorage 不可用时保持默认 */
  }
  return current
}

export function getSource(): PlatformSource {
  return current
}

export function isPlatformSource(): boolean {
  return current !== 'fnos'
}

export function setSource(next: PlatformSource): void {
  if (!canSwitchSource(next)) return
  if (current !== next) revision++
  current = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* 忽略持久化失败 */
  }
}
