/**
 * 拍点分析 Worker（离线）
 *
 * 思路：不做模型推理，也不做 GPU 分轨，而是走经典的「三频带谱通量 + 自适应峰值」：
 *   低 30–130Hz  ≈ 底鼓 / 贝斯撞击
 *   中 130–600Hz ≈ 军鼓 / 人声重音
 *   高 600–2000Hz ≈ 踩镲 / 镲片
 * 每个频带各自算 spectral flux，再把三条通量按权重合成一个「击中强度」，
 * 用滑动基线做自适应阈值挑峰 —— 安静段落不会乱出拍，密集段落也不会挤成一团。
 *
 * 一首 4 分钟的歌，单线程大约 2–5 秒。结果是一张整首歌的时间表，
 * 不是「当前这一帧的频谱」，所以画面可以按小节预排。
 */

const WIN = 1024
const HOP = 256
const TARGET_SR = 22050

interface BeatRow {
  /** 秒 */
  t: number
  /** 强度 0–1 */
  s: number
  /** 三个频带的占比 0–1，供不同特效各取所需（底鼓 / 军鼓 / 踩镲） */
  lo: number
  mid: number
  hi: number
}

/** 原地 radix-2 复数 FFT */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  // 位反转
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]
      re[i] = re[j]
      re[j] = tr
      const ti = im[i]
      im[i] = im[j]
      im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = i + k + len / 2
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

/** 盒式降采样到 ~22k，直接把计算量砍到四分之一 */
function downmix(pcm: Float32Array, sr: number): { data: Float32Array; sr: number } {
  const step = Math.max(1, Math.round(sr / TARGET_SR))
  if (step === 1) return { data: pcm, sr }
  const out = new Float32Array(Math.floor(pcm.length / step))
  for (let i = 0; i < out.length; i++) {
    let sum = 0
    const base = i * step
    for (let k = 0; k < step; k++) sum += pcm[base + k] || 0
    out[i] = sum / step
  }
  return { data: out, sr: sr / step }
}

// Use the same FFT for the rain. Midrange energy includes instruments as well as voices.
function midEnvelope(mids: Float32Array, highs: Float32Array, rate: number) {
  const fps = 50
  const db = new Float32Array(Math.ceil(mids.length * fps / rate))
  const onsets: number[] = []
  for (let i = 0; i < db.length; i++) {
    const f = Math.floor(i * rate / fps)
    db[i] = 20 * Math.log10(Math.max(1e-5, (mids[f] + highs[f]) / WIN))
  }
  const sorted = db.slice().sort()
  const top = sorted[Math.floor(db.length * .97)]
  for (let i = 3; i < db.length; i++) {
    if (db[i] > top - 18 && db[i] - db[i - 3] >= 5 && i - (onsets[onsets.length - 1] ?? -6) >= 6) onsets.push(i)
  }
  return { fps, db, top, onsets: Uint32Array.from(onsets) }
}

function analyze(pcm: Float32Array, srIn: number): { bpm: number; groove: number; beats: BeatRow[]; envelope?: ReturnType<typeof midEnvelope> } {
  const { data, sr } = downmix(pcm, srIn)
  const binHz = sr / WIN
  const frames = Math.max(0, Math.floor((data.length - WIN) / HOP))
  if (frames < 8) return { bpm: 0, groove: 0.45, beats: [] }

  // 频带边界（bin 索引）
  const loA = Math.max(1, Math.round(30 / binHz))
  const loB = Math.round(130 / binHz)
  const miA = loB
  const miB = Math.round(600 / binHz)
  const hiA = miB
  const hiB = Math.min(WIN / 2 - 1, Math.round(2000 / binHz))

  const hann = new Float64Array(WIN)
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1))

  const re = new Float64Array(WIN)
  const im = new Float64Array(WIN)

  const eLo = new Float32Array(frames)
  const eMi = new Float32Array(frames)
  const eHi = new Float32Array(frames)

  const bandEnergy = (a: number, b: number): number => {
    let sum = 0
    for (let k = a; k <= b; k++) sum += re[k] * re[k] + im[k] * im[k]
    return Math.sqrt(sum / Math.max(1, b - a + 1))
  }

  for (let f = 0; f < frames; f++) {
    const off = f * HOP
    for (let i = 0; i < WIN; i++) {
      re[i] = data[off + i] * hann[i]
      im[i] = 0
    }
    fft(re, im)
    eLo[f] = bandEnergy(loA, loB)
    eMi[f] = bandEnergy(miA, miB)
    eHi[f] = bandEnergy(hiA, hiB)
  }

  // 对数压缩后的正向谱通量 = 这一帧「新响了什么」
  const log = (v: number): number => Math.log1p(v * 12)
  const fLo = new Float32Array(frames)
  const fMi = new Float32Array(frames)
  const fHi = new Float32Array(frames)
  for (let f = 1; f < frames; f++) {
    fLo[f] = Math.max(0, log(eLo[f]) - log(eLo[f - 1]))
    fMi[f] = Math.max(0, log(eMi[f]) - log(eMi[f - 1]))
    fHi[f] = Math.max(0, log(eHi[f]) - log(eHi[f - 1]))
  }

  // 合成击中强度：底鼓主导，军鼓次之，踩镲只做轻量加成（踩镲每拍常响两下，权重高会让拍数翻倍）
  const hit = new Float32Array(frames)
  for (let f = 0; f < frames; f++) hit[f] = 0.62 * fLo[f] + 0.30 * fMi[f] + 0.08 * fHi[f]

  // 滑动基线（±0.6s 的中位数近似：固定步长抽样排序），自适应阈值
  const fps = sr / HOP
  const half = Math.max(8, Math.round(fps * 0.6))
  const base = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    const a = Math.max(0, f - half)
    const b = Math.min(frames - 1, f + half)
    let sum = 0
    let cnt = 0
    for (let k = a; k <= b; k += 4) {
      sum += hit[k]
      cnt++
    }
    base[f] = sum / Math.max(1, cnt)
  }

  // 挑峰：局部最大 + 超过基线倍数 + 最小间隔
  // 0.26s ≈ 230 BPM 上限：再密就不是「拍」而是噪声了
  const minGap = Math.round(fps * 0.26)
  const beats: BeatRow[] = []
  let lastF = -minGap
  // 全曲抽样取峰值，避免开头静音把门限压低
  const step = Math.max(1, Math.floor(frames / 4000))
  let globalPeak = 1e-6
  for (let i = 0; i < frames; i += step) if (hit[i] > globalPeak) globalPeak = hit[i]

  for (let f = 1; f < frames - 1; f++) {
    const v = hit[f]
    if (v <= base[f] * 2.6 || v < globalPeak * 0.09) continue
    if (v < hit[f - 1] || v < hit[f + 1]) continue
    if (f - lastF < minGap) {
      // 距离太近时留更强的那一个
      const prev = beats[beats.length - 1]
      if (prev && v > prev.s * globalPeak) {
        prev.t = f / fps
        prev.s = v / globalPeak
        prev.lo = fLo[f] / Math.max(1e-6, fLo[f] + fMi[f] + fHi[f])
        prev.mid = fMi[f] / Math.max(1e-6, fLo[f] + fMi[f] + fHi[f])
        prev.hi = fHi[f] / Math.max(1e-6, fLo[f] + fMi[f] + fHi[f])
      }
      continue
    }
    lastF = f
    const den = Math.max(1e-6, fLo[f] + fMi[f] + fHi[f])
    beats.push({
      t: f / fps,
      s: Math.min(1, v / globalPeak),
      lo: fLo[f] / den,
      mid: fMi[f] / den,
      hi: fHi[f] / den
    })
  }

  // 拍间隔中位数 → BPM；间隔的中位绝对偏差 → 整曲动感系数（只降不升，越乱越低）
  const gaps: number[] = []
  for (let i = 1; i < beats.length; i++) gaps.push(beats[i].t - beats[i - 1].t)
  gaps.sort((a, b) => a - b)
  const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0
  let bpm = medianGap > 0.2 ? Math.round(60 / medianGap) : 0
  // 正拍与反拍同时出峰时换算值会翻倍，折回常用区间（这一步只影响展示用的 BPM，不改拍点本身）
  while (bpm > 130) bpm = Math.round(bpm / 2)

  const mid = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0
  let mad = 0
  if (gaps.length) {
    const devs = gaps.map((g) => Math.abs(g - mid)).sort((a, b) => a - b)
    mad = devs[Math.floor(devs.length / 2)] / Math.max(1e-6, mid)
  }
  const groove = Math.max(0.45, Math.min(1, 1 - mad * 1.6))

  return { bpm, groove, beats, envelope: midEnvelope(eMi, eHi, fps) }
}

self.onmessage = (e: MessageEvent<{ id: string; pcm: Float32Array; sampleRate: number }>): void => {
  const { id, pcm, sampleRate } = e.data
  try {
    const out = analyze(pcm, sampleRate)
    self.postMessage({ id, ok: true, ...out })
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) })
  }
}
