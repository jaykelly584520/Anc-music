/**
 * 隐现和星空使用本地背景层，漫游与歌词舞台共享同一渲染器。
 *
 * Folia 的四色语义（theme）：
 *   accentColor / primaryColor / secondaryColor / backgroundColor
 * Anc 的舞台色板只有三色，映射关系：
 *   accent = c1（封面主色提亮）  primary = c2（相邻色）
 *   secondary = c3（对位色）      background = base（全屏底色 #05050a）
 * —— 上一版把 c3 当 background 用，所以纸纹/半调里出现大块彩色底、观感偏离 Folia。
 *
 * 隐现 latent（同文件 @140,762–141,671）：
 *   mesh:  colors 六色（默认分支 = [secondary, primary, secondary, primary, bg, accent]）
 *          distortion/swirl + grainMixer 0 + grainOverlay .01 + transform scale(1.025)
 *   dithering: shape 'warp' type '4x4' size + 外层 mixBlendMode（混合时 soft-light）
 *          + opacity（混合时 ditheringOpacity，单层时 1）+ transform scale(1.015)
 *   overlay: 独立叠色层，与 mesh/dither 是否显示无关
 */
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import {
  DitheringShapes,
  DitheringTypes,
  ShaderFitOptions,
  ShaderMount as PaperShaderMount,
  ditheringFragmentShader,
  getShaderColorFromString,
  meshGradientFragmentShader
} from '@paper-design/shaders'
import type { BgModeKey } from '../folium/backgrounds'
import type { ImmBgTuning } from '../../../store'
import { readAudioBands } from '../../../analyser'
import SoraParticles from './SoraParticles'

const NomandLayer = lazy(() => import('../../../../stage/NomandLayer'))

export interface PaperBgProps {
  mode: BgModeKey
  tuning: ImmBgTuning
  /** 当前歌曲封面的地址 */
  cover: string | null
  /** 自定义全局背景图（Folia 的 uploaded-global，dataURL） */
  uploaded?: string | null
  /** 舞台三色（hsl 字符串）：accent / primary / secondary */
  colors: { c1: string; c2: string; c3: string }
  /** 主题背景色（Folia 的 theme.backgroundColor，全屏底色） */
  base?: string
  /** 正在播放：隐现的「仅在播放页启用动态效果」靠它判断要不要停 */
  playing?: boolean
  className?: string
}

const FULL: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }
/** Anc 全屏底色（styles.css 的 .imm background） */
const DEFAULT_BASE = '#05050a'

/** 浏览器把任意合法 CSS 颜色归一成 `rgb(...)`，shader 的取色器只认 #/rgb/hsl 逗号写法 */
let probe: CanvasRenderingContext2D | null = null
function toShaderColor(c: string, fallback = 'rgb(20, 20, 26)'): string {
  if (!c) return fallback
  if (/^(#|rgb)/i.test(c)) return c
  if (!probe) probe = document.createElement('canvas').getContext('2d')
  if (!probe) return fallback
  probe.fillStyle = '#000000'
  probe.fillStyle = c
  const out = String(probe.fillStyle)
  return /^(#|rgb)/i.test(out) ? out : fallback
}

const c01 = (v: number): number => Math.min(1, Math.max(0, v))

/* ── Folia 的背景音频时钟（playerOverlayLayout-DIzTzj5Q.js @138,1xx 常量原文）────────
   fi=.12  pi=300  di=921600
   mi = v => clamp01(v/255)                                   音频字节 → 0..1
   hi = v => clamp(0, 2, v)                                    速度上界 2
   _i = (a,b,t) => a+(b-a)*t                                   一阶平滑
   vi = (bass,lowMid,mid,vocal,treble) =>
        (mi(bass)*.22+mi(lowMid)*.18+mi(mid)*.22+mi(vocal)*.28+mi(treble)*.1)**.55   整体动感
   yi = (e,t,n) => max(n*.84, clamp01((e-t)*7))                节拍包络（只升不降地留尾）
   bi = (e,t) => clamp01(e*.42 + t*.85)                        节拍合成
   Si = (e,t,enhanced) => enhanced ? bi : clamp01(e)
   Ci = (speed, audio, beat, freeze) => hi(freeze ? speed*.12 : _i(speed, audio, beat))
   速度是「冻结态×.12」与「基准↔音频按拍点插值」之间再按播放进度插值（Folia 的 w()）。 */

const FI = 0.12
const PI_MS = 300

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const mi = (v: number): number => c01(v / 255)
const hi2 = (v: number): number => Math.min(2, Math.max(0, v))

function bandsPower(b: { bass: number; lowMid: number; mid: number; vocal: number; treble: number }): number {
  return Math.pow(
    mi(b.bass) * 0.22 + mi(b.lowMid) * 0.18 + mi(b.mid) * 0.22 + mi(b.vocal) * 0.28 + mi(b.treble) * 0.1,
    0.55
  )
}

function beatSi(d: number, x: number, enhanced: boolean): number {
  return enhanced ? c01(d * 0.42 + x * 0.85) : c01(d)
}

function speedCi(speed: number, audio: number, beat: number, freeze: boolean): number {
  return hi2(freeze ? speed * FI : lerp(speed, audio, beat))
}

/* 隐现两层用 vanilla ShaderMount 自挂（Folia 正是这么做的：拿 shader 实例每帧
   setSpeed / setUniforms，不重渲染 React）。uniforms 构造与 npm React 组件内部逐键一致。
   mesh 走 defaultObjectSizing（contain），dithering 走 defaultPatternSizing（none）。 */
const SIZING_OBJECT = {
  u_fit: ShaderFitOptions.contain,
  u_rotation: 0,
  u_scale: 1,
  u_offsetX: 0,
  u_offsetY: 0,
  u_originX: 0.5,
  u_originY: 0.5,
  u_worldWidth: 0,
  u_worldHeight: 0
}
const SIZING_PATTERN = { ...SIZING_OBJECT, u_fit: ShaderFitOptions.none }
/** 隐现档的像素上限。Folia 原值 921600（=1280×720，靠放大到全屏），画质偏柔。
 *  龙爷要求「所有歌词样式的画质调高」，这里提到 Folia 背景 shader 那一档的 2073600（=1920×1080），
 *  像素量 ×2.25，观感明显变实；再高就要和 Pixi 档抢填充率了。 */
const LATENT_MIN_PR = 1
const LATENT_MAX_PX = 8294400

function meshUniformsOf(
  colors: string[],
  distortion: number,
  swirl: number
): Record<string, number | number[] | number[][]> {
  return {
    u_colors: colors.map(getShaderColorFromString),
    u_colorsCount: colors.length,
    u_distortion: distortion,
    u_swirl: swirl,
    u_grainMixer: 0,
    u_grainOverlay: 0.01,
    ...SIZING_OBJECT
  }
}

function ditherUniformsOf(
  back: string,
  front: string,
  pxSize: number
): Record<string, number | number[] | number[][]> {
  return {
    u_colorBack: getShaderColorFromString(back),
    u_colorFront: getShaderColorFromString(front),
    u_shape: DitheringShapes.warp,
    u_type: DitheringTypes['4x4'],
    u_pxSize: pxSize,
    ...SIZING_PATTERN
  }
}

export default function PaperBg({
  mode,
  tuning,
  cover,
  uploaded,
  colors,
  base = DEFAULT_BASE,
  playing = true,
  className
}: PaperBgProps): ReactElement | null {
  /* Folia 的四色语义 */
  const accent = useMemo(() => toShaderColor(colors.c1), [colors.c1])
  const primary = useMemo(() => toShaderColor(colors.c2, accent), [colors.c2, accent])
  const secondary = useMemo(() => toShaderColor(colors.c3, primary), [colors.c3, primary])
  const bg = useMemo(() => toShaderColor(base, DEFAULT_BASE), [base])

  /**
   * 隐现的音频时钟（Folia playerOverlayLayout @140,9xx 的 rAF 循环，1:1 复刻）
   *
   * Folia 不重渲染 React：它拿 shader 实例（div.paperShaderMount）每帧
   *   setSpeed(w(基准速度, 音频速度)) + setUniforms({u_pxSize | u_distortion,u_swirl})
   * 再改外层样式（opacity / transform / filter）。npm 版把实例挂在同一个
   * `paperShaderMount` 属性上，所以这里能照抄同一条路径，也不产生每帧 React 更新。
   *
   * 三路音频量（不是单拍点）：
   *   c ← audioPower              平滑 .12 → 流体亮度(0.94+c*.16) + 流体缩放(1.025+c*.018)
   *   d ← audioBands.bass         平滑 .16 → 点阵尺寸(-d*size*.34) + 点阵缩放(1.015+d*.025)
   *                                          + 混合模式下的点阵不透明度(+d*.25)
   *   f ← max(mid, vocal)         平滑 .13 → 流体饱和度(1.04+f*.34) + 旋涡(+f*.38)
   */
  const meshHost = useRef<HTMLDivElement | null>(null)
  const ditherHost = useRef<HTMLDivElement | null>(null)
  const meshMount = useRef<PaperShaderMount | null>(null)
  const ditherMount = useRef<PaperShaderMount | null>(null)
  const tuningRef = useRef(tuning)
  tuningRef.current = tuning
  const pausedRef = useRef(false)
  pausedRef.current = Boolean(tuning.latentDynamicOnly) && !playing

  /* Folia 的 wi()（@138,4xx 原文）latent 两支配色 */
  const coverOnly = tuning.colorSource === 'cover-only'
  const latentMeshColors = coverOnly
    ? [accent, primary, secondary, accent, primary, secondary]
    : [secondary, primary, secondary, primary, bg, accent]
  const latentDitherFront = coverOnly ? accent : secondary
  const latentDitherBack = coverOnly ? secondary : bg
  const latentSize = Number.isFinite(tuning.latentDitherSize) ? tuning.latentDitherSize : 2.5
  const latentUni = useMemo(
    () => ({
      mesh: meshUniformsOf(latentMeshColors, tuning.meshDistortion, tuning.meshSwirl),
      dither: ditherUniformsOf(latentDitherBack, latentDitherFront, latentSize)
    }),
    [coverOnly, accent, primary, secondary, bg, tuning.meshDistortion, tuning.meshSwirl, latentSize]
  )

  const latentUniRef = useRef(latentUni)
  latentUniRef.current = latentUni

  /** 建/拆 shader 实例：只在档位或层组合变化时重建，其余走 setUniforms（Folia 同款） */
  useEffect(() => {
    if (mode !== 'latent') return undefined
    const uni = latentUniRef.current
    if (meshHost.current && !meshMount.current) {
      meshMount.current = new PaperShaderMount(
        meshHost.current,
        meshGradientFragmentShader,
        uni.mesh,
        undefined,
        0,
        0,
        LATENT_MIN_PR,
        LATENT_MAX_PX
      )
    }
    if (ditherHost.current && !ditherMount.current) {
      ditherMount.current = new PaperShaderMount(
        ditherHost.current,
        ditheringFragmentShader,
        uni.dither,
        undefined,
        0,
        0,
        LATENT_MIN_PR,
        LATENT_MAX_PX
      )
    }
    return () => {
      meshMount.current?.dispose()
      ditherMount.current?.dispose()
      meshMount.current = null
      ditherMount.current = null
    }
  }, [mode, tuning.displayMode])

  /** 配色/参数变了就写一次基准值；每帧的音频增量由下面 rAF 叠加 */
  useEffect(() => {
    if (mode !== 'latent') return
    meshMount.current?.setUniforms(latentUni.mesh)
    ditherMount.current?.setUniforms(latentUni.dither)
  }, [mode, latentUni])

  useEffect(() => {
    if (mode !== 'latent') return undefined
    let raf = 0
    let lastT = 0
    let c = 0
    let d = 0
    let f = 0
    let y = 0
    let x = 0
    let v = 0
    let play = pausedRef.current ? 0 : 1

    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick)
      const dt = lastT === 0 ? 0 : 1 - Math.exp((lastT - now) / PI_MS)
      lastT = now
      const tn = tuningRef.current
      const paused = pausedRef.current
      const enhanced = Boolean(tn.beatBoost)
      const both = tn.displayMode === 'both'

      play = lerp(play, paused ? 0 : 1, dt)
      const bands = paused ? null : readAudioBands()
      c = lerp(c, bands ? mi(bands.power) : 0, 0.12)
      d = lerp(d, bands ? mi(bands.bass) : 0, 0.16)
      f = lerp(f, bands ? mi(Math.max(bands.mid, bands.vocal)) : 0, 0.13)

      const power = bands ? bandsPower(bands) : 0
      x = enhanced ? Math.max(x * 0.84, c01((power - y) * 7)) : 0
      y = power
      const k = beatSi(power, x, enhanced)
      v = lerp(v, k, k > v ? 0.42 : 0.14)

      const sizeBase = Number.isFinite(tn.latentDitherSize) ? tn.latentDitherSize : 2.5
      const mnt = meshMount.current
      if (mnt) {
        mnt.setSpeed(
          lerp(
            speedCi(tn.latentMeshSpeed, tn.latentMeshAudioSpeed, v, true),
            speedCi(tn.latentMeshSpeed, tn.latentMeshAudioSpeed, v, false),
            play
          )
        )
        mnt.setUniforms({ u_distortion: tn.meshDistortion + c * 0.62, u_swirl: tn.meshSwirl + f * 0.38 })
      }
      const dmnt = ditherMount.current
      if (dmnt) {
        dmnt.setSpeed(
          lerp(
            speedCi(tn.latentDitherSpeed, tn.latentDitherAudioSpeed, v, true),
            speedCi(tn.latentDitherSpeed, tn.latentDitherAudioSpeed, v, false),
            play
          )
        )
        dmnt.setUniforms({ u_pxSize: Math.max(0.5, sizeBase - d * sizeBase * 0.34) })
      }
      const db = ditherHost.current
      if (db) {
        db.style.opacity = String(both ? Math.min(1, tn.latentDitherOpacity + d * 0.25) : 1)
        db.style.transform = `scale(${1.015 + d * 0.025})`
      }
      const mb = meshHost.current
      if (mb) {
        mb.style.filter = `saturate(${1.04 + f * 0.34}) brightness(${0.94 + c * 0.16})`
        mb.style.transform = `scale(${1.025 + c * 0.018})`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [mode])

  if (mode === 'sora') {
    /* Folia：blank 为 true 才什么都不画；false 时挂它那套 150 点粒子星空。
       清屏色在 Folia 是「白天白 / 夜间黑」—— Anc 没有日夜概念，固定用夜间的纯黑，
       粒子才是主题的亮色（这正是 sora 档的观感：黑底上的疏星）。 */
    return (
      <div className={className} style={{ ...FULL, background: bg }} aria-hidden="true">
        {tuning.soraBlank ? null : (
          <SoraParticles color={colors.c2} accent={colors.c1} back="#000000" playing={playing} />
        )}
      </div>
    )
  }

  if (mode === 'nomand') {
    return (
      <div className={className} style={{ ...FULL, background: bg }} aria-hidden="true">
        <Suspense fallback={null}>
          <NomandLayer
            cover={cover}
            uploaded={uploaded}
            tuning={tuning}
            theme={{ accentColor: accent, primaryColor: primary, secondaryColor: secondary, backgroundColor: bg }}
            playing={playing}
          />
        </Suspense>
      </div>
    )
  }

  if (mode === 'latent') {
    const both = tuning.displayMode === 'both'
    const showMesh = tuning.displayMode !== 'dithering'
    const showDither = tuning.displayMode !== 'mesh'
    /* 每帧的 opacity / transform / filter / 速度 / u_pxSize 由上面的 rAF 时钟写，
       这里的 style 只是「音频静止」时的初始值（与 Folia 首次挂载时一致）。 */
    return (
      <div className={className} style={{ ...FULL, background: bg }} aria-hidden="true">
        {showMesh ? (
          <div
            ref={meshHost}
            style={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              transform: 'scale(1.025)',
              transformOrigin: 'center',
              filter: 'saturate(1.04) brightness(0.94)',
              willChange: 'transform, filter'
            }}
          />
        ) : null}
        {showDither ? (
          <div
            ref={ditherHost}
            style={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              /* Folia：混合模式下点阵用 soft-light 透出流体，单层时正常叠 */
              mixBlendMode: both ? 'soft-light' : 'normal',
              opacity: both ? tuning.latentDitherOpacity : 1,
              transform: 'scale(1.015)',
              transformOrigin: 'center',
              willChange: 'transform'
            }}
          />
        ) : null}
        {tuning.overlayEnabled && tuning.latentOverlayOpacity > 0 ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: bg,
              opacity: tuning.latentOverlayOpacity
            }}
          />
        ) : null}
      </div>
    )
  }

  return null
}
