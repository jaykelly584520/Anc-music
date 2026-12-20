/* ------------------------------------------------------------------ *
 * 全屏层 WebGL 后处理（v2.10.84）
 *
 * 为什么要有这一层：Folia 的「后处理」页签（颗粒 / 晕影 / 对比 / 景深 /
 * 移轴 / 渲染缩放 / 饱和度 / 灰度）背后是一条真正的 WebGL 管线，所以那些
 * 滑杆拉下去画面是真会变。Anc 之前是 DOM + CSS，没有像素这一层，只能把这些
 * 参数置灰写成「没有对应的层」—— 这一版把层补上。
 *
 * 做法：canvas 铺满全屏，自己把封面（或「嵌入」档的自定义图）画成纹理，
 * fragment shader 里一次性做完下面这些，参数全部走 uniform，调滑杆只改
 * uniform 不重建 program：
 *
 *   模糊 / 景深（中心锐、四周糊）/ 移轴（上下糊、中间一条清晰带）
 *   颗粒 / 晕影 / 对比 / 饱和度 / 灰度 / 叠层色 / 色差
 *   缩放 / 漂移（时间驱动）/ 音频变亮
 *
 * 4K 不降 dpr：canvas 像素 = 客户区 × devicePixelRatio，采样 9 tap。
 * WebGL 起不来（驱动 / 跨域纹理）就把画布藏掉、让 DOM 的 <img> 顶上去，
 * 画面不会因此变黑。
 * ------------------------------------------------------------------ */

import { useEffect, useRef, useState } from 'react'
import { ensureAnalyser, spectrumData } from '../../../analyser'
import type { ImmStyleKey } from '../../../store'

/** 参数就是 store 里那张 `${styleKey}.${key}` 扁平表 */
type ParamMap = Record<string, number | boolean | string>

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uTex;
uniform vec2  uRes;
uniform vec2  uTexRes;
uniform float uTime;
uniform float uBlur;      // 模糊半径，px（0–64）
uniform float uDof;       // 景深强度 0–2
uniform float uTilt;      // 移轴 0–1
uniform float uGrain;     // 颗粒 0–1
uniform float uVignette;  // 晕影 0–1
uniform float uSat;       // 饱和度，1 = 原样
uniform float uGray;     // 灰度 0–1
uniform float uContrast;  // 对比，1 = 原样
uniform float uSplit;     // 色差 0–1
uniform float uZoom;      // 缩放，1 = 原样
uniform float uDrift;     // 漂移 0–2
uniform float uAudio;     // 音频电平 0–1
uniform float uOverlay;   // 叠层浓度 0–1
uniform vec3  uTint;      // 叠层颜色

/* 按 cover 铺满：裁掉超出的那一边，不留空 */
vec2 coverUv(vec2 uv) {
  float ca = uRes.x / uRes.y;
  float ta = uTexRes.x / uTexRes.y;
  vec2 s = vec2(1.0);
  if (ta > ca) s.x = ca / ta; else s.y = ta / ca;
  return (uv - 0.5) * s + 0.5;
}

/* 9 tap 环形采样：比两段高斯省一半，糊出来的边也不出条纹 */
vec3 blurTap(vec2 uv, float r) {
  if (r <= 0.35) return texture(uTex, uv).rgb;
  vec2 px = vec2(r) / uRes;
  vec3 c = texture(uTex, uv).rgb * 0.28;
  c += texture(uTex, uv + vec2( px.x,  0.0)).rgb * 0.09;
  c += texture(uTex, uv + vec2(-px.x,  0.0)).rgb * 0.09;
  c += texture(uTex, uv + vec2( 0.0,  px.y)).rgb * 0.09;
  c += texture(uTex, uv + vec2( 0.0, -px.y)).rgb * 0.09;
  c += texture(uTex, uv + vec2( px.x,  px.y) * 0.72).rgb * 0.09;
  c += texture(uTex, uv + vec2(-px.x,  px.y) * 0.72).rgb * 0.09;
  c += texture(uTex, uv + vec2( px.x, -px.y) * 0.72).rgb * 0.09;
  c += texture(uTex, uv + vec2(-px.x, -px.y) * 0.72).rgb * 0.09;
  return c;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = coverUv(vUv);

  // 漂移：极慢的呼吸式平移，参数为 0 时完全不动
  if (uDrift > 0.001) {
    uv += vec2(sin(uTime * 0.07), cos(uTime * 0.05)) * 0.006 * uDrift;
  }
  // 缩放：>1 推近，<1 拉远
  if (abs(uZoom - 1.0) > 0.001) {
    uv = (uv - 0.5) / uZoom + 0.5;
  }

  // 模糊半径：基础模糊 + 景深（越靠边越糊）+ 移轴（上下糊，中间一条清晰带）
  float dCenter = length(vUv - 0.5) * 2.0;
  float r = uBlur;
  r += uDof * 26.0 * smoothstep(0.15, 1.0, dCenter);
  if (uTilt > 0.01) {
    float band = smoothstep(0.10, 0.42, abs(vUv.y - 0.5) * 2.0);
    r += uTilt * 22.0 * band;
  }

  vec3 col = blurTap(uv, r);

  // 色差：R 往外、B 往里，只有边缘可见
  if (uSplit > 0.001) {
    vec2 px = vec2(uSplit * 6.0) / uRes;
    float e = smoothstep(0.25, 0.85, dCenter);
    col.r = texture(uTex, uv + px * e).r;
    col.b = texture(uTex, uv - px * e).b;
  }

  // 饱和度 / 灰度 / 对比
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, uSat);
  col = mix(col, vec3(lum), uGray);
  col = (col - 0.5) * uContrast + 0.5;

  // 音频变亮：低频电平推动整体亮度，不闪、只呼吸
  col *= 1.0 + uAudio * 0.16;

  // 叠层色（取封面主色，压一层让歌词压得住画面）
  if (uOverlay > 0.001) col = mix(col, uTint, uOverlay * 0.22);

  // 晕影
  if (uVignette > 0.001) {
    float v = smoothstep(1.15, 0.25, length(vUv - 0.5) * 1.6);
    col *= mix(1.0, v, uVignette);
  }

  // 颗粒：按像素位置取噪声，抖动一格一格，像胶片
  if (uGrain > 0.001) {
    float n = hash(vUv * uRes + floor(uTime * 24.0)) - 0.5;
    col += n * uGrain * 0.24;
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

/** 从扁平参数表里取一个，缺就用兜底 */
function num(params: ParamMap, key: string, fallback: number): number {
  const v = params[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'boolean') return v ? 1 : 0
  return fallback
}

/** 参数表 → uniform 值。没写这些参数的档，全部落在「等于原图」的中性值上 */
function uniformsOf(key: ImmStyleKey, params: ParamMap): Record<string, number> {
  const p = (k: string, d: number): number => num(params, `${key}.${k}`, d)
  return {
    // 附加模糊：底色那层 110px 大模糊由 CSS filter 负责（各档味道不同），
    // 这里只是在它之上再压一点，所以系数小
    blur: Math.max(0, p('blur', 0) * 9 + p('backdropBlur', 0) * 7 - 2),
    dof: p('dof', 0),
    tilt: p('tiltShift', 0),
    // 颗粒与晕影交给 CSS 那两层（.imm-grain / .imm::after）：canvas 输出还要过
    // 一次 110px 的 CSS 模糊，在这里画颗粒会被糊成均匀灰
    grain: 0,
    vignette: 0,
    sat: p('sat', 1),
    gray: p('grayscale', 0),
    contrast: p('contrast', 1),
    split: p('depthStrength', 0) * 0.6 + (p('caScale', 1) - 1) * 0.45,
    // Folia 的 cameraScale：1 = 原样，往上是推近、往下是拉远（11 键里的镜头键）
    zoom: p('viewZoom', 1) * (1 + (p('cameraScale', 1) - 1) * 0.25),
    drift: p('drift', 0),
    audio: p('audio', 0) * 0.5,
    overlay: p('overlay', 0)
  }
}

/** shader uniform 名 ↔ 参数表键，一一写死，别拿字符串切来切去 */
const UNIFORM_KEYS: [string, string][] = [
  ['uBlur', 'blur'],
  ['uDof', 'dof'],
  ['uTilt', 'tilt'],
  ['uGrain', 'grain'],
  ['uVignette', 'vignette'],
  ['uSat', 'sat'],
  ['uGray', 'gray'],
  ['uContrast', 'contrast'],
  ['uSplit', 'split'],
  ['uZoom', 'zoom'],
  ['uDrift', 'drift'],
  ['uOverlay', 'overlay']
]

export default function StageGL({
  src,
  styleKey,
  params,
  tint = [0.06, 0.07, 0.12],
  playing = false,
  onFail,
  onTex
}: {
  src: string | null
  styleKey: ImmStyleKey
  params: ParamMap
  tint?: number[]
  playing?: boolean
  onFail?: () => void
  /** 纹理有没有拿到：拿到了父级才把下面那张 DOM img 藏掉，没拿到就让它露着 */
  onTex?: (ok: boolean) => void
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const [dead, setDead] = useState(false)
  /** 纹理到位没有：没到位时 canvas 先藏起来，别拿一帧黑盖住底下那张图 */
  const [texOk, setTexOk] = useState(false)

  const glRef = useRef<{
    gl: WebGL2RenderingContext
    prog: WebGLProgram
    tex: WebGLTexture
    resLoc: WebGLUniformLocation | null
    uni: Record<string, WebGLUniformLocation | null>
  } | null>(null)
  const texSize = useRef({ w: 1, h: 1 })
  /** 最新的一帧要用的值，避免每次参数变化都重跑整个 effect */
  const live = useRef({ uniforms: uniformsOf(styleKey, params), tint, playing })
  live.current = { uniforms: uniformsOf(styleKey, params), tint, playing }
  /** 音频电平：低频 8 格的均值，衰减而不是硬归零，免得画面一跳一跳 */
  const level = useRef(0)

  /* ---- 初始化：一次 ---- */
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return undefined
    const gl = cv.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    })
    if (!gl) {
      setDead(true)
      onFail?.()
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
    const fsl = build(gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fsl) {
      setDead(true)
      onFail?.()
      return undefined
    }
    const prog = gl.createProgram()
    if (!prog) {
      setDead(true)
      return undefined
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fsl)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setDead(true)
      onFail?.()
      return undefined
    }

    // 一个铺满屏幕的三角形，比两个三角形少一条缝
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    const uni: Record<string, WebGLUniformLocation | null> = {}
    for (const k of [
      'uTex', 'uRes', 'uTexRes', 'uTime', 'uBlur', 'uDof', 'uTilt', 'uGrain', 'uVignette',
      'uSat', 'uGray', 'uContrast', 'uSplit', 'uZoom', 'uDrift', 'uAudio', 'uOverlay', 'uTint'
    ]) {
      uni[k] = gl.getUniformLocation(prog, k)
    }

    glRef.current = {
      gl,
      prog,
      tex,
      resLoc: gl.getUniformLocation(prog, 'uRes'),
      uni
    }
    setReady(true)
    return () => {
      glRef.current = null
      setReady(false)
    }
    // 只跑一次，参数/纹理都在别的 effect 里更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ---- 纹理：换封面就换图 ---- */
  useEffect(() => {
    const ctx = glRef.current
    if (!ctx || !src) {
      setTexOk(false)
      onTex?.(false)
      return undefined
    }
    let cancelled = false
    const img = new Image()
    // 自管/代理图带 ACAO；跨域不带就会污染纹理
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      if (cancelled || !glRef.current) return
      const { gl } = glRef.current
      gl.bindTexture(gl.TEXTURE_2D, glRef.current.tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      texSize.current = { w: img.naturalWidth || 1, h: img.naturalHeight || 1 }
      setTexOk(true)
      onTex?.(true)
    }
    // 图没加载上（外链挂了 / 没有 ACAO 被拦）：这一帧不画，DOM 那张 img 继续顶着，
    // 但绝不把整层判死 —— 换一张能用的图就恢复了
    img.onerror = () => {
      if (cancelled) return
      setTexOk(false)
      onTex?.(false)
    }
    img.src = src
    return () => {
      cancelled = true
      setTexOk(false)
      onTex?.(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, ready])

  /* ---- 尺寸：跟着客户区走，dpr 不打折 ---- */
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return undefined
    const fit = (): void => {
      const dpr = window.devicePixelRatio || 1
      const w = Math.round(cv.clientWidth * dpr) || 1
      const h = Math.round(cv.clientHeight * dpr) || 1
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

  /* ---- 渲染循环 ---- */
  useEffect(() => {
    if (!ready) return undefined
    let raf = 0
    let t0 = performance.now()
    const spec = new Uint8Array(8)
    let frame = 0
    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      const ctx = glRef.current
      const cv = canvasRef.current
      if (!ctx || !cv) return
      const { gl, prog, tex, uni } = ctx
      const { uniforms, tint, playing: isPlaying } = live.current

      // 电平每 6 帧取一次就够了（analyser 本身已经 smoothing 0.82）
      if (frame++ % 6 === 0) {
        const an = ensureAnalyser()
        let next = 0
        if (an && isPlaying) {
          spectrumData(an, 8, spec)
          let sum = 0
          for (let i = 0; i < spec.length; i++) sum += spec[i]
          next = sum / spec.length / 255
        }
        level.current = Math.max(next, level.current * 0.86)
      }

      gl.viewport(0, 0, cv.width, cv.height)
      gl.useProgram(prog)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(uni.uTex, 0)
      gl.uniform2f(uni.uRes, cv.width, cv.height)
      gl.uniform2f(uni.uTexRes, texSize.current.w, texSize.current.h)
      gl.uniform1f(uni.uTime, (performance.now() - t0) / 1000)
      for (const [u, k] of UNIFORM_KEYS) gl.uniform1f(uni[u], uniforms[k] ?? 0)
      gl.uniform1f(uni.uAudio, level.current * (uniforms.audio ?? 0))
      gl.uniform3f(uni.uTint, tint[0] ?? 0.06, tint[1] ?? 0.07, tint[2] ?? 0.12)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ready])

  if (dead) return <></>
  return (
    <canvas
      ref={canvasRef}
      className="imm-gl imm-bg-img"
      data-ready={ready ? 1 : 0}
      data-tex={texOk ? 1 : 0}
      aria-hidden="true"
    />
  )
}
