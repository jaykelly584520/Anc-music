/**
 * 全屏歌词各档的 canvas 尺寸守门（v2.10.140）
 *
 * 为什么要有这个：`canvas.clientWidth / clientHeight` 是**布局读**。在全屏歌词
 * 那种几百个节点 + 几十条 CSS transition 的 DOM 里，每帧读一次就会强制一次
 * 同步样式重算 + 布局（Chrome 记为 ForcedStyleAndLayout）。实测某档 3 秒里
 * 这一句就占掉 1.1 秒（≈37% 单核），帧率被压在 36–56。
 *
 * 这里改成：初始读一次 + ResizeObserver / 窗口 resize 推送尺寸，帧内只读缓存。
 * 顺带做像素预算（全屏 2D canvas 在本机是 CPU 光栅，不需按 dpr 2 铺满 4K）。
 */
export interface CanvasSize {
  /** CSS 宽（画图坐标用它） */
  w: number
  /** CSS 高 */
  h: number
  /** 实际像素宽（canvas.width） */
  iw: number
  /** 实际像素高（canvas.height） */
  ih: number
  /** 像素 / CSS 的比例，setTransform 用它 */
  dpr: number
}

export function attachCanvasSizer(
  canvas: HTMLCanvasElement,
  opts: { maxPx?: number; maxDpr?: number; minDpr?: number } = {}
): { read: () => CanvasSize; dispose: () => void } {
  const maxDpr = opts.maxDpr ?? 2
  const minDpr = opts.minDpr ?? 0.5
  const maxPx = opts.maxPx ?? 0
  const cur: CanvasSize = { w: 0, h: 0, iw: 0, ih: 0, dpr: 1 }

  const sync = (): void => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
    if (maxPx > 0) dpr = Math.max(minDpr, Math.min(dpr, Math.sqrt(maxPx / (w * h))))
    const iw = Math.max(1, Math.round(w * dpr))
    const ih = Math.max(1, Math.round(h * dpr))
    cur.w = w
    cur.h = h
    cur.dpr = dpr
    cur.iw = iw
    cur.ih = ih
    if (canvas.width !== iw || canvas.height !== ih) {
      canvas.width = iw
      canvas.height = ih
    }
  }

  /* 首帧读一次（此时还没进入 rAF 热循环，代价可忽略），之后全靠观察者 */
  sync()
  const ro = new ResizeObserver(sync)
  ro.observe(canvas)
  window.addEventListener('resize', sync)

  return {
    read: () => cur,
    dispose: () => {
      ro.disconnect()
      window.removeEventListener('resize', sync)
    }
  }
}

/** 装饰层统一节流口径：返回 true 表示这一帧该画 */
export function makeFrameGate(fps: number): (now: number) => boolean {
  const step = 1000 / fps
  let last = 0
  return (now: number) => {
    if (now - last < step) return false
    last = now
    return true
  }
}
