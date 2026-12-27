import { create } from 'zustand'
import type { ApplePanelEvent } from '../../shared/applePanel'

const initial = {
  request: 0, issue: '' as '' | 'signin' | 'restricted' | 'manual' | 'failed',
  active: false, visible: false, started: false, playing: false, signedIn: false,
  sheet: false, loading: false, error: '' as '' | 'startup-error' | 'no-runtime' | 'navigation-error'
}
export const useApplePanel = create<typeof initial>(() => initial)

export function appleSignal(event: ApplePanelEvent): void {
  const { active } = useApplePanel.getState()
  const set = useApplePanel.setState
  if (event === 'open') return set({ ...initial, active: true, visible: true, loading: true })
  if (event === 'closed') return set(initial)
  if (!active || useApplePanel.getState().request) return
  switch (event) {
    case 'playing': set({ playing: true, started: true }); break
    case 'paused': set({ playing: false }); break
    case 'reveal': set({ visible: true }); break
    case 'loading': set({ playing: false, started: false, loading: true, error: '' }); break
    case 'loaded': set({ loading: false, error: '' }); break
    case 'signed-in': case 'signed-out': set({ signedIn: event === 'signed-in' }); break
    case 'sheet': case 'sheet-closed': set({ sheet: event === 'sheet' }); break
    case 'at-start': set({ visible: false }); break
    case 'navigation-error': case 'startup-error': case 'no-runtime':
      set({ loading: false, playing: false, sheet: false, error: event })
  }
}

export function stopApplePanel(): void {
  if (!useApplePanel.getState().active) return
  appleSignal('closed')
  void window.fn.platforms.stopApplePlayback?.().catch(() => {})
}
