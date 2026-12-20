/* ------------------------------------------------------------------ *
 * 歌词排版引擎（v2.10.83）
 *
 * 照 Folia 的 Visualizer + useOverlapFit 搬过来的纯函数版：
 *   1. 拆词 → 词组块（中文 1–2 字一块，英文按空格，标点跟前一块）
 *   2. 抖动种子：sin(lineStart + i + n) 取小数，同一句每次排版完全一致
 *   3. 三档动效：calm 0 摆幅 / normal 20px·5° / chaotic 60px·30°
 *   4. 排版种子：justify-* 由 startTime % 5 取，items-* 由 startTime*2 % 3 取
 *   5. 词距：canvas 实测词宽 → 旋转/放大包围盒 → 相邻两词的净距（含 ±45° 已唱转角）
 *   6. 字号：clamp(2.25X rem, 6X vw, 4.5X rem)，X 是这一档的 fontScale + 实测收缩
 *
 * v2.10.83 起词宽不再按字符估，改成 canvas 实测（与 Folia 一致）；
 * 词间净距与行上下 padding 都按「放大到 1.4 且转过 ±45°」的真实包围盒算。
 * ------------------------------------------------------------------ */

export type LyricBand = 'calm' | 'normal' | 'chaotic'

/** 一个词组块。gap = 它前面原本有空白（英文词之间必须留出这个间距，否则会粘成一串） */
export type Chunk = { t: string; gap: boolean }

export interface LyricOpts {
  enableWordRotation: boolean
  breathingFloatMultiplier: number
  useLegacyLayout: boolean
  wordSpacing: number
  avoidOverlap: boolean
}

/** 强度数值 → Folia 的三档。Anc 用滑杆（0.3–1.6），Folia 用三值枚举 */
export const bandOf = (v: number): LyricBand => (v < 0.72 ? 'calm' : v < 1.18 ? 'normal' : 'chaotic')

/** Folia 的随机数：sin 取小数部分，同 seed 结果恒定 */
const rand = (lineStart: number, i: number, n: number): number => {
  const x = Math.sin(lineStart + i + n) * 1e4
  return x - Math.floor(x)
}

/** 旧排版模式的分词：退回「按空格分词」，中文整句不再切块（Folia 的 V.words） */
export function chunkLegacy(text: string): Chunk[] {
  const out: Chunk[] = []
  for (const p of text.split(/\s+/)) {
    if (!p) continue
    out.push({ t: p, gap: out.length > 0 })
  }
  return out.length ? out : [{ t: text, gap: false }]
}

/** 把一句拆成词组块：中文 1–2 字一块，英文按空格，标点跟前一块走 */
export function chunkLine(text: string): Chunk[] {
  const out: Chunk[] = []
  const parts = text.split(/(\s+)/)
  let pendingGap = false
  for (const p of parts) {
    if (!p.trim()) {
      pendingGap = true
      continue
    }
    const gap = pendingGap && out.length > 0
    pendingGap = false
    if (/^[\x00-\x7F]+$/.test(p)) {
      out.push({ t: p, gap })
      continue
    }
    let buf = ''
    let first = true
    for (const ch of Array.from(p)) {
      buf += ch
      if (buf.length >= 2) {
        out.push({ t: buf, gap: gap && first })
        first = false
        buf = ''
      }
    }
    if (buf) {
      if (out.length && /^[，。、！？：；,.!?:;）》」』…]$/.test(buf)) out[out.length - 1].t += buf
      else out.push({ t: buf, gap: gap && first })
    }
  }
  return out.length ? out : [{ t: text, gap: false }]
}

/** 按字宽估算一块的宽度（em）。西文按 0.56em 一字符（比 0.52 保守，宁可缩一点也不换行） */
export function chunkWidthEm(t: string): number {
  let w = 0
  for (const ch of Array.from(t)) {
    const c = ch.codePointAt(0) ?? 0
    if (c >= 0x2e80 && c <= 0x9fff) w += 1
    else if (c >= 0xff00 && c <= 0xffef) w += 1
    else if (ch === ' ') w += 0.26
    else if (ch >= '0' && ch <= '9') w += 0.58
    else w += 0.56
  }
  return w
}

/** 一行里每个最小单元（中文一个字 / 西文一个词）的起止时刻 */
export type UnitTiming = { t: string; start: number; end: number }

/** 中日韩字符判定（照 Folia 的正则） */
const CJK = /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/
/** 不计时的标点（照 Folia：标点权重 0，只占 0.05s 游标） */
const PCT = /[，。！？、：；"'）]/

/**
 * 一句的自然演唱时长（秒）—— 没有字级时间时，用它给「整句铺多长」封顶。
 *
 * LRC 的行尾时间取的是**下一句的起点**：中间隔一段间奏，这一行就被拉长好几秒，
 * 逐字点亮按这个假时长均摊，唱到第 5 个字字才点到第 3 个 —— 这就是「字总比人声慢半拍」。
 * 按音节量估自然时长（中文每字 0.30s、其他字符 0.10s、起手 0.6s），最多松 30%。
 */
function naturalSingSpan(text: string): number {
  let cjk = 0
  let other = 0
  for (const ch of Array.from(text.replace(/\s+/g, ''))) {
    if (CJK.test(ch)) cjk += 1
    else other += 1
  }
  return cjk * 0.3 + other * 0.1 + 0.6
}

/**
 * 字级时间轴（照 Folia lyricsParser.worker 的 m()）：
 *   行时长 = max(end - start, .1)，只用其中 90%（留 10% 给行尾停顿）
 *   权重：中文每字 1（标点 0），西文每词 1 + 长度 * .15
 *   每单元最短 .05s；最后一个单元越过行尾就整体线性压缩到行尾
 * 这样一句歌词里每个字什么时候亮，是算出来的，不再靠字数均分。
 *
 * v2.11.10：行时长按 naturalSingSpan 封顶 —— 间奏把一行撑到 8 秒时，
 * 字不再一路拖到间奏结束才点完，而是在这句话自然该唱完的位置就点完，余量整句保持高亮。
 */
export function lineTimings(text: string, lineStart: number, lineEnd: number): UnitTiming[] {
  const raw = Math.max(lineEnd - lineStart, 0.1)
  const units: { t: string; w: number }[] = []
  let sum = 0
  for (const part of text.split(/\s+/).filter(Boolean)) {
    if (CJK.test(part)) {
      for (const g of Array.from(part)) {
        const w = PCT.test(g) ? 0 : 1
        units.push({ t: g, w })
        sum += w
      }
    } else {
      const w = 1 + part.length * 0.15
      units.push({ t: part, w })
      sum += w
    }
  }
  if (sum === 0) sum = 1
  const dur = Math.min(raw, naturalSingSpan(text) * 1.3)
  const per = (dur * 0.9) / sum
  const out: UnitTiming[] = []
  let cur = lineStart
  for (const u of units) {
    const d = u.w * per
    out.push({ t: u.t, start: cur, end: cur + Math.max(d, 0.05) })
    cur += u.w > 0 ? d : 0.05
  }
  if (out.length) {
    const last = out[out.length - 1]
    if (last.end > lineEnd) {
      const k = (lineEnd - lineStart) / Math.max(last.end - lineStart, 0.1)
      for (const x of out) {
        x.start = lineStart + (x.start - lineStart) * k
        x.end = lineStart + (x.end - lineStart) * k
      }
    }
  }
  return out
}

/** 单个字符的相对宽度（em 近似，与 chunkWidthEm 同一套） */
function charWeightEm(ch: string): number {
  const c = ch.codePointAt(0) ?? 0
  if (c >= 0x2e80 && c <= 0x9fff) return 1
  if (c >= 0xff00 && c <= 0xffef) return 1
  if (ch === ' ') return 0.26
  if (ch >= '0' && ch <= '9') return 0.58
  if (PCT.test(ch)) return 0.35
  return 0.56
}

/**
 * 把单元时间摊到每个字符上：返回「每个非空白字符的起始时刻」数组，索引与逐字点亮对齐。
 *
 * v2.11.10：单元内部按字符视觉宽度插值。以前整块同一个时刻点亮 ——
 * 英文单词 5 个字母是一起亮的、中文标点跟它前一个字同时亮，看着就是「一块一块跳」。
 */
export function charTimeline(text: string, lineStart: number, lineEnd: number): number[] {
  const out: number[] = []
  for (const u of lineTimings(text, lineStart, lineEnd)) {
    const chars = Array.from(u.t)
    if (!chars.length) continue
    const span = Math.max(u.end - u.start, 0.05)
    const weights = chars.map(charWeightEm)
    const total = weights.reduce((a, b) => a + b, 0) || 1
    let acc = 0
    for (const w of weights) {
      out.push(u.start + span * (acc / total))
      acc += w
    }
  }
  return out
}

/**
 * 原生字级时间戳 → 逐字符时间轴（v2.10.84）
 *
 * QRC / YRC / enhanced-lrc 里每个字本来就带自己的起止时间，这才是 Folia 那个
 * `data-on` 的真实依据。`lineTimings` 那套是「没有字级数据时的估值」，两个不能混：
 * 有真数据就用真的，没有才退回估值。
 *
 * 每个字内部的多个字符（西文一个词常有 5–8 个字母）按它自己那一格线性铺开，
 * 这样 "hello" 也不是整块同时亮。
 */
export function timelineFromWords(
  text: string,
  words: { start: number; end: number; text: string }[],
  lineStart: number,
  lineEnd: number
): number[] | null {
  if (!words || !words.length) return null
  const chars = Array.from(text.replace(/\s+/g, ''))
  if (!chars.length) return null
  const wordChars = words.reduce((a, w) => a + Array.from(w.text.replace(/\s+/g, '')).length, 0)
  // 字级文本和整句文本对不上（译文、多空格、标点被吃过）就不硬用，退回估值
  if (Math.abs(wordChars - chars.length) > Math.max(2, chars.length * 0.2)) return null

  const out: number[] = []
  for (const w of words) {
    const n = Array.from(w.text.replace(/\s+/g, '')).length
    if (!n) continue
    const span = Math.max(0.05, w.end - w.start)
    for (let k = 0; k < n; k++) {
      out.push(w.start + (n > 1 ? (span * k) / n : 0))
    }
  }
  while (out.length < chars.length) out.push(Math.max(lineStart, lineEnd - 0.05))
  return out.slice(0, chars.length)
}

/** 排版种子：Folia 用 startTime 取 justify-* / items-*，calm 一律居中 */
export function layoutOf(
  lineStart: number,
  band: LyricBand
): { justify: string; items: string; perspective: number } {
  const jc = ['flex-start', 'center', 'flex-end', 'space-around', 'space-between']
  const ai = ['flex-start', 'center', 'flex-end']
  const calm = band === 'calm'
  const src = calm ? ['center'] : jc
  return {
    justify: src[Math.floor(lineStart % src.length)] ?? 'center',
    items: calm ? 'center' : ai[Math.floor((lineStart * 2) % ai.length)] ?? 'center',
    perspective: band === 'chaotic' ? 500 + (lineStart % 500) : 1000
  }
}

/** 主行字号（Folia 的 clamp 公式，X = fontScale） */
export function lyricFontSize(fontScale: number): string {
  const x = Math.max(0.4, fontScale)
  return `clamp(${(2.25 * x).toFixed(3)}rem, ${(6 * x).toFixed(3)}vw, ${(4.5 * x).toFixed(3)}rem)`
}

/** 译文字号（Folia 的第二套 clamp） */
export function subFontSize(fontScale: number): string {
  const x = Math.max(0.4, fontScale)
  return `clamp(${(1.5 * x).toFixed(3)}rem, ${(3.5 * x).toFixed(3)}vw, ${(2.25 * x).toFixed(3)}rem)`
}

/** 呼吸浮动：Folia 三档 distance/duration + multiplier */
export function breathOf(
  band: LyricBand,
  multiplier: number
): { distance: number; duration: number } | null {
  if (multiplier <= 0) return null
  const base = { calm: { distance: 10, duration: 8.5 }, normal: { distance: 14, duration: 7 }, chaotic: { distance: 18, duration: 5.8 } }[band]
  return { distance: base.distance * multiplier, duration: base.duration }
}

/* ==================================================================
 * Folia 词级几何（照 useOverlapFit 的 Y / he / X 三个函数）
 *
 * Folia 把每个词当一块矩形：宽 = canvas 实测文本宽，高 = 字号，line-height 1.22。
 * 词块有两条极端形态要同时留位：
 *   active = scale × 1.4（唱到时放大 40%）
 *   passed = scale + 转到 passedRotate（唱完转 ±45° 并停住）
 * 所以词间净距、行上下要留的 padding，都是把「放大过、也转过」的词真正占的
 * 地方算进去，而不是拿字宽估。这是 Anc 之前一直「撑不满 / 撞字」的根因。
 * ================================================================== */
const ACTIVE_SCALE = 1.4
const LINE_HEIGHT = 1.22
const PASSED_SAMPLES = 8

let measureCanvas: HTMLCanvasElement | null = null

/** canvas 实测词宽（px）。Folia 也是这么量的，比按字符数估准得多 */
export function measureTextPx(text: string, fs: number, weight: number, family: string): number {
  const fallback = (): number => Array.from(text).length * fs * 0.65
  if (typeof document === 'undefined') return fallback()
  measureCanvas ??= document.createElement('canvas')
  const ctx = measureCanvas.getContext('2d')
  if (!ctx) return fallback()
  ctx.font = `${weight} ${fs}px ${family}`
  const w = ctx.measureText(text).width
  return w > 0 ? w : fallback()
}

/** 旋转 + 缩放后的轴对齐包围盒半宽 / 半高（px） */
function wordBox(w: number, fs: number, scale: number, rotDeg: number): { hw: number; hh: number } {
  const rad = (rotDeg * Math.PI) / 180
  const c = Math.abs(Math.cos(rad))
  const s = Math.abs(Math.sin(rad))
  return { hw: (scale * (w * c + fs * s)) / 2, hh: (scale * (fs * c + w * s)) / 2 }
}

/** 覆盖「放大到 1.4」和「已唱转 passedRotate」两条极端路径的包络 */
function wordEnvelope(w: number, fs: number, pose: FoliaPose): { hw: number; hh: number } {
  const base = wordBox(w, fs, pose.scale * ACTIVE_SCALE, pose.rotate)
  let { hw, hh } = base
  for (let k = 0; k <= PASSED_SAMPLES; k++) {
    const b = wordBox(w, fs, pose.scale, pose.rotate + (pose.passedRotate * k) / PASSED_SAMPLES)
    if (b.hw > hw) hw = b.hw
    if (b.hh > hh) hh = b.hh
  }
  return { hw, hh }
}

/** 相邻两词至少留多宽（px）：各自外溢半宽去掉原宽的一半，再加横向偏移差 */
function minGapPx(
  a: { w: number; pose: FoliaPose; x: number },
  b: { w: number; pose: FoliaPose; x: number },
  fs: number,
  rtl: boolean
): number {
  const ea = wordEnvelope(a.w, fs, a.pose)
  const eb = wordEnvelope(b.w, fs, b.pose)
  const dx = rtl ? b.x - a.x : a.x - b.x
  return ea.hw - a.w / 2 + eb.hw - b.w / 2 + dx
}

/** 词块超出自身字框的四向外溢（px） */
function overflowPx(
  w: number,
  fs: number,
  pose: FoliaPose,
  offX: number,
  offY: number
): { left: number; right: number; top: number; bottom: number } {
  const { hw, hh } = wordEnvelope(w, fs, pose)
  const ox = hw - w / 2
  const oy = hh - (fs * LINE_HEIGHT) / 2
  return {
    left: Math.max(0, ox - offX),
    right: Math.max(0, ox + offX),
    top: Math.max(0, oy - offY),
    bottom: Math.max(0, oy + offY)
  }
}

/** 一个词块的静止形态（Folia 的 C()） */
export interface FoliaPose {
  scale: number
  rotate: number
  passedRotate: number
}

export interface FoliaWord extends FoliaPose {
  t: string
  /** 横移（px） */
  x: number
  /** 纵移（px） */
  y: number
  /** 实测字宽（px） */
  width: number
  /** 词后间距（px） */
  marginPx: number
  align: 'auto' | 'flex-start' | 'flex-end'
}

export interface FoliaLayout {
  words: FoliaWord[]
  /** 行容器上 / 下要留的 padding（px），防止放大或旋转的词被裁 */
  reachTop: number
  reachBottom: number
  rowGap: number
  /** 整行实宽（px），用来按容器宽度收缩字号 */
  totalPx: number
}

/**
 * 一行歌词的词级布局。公式逐项照 Folia 的 Visualizer + useOverlapFit：
 *   scale  = chaotic ? .8+r*.6 : 1.1+r*.2
 *   rotate = 开旋转 ? (r-.5)*g*2 : 0        （g：chaotic 30 / calm 0 / normal 5）
 *   offset = (r-.5)*h*2                     （h：chaotic 60 / calm 0 / normal 20）
 *   passedRotate = 开旋转 ? (r-.5)*45 : 0
 *   margin = max(floor, (自身外溢 + 右邻外溢 + 横移差 + 5%字号) * wordSpacing)
 *            └ 防重叠时再取 max(自身, 实测最小净距 + 5%字号)
 */
export function foliaWordLayout(args: {
  chunks: Chunk[]
  lineStart: number
  band: LyricBand
  opts: LyricOpts
  /** 当前字号（px），所有几何量都按它算 */
  fontSizePx: number
  family: string
  weight: number
  rtl?: boolean
  /** 这一档的抖动倍数：1 = Folia 默认，0 = 端端正正。乘在位移/角度上，净距跟着一致性收放 */
  wobble?: number
}): FoliaLayout {
  const { chunks, lineStart, band, opts: lo, fontSizePx: fs, family, weight } = args
  const wb = Math.max(0, args.wobble ?? 1)
  const chaotic = band === 'chaotic'
  const calm = band === 'calm'
  const h = chaotic ? 60 : calm ? 0 : 20
  const g = chaotic ? 30 : calm ? 0 : 5
  const u = Math.max(0, Math.min(2, lo.wordSpacing || 0.7))
  const fitMode = Boolean(lo.avoidOverlap) && !lo.useLegacyLayout

  const widths = chunks.map((c) => measureTextPx(c.t, fs, weight, family))
  const poses = chunks.map((_, i) => {
    const r = (n: number): number => rand(lineStart, i, n)
    const raw = chaotic ? 0.8 + r(4) * 0.6 : 1.1 + r(4) * 0.2
    return {
      scale: 1 + (raw - 1) * wb,
      rotate: lo.enableWordRotation ? (r(3) - 0.5) * g * 2 * wb : 0,
      passedRotate: lo.enableWordRotation ? (r(8) - 0.5) * 45 * wb : 0,
      x: (r(1) - 0.5) * h * 2 * wb,
      y: (r(2) - 0.5) * h * 2 * wb
    }
  })

  let reachTop = 0
  let reachBottom = 0
  let totalPx = 0

  const words: FoliaWord[] = chunks.map((c, i) => {
    const p = poses[i]
    const w = widths[i]
    let margin = 0

    if (lo.useLegacyLayout) {
      // 旧排版模式：Folia 用固定 0.8rem（chaotic 随机 0~1.5rem）
      margin = chaotic ? rand(lineStart, i, 5) * 24 : 0.8 * 16
    } else if (fitMode) {
      const nx = poses[i + 1]
      const f = 0.05 * fs
      const selfOut = (w * (p.scale * ACTIVE_SCALE - 1)) / 2
      const nextOut = nx ? (widths[i + 1] * (nx.scale * ACTIVE_SCALE - 1)) / 2 : 0
      const dx = nx ? (args.rtl ? nx.x - p.x : p.x - nx.x) : 0
      const base = (selfOut + nextOut + dx + f) * u
      const floor = (chaotic ? 0.08 : 0.12) * fs * u
      let d = Math.max(floor, base)
      if (nx) {
        d = Math.max(
          d,
          minGapPx({ w, pose: p, x: p.x }, { w: widths[i + 1], pose: nx, x: nx.x }, fs, Boolean(args.rtl)) + f
        )
      }
      const of = overflowPx(w, fs, p, p.x, p.y)
      if (of.top > reachTop) reachTop = of.top
      if (of.bottom > reachBottom) reachBottom = of.bottom
      margin = d
    } else {
      // 不防重叠时 Folia 只给固定间距
      margin = chaotic ? rand(lineStart, i, 5) * 24 : 0.8 * 16
    }

    totalPx += w + margin
    return {
      t: c.t,
      x: p.x,
      y: p.y,
      scale: p.scale,
      rotate: p.rotate,
      passedRotate: p.passedRotate,
      width: w,
      marginPx: margin,
      align:
        chaotic && rand(lineStart, i, 6) > 0.7
          ? rand(lineStart, i, 7) > 0.5
            ? 'flex-start'
            : 'flex-end'
          : 'auto'
    }
  })

  return {
    words,
    reachTop: Math.ceil(reachTop),
    reachBottom: Math.ceil(reachBottom),
    rowGap: Math.ceil(reachTop + reachBottom),
    totalPx
  }
}

/** 首字符判定书写方向（照 Folia 的 textDirection：阿拉伯 / 希伯来等 → rtl） */
const RTL_SCRIPT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}\p{Script=Yezidi}]/u

export function textDirOf(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (/\p{L}/u.test(ch)) return RTL_SCRIPT.test(ch) ? 'rtl' : 'ltr'
  }
  return 'ltr'
}
