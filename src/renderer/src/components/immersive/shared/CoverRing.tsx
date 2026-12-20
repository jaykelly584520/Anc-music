import { memo, useEffect, useRef } from 'react'
import { ensureAnalyser, spectrumData } from '../../../analyser'

/** 封面环：围绕封面的一圈频谱 + 缓慢旋转的刻度盘 */
export default memo(function CoverRing({
  playing,
  fx
}: {
  playing: boolean
  fx: number
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const playingRef = useRef(playing)
  playingRef.current = playing

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const analyser = ensureAnalyser()
    const BARS = 84
    const vals = new Uint8Array(BARS)
    const smooth = new Float32Array(BARS)
    let raf = 0
    let last = 0
    let spin = 0
    let grad: CanvasGradient | null = null
    let gradKey = ''
    /* 主题色缓存：原来逐帧 getComputedStyle(documentElement) 会强制一次样式重算，
       实测在全屏界面（几百个节点 + 大量动画）里这一句就能吃掉整帧预算，改为 1s 刷新一次。 */
    let themeAt = -1
    let c1 = '#8b5cf6'
    let c2 = '#4da3ff'
    /* 尺寸缓存：逐帧读 canvas.clientWidth/clientHeight 会强制同步布局（全屏界面几百个节点
       每帧一次 reflow，实测这一句就吃掉整帧预算）。改由 ResizeObserver 推尺寸。 */
    let cw = 0
    let ch = 0
    let dprNow = Math.min(window.devicePixelRatio || 1, 2)
    const resize = (): void => {
      dprNow = Math.min(window.devicePixelRatio || 1, 2)
      cw = canvas.clientWidth
      ch = canvas.clientHeight
      if (canvas.width !== Math.round(cw * dprNow) || canvas.height !== Math.round(ch * dprNow)) {
        canvas.width = Math.round(cw * dprNow)
        canvas.height = Math.round(ch * dprNow)
        grad = null
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      if (now - last < 1000 / 60) return
      last = now
      const w = cw
      const h = ch
      if (!w || !h) return
      ctx.setTransform(dprNow, 0, 0, dprNow, 0, 0)
      ctx.clearRect(0, 0, w, h)

      if (analyser && playingRef.current) spectrumData(analyser, BARS, vals)
      else vals.fill(0)

      if (now - themeAt > 1000) {
        themeAt = now
        const css = getComputedStyle(document.documentElement)
        c1 = css.getPropertyValue('--accent').trim() || '#8b5cf6'
        c2 = css.getPropertyValue('--accent-2').trim() || '#4da3ff'
      }
      const key = `${c1}|${c2}|${w}x${h}`
      if (!grad || gradKey !== key) {
        const g = ctx.createLinearGradient(0, 0, w, h)
        g.addColorStop(0, c1)
        g.addColorStop(1, c2)
        grad = g
        gradKey = key
      }
      if (!grad) return

      spin += 0.0016
      const cx = w / 2
      const cy = h / 2
      const R = Math.min(w, h) * 0.395
      const step = (Math.PI * 2) / BARS
      ctx.lineCap = 'round'
      for (let i = 0; i < BARS; i++) {
        const raw = vals[i] / 255
        smooth[i] = raw > smooth[i] ? raw : smooth[i] * 0.9 + raw * 0.1
        const a = i * step - Math.PI / 2 + spin * 0.02
        const len = (2 + smooth[i] * Math.min(w, h) * 0.115) * (0.55 + fx * 0.45)
        const inner = R
        ctx.globalAlpha = Math.min(1, 0.28 + smooth[i] * 0.72 * (0.6 + fx * 0.4))
        ctx.strokeStyle = grad
        ctx.lineWidth = smooth[i] > 0.55 ? 3 : 2
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
        ctx.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len))
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    raf = requestAnimationFrame(draw)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [fx])

  return <canvas ref={ref} className="imm-ring-canvas" />
})
