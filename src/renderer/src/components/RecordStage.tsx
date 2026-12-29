import { memo, useEffect, useId, useRef, type CSSProperties } from 'react'
import { readAudioBands } from '../analyser'
import { usePlayer } from '../store'
import { activeLineIndex, artistNames, coverUrl } from '../utils'
import type { NowPlayingStyle } from '../types'
import { usePreference } from '../usePreference'
import { useLyricPresentation } from '../useLyricPresentation'
import { SungText } from './SungText'
import { IconNext, IconPause, IconPlay, IconPrev } from './Icons'
import Cover from './Cover'
import './recordStage.css'
import { MotionArtwork } from './motion/MotionArtwork'

export type RecordSlot = { index: number; o: number; title: string; cover: string | null }
type StageProps = {
  kind: NowPlayingStyle
  cover: string | null
  slots: RecordSlot[]
  preview?: boolean
  demonstrate?: boolean
}
type PictureProps = { cover: string | null; preview?: boolean; size?: number }

// Use the same URL and resolution as the already mounted background for all
// miniatures. Chromium shares the loaded resource and no second player is created.
function PreviewImage({ cover, size }: { cover: string; size: number }) {
  const port = usePlayer(s => s.proxyPort)
  const src = coverUrl(port, cover, size)
  return src ? <img key={src} src={src} alt="" draggable={false}
    onError={e => { e.currentTarget.hidden = true }} /> : null
}

function ImageSource({ cover, preview, size = 960 }: PictureProps) {
  if (!cover) return null
  return preview
    ? <PreviewImage cover={cover} size={Math.min(size, 400)} />
    : <Cover coverId={cover} size={size} priority />
}

export function RecordBackground({ kind, cover, preview }: Omit<StageProps, 'slots'>) {
  return (
    <div className="record-backdrop" data-stage={kind} aria-hidden="true">
      <ImageSource cover={cover} size={400} preview={preview} />
      <i />
    </div>
  )
}

const Tonearm = memo(function Tonearm({ playing }: { playing: boolean }) {
  const id = useId()
  const progress = usePlayer(s => s.duration > 0 ? Math.min(100, Math.max(0, Math.floor(100 * s.currentTime / s.duration))) : 0)
  // The pivot stays fixed. The tip moves only across the grooved part of the disc.
  const angle = playing ? -11 + progress * .084 : -25
  return (
    <svg
      className="record-arm"
      viewBox="-120 0 560 380"
      width={560}
      height={380}
      aria-hidden
      data-playing={playing ? '1' : '0'}
    >
      <g className="record-arm-rot" style={{ transform: 'rotate(' + angle + 'deg)' }}>
        <g transform="rotate(8 178 44)">
          {/* 配重 */}
          <rect x="183" y="6" width="34" height="21" rx="10.5" fill={'url(#' + id + 'Weight)'} />
          <rect x="183" y="6" width="34" height="21" rx="10.5" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
          <line x1="190" y1="11" x2="210" y2="11" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
          {/* 转轴轴承 */}
          <circle cx="178" cy="44" r="22" fill={'url(#' + id + 'Base)'} />
          <circle cx="178" cy="44" r="22" fill="none" stroke="rgba(255,255,255,0.20)" strokeWidth="1" />
          <circle cx="178" cy="44" r="15" fill={'url(#' + id + 'Hub)'} />
          <circle cx="178" cy="44" r="15" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
          <circle cx="178" cy="44" r="5" fill="#0a0a10" stroke="rgba(255,255,255,0.24)" strokeWidth="1" />
          <circle cx="173.5" cy="39.5" r="1.6" fill="rgba(255,255,255,0.5)" />
          {/* 臂杆：暗边 + 金属管 + 高光 */}
          <line x1="178" y1="64" x2="178" y2="288" stroke="#0d0d13" strokeWidth="8.2" strokeLinecap="round" />
          <line x1="178" y1="64" x2="178" y2="288" stroke={'url(#' + id + 'Arm)'} strokeWidth="5.6" strokeLinecap="round" />
          <line x1="176.2" y1="70" x2="176.2" y2="282" stroke="rgba(255,255,255,0.46)" strokeWidth="1.2" strokeLinecap="round" />
          {/* 唱头壳 + 唱头本体 + 针尖 */}
          <g transform="rotate(-13 178 308)">
            <rect x="162" y="286" width="32" height="44" rx="9" fill={'url(#' + id + 'Head)'} />
            <rect x="162" y="286" width="32" height="44" rx="9" fill="none" stroke="rgba(255,255,255,0.26)" strokeWidth="1" />
            <line x1="167" y1="295" x2="189" y2="295" stroke="rgba(255,255,255,0.30)" strokeWidth="1.2" />
            <rect x="168" y="305" width="20" height="18" rx="4" fill="#0c0c12" />
            <rect x="168" y="305" width="20" height="18" rx="4" fill="none" stroke="rgba(255,255,255,0.20)" strokeWidth="1" />
            <circle cx="178" cy="314" r="2.4" fill="rgba(255,255,255,0.22)" />
            <line x1="178" y1="324" x2="178" y2="340" stroke="rgba(255,255,255,0.66)" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </g>
        <defs>
          <radialGradient id={id + 'Base'} cx="0.32" cy="0.26" r="1">
            <stop offset="0" stopColor="#82828f" />
            <stop offset="0.5" stopColor="#34343e" />
            <stop offset="1" stopColor="#0d0d13" />
          </radialGradient>
          <radialGradient id={id + 'Hub'} cx="0.36" cy="0.3" r="1">
            <stop offset="0" stopColor="#9a9aa8" />
            <stop offset="0.6" stopColor="#3c3c47" />
            <stop offset="1" stopColor="#15151c" />
          </radialGradient>
          <linearGradient id={id + 'Weight'} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6a6a76" />
            <stop offset="0.5" stopColor="#26262e" />
            <stop offset="1" stopColor="#141419" />
          </linearGradient>
          <linearGradient id={id + 'Arm'} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#2e2e38" />
            <stop offset="0.36" stopColor="#c2c2cf" />
            <stop offset="0.56" stopColor="#8a8a99" />
            <stop offset="1" stopColor="#242430" />
          </linearGradient>
          <linearGradient id={id + 'Head'} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6a6a76" />
            <stop offset="0.5" stopColor="#2a2a34" />
            <stop offset="1" stopColor="#111119" />
          </linearGradient>
        </defs>
      </g>
    </svg>
  )
})

function CoverFace({cover, preview, size, title, side}: PictureProps & { title?: string; side?: boolean }) {
  const current = usePlayer(s => s.queue[s.index]?.title)
  return (
    <span className="record-photo" data-player-cover={side ? undefined : ''}>
      <ImageSource cover={cover} preview={preview} size={size} />
      <span className="record-missing" dir="auto">{title || (side ? '' : current) || '暂无封面'}</span>
    </span>
  )
}

function SleeveWall({slots, preview, playing}: Pick<StageProps, 'slots'|'preview'> & { playing: boolean }) {
  const toggle = usePlayer(s => s.toggle)
  const jumpTo = usePlayer(s => s.jumpTo)
  const depth = Math.max(0, ...slots.map(s => Math.abs(s.o)))
  const centers = depth === 3 ? [0, 22, 32, 42] : depth === 2 ? [0, 25, 39] : [0, 32]
  return (
    <div className="record-wall" data-depth={depth}>
      {slots.map(({o, index, cover, title}) => {
        const distance = Math.abs(o)
        const side = Math.sign(o)
        const style = {
          '--sleeve-x': side * centers[distance] + 'cqw',
          '--sleeve-scale': [1, .86, .73, .62][distance],
          '--sleeve-turn': side * [0, -54, -59, -62][distance] + 'deg',
          '--sleeve-light': [1, .86, .72, .60][distance],
          zIndex: 10 - distance
        } as CSSProperties
        const content = <span className="record-sleeve-face">
          <CoverFace cover={cover} title={title} preview={preview} side={o !== 0} size={preview && o !== 0 ? 320 : 640} />
        </span>
        // No interactive elements inside a style button. In the player, target
        // the actual queue item, including the second or third visible sleeve.
        return preview
          ? <span key={index} className="record-sleeve" data-offset={o} style={style}>{content}</span>
          : <button type="button" key={index} className="record-sleeve" data-offset={o} style={style}
              title={o === 0 ? (playing ? '暂停' : '播放') : title}
              onClick={() => o === 0 ? toggle() : jumpTo(index)}>{content}</button>
      })}
      {!slots.length && <span className="record-sleeve" data-offset="0"><CoverFace cover={null} /></span>}
    </div>
  )
}

function LightCurtain() {
  const id = useId()
  return <svg className="record-ribbons" viewBox="0 0 800 580" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        <stop stopColor="#83deb9" stopOpacity="0"/><stop offset=".2" stopColor="#6affcd"/>
        <stop offset=".4" stopColor="#76d3ff"/><stop offset=".7" stopColor="#9a8bff"/>
        <stop offset=".86" stopColor="#e8a1ff"/><stop offset="1" stopColor="#83deff" stopOpacity="0"/>
      </linearGradient>
    </defs>
    <g fill="none" stroke={'url(#' + id + ')'}>
      {Array.from({length:24},(_, i) => <path key={i} opacity={.6-i*.024}
        strokeWidth={i ? 1.5 : 2.6}
        d={`M0 ${398-i*5} C152 ${505-i*11} 204 ${-40+i*7} 408 ${185-i*2} S626 ${391-i*16} 800 ${93-i*2}`}/>)}
    </g>
  </svg>
}

// A single compositor layer responds to the existing audio graph. Previews
// never attach to the graph or start a second media element.
function SoundLight({ active }: {active: boolean}) {
  const node = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = node.current
    if (!active || !el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, last = 0, energy = 0
    const paint = (time: number) => {
      frame = requestAnimationFrame(paint)
      if (time - last < 40) return
      last = time
      if (document.hidden || reduce.matches || document.body.classList.contains('perf-low')) {
        el.style.removeProperty('opacity')
        return
      }
      const { bass, vocal, power } = readAudioBands()
      const next = Math.min(1, (bass * .54 + power * .28 + vocal * .4) / 190)
      energy += (next - energy) * (next > energy ? .58 : .16)
      el.style.opacity = (.18 + energy * .8).toFixed(2)
    }
    frame = requestAnimationFrame(paint)
    return () => { cancelAnimationFrame(frame); el.style.removeProperty('opacity') }
  }, [active])
  return <i className="record-pulse" aria-hidden="true" ref={node} />
}

// The player and inline card previews share a single renderer.
export function RecordStage({kind, cover, slots, preview = false, demonstrate = false}: StageProps) {
  const playing = usePlayer(s => s.playing && !preview) || demonstrate
  if (kind === 'mist' || kind === 'spectrum' || kind === 'fluid' || kind === 'echo') {
    return <div className="record-stage" data-stage={kind} data-running={playing ? '1' : '0'}>
      <MotionArtwork kind={kind} cover={cover} preview={preview} demonstrate={demonstrate}>
        <CoverFace cover={cover} preview={preview} />
      </MotionArtwork>
    </div>
  }
  return (
    <div className="record-stage" data-stage={kind} data-running={playing ? '1' : '0'}>
      <SoundLight active={playing && !preview} />
      {kind === 'sleeve' ? <SleeveWall slots={slots} preview={preview} playing={playing} /> :
        <div className="record-square">
          {kind === 'vinyl' && <>
            <div className="record-disc">
              <span className="record-label" data-empty={!cover || undefined}><CoverFace cover={cover} preview={preview} size={preview ? 400 : 960} /></span>
              <i className="record-spindle" />
            </div>
            <i className="record-highlight" />
            <Tonearm playing={playing} />
          </>}
          {kind === 'aurora' && <>
            <i className="record-sky" />
            <LightCurtain />
            <div className="record-veil"><LightCurtain /></div>
            <i className="record-stardust" />
            <div className="record-float"><CoverFace cover={cover} preview={preview} /></div>
          </>}
          {kind === 'prism' && <>
            <i className="record-spectrum" />
            <i className="record-splits" />
            <i className="record-ray" />
            <div className="record-cut"><CoverFace cover={cover} preview={preview} />
              <i className="record-glint" />
            </div>
          </>}
        </div>}
    </div>
  )
}

function PreviewLines({ demonstrate }: { demonstrate: boolean }) {
  const lyrics = useLyricPresentation(usePlayer(s => s.lyrics))
  const at = usePlayer(s => activeLineIndex(s.lyrics, s.currentTime))
  const track = usePlayer(s => s.queue[s.index])
  const [mode] = usePreference('anc.lyric.mode', 'sweep')
  const [light] = usePreference('anc.lyric.light', 'soft')
  if (!lyrics.length) return (
    <div className="record-lines" data-line="-1">
      <span>{track ? artistNames(track) : ''}</span>
      <strong>{track?.title || '未在播放'}</strong>
      <span>{track?.album?.name}</span>
    </div>
  )
  return <div className="record-lines" data-line={at}>
    {[-3,-2,-1,0,1,2,3].map(distance => {
      const index = Math.max(at,0) + distance
      const line = lyrics[index]
      if (line && index === at) return <strong key={index} dir="auto">
        {demonstrate && mode === 'sweep'
          ? <SungText {...line} light={light !== 'off'} until={lyrics[index+1]?.time} />
          : line.text}
      </strong>
      return <span key={index} dir="auto">{line?.text}</span>
    })}
  </div>
}

function PreviewTransport() {
  const playing = usePlayer(s => s.playing)
  const value = usePlayer(s => s.duration > 0 ? Math.max(0, Math.min(100, Math.round(100*s.currentTime/s.duration))) : 0)
  return <>
    <span className="record-seek"><i style={{width:value+'%'}}/></span>
    <span className="record-transport">
      <IconPrev size={12} />
      <i>{playing ? <IconPause size={12}/> : <IconPlay size={12}/>}</i>
      <IconNext size={12} />
    </span>
  </>
}

export function PagePreview({kind, cover, slots, demonstrate=false}: StageProps) {
  const track=usePlayer(s=>s.queue[s.index])
  return (
    <div aria-hidden="true" className="record-preview">
      <RecordBackground kind={kind} cover={cover} preview />
      <div className="record-preview-main">
        <div className="record-preview-art"><RecordStage kind={kind} cover={cover} slots={slots} preview demonstrate={demonstrate} /></div>
        <div className="record-preview-copy">
          <b dir="auto">{track?.title || '未在播放'}</b>
          <PreviewTransport />
        </div>
      </div>
      <PreviewLines demonstrate={demonstrate} />
    </div>
  )
}
