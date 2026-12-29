export const LYRIC_DECORATION_KEYS = {
  colors: 'anc.lyric.keywordColors',
  icons: 'anc.lyric.icons'
} as const

export interface DecoratedLyricTheme {
  wordColors?: { word: string; color: string }[]
  lyricsIcons?: string[]
  lyricsIconsEnabled?: boolean
}

/** Runtime mask only: turning decorations back on restores the saved theme. */
export function filterLyricDecorations<T extends DecoratedLyricTheme>(
  theme: T, colors: boolean, icons: boolean
): T {
  return {
    ...theme,
    ...(colors ? {} : { wordColors: [] }),
    ...(icons ? {} : { lyricsIcons: [] }),
    lyricsIconsEnabled: icons
  }
}

/** Keep each style's deliberate settings intact beneath the global switches. */
export function filterLyricDecorationTuning<T extends Record<string, unknown>>(
  tuning: T, colors: boolean, icons: boolean
): T {
  const out = { ...tuning }
  for (const key of ['keywordColors', 'keywordColoringEnabled']) {
    if (!colors && key in out) (out as Record<string, unknown>)[key] = false
  }
  if (!icons && 'themeIcons' in out) (out as Record<string, unknown>).themeIcons = false
  return out
}
