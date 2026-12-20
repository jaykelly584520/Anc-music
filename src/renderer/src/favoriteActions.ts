import { useSyncExternalStore } from 'react'
import { api, canEditNas } from './api'
import { usePlayer } from './store'
import { trackOrigin } from './trackRemoval'
import { savedTrack, storedLikes } from './favoriteData'
import { getSource, sourceRevision } from './source'
import { parseGuid, type PlatformSource } from './platformLibrary'
import type { Track } from './types'

type Collection = { tracks: Map<string, Track>; checked?: number; note?: string; complete?: boolean; removed?: Set<string> }
const cache = new Map<string, Collection>()
const jobs = new Map<string, Promise<void>>()
const changing = new Set<string>()
const changes = new Set<() => void>()
let scopes = new Map<string, string>()
let accountVersion = 0
let request = 0
let revision = 0
const subscribe = (listener: () => void) => {
  changes.add(listener)
  return () => { changes.delete(listener) }
}
const notify = () => { revision++; for (const fn of changes) fn() }
export const useLikes = () => useSyncExternalStore(subscribe, () => revision)
export const useAccountVersion = () => useSyncExternalStore(subscribe, () => accountVersion)
export const favoriteKey = (source: string) => 'anc:likes:v1:' + source + ':' + (scopes.get(source) || 'device')
export const hasAccount = (source: string) => source === 'fnos' ? usePlayer.getState().authed : scopes.has(source)
export const needsPlaylist = (source: string) => source === 'audiostation'
const accountSources = new Set(['fnos','qishui','netease','qq','kugou','navidrome','subsonic','emby','jellyfin','audiostation'])
export const supportsAccount = (source: string) => accountSources.has(source)
export function favoritePlaylist(): string {
  try { return localStorage.getItem(favoriteKey('audiostation') + ':playlist') || '' } catch { return '' }
}
export function choosePlaylist(id: string) {
  const key = favoriteKey('audiostation') + ':playlist'
  if (id) localStorage.setItem(key, id)
  else localStorage.removeItem(key)
  accountVersion++
  notify()
}
function storeKey(source: string): string {
  if (source === 'fnos') {
    const {nasRev, baseUrl, user, authed} = usePlayer.getState()
    return JSON.stringify(['fnos',nasRev,baseUrl,user?.username,authed])
  }
  return favoriteKey(source) + (needsPlaylist(source) ? ':' + favoritePlaylist() : '')
}
export const canSync = (source: string) => supportsAccount(source) && hasAccount(source) &&
  (!needsPlaylist(source) || !!favoritePlaylist())

export async function updateFavoriteAccounts(): Promise<void> {
  const id = ++request
  try {
    const res = await window.fn.platforms.list()
    if (id !== request || !res?.ok || !Array.isArray(res.data)) return
    const next = new Map<string, string>()
    for (const view of res.data) if (view.favoriteScope) next.set(view.id, view.favoriteScope)
    if (next.size === scopes.size && [...next].every(([key, scope]) => scopes.get(key) === scope)) return
    scopes = next
    accountVersion++
    jobs.clear()
    cache.clear()
    notify()
  } catch { /* 账号未确认前不发写请求 */ }
}

function collection(source: string): Collection {
  const key = storeKey(source)
  const hit = cache.get(key)
  if (hit) return hit
  let rows: Track[] = []
  if (source !== 'fnos') {
    try { rows = storedLikes(localStorage.getItem(key), source) } catch { /* 存储不可用 */ }
  }
  const seed = { tracks: new Map(rows.map(t => [t.guid,t])) }
  cache.set(key, seed)
  return seed
}
export const deviceLikes = (source: string): ReadonlyMap<string, Track> => collection(source).tracks
export const likesNote = (source: string) => collection(source).note
function save(source: string, data: Collection) {
  const key = storeKey(source)
  if (source !== 'fnos') {
    const rows = [...data.tracks.values()].map(t => savedTrack(t,source)).filter(Boolean)
    try { localStorage.setItem(key,JSON.stringify(rows)) }
    catch {
      if (!canSync(source)) throw new Error('本机收藏未保存，请检查可用存储空间')
      data.note = '平台已同步，本机存储空间不足，重启后需重新读取。'
    }
  }
  cache.set(key, data)
  notify()
}

export function hasHeart(track: Track): boolean {
  const source = trackOrigin(track)
  if (source === 'unknown' || (source !== 'local' && getSource() !== source)) return false
  const data = collection(source)
  return data.tracks.has(track.guid) || (source === 'fnos' && !data.complete && !data.removed?.has(track.guid) && track.isFavorite === true)
}
export function heartBusy(track: Track): boolean {
  return changing.has(storeKey(trackOrigin(track)) + '/' + track.guid)
}
export function heartLabel(track: Track, liked = hasHeart(track)): string {
  const source = trackOrigin(track)
  if (source === 'fnos') return liked ? '取消收藏' : '收藏'
  const action = liked ? '从本机喜欢中移除' : '加入本机喜欢'
  if (source === 'local') return action
  if (source === 'unknown' || source !== getSource()) return '请先切换到歌曲所属音源'
  if (source === 'apple') return action + ' · 在官网确认星标'
  if (!hasAccount(source)) return action + '（未登录）'
  if (needsPlaylist(source) && !favoritePlaylist()) return '选择群晖喜欢歌单'
  return action + (needsPlaylist(source) ? '并同步歌单' : '并同步账号')
}

/** 只刷新选中的曲库。旧账号、已切换音源和写入前发出的分页都不能覆盖新状态。 */
export function syncFavorites(source: PlatformSource, force = false): Promise<void> {
  if (getSource() !== source || !canSync(source)) return Promise.resolve()
  const key = storeKey(source)
  const previous = collection(source)
  const token = sourceRevision()
  const ver = accountVersion
  const jobKey = key + '/' + token + '/' + ver
  const running = jobs.get(jobKey)
  if (running) return running
  if (!force && previous.checked && Date.now() - previous.checked < 30000) return Promise.resolve()
  const current = () => token === sourceRevision() && ver === accountVersion && key === storeKey(source) &&
    cache.get(key) === previous
  const run = async () => {
    const rows = new Map<string,Track>()
    let offset = 0
    let note: string | undefined
    for (;;) {
      const page = await api.favorites(offset, needsPlaylist(source) ? favoritePlaylist() : undefined)
      if (!current()) return
      const before = rows.size
      for (const track of page.list) {
        if (trackOrigin(track) !== source) throw new Error('收藏来源与当前账号不符')
        rows.set(track.guid, track)
      }
      note ||= page.note
      if (page.next === undefined) break
      if (!Number.isSafeInteger(page.next) || page.next <= offset || page.next > 1_000_000 ||
          (page.list.length && rows.size === before)) {
        note ||= '平台返回的分页不完整，请稍后刷新。'
        break
      }
      offset = page.next
    }
    if (!current()) return
    // 网络错误或平台仅返回了部分收藏时，不能将缺失项当成用户取消了喜欢。
    if (note) for (const [id,track] of previous.tracks) if (!rows.has(id)) rows.set(id,track)
    save(source, {tracks: rows, complete: !note, checked: Date.now(), note, removed:note ? previous.removed : undefined})
  }
  const job = run().catch(error => {
    if (!current()) return
    const message = error instanceof Error ? error.message : '无法同步收藏，请稍后重试'
    previous.note = message
    notify()
    throw new Error(message)
  }).finally(() => { if (jobs.get(jobKey) === job) jobs.delete(jobKey) })
  jobs.set(jobKey, job)
  return job
}

type WebChoice = { track:Track; liked:boolean; finish:(confirmed:boolean) => void }
let webChoice: WebChoice | undefined
export const useWebChoice = () => useSyncExternalStore(subscribe, () => webChoice)
function confirmInApple(track: Track, liked: boolean) {
  return new Promise<boolean>(resolve => {
    webChoice?.finish(false)
    const finish = (confirmed:boolean) => {
      if (webChoice?.finish !== finish) return
      webChoice = undefined
      notify()
      resolve(confirmed)
    }
    webChoice = {track,liked,finish}
    notify()
  })
}

export async function toggleHeart(track: Track): Promise<string | undefined> {
  const source = trackOrigin(track)
  const key = storeKey(source)
  const lock = key + '/' + track.guid
  if (changing.has(lock)) return
  if (source === 'unknown' || source !== 'local' && getSource() !== source) throw new Error('请先切换到歌曲所属音源')
  const ver = accountVersion
  const token = sourceRevision()
  const current = () => ver === accountVersion && key === storeKey(source) && token === sourceRevision()
  const linked = canSync(source)
  const value = !hasHeart(track)
  changing.add(lock)
  notify()
  try {
    if (source === 'fnos') {
      if (!linked || !canEditNas(track.guid)) throw new Error('请先登录飞牛')
      if (value) await api.favoriteAdd(track.guid)
      else await api.favoriteRemove(track.guid)
      if (!current()) return
      usePlayer.setState(s => ({queue: s.queue.map(t => t.guid === track.guid ? {...t, isFavorite:value} : t)}))
    } else {
      if (!savedTrack(track,source)) throw new Error('无法确认这首歌曲的来源')
      if (source === 'apple' && !(await confirmInApple(track,value))) return
      if (needsPlaylist(source) && !favoritePlaylist()) {
        usePlayer.getState().navigate({name:'favorites'})
        throw new Error('请先选择一张用于同步喜欢的群晖个人歌单')
      }
      if (linked) {
        const ref = parseGuid(track.guid)!
        const reply = await window.fn.platforms.setFavorite(source, ref.id, value, scopes.get(source)!,
          needsPlaylist(source) ? favoritePlaylist() : undefined,
          source === 'kugou' && value ? {title:track.title, albumId:parseGuid(track.album?.guid || '')?.id} : undefined)
        if (!current()) return
        if (!reply?.ok || reply.data?.id !== ref.id || reply.data?.liked !== value) {
          throw new Error(reply?.msg || '平台没有确认收藏状态，请刷新后再试')
        }
      }
    }
    if (!current()) return
    const previous = collection(source)
    const tracks = new Map(previous.tracks)
    tracks.delete(track.guid)
    if (value) tracks.set(track.guid, {...track, isFavorite:true})
    const removed = new Set(previous.removed)
    if (source === 'fnos' && !previous.complete && !value) removed.add(track.guid)
    else removed.delete(track.guid)
    save(source, { ...previous, tracks, removed })
    if (linked) {
      const active = getSource()
      if (!previous.complete) {
        const inFlight = jobs.get(key + '/' + token + '/' + ver)
        void Promise.resolve(inFlight).catch(() => {}).then(() => {
          if (current()) return syncFavorites(active,true)
        }).catch(() => {})
      }
      return value ? '已加入喜欢并同步账号' : '已取消喜欢并同步账号'
    }
    return value ? '已加入本机喜欢' : '已从本机喜欢中移除'
  } finally { changing.delete(lock); notify() }
}
export function changeHeart(track: Track) {
  void toggleHeart(track).catch(err => usePlayer.setState({ audioError: err instanceof Error ? err.message : '收藏失败' }))
}
