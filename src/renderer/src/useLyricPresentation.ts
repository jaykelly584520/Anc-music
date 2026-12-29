import { useMemo } from 'react'
import type { LrcLine } from './types'
import { presentLyricLines } from './lyricPresentation'
import { usePreference } from './usePreference'

export function useTranslationFirst(): [boolean, (enabled: boolean) => void] {
  const [value, setValue] = usePreference('anc.lyric.translation-first', 'no')
  return [value === 'yes', enabled => setValue(enabled ? 'yes' : 'no')]
}

export function useLyricPresentation(source: LrcLine[]): LrcLine[] {
  const [translationFirst] = useTranslationFirst()
  return useMemo(() => presentLyricLines(source, translationFirst), [source, translationFirst])
}
