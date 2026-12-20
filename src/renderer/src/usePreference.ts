import { useSyncExternalStore } from 'react'

// 普通歌词页和设置页共享，包括已经打开的播放页。
const listeners = new Set<() => void>()
const volatile = new Map<string, string>()
function notify(): void {
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener('storage', notify)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', notify)
  }
}
export function preference(key: string, initial: string): string {
  if (volatile.has(key)) return volatile.get(key)!
  try { return localStorage.getItem(key) ?? initial } catch { return initial }
}
export function usePreference(key: string, initial: string): [string, (next: string) => void] {
  const value = useSyncExternalStore(subscribe, () => preference(key, initial))
  return [value, next => {
    try {
      localStorage.setItem(key, next)
      volatile.delete(key)
    } catch { volatile.set(key, next) }
    notify()
  }]
}
