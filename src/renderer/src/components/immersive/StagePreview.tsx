import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { OriginalStageProps } from '../../../stage/OriginalStage'
import PreviewLoading from './PreviewLoading'
import { previewRenderScale, type PreviewScale } from './renderBudget'
import { StageBoundary } from './StageBoundary'
import type { ImmSceneCtx, ImmStyleDef } from './types'
import { usePlayer } from '../../store'
import { useLyricPresentation } from '../../useLyricPresentation'
import FocusLyrics, { usesFocus } from './FocusLyrics'

export type DockPreview = (node: HTMLDivElement | null, scale: PreviewScale) => void
export type ExtensionPreview = { scene: NonNullable<ImmStyleDef['Scene']>; ctx: ImmSceneCtx }

/** Keep the cover wall and the artwork visible. Only one renderer owns the words. */
export function ExtensionStage({ scene, ctx }: ExtensionPreview): React.JSX.Element {
  const mode = usePlayer(s => s.immersiveStyle)
  const tuning = usePlayer(s => s.immersiveTuning[mode])
  const text = usePlayer(s => s.immersiveText)
  const focused = usesFocus(tuning, ctx.lines)
  return <>
    {scene({ ...ctx, hideLyrics: focused })}
    {focused && <FocusLyrics mode={mode} tuning={tuning} text={text} lyrics={ctx.lines}
      active={ctx.active} position={ctx.currentTime} duration={ctx.duration} songTitle={ctx.track?.title}
      coverUrl={ctx.art ?? undefined} playing={ctx.playing} sample={ctx.samplePreview} />}
  </>
}

const Stage = lazy(() => import('../../../stage/OriginalStage.jsx'))
const sources = {
  poem: ['远处的街灯', '云慢慢停在楼顶', '窗前吹来晚风', '夜色温柔如水', '月光落在无人的屋顶',
    '光沿着窗台慢慢走远', '街角回响着脚步声', '星星和我一起安静', '窗帘收拢最后一束光'],
  sesame: ['说给清晨听', '每一粒微小的光', '沿着指尖漫游', '穿过空旷的房间', '把我的名字念给风听',
    '打开那一扇窗', '海浪在呼唤我', '沿着海岸一直走', '直到天边出现微光']
}
const period = 3.8
const startAt = period * 4 + .95

// Preview is an actual visualizer with the same component, tuning, artwork and
// timing adapter as playback. Fit its coordinate space to the small viewport.
export default function StagePreview({ backdrop, dockPreview, original, extension, live, playing, sample }: {
  dockPreview: DockPreview
  backdrop: HTMLDivElement
  original?: OriginalStageProps
  extension?: ExtensionPreview
  live: boolean
  playing: boolean
  sample: keyof typeof sources
}): React.JSX.Element {
  const [renderScale, setRenderScale] = useState<PreviewScale>(1)
  const attach = useCallback((node: HTMLDivElement | null) => dockPreview(node, renderScale), [dockPreview, renderScale])
  const mount = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const home = backdrop.parentElement
    const preview = dock.current
    if (!home || !preview) return
    const move = (to: HTMLDivElement | HTMLElement) => {
      // Atomic DOM moves retain an iframe's browsing context and the video's current position.
      if (to.isConnected && backdrop.isConnected && 'moveBefore' in to) {
        (to as HTMLElement & { moveBefore(child: Node, before: Node | null): void }).moveBefore(backdrop, null)
      } else {
        to.appendChild(backdrop)
      }
    }
    move(preview)
    return () => move(home)
  }, [backdrop])
  const [position, setPosition] = useState(startAt)
  const words = useLyricPresentation(useMemo(() => sources[sample].map((text, i) => ({
    text, time: i * period,
    translation: i === 4 ? (sample === 'poem' ? '月色轻落，屋顶寂静' : '让风记住我的名字') : undefined
  })), [sample]))
  const end = words.length * period
  useLayoutEffect(() => {
    const stage = mount.current!
    const frame = stage.parentElement!
    function resize() {
      const width = frame.clientWidth
      const height = frame.clientHeight
      if (!width || !height) return
      const scale = Math.min(width / 1024, height / 570, .95)
      setRenderScale(previewRenderScale(scale))
      stage.style.width = Math.ceil(width / scale) + 'px'
      stage.style.height = Math.ceil(height / scale) + 'px'
      stage.style.transform = 'scale(' + scale + ')'
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { setPosition(startAt) }, [sample, live])
  useEffect(() => {
    if (live || !playing) return
    let last = performance.now()
    let id = requestAnimationFrame(step)
    function step(now: number) {
      if (now - last >= 32) {
        const elapsed = Math.min(.2, (now - last) / 1000)
        last = now
        setPosition(prev => (prev + elapsed) % end)
      }
      id = requestAnimationFrame(step)
    }
    return () => cancelAnimationFrame(id)
  }, [playing, live, end])
  const source = !original || live ? null : {
    ...original, trackId: 'preview:' + sample, songTitle: '光与回声', songArtist: '有朝',
    lyrics: words, duration: end, active: Math.floor(position / period), playing, position
  }
  return (
    <div className="anc-stage-preview" ref={mount}>
      <div className="anc-backdrop-dock" ref={dock} aria-hidden="true" />
      {original && live && <div ref={attach} className="anc-stage-dock" />}
      <StageBoundary key={source?.mode} mode={original?.mode ?? 'extension'} fallback={source?.lyrics[source.active]?.text || source?.songTitle}>
        <Suspense fallback={source && <PreviewLoading mode={source.mode} />}>
          {source && <Stage {...source} panelOpen={false} idle preview previewScale={renderScale} />}
          {extension && <ExtensionStage scene={extension.scene} ctx={live ? extension.ctx : {
            ...extension.ctx, samplePreview: true, currentTime: position, duration: end, lines: words,
            active: Math.floor(position / period), playing
          }} />}
        </Suspense>
      </StageBoundary>
    </div>
  )
}
