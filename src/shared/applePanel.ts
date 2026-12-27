// Only a bounded transport state can accompany playback. Media URLs never cross this bridge.
export interface AppleTrackEvent {
  request: number
  state: 'playing' | 'paused' | 'ended' | 'signin' | 'restricted' | 'manual' | 'failed'
  position?: number
  duration?: number
}
export type AppleRegion = 'cn' | 'tw'
export type AppleCollection = 'personal' | 'editorial'
export type ApplePanelAction = 'back' | 'reload' | 'pause' | 'resume' | {seek:number} | {volume:number}
export type AppleRect = { left: number; top: number; right: number; bottom: number }
export const appleSignals = [
  'ready', 'loading', 'loaded', 'navigation-error', 'startup-error', 'no-runtime',
  'signed-in', 'signed-out', 'playing', 'paused', 'sheet', 'sheet-closed',
  'at-start', 'reveal', 'cleared', 'clear-error'
] as const
export type AppleSignal = typeof appleSignals[number]
export type ApplePanelEvent = AppleSignal | 'open' | 'closed' | AppleTrackEvent

export function appleBounds(area: AppleRect | null): string {
  if (!area) return 'hide'
  const { left, top, right, bottom } = area
  const coords = [left, top, right, bottom]
  if (coords.some(n => !Number.isFinite(n) || n < 0 || n > 1) ||
      right - left < .05 || bottom - top < .05) return 'hide'
  return 'bounds ' + coords.map(n => Math.round(n * 1e6)).join(' ')
}
