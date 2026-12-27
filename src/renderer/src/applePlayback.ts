import type { Track } from './types'
import { preference, usePreference } from './usePreference'
import { appleMusicUrl } from './utils'
import { stopApplePanel } from './applePanel'

const key = 'anc.apple.playback'
let lastApplePage: string | undefined
export async function retryAppleMusic(): Promise<void> {
  const res = await window.fn.platforms.openApple(lastApplePage)
  if (!res?.ok) throw new Error('无法加载 Apple Music')
}
export const useAppleMode = () => usePreference(key, 'window')
export function useAppleRegion() {
  const [region, setRegion] = usePreference('anc.apple.region', 'cn')
  return [region === 'tw' ? 'tw' : 'cn', setRegion] as const
}
export const appleInternal = () => preference(key, 'window') === 'window'
export const appleRegion = () => preference('anc.apple.region', 'cn') === 'tw' ? 'tw' : 'cn'
export function delegatesApple(track: Track | undefined, mode = preference(key, 'window')): boolean {
  return mode !== 'preview' && !!track && (track.sourcePlatform === 'apple' || track.guid.startsWith('pl:apple:t:'))
}

/** 官方播放保留在 Apple 的会话中。浏览器与应用窗口不交换账号或播放凭证。 */
export async function openAppleMusic(target: Track | 'home' | 'library' | 'playlists' | 'login' | {playlistId:string; personal:boolean} | { search: string } | { albumId: string }): Promise<void> {
  const region = appleRegion()
  const base = 'https://music.apple.com/' + region + '/'
  // CN has no standalone playlist index. Use the library sidebar there.
  const lists = region === 'cn' ? 'library/songs' : 'library/playlists'
  const url = typeof target === 'string'
    ? base + (target === 'home' ? '' : target === 'library' ? 'library/songs' : target === 'playlists' ? lists : 'login')
    : 'guid' in target ? appleMusicUrl(target, region)
    : 'playlistId' in target ? base + (target.personal ? 'library/' : '') + 'playlist/' + target.playlistId
    : 'search' in target ? base + 'search?term=' + encodeURIComponent(target.search.trim().slice(0,250))
    : /^[1-9]\d*$/.test(target.albumId) ? base + 'album/' + target.albumId
    : base
  const external = preference(key, 'window') === 'browser'
  if (external) stopApplePanel()
  else lastApplePage = url
  const res = await (external ? window.fn.app.openExternal(url) : window.fn.platforms.openApple(url))
  if (!res?.ok) throw new Error(res?.msg || '无法打开 Apple Music，请稍后重试')
}
