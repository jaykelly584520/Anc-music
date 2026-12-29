import { useEffect } from 'react'
import { useApplePanel } from '../applePanel'
import { usePlayer } from '../store'
import { overlayDepth } from './overlayStack'

// The back arrow and Escape both exit the whole lyrics view, including either
// editor tab and fullscreen, without changing playback or the saved lyrics mode.
export function exitLyricsToHome(): void {
  const state = usePlayer.getState()
  if (state.showLyrics || state.immersive) state.browseFromPlayer({ name: 'home' })
}

export function useLyricsEscape(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.repeat) return
      if (useApplePanel.getState().visible || overlayDepth()) return
      exitLyricsToHome()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
