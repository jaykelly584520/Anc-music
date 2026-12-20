import { useEffect, useRef, useState } from 'react'

/**
 * 顶层后处理：颗粒 + 晕影，只画这两样，别的什么都不碰。
 *
 * 为什么单独一层，而不是塞进 StageGL：
 * StageGL 是「背景层」，它的 canvas 沿用 `.imm-bg-img`，输出之后还要吃各档
 * 96–130px 的 CSS 大模糊。颗粒在那个 canvas 里生成，上屏时必然被糊成一块均匀的
 * 灰雾；晕影的边界也会被糊掉、形状随档漂移。
 * 放到最上层（z-index 41，内容之上、面板之下），颗粒就是最终像素上的噪点：
 * 大小固定、逐帧抖动、不受背景滤镜影响 —— 这才是胶片颗粒的观感。
 *
 * 成本：一个铺满屏幕的三角形 + 一次 sin 哈希，4K 下每帧 830 万像素，很便宜；
 * 颗粒按 24fps 刷新（胶片也是这个频率），所以隔帧画，功耗再减一半。
 */

const VERT = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  uRes;       // 画布像素尺寸
uniform float uTime;      // 秒
uniform float uGrain;     // 颗粒 0–1
uniform float uVignette;  // 晕影 0–1
uniform float uVeil;      // 全屏压暗 0–1（原来 CSS .imm-veil 的径向那半）

/* 一维抖动的哈希：一次 sin 就够，别用 4 次 sin 那种写法，4K 全屏扛不住 */
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x / uRes.x, gl_FragCoord.y / uRes.y);

  /* ---- 1. 全屏压暗：原来 CSS 是
     radial-gradient(120% 90% at 20% 0%, rgba(5,5,10,.28), rgba(5,5,10,.86) 62%, #030308 100%)
     CSS 在 8bit 上会给出一条条同心弧（4K 下尤其明显，就是用户圈出来的那个「大圈」）。
     这里用浮点重画同一条渐变：位置、半径、三档浓度一模一样，只是没有台阶。
     圆心在 (0.2, 0.0)、半径 120% / 90%，所以弧心落在左上角外侧。 */
  float aVei = 0.0;
  if (uVeil > 0.001) {
    vec2 qv = (uv - vec2(0.2, 0.0)) * vec2(1.0 / 1.2, 1.0 / 0.9);
    float dv = length(qv);
    aVei = mix(0.28, 0.86, smoothstep(0.0, 0.62, dv));
    aVei = mix(aVei, 1.0, smoothstep(0.62, 1.0, dv));
    aVei *= uVeil;
  }

  // 累加合成：压暗 → 颗粒 → 晕影，全部在浮点里叠，不在 8bit 上分段
  vec3 col = vec3(0.018, 0.018, 0.032);
  float a = aVei;

  /* ---- 2. 颗粒 ---- */
  float aG = 0.0;
  vec3 gCol = vec3(0.5);
  if (uGrain > 0.001) {
    vec2 px = uv * uRes;
    float t = floor(uTime * 24.0);           // 按 1/24 秒换一张噪声图，像胶片
    float n = hash(floor(px / 1.35) + vec2(t * 17.0, t * 31.0)) - 0.5;
    aG = uGrain * 0.30 * abs(n * 2.0);
    gCol = vec3(0.5 + n * 1.6);
    col = (col * a + gCol * aG * (1.0 - a)) / max(a + aG * (1.0 - a), 1e-4);
    a = a + aG * (1.0 - a);
  }

  /* ---- 3. 晕影：原来 CSS .imm::after 的
     radial-gradient(ellipse 120% 120% at 50% 50%, transparent 38%, #05050a88 100%)
     同样是 8bit 台阶，这里同样用浮点重画，圆心在正中央。 */
  if (uVignette > 0.001) {
    vec2 q = (uv - 0.5) * vec2(1.06, 1.0);
    float vig = smoothstep(0.40, 1.04, length(q) * 1.42) * uVignette;
    vec3 vigCol = vec3(0.0196, 0.0196, 0.0392);
    col = (col * a + vigCol * vig * (1.0 - a)) / max(a + vig * (1.0 - a), 1e-4);
    a = a + vig * (1.0 - a);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), clamp(a, 0.0, 1.0));
}`

export default function FrostGL({
  grain,
  vignette,
  veil = 1,
  enabled = true,
  playing = false,
  onReady
}: {
  grain: number
  vignette: number
  /** 全屏压暗：原来 CSS `.imm-veil` 的径向那半，搬到这里用浮点画，没有 8bit 台阶 */
  veil?: number
  /** 本档 postProcessEnabled：关掉时整层不画（清屏后不再占 GPU） */
  enabled?: boolean
  playing?: boolean
  onReady?: (ok: boolean) => void
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const live = useRef({ grain, vignette, veil, enabled })
  live.current = { grain, vignette, veil, enabled }

  const ctxRef = useRef<{
    gl: WebGL2RenderingContext
    prog: WebGLProgram
    uni: Record<string, WebGLUniformLocation | null>
  } | null>(null)

  /* ---- 初始化 ---- */
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return undefined
    const gl = cv.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    })
    if (!gl) {
      onReady?.(false)
      return undefined
    }

    const build = (type: number, source: string): WebGLShader | null => {
      const sh = gl.createShader(type)
      if (!sh) return null
      gl.shaderSource(sh, source)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null
      return sh
    }
    const vs = build(gl.VERTEX_SHADER, VERT)
    const fs = build(gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fs) {
      onReady?.(false)
      return undefined
    }
    const prog = gl.createProgram()
    if (!prog) {
      onReady?.(false)
      return undefined
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      onReady?.(false)
      return undefined
    }

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const uni: Record<string, WebGLUniformLocation | null> = {}
    for (const k of ['uRes', 'uTime', 'uGrain', 'uVignette', 'uVeil']) uni[k] = gl.getUniformLocation(prog, k)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)

    ctxRef.current = { gl, prog, uni }
    setReady(true)
    onReady?.(true)
    return () => {
      ctxRef.current = null
      setReady(false)
    }
    // 只初始化一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ---- 尺寸：颗粒层按像素预算降到 1x，全屏 4K 的逐像素噪声在这里没有收益 ---- */
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return undefined
    const fit = (): void => {
      const raw = window.devicePixelRatio || 1
      const cssW = cv.clientWidth || 1
      const cssH = cv.clientHeight || 1
      // 颗粒是 24fps 的整屏叠加层，降到 1x（约 1/2.25 像素）肉眼几乎无差，GPU 填充减半以上
      const dpr = Math.min(raw, 1)
      const w = Math.round(cssW * dpr) || 1
      const h = Math.round(cssH * dpr) || 1
      if (cv.width !== w || cv.height !== h) {
        cv.width = w
        cv.height = h
      }
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(cv)
    window.addEventListener('resize', fit)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [])

  /* ---- 渲染循环：24fps 就够 ---- */
  useEffect(() => {
    if (!ready) return undefined
    let raf = 0
    let t0 = performance.now()
    let last = 0
    let lastGrain = -1
    let lastVig = -1
    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      const ctx = ctxRef.current
      const cv = canvasRef.current
      if (!ctx || !cv) return
      const now = performance.now()
      if (now - last < 1000 / 24) return
      last = now

      const { gl, prog, uni } = ctx
      const on = live.current.enabled
      const g = on ? live.current.grain : 0
      const v = on ? live.current.vignette : 0
      const ve = on ? live.current.veil : 0
      // 三个参数都接近 0（或本档关了后处理）：这一帧没什么可画的，直接跳过（不占 GPU）
      if (g < 0.004 && v < 0.004 && ve < 0.004) {
        if (lastGrain !== 0 || lastVig !== 0) {
          gl.viewport(0, 0, cv.width, cv.height)
          gl.clear(gl.COLOR_BUFFER_BIT)
          lastGrain = 0
          lastVig = 0
        }
        return
      }
      lastGrain = g
      lastVig = v

      gl.viewport(0, 0, cv.width, cv.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(prog)
      gl.uniform2f(uni.uRes, cv.width, cv.height)
      gl.uniform1f(uni.uTime, (now - t0) / 1000)
      gl.uniform1f(uni.uGrain, Math.max(0, Math.min(1, g)))
      gl.uniform1f(uni.uVignette, Math.max(0, Math.min(1, v)))
      gl.uniform1f(uni.uVeil, Math.max(0, Math.min(1, ve)))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ready])

  return <canvas ref={canvasRef} className="imm-frost" data-ready={ready ? 1 : 0} aria-hidden="true" />
}
