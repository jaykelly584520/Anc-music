import { useEffect, useSyncExternalStore } from 'react'
import type { AppearancePatch, UpdateView } from '../../shared/updates'

const defaultState: UpdateView = {
  current: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '', status:'idle', auto:false
}
let state = defaultState
const listeners = new Set<() => void>()
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useUpdateView(): UpdateView {
  return useSyncExternalStore(subscribe, () => state)
}
export function useUpdateBadge(): boolean {
  return useSyncExternalStore(subscribe, () => state.status === 'available' || state.status === 'ready')
}

function applyVisual(style?: AppearancePatch): void {
  const root = document.documentElement.style
  const change = (key: string, value: number | string | undefined, suffix = ''): void => {
    if (value === undefined) root.removeProperty(key)
    else root.setProperty(key, value + suffix)
  }
  change('--accent',style?.accent)
  change('--accent-2',style?.accentEnd)
  change('--anc-lyric-focus',style?.lyricFocus)
  change('--anc-translation',style?.translation)
  change('--anc-hero-period',style?.heroPeriod,'s')
}

export function useOnlineUpdates(): void {
  useEffect(() => {
    const bridge = window.fn?.update
    if (!bridge?.state || !bridge?.onChanged) return
    let active = true
    let received = false
    function accept(next: UpdateView): void {
      if (!active || !next) return
      if (state.revision !== next.revision) applyVisual(next.style)
      state = next
      listeners.forEach(cb => cb())
    }
    const stop = bridge.onChanged(next => {received = true; accept(next)})
    void bridge.state().then(next => { if (!received) accept(next) }).catch(() => {})
    return () => { active = false; stop() }
  },[])
}
