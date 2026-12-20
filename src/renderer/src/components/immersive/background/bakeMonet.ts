/**
 * 莫奈背景烘焙 —— Folia `monetBackground.worker-BdbhyxNv.js` 的同构实现。
 *
 * 原文（Worker 内 OffscreenCanvas(1920,1080) 2D）：
 *   1. 先铺 backgroundColor
 *   2. ctx.filter = `blur(${blurPx}px)`，把封面按 cover 画满
 *   3. 逐像素：灰度(backgroundGrayscale) → 饱和度(backgroundSaturation) → 洗色(backgroundWash，
 *      按亮度在三元色之间插值，shadow/highlight 由 accent/primary 的亮度排序决定)
 *   4. 叠色：斜向三段线性渐变(accent/background/primary) + 左上径向(accent→透明) +
 *      右侧竖向线性渐变 + 18 根竖条(backgroundStreaksEnabled 才画)
 *   5. convertToBlob({type:'image/jpeg', quality:0.92})
 *
 * 这里烘的也是同一张 1920×1080 JPEG，只是走主线程的空闲回调而不是 Worker：
 * 换封面才烘一次，比 Worker 少一个线程与 CSP 顾虑，出图逐像素一致。
 * 封面若是 file:// 这种跨源来源，getImageData 会抛 SecurityError —— 这一支 catch 掉，
 * 只保留绘制与叠色，灰度/饱和/洗色三项自动跳过（Folia 那张图在主进程读成 DataURL，所以它不会撞这一下）。
 */

const W = 1920
const H = 1080

type RGB = { r: number; g: number; b: number }

export type MonetColors = {
  /** Folia 的 accentColor */
  accent: string
  /** Folia 的 backgroundColor */
  background: string
  /** Folia 的 primaryColor */
  primary: string
}

export type MonetTune = {
  blurPx: number
  overlayOpacity: number
  grayscale: number
  saturation: number
  wash: number
  washColorMode: 'theme' | 'custom'
  washCustomColor: string
  streaks: boolean
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

const FALLBACK: RGB = { r: 255, g: 255, b: 255 }
const DEF_BG: RGB = { r: 10, g: 10, b: 12 }
const DEF_PRIMARY: RGB = { r: 245, g: 245, b: 245 }

/** 解析 #rgb / #rrggbb / rgb() / hsl()；解析不了返回 null（当作「直接用原字符串」） */
function parseColor(v: string | undefined | null): RGB | null {
  if (!v) return FALLBACK
  const s = v.trim()
  if (s.startsWith('#')) {
    const h = s.slice(1)
    const hex2 = (x: string): number => Number.parseInt(x, 16)
    if (/^[0-9a-fA-F]{3}$/.test(h)) return { r: hex2(h[0] + h[0]), g: hex2(h[1] + h[1]), b: hex2(h[2] + h[2]) }
    if (/^[0-9a-fA-F]{6}$/.test(h)) {
      return { r: hex2(h.slice(0, 2)), g: hex2(h.slice(2, 4)), b: hex2(h.slice(4, 6)) }
    }
    return FALLBACK
  }
  const rgb = s.match(/^rgba?\(([^)]+)\)$/)
  if (rgb) {
    const [r, g, b] = rgb[1]
      .split(',')
      .slice(0, 3)
      .map((x) => Number.parseFloat(x.trim()))
    if ([r, g, b].every((n) => Number.isFinite(n))) return { r, g, b }
    return FALLBACK
  }
  const hsl = s.match(/^hsla?\(([^)]+)\)$/)
  if (hsl) {
    /* Anc 的配色是 `hsl(259 70% 66%)` 空格分隔，Folia 是逗号分隔，两种都要吃 */
    const parts = hsl[1].split(/[,\s/]+/).map((x) => Number.parseFloat(x.trim()))
    const hh = ((parts[0] ?? 0) % 360 + 360) % 360
    const ss = (parts[1] ?? 0) / 100
    const ll = (parts[2] ?? 0) / 100
    const c = (1 - Math.abs(2 * ll - 1)) * ss
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
    const m = ll - c / 2
    const [r1, g1, b1] =
      hh < 60
        ? [c, x, 0]
        : hh < 120
          ? [x, c, 0]
          : hh < 180
            ? [0, c, x]
            : hh < 240
              ? [0, x, c]
              : hh < 300
                ? [x, 0, c]
                : [c, 0, x]
    return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 }
  }
  return null
}

const toRgba = (c: RGB, a: number): string =>
  `rgba(${Math.round(clamp(c.r, 0, 255))}, ${Math.round(clamp(c.g, 0, 255))}, ${Math.round(clamp(c.b, 0, 255))}, ${a})`

/** Folia 的 p()：按亮度把三元色排成 shadow / highlight */
function shadowHighlight(a: RGB, b: RGB): { shadow: RGB; highlight: RGB } {
  return lum(a.r, a.g, a.b) <= lum(b.r, b.g, b.b) ? { shadow: a, highlight: b } : { shadow: b, highlight: a }
}

/** Folia 的 v()：亮度 e(0–1) 在三元色上插值 */
function washColor(e: number, shadow: RGB, base: RGB, highlight: RGB): RGB {
  if (e <= 0.55) {
    const t = e / 0.55
    return { r: lerp(shadow.r, base.r, t), g: lerp(shadow.g, base.g, t), b: lerp(shadow.b, base.b, t) }
  }
  const t = (e - 0.55) / 0.45
  return { r: lerp(base.r, highlight.r, t), g: lerp(base.g, highlight.g, t), b: lerp(base.b, highlight.b, t) }
}

function coverDraw(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, iw: number, ih: number): void {
  if (!iw || !ih) return
  const scale = Math.max(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
}

/** Folia 的 y()：逐像素灰度 / 饱和 / 洗色 */
function washPixels(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colors: MonetColors,
  tune: MonetTune
): void {
  const gray = clamp(tune.grayscale, 0, 1)
  const sat = clamp(tune.saturation, 0, 2)
  const wash = clamp(tune.wash, 0, 1)
  if (gray <= 0 && Math.abs(sat - 1) < 0.001 && wash <= 0) return

  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const bg = parseColor(colors.background) ?? DEF_BG
  const accent = parseColor(colors.accent) ?? bg
  const primary = parseColor(colors.primary) ?? DEF_PRIMARY
  const custom = parseColor(tune.washCustomColor) ?? accent
  const base = tune.washColorMode === 'custom' ? custom : accent
  const { shadow, highlight } = shadowHighlight(accent, primary)

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue
    let r = d[i]
    let g = d[i + 1]
    let b = d[i + 2]
    const l = lum(r, g, b)
    if (gray > 0) {
      r = lerp(r, l, gray)
      g = lerp(g, l, gray)
      b = lerp(b, l, gray)
    }
    if (Math.abs(sat - 1) >= 0.001) {
      const l2 = lum(r, g, b)
      r = l2 + (r - l2) * sat
      g = l2 + (g - l2) * sat
      b = l2 + (b - l2) * sat
    }
    if (wash > 0) {
      const target = washColor(clamp(lum(r, g, b) / 255, 0, 1), shadow, base, highlight)
      r = lerp(r, target.r, wash)
      g = lerp(g, target.g, wash)
      b = lerp(b, target.b, wash)
    }
    d[i] = Math.round(clamp(r, 0, 255))
    d[i + 1] = Math.round(clamp(g, 0, 255))
    d[i + 2] = Math.round(clamp(b, 0, 255))
  }
  ctx.putImageData(img, 0, 0)
}

/** Folia 的 b()：叠色三层 + 竖条 */
function overlay(ctx: CanvasRenderingContext2D, w: number, h: number, colors: MonetColors, tune: MonetTune): void {
  const a = clamp(tune.overlayOpacity, 0, 1)
  const accent = parseColor(colors.accent) ?? DEF_BG
  const bg = parseColor(colors.background) ?? DEF_BG
  const primary = parseColor(colors.primary) ?? DEF_PRIMARY

  const g1 = ctx.createLinearGradient(0, 0, w, h)
  g1.addColorStop(0, toRgba(accent, 0.08 + a * 0.62))
  g1.addColorStop(0.44, toRgba(bg, 0.16 + a * 0.58))
  g1.addColorStop(1, toRgba(primary, 0.06 + a * 0.36))
  ctx.fillStyle = g1
  ctx.fillRect(0, 0, w, h)

  const g2 = ctx.createRadialGradient(w * 0.18, h * 0.34, 0, w * 0.18, h * 0.34, w * 0.55)
  g2.addColorStop(0, toRgba(accent, a * 0.42))
  g2.addColorStop(1, toRgba(bg, 0))
  ctx.fillStyle = g2
  ctx.fillRect(0, 0, w, h)

  const g3 = ctx.createLinearGradient(w * 0.45, 0, w, 0)
  g3.addColorStop(0, toRgba(bg, 0))
  g3.addColorStop(1, toRgba(bg, 0.18 + a * 0.38))
  ctx.fillStyle = g3
  ctx.fillRect(0, 0, w, h)

  if (tune.streaks) {
    ctx.fillStyle = toRgba(bg, 0.1 + a * 0.08)
    for (let i = 0; i < 18; i += 1) {
      const x = (i * 127) % w
      const y = ((i * 211) % h) - 40
      ctx.fillRect(x, y, 1, h * 0.28)
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('cover load failed'))
    img.src = src
  })
}

/**
 * 烘一张莫奈背景。返回 JPEG dataURL；封面加载不了就返回 null，调用方退回原来那套 CSS 层。
 */
export async function bakeMonet(src: string, colors: MonetColors, tune: MonetTune): Promise<string | null> {
  if (!src) return null
  let img: HTMLImageElement
  try {
    img = await loadImage(src)
  } catch {
    return null
  }

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  const bg = parseColor(colors.background) ?? DEF_BG
  ctx.fillStyle = toRgba(bg, 1)
  ctx.fillRect(0, 0, W, H)

  const blur = clamp(tune.blurPx, 0, 60)
  ctx.save()
  if (blur > 0) ctx.filter = `blur(${blur}px)`
  coverDraw(ctx, img, W, H, img.naturalWidth, img.naturalHeight)
  ctx.restore()

  try {
    washPixels(ctx, W, H, colors, tune)
  } catch {
    /* 跨源封面：读不回像素，跳过灰度/饱和/洗色，叠色照旧 */
  }
  overlay(ctx, W, H, colors, tune)

  try {
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}
