import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { liveAudioPlaying, liveAudioTime } from '../store'
import { ensureAnalyser, spectrumData } from '../analyser'
import { attachCanvasSizer } from './immersive/shared/canvasSizer'
import { artistNames, fmtTime } from '../utils'
import Slider from './Slider'
import { IconNext, IconPause, IconPlay, IconPrev } from './Icons'
import type { LrcLine, Track } from '../types'

/* ------------------------------------------------------------------ *
 * 封面取色：Folia 那种「一首歌一套舞台配色」，这里用封面缩图采样实现
 * ------------------------------------------------------------------ */

type Palette = { c1: string; c2: string; c3: string }

const FALLBACK: Palette = { c1: '#8b5cf6', c2: '#4da3ff', c3: '#a7f3d0' }

function hsl(h: number, s: number, l: number): string {
  return `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%)`
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l * 100]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h *= 60
  if (h < 0) h += 360
  return [h, s * 100, l * 100]
}

/** 同一张封面的取色结果缓存：切档/换页会反复用同一首歌的封面，重复解码+canvas 取样没必要 */
const paletteCache = new Map<string, Palette | null>()
const paletteInflight = new Map<string, Promise<Palette | null>>()
const PALETTE_MAX = 64

async function computePalette(url: string): Promise<Palette | null> {
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    try { await img.decode() } catch {
      if (!url.startsWith('http://127.0.0.1:') || !window.fn.imageDataUrl) return null
      const data = await window.fn.imageDataUrl(url)
      if (!data) return null
      img.src = data
      await img.decode()
    }
    const n = 30
    const cv = document.createElement('canvas')
    cv.width = n
    cv.height = n
    const ctx = cv.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, n, n)
    const data = ctx.getImageData(0, 0, n, n).data
    // 按色相 30° 分桶，评分 = 饱和度 * 亮度权重，避开纯黑纯白
    const buckets = new Map<number, { score: number; h: number; s: number; l: number }>()
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]
      if (a < 200) continue
      const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2])
      if (l < 12 || l > 92) continue
      const key = Math.floor(h / 30) % 12
      const w = s * (1 - Math.abs(l - 55) / 70)
      const cur = buckets.get(key)
      if (cur) {
        cur.score += w
        cur.h = cur.h * 0.75 + h * 0.25
        cur.s = cur.s * 0.75 + s * 0.25
        cur.l = cur.l * 0.75 + l * 0.25
      } else buckets.set(key, { score: w, h, s, l })
    }
    const top = [...buckets.values()].sort((a, b) => b.score - a.score).slice(0, 3)
    if (!top.length) return null
    const base = top[0]
    // Neutral artwork should keep a silver rim instead of inheriting hue zero.
    if (base.s < 5) return {c1:'#decfbd',c2:'#f6eee2',c3:'#91abc5'}
    const h = base.h
    const s = Math.min(88, Math.max(38, base.s * 1.25))
    // 三色：主色（提亮）、同位相邻色、冷一点的对位色，保证在深底上都能发光
    return {
      c1: hsl(h, s, Math.max(52, Math.min(72, base.l + 14))),
      c2: hsl(h + 34, Math.min(80, s * 0.92), 62),
      c3: hsl(h - 150 > 0 ? h - 150 : h + 210, Math.min(70, s * 0.8), 66)
    }
  } catch {
    return null
  }
}

async function coverPalette(url: string): Promise<Palette | null> {
  const hit = paletteCache.get(url)
  if (hit !== undefined) return hit
  const running = paletteInflight.get(url)
  if (running) return running
  const job = computePalette(url).then((p) => {
    paletteCache.set(url, p)
    paletteInflight.delete(url)
    if (paletteCache.size > PALETTE_MAX) {
      const oldest = paletteCache.keys().next()
      if (!oldest.done) paletteCache.delete(oldest.value)
    }
    return p
  })
  paletteInflight.set(url, job)
  return job
}

export function useStagePalette(art: string | null): Palette {
  const [pal, setPal] = useState<Palette>(FALLBACK)
  useEffect(() => {
    let alive = true
    if (!art) {
      setPal(FALLBACK)
      return
    }
    setPal(paletteCache.get(art) ?? FALLBACK)
    void coverPalette(art).then((p) => {
      if (alive && p) setPal(p)
      else if (alive) setPal(FALLBACK)
    })
    return () => {
      alive = false
    }
  }, [art])
  return pal
}

/* ------------------------------------------------------------------ *
 * 舞台背景：漂浮几何体 + 低频呼吸光环，全部用封面色染色
 * ------------------------------------------------------------------ */

type Shape = { kind: number; x: number; y: number; vx: number; vy: number; size: number; rot: number; vr: number; a: number; ci: number }

const StageFx = memo(function StageFx({ palette, playing }: { palette: Palette; playing: boolean }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const playingRef = useRef(playing)
  playingRef.current = playing
  const palRef = useRef(palette)
  palRef.current = palette

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const sizer = attachCanvasSizer(canvas, { maxPx: 6_000_000, maxDpr: 2 })
    const analyser = ensureAnalyser()
    const vals = new Uint8Array(64)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let shapes: Shape[] = []
    const seed = (w: number, h: number): void => {
      const kinds = 36
      shapes = Array.from({ length: kinds }, () => {
        const kind = Math.floor(Math.random() * 5)
        return {
          kind,
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.12,
          vy: (Math.random() - 0.5) * 0.12 - 0.02,
          size: 14 + Math.random() * 64,
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.0018,
          a: 0.045 + Math.random() * 0.085,
          ci: Math.floor(Math.random() * 3)
        }
      })
    }

    let raf = 0
    let last = 0
    let w = 0
    let h = 0
    let seededW = 0
    let seededH = 0
    let energy = 0
    let beat = 0
    let ripples: { r: number; a: number }[] = []

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      if (now - last < 1000 / 60) return
      last = now
      const size = sizer.read()
      const dpr = size.dpr
      w = size.w
      h = size.h
      if (!w || !h) return
      if (w !== seededW || h !== seededH) {
        seed(w, h)
        seededW = w
        seededH = h
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      if (analyser && playingRef.current) spectrumData(analyser, 64, vals)
      else vals.fill(0)
      let bass = 0
      for (let i = 0; i < 8; i++) bass += vals[i]
      bass /= 8
      const target = bass / 255
      energy = energy * 0.88 + target * 0.12

      const pal = palRef.current
      const cols = [pal.c1, pal.c2, pal.c3]

      // 中央主光：随低频起伏
      const cx = w * 0.5
      const cy = h * 0.46
      const R = Math.min(w, h) * (0.42 + energy * 0.12)
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R)
      glow.addColorStop(0, cols[0])
      glow.addColorStop(0.55, cols[1])
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.16 + energy * 0.2
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      ctx.globalAlpha = 1

      // 低频涟漪
      if (energy > 0.5 && now - beat > 300) {
        beat = now
        ripples.push({ r: Math.min(w, h) * 0.16, a: 0.42 })
      }
      ripples = ripples.filter((r) => r.a > 0)
      for (const r of ripples) {
        r.r += Math.max(2, Math.min(w, h) * 0.011)
        r.a -= 0.0085
        ctx.strokeStyle = cols[0]
        ctx.globalAlpha = Math.max(0, r.a)
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.arc(cx, cy, r.r, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1

      // 几何体漂移
      for (const s of shapes) {
        if (!reduce) {
          s.x += s.vx
          s.y += s.vy
          s.rot += s.vr
        }
        if (s.x < -s.size) s.x = w + s.size
        if (s.x > w + s.size) s.x = -s.size
        if (s.y < -s.size) s.y = h + s.size
        if (s.y > h + s.size) s.y = -s.size
        const col = cols[s.ci]
        ctx.save()
        ctx.translate(s.x, s.y)
        ctx.rotate(s.rot)
        ctx.globalAlpha = s.a * (1 + energy * 0.55)
        ctx.strokeStyle = col
        ctx.fillStyle = col
        ctx.lineWidth = 1.2
        const z = s.size
        if (s.kind === 0) {
          ctx.beginPath()
          ctx.arc(0, 0, z * 0.5, 0, Math.PI * 2)
          ctx.stroke()
        } else if (s.kind === 1) {
          ctx.beginPath()
          ctx.arc(0, 0, z * 0.5, 0, Math.PI * 2)
          ctx.fill()
        } else if (s.kind === 2) {
          // 三角
          ctx.beginPath()
          ctx.moveTo(0, -z * 0.5)
          ctx.lineTo(z * 0.44, z * 0.3)
          ctx.lineTo(-z * 0.44, z * 0.3)
          ctx.closePath()
          ctx.fill()
        } else if (s.kind === 3) {
          // 十字
          const arm = z * 0.42
          const th = z * 0.16
          ctx.beginPath()
          ctx.rect(-th / 2, -arm, th, arm * 2)
          ctx.rect(-arm, -th / 2, arm * 2, th)
          ctx.fill()
        } else {
          // 菱形
          ctx.beginPath()
          ctx.moveTo(0, -z * 0.6)
          ctx.lineTo(z * 0.4, 0)
          ctx.lineTo(0, z * 0.6)
          ctx.lineTo(-z * 0.4, 0)
          ctx.closePath()
          ctx.stroke()
        }
        ctx.restore()
      }
      ctx.globalAlpha = 1
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      sizer.dispose()
    }
  }, [])

  return <canvas ref={ref} className="stage-fx" />
})

/* ------------------------------------------------------------------ *
 * 逐字歌词舞台
 * ------------------------------------------------------------------ */

/** 一个词组块。gap = 它前面原本有空白（英文词之间必须留出这个间距，否则会粘成一串） */
type Chunk = { t: string; gap: boolean }

/** 把一句拆成「词组块」：中文 1–2 字一块，英文按空格，标点跟前一块走 */
function chunkLine(text: string): Chunk[] {
  const out: Chunk[] = []
  const parts = text.split(/(\s+)/)
  let pendingGap = false
  for (const p of parts) {
    if (!p.trim()) {
      pendingGap = true
      continue
    }
    const gap = pendingGap && out.length > 0
    pendingGap = false
    if (/^[\x00-\x7F]+$/.test(p)) {
      out.push({ t: p, gap })
      continue
    }
    let buf = ''
    let first = true
    for (const ch of Array.from(p)) {
      buf += ch
      if (buf.length >= 2) {
        out.push({ t: buf, gap: gap && first })
        first = false
        buf = ''
      }
    }
    if (buf) {
      if (out.length && /^[，。、！？：；,.!?:;）》」』…]$/.test(buf)) out[out.length - 1].t += buf
      else out.push({ t: buf, gap: gap && first })
    }
  }
  return out.length ? out : [{ t: text, gap: false }]
}

/** 由下标推出稳定的错落参数，保证同一句每次排版一致 */
function jitter(i: number, seed: number): { dy: number; rot: number; sc: number } {
  const r = (n: number): number => {
    const x = Math.sin((i + 1) * 12.9898 + seed * 78.233 + n * 43.1) * 43758.5453
    return x - Math.floor(x)
  }
  return {
    dy: (r(1) - 0.5) * 22,
    rot: (r(2) - 0.5) * 5.5,
    sc: 0.9 + r(3) * 0.26
  }
}

export default function LyricStage({
  track,
  lines,
  active,
  currentTime,
  duration,
  playing,
  palette,
  onSeek,
  onToggle,
  onNext,
  onPrev
}: {
  track?: Track
  lines: LrcLine[]
  active: number
  currentTime: number
  duration: number
  playing: boolean
  palette: Palette
  onSeek: (t: number) => void
  onToggle: () => void
  onNext: () => void
  onPrev: () => void
}): React.JSX.Element {
  const cur = active >= 0 ? lines[active] : undefined
  const prevText = active > 0 ? lines[active - 1]?.text ?? '' : ''
  const nextText = active >= 0 ? lines[active + 1]?.text ?? '' : lines[0]?.text ?? ''

  // 逐字进度：用本句到下一句的时长把 [0,1] 拉满
  const nextAt = lines[active + 1]?.time ?? (duration > 0 ? duration : (cur?.time ?? 0) + 4)
  const span = cur ? Math.max(0.4, nextAt - cur.time) : 4
  const mainRef = useRef<HTMLDivElement>(null)
  const clock = useRef({ base: 0, at: 0, playing: false })
  clock.current = { base: currentTime, at: performance.now(), playing }

  useEffect(() => {
    let raf = 0
    let lastLit = -1
    const chars = mainRef.current?.querySelectorAll<HTMLElement>('.stage-char[data-index]')
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const c = clock.current
      /* v2.10.199：有真实音频就读音频时钟（墙钟插值在 seek/暂停后会滞后最多 250ms，逐字会错位） */
      const t = c.playing && liveAudioPlaying() ? liveAudioTime() : c.base
      const raw = cur ? (t - cur.time) / span : 0
      const v = Math.max(0, Math.min(1, raw))
      if (!chars?.length) return
      const lit = Math.ceil(v * chars.length)
      if (lit !== lastLit) {
        if (lastLit > 0) chars[lastLit - 1]?.classList.remove('hot')
        const from = lastLit < 0 ? 0 : Math.min(lastLit, lit)
        const to = Math.max(lastLit, lit)
        for (let i = from; i < to; i++) {
          const char = chars[i]
          if (!char) continue
          char.classList.toggle('on', i < lit)
          char.classList.toggle('hot', i === lit - 1)
        }
        if (lit > 0 && lit - 1 < chars.length) {
          chars[lit - 1]?.classList.add('on', 'hot')
        }
        lastLit = lit
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [cur?.time, span, cur])

  const chunks = useMemo(() => (cur ? chunkLine(cur.text) : []), [cur?.text])
  // 点亮进度按「非空白字符」算，和 starts 的累计口径保持一致
  // 每个块在整句里的起始字数，用于逐字点亮
  const starts = useMemo(() => {
    let n = 0
    return chunks.map((c) => {
      const s = n
      n += Array.from(c.t).length
      return s
    })
  }, [chunks])

  return (
    <div
      className="stage"
      style={{ '--sc1': palette.c1, '--sc2': palette.c2, '--sc3': palette.c3 } as React.CSSProperties}
    >
      <div className="stage-aura" />
      <StageFx palette={palette} playing={playing} />

      <div className="stage-lyrics">
        {prevText && <p className="stage-side prev">{prevText}</p>}

        <div className="stage-main" ref={mainRef} key={`${active}-${cur?.time ?? 0}`}>
          {chunks.length ? (
            chunks.map((ch, ci) => {
              const j = jitter(ci, (cur?.time ?? 0) + (track?.guid ?? '').length)
              return (
                <span
                  key={`${ci}-${ch.t}`}
                  className="stage-chunk"
                  data-gap={ch.gap ? 1 : 0}
                  style={
                    {
                      '--dy': `${j.dy.toFixed(1)}px`,
                      '--rot': `${j.rot.toFixed(2)}deg`,
                      '--sc': j.sc.toFixed(3),
                      '--fd': `${(ci * 0.18).toFixed(2)}s`,
                      animationDelay: `${(ci * 70).toFixed(0)}ms`
                    } as React.CSSProperties
                  }
                >
                  {Array.from(ch.t).map((c, k) => {
                    const idx = starts[ci] + k
                    return (
                      <span key={k} className="stage-char" data-index={idx}>
                        {c}
                      </span>
                    )
                  })}
                </span>
              )
            })
          ) : (
            <span className="stage-chunk">
              <span className="stage-char on">♪</span>
            </span>
          )}
        </div>

        {nextText && (
          <p className="stage-side next" onClick={() => onSeek(lines[active + 1]?.time ?? 0)}>
            {nextText}
          </p>
        )}
      </div>

      <div className="stage-head">
        <div className="stage-title">{track?.title ?? '未在播放'}</div>
        <div className="stage-artist">{track ? artistNames(track) : ''}</div>
      </div>

      <div className="stage-bar">
        <span className="stage-time">{fmtTime(currentTime)}</span>
        <Slider className="stage-seek" value={currentTime} max={duration || 1} onChange={onSeek} format={(v) => fmtTime(v)} />
        <span className="stage-time">{fmtTime(duration || 0)}</span>
        <div className="stage-ctl">
          <button className="stage-btn" onClick={onPrev} title="上一首">
            <IconPrev size={18} />
          </button>
          <button className="stage-btn play" onClick={onToggle} title={playing ? '暂停' : '播放'}>
            {playing ? <IconPause size={20} /> : <IconPlay size={20} />}
          </button>
          <button className="stage-btn" onClick={onNext} title="下一首">
            <IconNext size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
