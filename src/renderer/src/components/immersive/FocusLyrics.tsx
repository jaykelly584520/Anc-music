import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import type { LrcLine } from '../../types'
import type { ImmStyleKey, ImmText, ImmTuning } from '../../store'
import { lyricRestStart } from '../../lyricTiming'
import { SungText } from '../SungText'
import './FocusLyrics.css'

interface FocusProps {
  mode: ImmStyleKey
  tuning: ImmTuning
  text: ImmText
  lyrics: readonly LrcLine[]
  active: number
  position: number
  duration: number
  playing: boolean
  songTitle?: string
  coverUrl?: string
  sample?: boolean
}

export function usesFocus(tuning: ImmTuning, lyrics: readonly LrcLine[]): boolean {
  return (tuning.presentation === 'sweep' || tuning.presentation === 'line') && lyrics.length > 0
}

// Keep the sentence centered, even when the previous and following rows have different lengths.
// Only measure a new line, a new font or a resized stage. The playback clock never forces layout.
function useFitLine(identity: string, scale: number, face: string) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = host.current
    if (!box) return
    const stack = box.firstElementChild as HTMLElement
    const fit = (): void => {
      const h = box.clientHeight
      if (!h || !box.clientWidth) return
      stack.style.removeProperty('--fit')
      const fits = (): boolean => stack.scrollHeight <= h && stack.scrollWidth <= box.clientWidth + 1
      if (fits()) return
      let lo = .22
      let hi = 1
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2
        stack.style.setProperty('--fit', String(mid))
        if (fits()) lo = mid
        else hi = mid
      }
      stack.style.setProperty('--fit', String(lo))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [identity, scale, face])
  return host
}

// Some stages draw their entire composition as text. Restore their visual signature
// when the reader takes over the foreground, without cloning any words or canvases.
function ReadingArt({ mode, cover }: { mode: ImmStyleKey; cover?: string }): React.JSX.Element | null {
  if (mode === 'monet' && cover) return <img src={cover} className="reading-portrait" alt="" />
  if (!['sonnet','tempera','cadenza','partita','fume','tilt','claddagh','cappella','classic','aurora','rings','monet'].includes(mode))
    return null
  return <div className="reading-art" aria-hidden="true"><i /><i /><i /></div>
}

export default function FocusLyrics({
  mode, tuning, text, lyrics, active, position, duration, playing, songTitle, coverUrl, sample
}: FocusProps): React.JSX.Element {
  const sweep = tuning.presentation === 'sweep'
  const line = lyrics[active]
  const next = lyrics[active + 1]
  const rest = useMemo(() => lyricRestStart(line, next?.time ?? (duration || undefined)), [line, next, duration])
  const waiting = !line?.text.trim() || (rest !== null && position >= rest)
  const index = waiting ? active + 1 : active
  const current = lyrics[index]
  const heading = current?.text.trim() || songTitle || '音乐播放中'
  const until = lyrics[index + 1]?.time ?? (duration || undefined)
  const translation = !text.subHidden && current?.translation?.trim() !== heading ? current?.translation?.trim() : ''
  const previous = waiting || sweep ? '' : lyrics[index - 1]?.text
  const after = waiting || sweep ? '' : lyrics[index + 1]?.text
  const scale = text.fontSize * tuning.fontScale
  const id = [mode, tuning.layout, index, heading, translation, previous, after, text.subScale, sweep, waiting].join('|')
  const host = useFitLine(id, scale, text.fontFace + text.fontFamily + text.autoWeight + text.subInheritFont)
  return (
    <div className="reading-stage" data-style={mode} data-display={tuning.presentation} data-line={index}
      data-align={tuning.layout} data-side={index % 2 ? 'after' : 'before'}
      data-waiting={waiting} data-playing={playing} style={{
        '--reading-scale': scale, '--reading-subscale': text.subScale,
        '--imm-light': tuning.intensity,
        '--reading-weight': text.autoWeight ? 610 : 500
      } as CSSProperties}>
      <ReadingArt mode={mode} cover={coverUrl} />
      <div className="reading-area" ref={host}>
        <div className="reading-stack">
          {waiting && current && <span className="reading-rest" aria-hidden="true"><i /><i /><i /></span>}
          {previous && <div className="reading-context past" dir="auto">{previous}</div>}
          <div className="reading-verse" key={index + ':' + heading} dir="auto">
            <div className="reading-main">
              {sweep && current && !waiting
                ? <SungText {...current} until={until} previewTime={sample ? position : undefined} />
                : heading}
            </div>
            {translation && <div className="reading-translation" dir="auto"
              style={{fontFamily: text.subInheritFont ? 'inherit' : 'system-ui'}}>{translation}</div>}
          </div>
          {after && <div className="reading-context upcoming" dir="auto">{after}</div>}
        </div>
      </div>
    </div>
  )
}
