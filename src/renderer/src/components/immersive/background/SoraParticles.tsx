/**
 * 「空」档的粒子星空（v2.10.94）
 *
 * Folia 的 sora 档不是纯色底：当 blank=false 时挂的是它自己写的一套 150 点粒子系统
 * （playerOverlayLayout 里的 SoraBackground）。这里把它的顶点/片元着色器逐行搬过来：
 *   - 150 个点，每个点用 hash2 派生速度 / 尺寸 / 高度 / 相位 / 闪烁 / 是否强调色
 *   - 横向匀速漂移 + 竖向正弦微浮
 *   - 预乘 alpha 混合（ONE / ONE_MINUS_SRC_ALPHA），点内用 smoothstep 做柔边
 * 与 Folia 唯一的不同：清屏色在那边是「白天白 / 夜间黑」，Anc 没有日间概念，
 * 用舞台的背景色（palette.c3），这样和其它档衔接得上。
 */
import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactElement } from 'react'

const PARTICLE_COUNT = 150

const VERT = `attribute float a_index;
uniform vec2 u_resolution;
uniform float u_time;
varying float v_color_type;
varying float v_intensity_base;

float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  float seed = a_index * 123.456;

  float speed_rand = hash2(vec2(seed, 1.1));
  float size_rand = hash2(vec2(seed, 2.2));
  float y_rand = hash2(vec2(seed, 3.3));
  float x_rand = hash2(vec2(seed, 4.4));
  float blink_rand = hash2(vec2(seed, 5.5));
  float color_type_rand = hash2(vec2(seed, 6.6));

  float aspect = u_resolution.x / u_resolution.y;
  float speed = 0.008 + speed_rand * 0.024;
  float size = 0.0006 + 0.0032 * pow(size_rand, 3.8);

  float y = -0.45 + y_rand * 0.9;

  float margin = 0.05;
  float width = aspect + margin * 2.0;
  float x = fract(x_rand + u_time * speed);
  x = x * width - (aspect * 0.5 + margin);

  float wave = sin(u_time * 0.3 + y_rand * 6.283) * 0.005;

  float ndc_x = x / (aspect * 0.5);
  float ndc_y = (y + wave) / 0.5;

  gl_Position = vec4(ndc_x, ndc_y, 0.0, 1.0);

  float pointSize = size * u_resolution.y * 3.5;
  gl_PointSize = max(2.0, pointSize);

  float blink = 0.3 + 0.7 * sin(u_time * (1.0 + blink_rand * 2.5) + x_rand * 6.283);
  v_intensity_base = blink;
  v_color_type = color_type_rand;
}`

const FRAG = `precision mediump float;
uniform vec3 u_particle_color;
uniform vec3 u_particle_accent_color;

varying float v_color_type;
varying float v_intensity_base;

void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float dist = length(pc);

  float alpha = smoothstep(0.5, 0.1, dist) * v_intensity_base;
  if (alpha < 0.01) discard;

  vec3 baseColor = v_color_type > 0.90 ? u_particle_accent_color : u_particle_color;

  gl_FragColor = vec4(baseColor * alpha, alpha);
}`

/** 任意 CSS 颜色 → [r,g,b]（0–1），走 canvas 是为了认 hsl/rgb 各种写法 */
function toRgb(color: string, fallback: [number, number, number]): [number, number, number] {
  try {
    const cv = document.createElement('canvas')
    cv.width = 1
    cv.height = 1
    const ctx = cv.getContext('2d')
    if (!ctx) return fallback
    ctx.fillStyle = '#000000'
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    if (!d[3]) return fallback
    return [d[0] / 255, d[1] / 255, d[2] / 255]
  } catch {
    return fallback
  }
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh)
    return null
  }
  return sh
}

export interface SoraParticlesProps {
  /** 主粒子色（Folia 取 theme.primaryColor） */
  color: string
  /** 10% 的点用的强调色（Folia 取 theme.accentColor） */
  accent: string
  /** 清屏底色（Anc 用舞台背景色，Folia 是白/黑） */
  back: string
  playing?: boolean
  className?: string
}

const FULL: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }

export default function SoraParticles({
  color,
  accent,
  back,
  playing = true,
  className
}: SoraParticlesProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const playingRef = useRef(playing)
  const colorRef = useRef(toRgb(color, [1, 1, 1]))
  const accentRef = useRef(toRgb(accent, colorRef.current))
  const backRef = useRef(toRgb(back, [0, 0, 0]))

  playingRef.current = playing
  colorRef.current = toRgb(color, [1, 1, 1])
  accentRef.current = toRgb(accent, colorRef.current)
  backRef.current = toRgb(back, [0, 0, 0])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: false })
    if (!gl) return undefined

    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fs) return undefined
    const prog = gl.createProgram()
    if (!prog) return undefined
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog)
      return undefined
    }
    gl.useProgram(prog)

    const idx = new Float32Array(PARTICLE_COUNT)
    for (let i = 0; i < PARTICLE_COUNT; i += 1) idx[i] = i
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, idx, gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a_index')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, 0, 0)

    const uRes = gl.getUniformLocation(prog, 'u_resolution')
    const uTime = gl.getUniformLocation(prog, 'u_time')
    const uColor = gl.getUniformLocation(prog, 'u_particle_color')
    const uAccent = gl.getUniformLocation(prog, 'u_particle_accent_color')

    const sizeOf = (): boolean => {
      /* 按设备像素铺满，不降 dpr（4K 屏上点才不会糊） */
      const host = hostRef.current
      if (!host) return false
      const dpr = window.devicePixelRatio || 1
      const w = Math.max(1, Math.round(host.clientWidth * dpr))
      const h = Math.max(1, Math.round(host.clientHeight * dpr))
      if (canvas.width === w && canvas.height === h) return false
      canvas.width = w
      canvas.height = h
      return true
    }
    sizeOf()

    let raf = 0
    let last: number | null = null
    let t = 0
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      /* 暂停时不推进 u_time，画面就冻在当前这一帧（Folia 也是这套语义） */
      if (last !== null && playingRef.current) t += (now - last) / 1000
      last = playingRef.current ? now : null
      sizeOf()
      gl.viewport(0, 0, canvas.width, canvas.height)
      const b = backRef.current
      gl.clearColor(b[0], b[1], b[2], 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, t)
      gl.uniform3fv(uColor, colorRef.current)
      gl.uniform3fv(uAccent, accentRef.current)
      gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT)
    }
    raf = requestAnimationFrame(frame)

    const ro = new ResizeObserver(() => sizeOf())
    if (hostRef.current) ro.observe(hostRef.current)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      gl.deleteProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      if (buf) gl.deleteBuffer(buf)
    }
  }, [])

  return (
    <div ref={hostRef} className={className} style={FULL} aria-hidden="true">
      <canvas ref={canvasRef} style={{ ...FULL, display: 'block', pointerEvents: 'none' }} />
    </div>
  )
}
