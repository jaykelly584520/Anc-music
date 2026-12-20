/**
 * 封面派生底色 —— Folia playerOverlayLayout-DIzTzj5Q.js 里 `kt`(CoverBackdrop) 的
 * 非静态路径一比一移植：`_t` 软焦封面 → `Ot` 空屏 canvas → `Dt` 双色对角叠色。
 *
 * Folia 原文（非静态，也就是 Anc 现在这条路径）：
 *   base   `<div backgroundColor=theme.backgroundColor opacity=.8>`
 *   layer  `<canvas 320×round(320*h/w)>`，把 `_t` 出来的 96×96 软焦封面铺满后
 *          按 60*320/cssWidth 做模糊（`Et`），再叠 primary→透明→透明→secondary
 *          的对角渐变，composite `overlay`，alpha `.4`（`Dt`）
 *   多图之间 1.5s easeInOut 交叉（framer-motion）
 * 之上的主题底色 0.75 层由 Immersive 的 `.imm-bg-common-tint` 负责。
 */
import { useEffect, useRef, useState } from 'react'
import type { GeoTheme } from './GeometricBg'

/** `_t` 的常量：先 24×24 中心裁切，再升到 96×96，三层错位叠亮 */
const SOFT_SRC = 24
const SOFT = 96
/** `Ot` 的 canvas 宽度固定 320，高度按视口比换算 —— 所以整层几乎不耗性能 */
const CANVAS_W = 320

function makeSoftCover(img: HTMLImageElement): string | null {
  try {
    const small = document.createElement('canvas')
    small.width = SOFT_SRC
    small.height = SOFT_SRC
    const sc = small.getContext('2d')
    if (!sc) return null
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const c = Math.min(w, h)
    sc.imageSmoothingEnabled = true
    sc.imageSmoothingQuality = 'high'
    sc.drawImage(img, (w - c) / 2, (h - c) / 2, c, c, 0, 0, SOFT_SRC, SOFT_SRC)

    const big = document.createElement('canvas')
    big.width = SOFT
    big.height = SOFT
    const bc = big.getContext('2d')
    if (!bc) return null
    bc.imageSmoothingEnabled = true
    bc.imageSmoothingQuality = 'high'
    bc.globalAlpha = 1
    bc.drawImage(small, 0, 0, SOFT_SRC, SOFT_SRC, 0, 0, SOFT, SOFT)
    const layers = [
      { x: -8, y: -8, size: 112, alpha: 0.22 },
      { x: 6, y: 0, size: SOFT, alpha: 0.14 },
      { x: 0, y: 6, size: SOFT, alpha: 0.14 }
    ]
    for (const l of layers) {
      bc.globalAlpha = l.alpha
      bc.drawImage(small, 0, 0, SOFT_SRC, SOFT_SRC, l.x, l.y, l.size, l.size)
    }
    bc.globalAlpha = 1
    return big.toDataURL('image/jpeg', 0.72)
  } catch {
    return null
  }
}

let probeCtx: CanvasRenderingContext2D | null = null
/** `xt`：拿到规范化十六进制与同色零透明，供 `Dt` 的渐变用 */
function colorPair(color: string): [string, string] {
  if (!probeCtx) {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    probeCtx = c.getContext('2d')
  }
  let r = 0
  let g = 0
  let b = 0
  let solid = color
  if (probeCtx) {
    probeCtx.fillStyle = '#000'
    probeCtx.fillStyle = color
    const n = String(probeCtx.fillStyle)
    if (n.startsWith('#')) {
      r = parseInt(n.slice(1, 3), 16)
      g = parseInt(n.slice(3, 5), 16)
      b = parseInt(n.slice(5, 7), 16)
      solid = n
    } else {
      const m = n.match(/[\d.]+/g)
      if (m) {
        r = Number(m[0])
        g = Number(m[1])
        b = Number(m[2])
      }
      solid = `rgb(${r}, ${g}, ${b})`
    }
  }
  return [solid, `rgba(${r}, ${g}, ${b}, 0)`]
}

function WashLayer({ soft, theme }: { soft: string; theme: GeoTheme }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const [shown, setShown] = useState(false)

  // 进场：1.5s easeInOut（对齐 Folia 的 framer-motion transition）
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    let alive = true
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (!alive) return
      const cvs = ref.current
      const host = cvs?.parentElement
      if (!cvs || !host) return
      const cssW = host.clientWidth || 1920
      const cssH = host.clientHeight || 1080
      const cw = CANVAS_W
      const ch = Math.max(1, Math.round((cw * cssH) / cssW))
      if (cvs.width !== cw || cvs.height !== ch) {
        cvs.width = cw
        cvs.height = ch
      }
      const ctx = cvs.getContext('2d')
      if (!ctx) return

      // Et：按 1.5×cover 铺满 + 60*320/cssWidth 模糊
      const tmp = document.createElement('canvas')
      tmp.width = cw
      tmp.height = ch
      const tc = tmp.getContext('2d')
      if (!tc) return
      const iw = img.naturalWidth || img.width || 1
      const ih = img.naturalHeight || img.height || 1
      const s = Math.max(cw / iw, ch / ih) * 1.5
      const dw = iw * s
      const dh = ih * s
      const blur = (60 * cw) / Math.max(1, cssW)
      try {
        tc.filter = `blur(${blur.toFixed(2)}px)`
      } catch {
        /* 不支持 filter 时退化为无模糊（Folia 也是同样退化路径） */
      }
      tc.imageSmoothingEnabled = true
      tc.imageSmoothingQuality = 'high'
      tc.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh)
      tc.filter = 'none'

      // Dt：对角双色 overlay .4
      ctx.clearRect(0, 0, cw, ch)
      ctx.drawImage(tmp, 0, 0)
      const diag = Math.hypot(cw, ch)
      const seg = (cw * ch) / diag
      const halfW = (ch / diag) * seg
      const halfH = (cw / diag) * seg
      const grad = ctx.createLinearGradient(
        cw / 2 - halfW,
        ch / 2 - halfH,
        cw / 2 + halfW,
        ch / 2 + halfH
      )
      const [pSolid, pClear] = colorPair(theme.primaryColor)
      const [sSolid, sClear] = colorPair(theme.secondaryColor)
      grad.addColorStop(0, pSolid)
      grad.addColorStop(0.5, pClear)
      grad.addColorStop(0.5, sClear)
      grad.addColorStop(1, sSolid)
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = 0.4
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, cw, ch)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    img.src = soft
    return () => {
      alive = false
    }
  }, [soft, theme.primaryColor, theme.secondaryColor])

  return (
    <canvas
      ref={ref}
      className="imm-cover-wash-layer absolute inset-0 h-full w-full"
      aria-hidden="true"
      style={{ opacity: shown ? 1 : 0 }}
    />
  )
}

export function CoverWashBg({
  coverUrl,
  theme
}: {
  coverUrl: string | null
  theme: GeoTheme
}): React.JSX.Element {
  const [soft, setSoft] = useState<string | null>(null)
  const [stack, setStack] = useState<{ key: number; soft: string }[]>([])
  const seq = useRef(0)

  useEffect(() => {
    if (!coverUrl) {
      setSoft(null)
      return
    }
    let alive = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => alive && setSoft(makeSoftCover(img))
    img.onerror = () => alive && setSoft(null)
    img.src = coverUrl
    return () => {
      alive = false
    }
  }, [coverUrl])

  useEffect(() => {
    if (!soft) return
    seq.current += 1
    const key = seq.current
    setStack((prev) => [...prev, { key, soft }])
    const timer = window.setTimeout(() => {
      setStack((prev) => prev.filter((l) => l.key === key))
    }, 1700)
    return () => window.clearTimeout(timer)
  }, [soft])

  return (
    <div className="imm-cover-wash absolute inset-0" aria-hidden="true">
      <div
        className="absolute inset-0"
        style={{ backgroundColor: theme.backgroundColor, opacity: 0.8 }}
      />
      {stack.map((l) => (
        <WashLayer key={l.key} soft={l.soft} theme={theme} />
      ))}
    </div>
  )
}
