// No arbitrary script, URL or player metadata can travel back from the WebView.
export type ApplePanelAction = 'back' | 'reload' | 'pause' | 'resume'
export type AppleRect = { left: number; top: number; right: number; bottom: number }
export const appleSignals = [
  'ready', 'loading', 'loaded', 'navigation-error', 'startup-error', 'no-runtime',
  'signed-in', 'signed-out', 'playing', 'paused', 'sheet', 'sheet-closed',
  'at-start', 'reveal', 'cleared', 'clear-error'
] as const
export type AppleSignal = typeof appleSignals[number]
export type ApplePanelEvent = AppleSignal | 'open' | 'closed'

export function appleBounds(area: AppleRect | null): string {
  if (!area) return 'hide'
  const { left, top, right, bottom } = area
  const coords = [left, top, right, bottom]
  if (coords.some(n => !Number.isFinite(n) || n < 0 || n > 1) ||
      right - left < .05 || bottom - top < .05) return 'hide'
  return 'bounds ' + coords.map(n => Math.round(n * 1e6)).join(' ')
}
