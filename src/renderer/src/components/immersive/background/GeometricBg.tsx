/**
 * 通用背景的几何层 —— Folia playerOverlayLayout-DIzTzj5Q.js 的 `ln` / `cn` / `sn` 一比一移植。
 *
 * Folia 的「通用」背景从来不是一张封面图，而是：
 *   主题底色 → 15 个几何形状（圆/方/三角/十字，随机大小/位置/描边或填充）
 *   → 20 粒强调色尘点上升 → 四周晕影。
 * 形状按频段做 spring 缩放：circle←bass / square←lowMid / triangle←mid / cross←treble。
 * 动画本身交给 CSS（geometric-drift / geometric-rise / geometric-pulse），
 * 只在暂停时加 geometric-paused 冻结，和 Folia 同一套类名与关键帧。
 */
import { useEffect, useMemo, useRef } from 'react'
import { readAudioBands } from '../../../analyser'

export interface GeoTheme {
  backgroundColor: string
  primaryColor: string
  accentColor: string
  secondaryColor: string
}

type ShapeKind = 'circle' | 'square' | 'triangle' | 'cross'

interface GeoShape {
  id: number
  type: ShapeKind
  initialX: number
  initialY: number
  size: number
  duration: number
  delay: number
  opacity: number
  reverse: boolean
  filled: boolean
  initialRotation: number
}

interface GeoParticle {
  id: number
  size: number
  left: number
  top: number
  opacity: number
  duration: number
  delay: number
}

const KINDS: ShapeKind[] = ['circle', 'square', 'triangle', 'cross']

/** Folia 的 rn()：描边 / 填充 / 圆角 / clipPath */
function shapeStyle(s: GeoShape, theme: GeoTheme): React.CSSProperties {
  const outline = (s.type === 'circle' || s.type === 'square') && !s.filled
  return {
    border: outline ? `1px solid ${theme.secondaryColor}` : 'none',
    backgroundColor: outline ? 'transparent' : theme.secondaryColor,
    borderRadius: s.type === 'circle' ? '50%' : '0%',
    opacity: s.opacity,
    clipPath:
      s.type === 'triangle'
        ? 'polygon(50% 0%, 0% 100%, 100% 100%)'
        : s.type === 'cross'
          ? 'polygon(20% 0%, 0% 20%, 30% 50%, 0% 80%, 20% 100%, 50% 70%, 80% 100%, 100% 80%, 70% 50%, 100% 20%, 80% 0%, 50% 30%)'
          : 'none'
  }
}

/** Folia 的 an()：位置 / 尺寸 / 时长 / 延迟 / 漂移方向 / 初始角 */
function driftStyle(s: GeoShape): React.CSSProperties {
  return {
    left: `${s.initialX}%`,
    top: `${s.initialY}%`,
    width: s.size,
    height: s.size,
    animationDuration: `${s.duration}s`,
    animationDelay: `${s.delay}s`,
    ['--geometric-dir' as string]: s.reverse ? -1 : 1,
    ['--geometric-rotate' as string]: `${s.initialRotation}deg`
  } as React.CSSProperties
}

/** 形状 → 频段（Folia 的 tn()） */
function bandOf(kind: ShapeKind): 'bass' | 'lowMid' | 'mid' | 'treble' {
  if (kind === 'circle') return 'bass'
  if (kind === 'square') return 'lowMid'
  if (kind === 'triangle') return 'mid'
  return 'treble'
}

export function GeometricBg({
  theme,
  seed,
  playing,
  hideShapes = false,
  disableVignette = false
}: {
  theme: GeoTheme
  /** 换歌换一批形状（Folia 用 seed 当 memo 依赖） */
  seed?: string | number | null
  playing: boolean
  hideShapes?: boolean
  disableVignette?: boolean
}): React.JSX.Element {
  /* Folia 的 ln()：15 个形状（最多 6 个带图标槽）+ 20 粒尘点，全部随机 */
  const shapes = useMemo(() => {
    const list: GeoShape[] = []
    for (let i = 0; i < 15; i += 1) {
      list.push({
        id: i,
        type: KINDS[Math.floor(Math.random() * KINDS.length)]!,
        initialX: Math.random() * 100,
        /* 图标槽：Folia 会挑 6 个位置贴主题歌词图标。Anc 的主题没有 lyricsIcons，
           空槽不画图标，形状本身照常出场 —— 与 Folia 空图标列表时一致。 */
        initialY: Math.random() * 100,
        size: 40 + Math.random() * 100,
        duration: 30 + Math.random() * 30,
        delay: Math.random() * 5,
        opacity: 0.11 + Math.random() * 0.08,
        reverse: Math.random() > 0.5,
        filled: Math.random() < 0.3,
        initialRotation: Math.random() * 360
      })
    }
    return list
  }, [seed])

  const particles = useMemo(() => {
    const list: GeoParticle[] = []
    for (let i = 0; i < 20; i += 1) {
      list.push({
        id: i,
        size: Math.random() * 4 + 1,
        left: Math.random() * 100,
        top: Math.random() * 100,
        opacity: Math.random() * 0.3,
        duration: 15 + Math.random() * 20,
        delay: Math.random() * 10
      })
    }
    return list
  }, [seed])

  /* 音频缩放：Folia 用 spring(300/30) 把 0–255 的频段量映射到 .95–1.45。
     这里用同样的区间 + 指数平滑逼近，40ms 一帧足够（形状本来就慢）。 */
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([])
  const themeRef = useRef(theme)
  themeRef.current = theme

  useEffect(() => {
    if (!playing || hideShapes) return
    const vals = shapes.map(() => 0.95)
    let raf = 0
    let last = 0
    const tick = (t: number): void => {
      raf = requestAnimationFrame(tick)
      if (t - last < 40) return
      last = t
      const b = readAudioBands()
      shapes.forEach((s, i) => {
        const raw = b[bandOf(s.type)]
        const target = 0.95 + Math.min(1, Math.max(0, (raw - 10) / 190)) * 0.5
        vals[i] = vals[i]! + (target - vals[i]!) * 0.18
        const el = nodeRefs.current[i]
        if (el) el.style.transform = `scale(${vals[i]!.toFixed(3)})`
      })
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, hideShapes, shapes])

  return (
    <div className={playing ? 'imm-geo' : 'imm-geo imm-geo-paused'}>
      {!hideShapes && (
        <>
          {shapes.map((s, i) => (
            <div key={s.id} className="imm-geo-fig geometric-drift" style={driftStyle(s)} aria-hidden="true">
              <div
                ref={(el) => {
                  nodeRefs.current[i] = el
                }}
                className="imm-geo-fig-in"
                style={shapeStyle(s, theme)}
              />
            </div>
          ))}
          {particles.map((p) => (
            <div
              key={`p-${p.id}`}
              className="imm-geo-dust geometric-rise"
              style={
                {
                  backgroundColor: theme.accentColor,
                  width: p.size,
                  height: p.size,
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                  animationDuration: `${p.duration}s`,
                  animationDelay: `${p.delay}s`,
                  ['--geometric-peak' as string]: p.opacity
                } as React.CSSProperties
              }
              aria-hidden="true"
            />
          ))}
        </>
      )}
      {/* Folia 的 sn：radial 暗角，transparent 40% → rgba(0,0,0,.6) */}
      {!disableVignette && <div className="imm-geo-vignette" aria-hidden="true" />}
    </div>
  )
}
