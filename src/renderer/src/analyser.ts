import { audio, bindFadeGain } from './store'
import { registerEq } from './eqBus'

/**
 * Web Audio 频谱：对播放器 audio 元素挂 AnalyserNode。
 * 单例懒创建；失败（如音频路由被占用）时返回 null，UI 退化为静态条。
 */
let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let source: MediaElementAudioSourceNode | null = null
/**
 * v2.10.192：过渡增益节点。
 * 切歌/暂停的淡变以前用 requestAnimationFrame 改 audio.volume —— 特效满载或窗口
 * 不可见时 rAF 会被饿死，淡出永远完不成，换源卡在回调里，表现就是「切了下一首
 * 但没声音、要再点一下才出声」。GainNode 的 linearRampToValueAtTime 由音频线程
 * 推进，主线程再卡也不影响，淡变一定收尾。
 * audio.volume 回归「用户音量」，gain 只负责过渡，两者相乘、互不覆盖。
 */
let fadeGain: GainNode | null = null

/**
 * v2.11.0 均衡器：10 段 peaking biquad 串在 source 与过渡增益之间
 * （source → EQ[0..9] → fadeGain → analyser → destination）。
 *
 * 为什么插在 fadeGain 前：淡变是音量斜坡，EQ 只改频响，两者串联互不干扰；
 * 关掉 EQ 时不是拆链路（会重新触发 MediaElementSource 重建、有断音风险），
 * 而是把每段增益平滑回到 0dB —— peaking 在 0dB 时等于透明。
 */
export const EQ_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const
const EQ_Q = 1.1
const EQ_FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
let eqChain: BiquadFilterNode[] = []
/** 目标值（EQ 链还没建好时先记住，建好后立即套用） */
let eqWantOn = false
let eqWantBands: number[] = [...EQ_FLAT]

const clampDb = (v: number): number => (Number.isFinite(v) ? Math.max(-12, Math.min(12, v)) : 0)

function applyEqToChain(): void {
  if (!eqChain.length || !ctx) return
  const t = ctx.currentTime
  eqChain.forEach((f, i) => {
    const target = eqWantOn ? clampDb(eqWantBands[i] ?? 0) : 0
    /* 80ms 平滑：拖动滑杆时不会「啪」一下跳频响 */
    f.gain.cancelScheduledValues(t)
    f.gain.setTargetAtTime(target, t, 0.08)
  })
}

/** 外部唯一入口：开关 + 10 段增益（dB）。链没建也会记住，等 ensureAnalyser 后生效 */
export function setEq(on: boolean, bands?: number[]): void {
  eqWantOn = on === true
  if (Array.isArray(bands) && bands.length >= 10) eqWantBands = bands.slice(0, 10).map(clampDb)
  applyEqToChain()
}

/** 当前 EQ 是否已经真的挂在音频图上（UI 用来提示「开频谱/播放后生效」） */
export function isEqMounted(): boolean {
  return eqChain.length > 0
}

/* 把 setEq 注册进总线：store 那边 pushEq() 的最近一次值会在注册瞬间补放，
   所以「先改设置、后建音频图」也不会丢。 */
registerEq((on, bands) => setEq(on, bands))

export function ensureAnalyser(): AnalyserNode | null {
  if (analyser) {
    if (ctx?.state === 'suspended') void ctx.resume()
    return analyser
  }
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    source = ctx.createMediaElementSource(audio)
    analyser = ctx.createAnalyser()
    /* Folia 的频谱分辨率口径：21.5Hz/bin（44.1k 下 fftSize=2048 → binCount 1024）。
       原值 512 只有 256 个 bin，binHz 86Hz，20–150Hz 的 bass 段只落到 1–2 个 bin，
       低频几乎没有分辨率，画出来就是一条糊的渐变。 */
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.78
    fadeGain = ctx.createGain()
    fadeGain.gain.value = 1
    /* v2.11.0：先串 10 段 peaking，再进 fadeGain */
    eqChain = EQ_FREQS.map((hz) => {
      const f = ctx!.createBiquadFilter()
      f.type = 'peaking'
      f.frequency.value = hz
      f.Q.value = EQ_Q
      f.gain.value = 0
      return f
    })
    source.connect(eqChain[0])
    for (let i = 1; i < eqChain.length; i += 1) eqChain[i - 1].connect(eqChain[i])
    eqChain[eqChain.length - 1].connect(fadeGain)
    fadeGain.connect(analyser)
    analyser.connect(ctx.destination)
    bindFadeGain(fadeGain)
    applyEqToChain()
  } catch {
    analyser = null
    fadeGain = null
    eqChain = []
    bindFadeGain(null)
  }
  if (ctx?.state === 'suspended') void ctx.resume()
  return analyser
}

export function spectrumData(analyser: AnalyserNode, bars: number, out: Uint8Array): void {
  const binCount = analyser.frequencyBinCount
  const raw = new Uint8Array(binCount)
  analyser.getByteFrequencyData(raw)
  // 对数分桶：低频占宽度大，按音乐能量分布映射到 bars
  for (let i = 0; i < bars; i++) {
    const start = Math.floor(Math.pow(i / bars, 1.7) * (binCount - 4))
    const end = Math.max(start + 2, Math.floor(Math.pow((i + 1) / bars, 1.7) * (binCount - 4)))
    let sum = 0
    for (let j = start; j < end; j++) sum += raw[j]
    out[i] = sum / (end - start)
  }
}

/**
 * Folia 背景的「audioPower / audioBands」（playerOverlayLayout-DIzTzj5Q.js @140,9xx）。
 *
 * Folia 的隐现背景每帧读的是这些 0–255 的字节量，不是拍点表：
 *   audioPower = 整体能量        → c（平滑 0.12）
 *   audioBands.bass            → d（平滑 0.16），驱动点阵碎裂与点阵缩放
 *   audioBands.{mid,vocal} 取大 → f（平滑 0.13），驱动流体饱和与旋涡
 * 所以隐现的呼吸其实来自「音量 + 低频 + 中频」三路，而不是单一节拍。
 * 这里按 Folia 的分频口径把 AnalyserNode 的 256 个 bin 切成五段。
 */
export interface AudioBands {
  power: number
  bass: number
  lowMid: number
  mid: number
  vocal: number
  treble: number
}

const bandOut: AudioBands = { power: 0, bass: 0, lowMid: 0, mid: 0, vocal: 0, treble: 0 }
let bandRaw: Uint8Array<ArrayBuffer> | null = null
let bandRanges: [number, number][] | null = null

/** 五段分频：照 Folia 的硬切（Hz）—— bass 20–150 / lowMid 150–400 / mid 400–1200 /
 *  vocal 1000–3500 / treble 3500–12000。既不是等比也不是等宽，是 Folia 实测口径 */
function ensureRanges(a: AnalyserNode): [number, number][] {
  const sr = a.context.sampleRate
  const binHz = sr / 2 / a.frequencyBinCount
  const cuts: [number, number][] = [
    [20, 150],
    [150, 400],
    [400, 1200],
    [1000, 3500],
    [3500, 12000]
  ]
  bandRanges = cuts.map(([lo, hi]) => {
    const s = Math.max(0, Math.floor(lo / binHz))
    const e = Math.min(a.frequencyBinCount - 1, Math.max(s + 1, Math.ceil(hi / binHz)))
    return [s, e] as [number, number]
  })
  return bandRanges
}

/** Folia 的 `l(e,t)=(e/255)**t*255`：幂次提对比，否则中低频永远贴地 */
function pow255(v: number, p: number): number {
  return Math.pow(Math.max(0, Math.min(255, v)) / 255, p) * 255
}

function avgRange(raw: Uint8Array<ArrayBuffer>, s: number, e: number): number {
  let sum = 0
  for (let i = s; i < e; i += 1) sum += raw[i]
  return sum / Math.max(1, e - s)
}

/* v2.10.140：同一帧内多个消费者（Folia 隐现背景的 audioPower + 五段 bands，
   实测有档一次 rAF 里连读 6 次）共用一次读取。getByteFrequencyData 是每次
   都会复制 256 个 float 的 FFT 结果，连读 6 次等于把同样的数据算了 6 遍。
   8ms 内的重复调用直接返回上一次的结果对象（调用方本来就是立刻取值）。 */
let bandAt = -1

/** 每帧读一次：填充并返回同一个对象，调用方请立刻取值，不要长期持有 */
export function readAudioBands(): AudioBands {
  const nowMs = performance.now()
  if (bandAt >= 0 && nowMs - bandAt < 8) return bandOut
  bandAt = nowMs
  /* 频谱条没开时 analyser 还没建 —— 隐现背景要自己把它拉起来，否则永远读到 0 */
  let a = analyser
  if (!a) {
    ensureAnalyser()
    a = analyser
  }
  if (!a) {
    bandOut.power = 0
    bandOut.bass = 0
    bandOut.lowMid = 0
    bandOut.mid = 0
    bandOut.vocal = 0
    bandOut.treble = 0
    return bandOut
  }
  const n = a.frequencyBinCount
  if (!bandRaw || bandRaw.length !== n) bandRaw = new Uint8Array(n)
  a.getByteFrequencyData(bandRaw)
  const ranges = bandRanges ?? ensureRanges(a)
  const bass = avgRange(bandRaw, ranges[0][0], ranges[0][1])
  const lowMid = avgRange(bandRaw, ranges[1][0], ranges[1][1])
  const mid = avgRange(bandRaw, ranges[2][0], ranges[2][1])
  const vocal = avgRange(bandRaw, ranges[3][0], ranges[3][1])
  const treble = avgRange(bandRaw, ranges[4][0], ranges[4][1])
  /* 与 Folia 同口径的幂次归一 */
  bandOut.power = pow255((bass + lowMid) / 2, 3)
  bandOut.bass = pow255(bass, 1.8)
  bandOut.lowMid = pow255(lowMid, 2)
  bandOut.mid = pow255(mid, 2)
  bandOut.vocal = pow255(vocal, 1.5)
  bandOut.treble = pow255(treble, 2)
  return bandOut
}

/**
 * 整条频谱（Folia 的 `audioBands.spectrum`）：把 1024 个 bin 按对数压成 `slots` 段。
 *
 * 为什么不是等宽切：音乐能量集中在低频，等宽切的话前 3 段吃掉全部动作、
 * 后面 60 段全是 0，看上去就像「只有左边在跳」。Folia 的可视化层用 64 段，
 * 这里同口径（`pow(i/slots, 1.6)` 的分桶曲线）。
 *
 * `out` 由调用方复用，避免每帧 new 一个数组。
 */
export function stageBinHz(): number {
  return analyser ? analyser.context.sampleRate / analyser.fftSize : 0
}

export function readStageSpectrum(): Uint8Array<ArrayBuffer> | null {
  return analyser && bandRaw ? bandRaw : null
}

export function readSpectrum(out: Uint8Array): boolean {
  let a = analyser
  if (!a) {
    ensureAnalyser()
    a = analyser
  }
  const slots = out.length
  if (!a) {
    out.fill(0)
    return false
  }
  const n = a.frequencyBinCount
  if (!bandRaw || bandRaw.length !== n) bandRaw = new Uint8Array(n)
  a.getByteFrequencyData(bandRaw)
  const top = n - 4
  for (let i = 0; i < slots; i += 1) {
    const s = Math.floor(Math.pow(i / slots, 1.6) * top)
    const e = Math.max(s + 1, Math.floor(Math.pow((i + 1) / slots, 1.6) * top))
    let sum = 0
    for (let j = s; j < e; j += 1) sum += bandRaw[j]
    out[i] = sum / (e - s)
  }
  return true
}
