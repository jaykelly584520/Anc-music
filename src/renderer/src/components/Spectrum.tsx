import { useEffect, useRef } from 'react'
import { usePlayer } from '../store'
import { ensureAnalyser, spectrumData } from '../analyser'

interface Props {
  bars?: number
  height?: number
  className?: string
  /** 颜色数组（按位置渐变取色），默认跟随主题 */
  colors?: [string, string]
}

const FRAME_INTERVAL = 1000 / 30 // 30fps 足够顺滑，CPU 占用减半
const MAX_DPR = 2 // 4K 屏拉满：不再靠降分辨率换帧率

/**
 * 实时频谱条：rAF 循环 + 30fps 节流绘制；渐变对象与主题色缓存，避免每帧重建。
 * 未播放时数据自然衰减为 0，条子停在最底部不跳动。
 */
export default function Spectrum({ bars = 24, height = 34, className, colors }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playing = usePlayer((s) => s.playing)
  const playingRef = useRef(playing)
  playingRef.current = playing

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const analyser = ensureAnalyser()
    const values = new Uint8Array(bars)
    const smooth = new Float32Array(bars)
    let raf = 0
    let last = 0
    let grad: CanvasGradient | null = null
    let gradKey = ''
    let cssW = 0
    let cssH = 0
    let frame = 0

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      if (now - last < FRAME_INTERVAL) return
      last = now
      frame++

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w === 0 || h === 0) return
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
        grad = null
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      if (analyser && playingRef.current) spectrumData(analyser, bars, values)
      else values.fill(0)

      // 主题色只低频刷新（约 2 秒一次），避免每帧读 CSS 变量
      if (frame % 60 === 1) {
        const css = getComputedStyle(document.documentElement)
        const c1 = colors?.[0] ?? (css.getPropertyValue('--accent').trim() || '#8b5cf6')
        const c2 = colors?.[1] ?? (css.getPropertyValue('--accent-2').trim() || '#4da3ff')
        const key = `${c1}|${c2}|${w}x${h}`
        if (!grad || gradKey !== key) {
          const g = ctx.createLinearGradient(0, h, w, 0)
          g.addColorStop(0, c1)
          g.addColorStop(1, c2)
          grad = g
          gradKey = key
        }
      }
      if (!grad) return
      cssW = w
      cssH = h

      const gap = 3
      const bw = Math.max(2, (cssW - gap * (bars - 1)) / bars)
      ctx.fillStyle = grad
      for (let i = 0; i < bars; i++) {
        const target = (values[i] / 255) * cssH
        // 上升快、下落慢，视觉更接近音乐律动
        smooth[i] = target > smooth[i] ? target : smooth[i] * 0.86 + target * 0.14
        const bh = Math.max(2, Math.min(cssH, smooth[i]))
        const x = i * (bw + gap)
        ctx.beginPath()
        ctx.roundRect(x, cssH - bh, bw, bh, Math.min(3, bw / 2))
        ctx.fill()
      }
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [bars, colors])

  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height, display: 'block' }} />
}
