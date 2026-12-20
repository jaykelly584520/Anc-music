import { memo, useEffect, useRef } from 'react'
import { ensureAnalyser, spectrumData } from '../../../analyser'

/**
 * 全屏氛围层：缓飘光尘 + 底部低频光带，全部由真实频谱驱动。
 * 每档的配色由自己的 definition 给出（`dust`），这里只管画。
 *
 * v2.10.85：删掉原来的「低频脉冲同心圆」（以画面正中为圆心往外推整圈 stroke）。
 * 那个圆在所有 18 档里都会出现，屏幕越大圈越大，看起来像脏图层而不是鼓点反馈。
 * 低频反馈改由底部光带的亮度承担，不再画任何几何圈。
 */
export default memo(function AmbientFx({
  dust,
  falling = false,
  playing,
  fx
}: {
  dust: string[]
  falling?: boolean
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
    const vals = new Uint8Array(96)
    const palette = dust

    interface Dot {
      x: number
      y: number
      vx: number
      vy: number
      r: number
      hue: number
      life: number
    }
    const dots: Dot[] = []
    let raf = 0
    let last = 0

    /* ---- 像素预算：这层是全屏 canvas，2D 画布在本机是 CPU 光栅（不走 GPU）。
       3840×2160 ≈ 830 万像素，逐帧 clear + 光点 + 底部光带实测要 4ms 上下，
       按 2.0MP 预算降分辨率（16.7ms 的帧预算里它是纯花销，不是主画面）。 */
    const PIXEL_BUDGET = 900_000
    let cw = 0
    let ch = 0
    let dprNow = 1
    const resize = (): void => {
      const cssW = canvas.clientWidth
      const cssH = canvas.clientHeight
      const raw = Math.min(window.devicePixelRatio || 1, 2)
      dprNow = Math.max(0.5, Math.min(raw, Math.sqrt(PIXEL_BUDGET / Math.max(cssW * cssH, 1))))
      cw = cssW
      ch = cssH
      const px = Math.round(cssW * dprNow)
      const py = Math.round(cssH * dprNow)
      if (canvas.width !== px || canvas.height !== py) {
        canvas.width = px
        canvas.height = py
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    /* ---- 光点用一张预渲染的发光贴图，逐帧只做 drawImage。
       原来每个光点每帧都 createRadialGradient + fill，几十个点就是几十次渐变对象分配。 */
    const SPRITE = 64
    const sprites: HTMLCanvasElement[] = palette.map((color) => {
      const cv = document.createElement('canvas')
      cv.width = SPRITE
      cv.height = SPRITE
      const c2 = cv.getContext('2d')
      if (c2) {
        const g = c2.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2)
        g.addColorStop(0, color)
        g.addColorStop(0.45, color)
        g.addColorStop(1, 'rgba(0,0,0,0)')
        c2.fillStyle = g
        c2.beginPath()
        c2.arc(SPRITE / 2, SPRITE / 2, SPRITE / 2, 0, Math.PI * 2)
        c2.fill()
      }
      return cv
    })
    /* 底部光带：亮度随低频能量变，缓存 12 档渐变，不再每帧新建 */
    let bandGrad: CanvasGradient | null = null
    let bandKey = ''
    let bandH = 0

    const spawn = (w: number, h: number, energy: number): void => {
      // 强度 0.4–2：只调光尘数量与速度，不动主画面亮度，避免糊成一片
      const cap = Math.round((26 + energy * 26) * fx)
      while (dots.length < cap) {
        dots.push({
          x: Math.random() * w,
          y: falling ? -Math.random() * 40 : h + Math.random() * 40,
          vx: (Math.random() - 0.5) * 0.35 * fx,
          vy: (falling ? 1 : -1) * (0.25 + Math.random() * 0.7) * (1 + energy * 1.6) * fx,
          r: 1.2 + Math.random() * 2.6,
          hue: Math.floor(Math.random() * palette.length),
          life: 0.6 + Math.random() * 0.4
        })
      }
    }

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      /* 这一层是纯气氛用的浮尘 + 底部光带：30fps 肉眼无区别，但把 2D 画布（本机走 CPU 光栅，
         约 10ms/MP）每帧的开销砍掉一半。原来 60fps 铺满 2MP，等于常驻 20ms 预算。 */
      if (now - last < 1000 / 30) return
      last = now

      const w = cw
      const h = ch
      if (!w || !h) return
      ctx.setTransform(dprNow, 0, 0, dprNow, 0, 0)
      ctx.clearRect(0, 0, w, h)

      if (analyser && playingRef.current) spectrumData(analyser, 96, vals)
      else vals.fill(0)

      let bass = 0
      for (let i = 0; i < 10; i++) bass += vals[i]
      bass /= 10
      const energy = bass / 255

      spawn(w, h, energy)
      for (let i = dots.length - 1; i >= 0; i--) {
        const d = dots[i]
        d.x += d.vx
        d.y += d.vy
        d.life -= 0.0018
        if (d.y < -20 || d.y > h + 20 || d.life <= 0) {
          dots.splice(i, 1)
          continue
        }
        const sprite = sprites[d.hue]
        if (!sprite) continue
        const size = d.r * 8
        ctx.globalAlpha = Math.min(1, Math.max(0.06, d.life * 0.5) * (0.35 + energy * 0.9) * (0.7 + fx * 0.4))
        ctx.drawImage(sprite, d.x - size / 2, d.y - size / 2, size, size)
      }
      ctx.globalAlpha = 1

      // 底部低频光带：让画面在安静段落也不死板（渐变按能量档缓存，不逐帧新建）
      const bucket = Math.round(energy * 11)
      if (!bandGrad || bandKey !== `${bucket}|${h}`) {
        bandGrad = ctx.createLinearGradient(0, h * 0.72, 0, h)
        bandGrad.addColorStop(0, 'rgba(0,0,0,0)')
        bandGrad.addColorStop(1, `rgba(255,255,255,${(0.03 + (bucket / 11) * 0.05).toFixed(3)})`)
        bandKey = `${bucket}|${h}`
        bandH = h
      }
      ctx.fillStyle = bandGrad
      ctx.fillRect(0, h * 0.72, w, h * 0.28)
    }

    raf = requestAnimationFrame(draw)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [dust, falling, fx])

  return <canvas ref={ref} className="imm-fx-canvas" />
})
