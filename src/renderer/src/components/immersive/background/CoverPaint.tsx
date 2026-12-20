/**
 * 舞台底的「封面手绘底」—— Folia playerOverlayLayout-DIzTzj5Q.js 里 `Ot` / `Et` / `Dt` 的移植。
 *
 * Folia 的舞台底从来不是一张模糊大图：
 *   1. 先把封面按 cover 放大 1.5 倍画进一张 CSS 宽只有 320px 的小 canvas；
 *   2. 画的时候用 ctx.filter 做 blur(60 × canvas宽 / CSS宽) —— 4K 下大约 7.5px，
 *      这是「手绘感」的来源，而不是我们之前那种 blur(80px) 的整屏高斯；
 *   3. 再叠一条 primary → transparent → transparent → secondary 的 45° 渐变，
 *      globalCompositeOperation = 'overlay'、globalAlpha = .4；
 *   4. 换歌时两张 canvas 交叉淡入 1.5s，旧的等淡完再摘掉。
 *
 * 这么做的额外好处：整屏只剩一张 320px 的小位图在放大，CSS 不再对 4K 图层做高斯模糊，
 * 每帧省下来的合成开销就是「优化性能」那一项。
 */
import { useEffect, useRef } from 'react'

const ART_W = 320

/** Folia 的 xt()：把任意 CSS 颜色归一化，再给出同色的全透明版本 */
function splitColor(
  ctx: CanvasRenderingContext2D,
  color: string
): [string, string] {
  ctx.fillStyle = '#000'
  ctx.fillStyle = color
  const norm = String(ctx.fillStyle)
  const rgb = norm.startsWith('#')
    ? [1, 3, 5].map((i) => parseInt(norm.slice(i, i + 2), 16))
    : (norm.match(/[\d.]+/g) ?? ['0', '0', '0'])
  const [r, g, b] = rgb
  return [norm, `rgba(${r}, ${g}, ${b}, 0)`]
}

/** 探测 ctx.filter 支持（Folia 的 wt()） */
let filterOk: boolean | null = null
function supportsFilter(): boolean {
  if (filterOk !== null) return filterOk
  try {
    const c = document.createElement('canvas')
    c.width = 4
    c.height = 1
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx || typeof ctx.filter !== 'string') {
      filterOk = false
      return filterOk
    }
    ctx.filter = 'blur(1px)'
    ctx.fillStyle = '#fff'
    ctx.fillRect(2, 0, 1, 1)
    filterOk = ctx.getImageData(1, 0, 1, 1).data[3]! > 0
  } catch {
    filterOk = false
  }
  return filterOk
}

/** 不支持 ctx.filter 时的降级：半分辨率逐级缩小再画回去（Folia 的 Tt()） */
function blurByDownscale(src: HTMLCanvasElement, cssW: number): HTMLCanvasElement {
  const { width, height } = src
  const step = width / Math.max(1, cssW * 2.5)
  const sizes: [number, number][] = []
  let w = width
  let h = height
  while (w / 2 >= step && w > 2 && h > 2) {
    w = Math.ceil(w / 2)
    h = Math.ceil(h / 2)
    sizes.push([w, h])
  }
  let cur: HTMLCanvasElement = src
  for (const [dw, dh] of [...sizes, ...sizes.slice(0, -1).reverse(), [width, height]] as [
    number,
    number
  ][]) {
    const c = document.createElement('canvas')
    c.width = dw
    c.height = dh
    const ctx = c.getContext('2d')
    if (!ctx) return cur
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cur, 0, 0, dw, dh)
    cur = c
  }
  return cur
}

/** Folia 的 Et()：把封面 blur 着画进小 canvas */
function paintBlurred(
  img: HTMLImageElement,
  w: number,
  h: number,
  cssW: number
): HTMLCanvasElement | null {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d')
  if (!ctx) return null
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.5
  const dw = img.naturalWidth * scale
  const dh = img.naturalHeight * scale
  const blur = 60 * w / Math.max(1, cssW)
  const ok = supportsFilter()
  if (ok) ctx.filter = `blur(${blur}px)`
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
  return ok ? cv : blurByDownscale(cv, cssW)
}

/** Folia 的 Dt()：把擦好的底再叠一条 45° 双色 overlay 渐变 */
function paintGradient(
  cv: HTMLCanvasElement,
  art: HTMLCanvasElement | null,
  primary: string,
  secondary: string
): void {
  const ctx = cv.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = cv
  ctx.clearRect(0, 0, w, h)
  if (!art) return
  ctx.drawImage(art, 0, 0, w, h)
  const diag = Math.hypot(w, h)
  const area = (w * h) / diag
  const half = (h / diag) * area
  const half2 = (w / diag) * area
  const grad = ctx.createLinearGradient(
    w / 2 - half2,
    h / 2 - half,
    w / 2 + half2,
    h / 2 + half
  )
  const [p, p0] = splitColor(ctx, primary)
  const [s, s0] = splitColor(ctx, secondary)
  grad.addColorStop(0, p)
  grad.addColorStop(0.5, p0)
  grad.addColorStop(0.5, s0)
  grad.addColorStop(1, s)
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = 0.4
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
}

export function CoverPaint({
  src,
  primary,
  secondary
}: {
  src: string
  primary: string
  secondary: string
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  /** 上一张 canvas 留到淡出结束，最多两张 */
  const holdRef = useRef<{ raf: number; timer: number }>({ raf: 0, timer: 0 })

  useEffect(() => {
    const host = hostRef.current
    if (!host || !src) return
    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.src = src
    img.decode().then(
      () => {
        if (cancelled) return
        const cssW = host.clientWidth || 2560
        const w = ART_W
        const h = Math.max(1, Math.round(w * (host.clientHeight || 1440) / cssW))
        const bumped = paintBlurred(img, w, h, cssW)
        if (!bumped) return
        const cv = document.createElement('canvas')
        cv.width = w
        cv.height = h
        paintGradient(cv, bumped, primary, secondary)
        cv.className = 'imm-cover-paint-layer'
        const prev = Array.from(host.querySelectorAll('.imm-cover-paint-layer'))
        host.appendChild(cv)
        holdRef.current.raf = requestAnimationFrame(() => {
          cv.classList.add('is-in')
        })
        window.clearTimeout(holdRef.current.timer)
        holdRef.current.timer = window.setTimeout(() => {
          for (const el of prev) el.remove()
        }, 1600)
      },
      () => {
        /* 封面拿不到就算了，底下还有主题色那一层 */
      }
    )
    return () => {
      cancelled = true
    }
  }, [src, primary, secondary])

  useEffect(
    () => () => {
      cancelAnimationFrame(holdRef.current.raf)
      window.clearTimeout(holdRef.current.timer)
    },
    []
  )

  return <div className="imm-cover-paint" ref={hostRef} aria-hidden="true" />
}
