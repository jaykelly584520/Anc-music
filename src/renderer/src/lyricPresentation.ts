import type { LrcLine } from './types'
import { lyricTiming } from './lyricTiming.ts'

export function hasDistinctTranslation(line: LrcLine): boolean {
  const translated = line.translation?.trim()
  return Boolean(translated && translated !== line.text.trim())
}

/** Presentation only. The cached source, line order and seek positions stay intact. */
export function presentLyricLines(lines: LrcLine[], translationFirst: boolean): LrcLine[] {
  if (!translationFirst || !lines.some(hasDistinctTranslation)) return lines
  return lines.map(line => {
    if (!hasDistinctTranslation(line)) return line
    // Keep the endpoint actually used by the original renderer. Native timing
    // overrides sentence estimates; invalid word metadata must not leak into
    // the translated line's fallback timing.
    const timing = lyricTiming(line)
    const endTime = timing.native
      ? timing.parts.reduce((last, part) => Math.max(last, part.end), line.time)
      : Number.isFinite(line.endTime) && line.endTime! > line.time ? line.endTime : undefined
    return { ...line, text: line.translation!.trim(), translation: line.text, words: undefined, endTime }
  })
}
