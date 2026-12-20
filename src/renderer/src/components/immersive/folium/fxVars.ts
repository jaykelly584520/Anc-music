/**
 * 把档参数翻译成装饰层的 CSS 变量（v2.10.92）
 *
 * 上一版把每个参数都写成了 `--fp-*`，但只有绘光那 3 项被样式表消费 —— 其余档的
 * 参数在面板上能动、值也真落盘，画面上却看不出来。这一层补的就是那段：
 * 用一套共享的原子装饰件（网格 / 光晕 / 尘点 / 边框 / 暗场），把各档语义相近的
 * 参数翻译成 `--fx-*`，再由样式表消费。
 *
 * 为什么用共享件而不是每档一张画：Folia 是 17 档各写一套 chunk，总量 700+ KB；
 * Anc 走「同一套原子件 + 变量驱动」，加档不再复制代码，4K 全屏也只是一层
 * background-image，不掉帧。参数语义跨档相同就合并，不同就各取各的键。
 */
import type { FoliumValues } from './param'

const num = (v: FoliumValues, keys: string[]): number | null => {
  for (const k of keys) {
    const x = v[k]
    if (typeof x === 'number' && Number.isFinite(x)) return x
  }
  return null
}

const on = (v: FoliumValues, keys: string[]): boolean => keys.some((k) => v[k] === true)

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))

/** 有任一这个键就说明这一档确实提供这项能力；没有则整层不出现 */
const has = (v: FoliumValues, keys: string[]): boolean => keys.some((k) => k in v)

export function fxVars(v: FoliumValues): Record<string, string> {
  /* 1. 网格 / 引导线 / 几何骨架：Folia 各档叫法不同，语义一样 */
  const gridKeys = [
    'showGuideLines',
    'showGuide',
    'showFixedGeo',
    'showBackgroundMg',
    'showBlocks',
    'showDecor',
    'showCornerMarks',
    'showAxisLine',
    'showGiantDecorativeText'
  ]
  const gridOn = has(v, gridKeys) ? (on(v, gridKeys) ? 1 : 0) : 0
  // 网格疏密跟着 MG 密度走：mgDensity(0–2) → 3–13 列，没有这个键的档用 8 列
  const mgRaw = num(v, ['mgDensity'])
  const gridCols = clamp(mgRaw === null ? 8 : 3 + mgRaw * 5, 3, 20)

  /* 2. 尘点 / 粒子：密度参数换算成背景 tile 尺寸（越小越密） */
  const densKeys = [
    'particleDensity',
    'moteAmount',
    'sparkAmount',
    'particleAmount',
    'ambient',
    'particleScale'
  ]
  const densRaw = num(v, densKeys) ?? 0
  // particleDensity 是 48–768 的绝对颗数，其余是 0–2 的倍率，先归一
  const dens = clamp(densRaw > 8 ? densRaw / 420 : densRaw, 0, 2)
  const moteKeys = ['showParticles', 'showBackgroundDecor', 'showFixedGeo', 'particleGlowEnabled', 'soulEnabled']
  const moteOn = has(v, moteKeys) ? (on(v, moteKeys) ? 1 : 0) : 0

  /* 3. 光晕 / 泛光 */
  const glowRaw =
    num(v, ['glowIntensity', 'bloom', 'textBloom', 'glow', 'lightIntensity', 'chorusBloom', 'soulIntensity']) ?? 0
  const glowEn = has(v, ['glowEnabled', 'particleGlowEnabled']) ? (on(v, ['glowEnabled', 'particleGlowEnabled']) ? 1 : 0) : 1
  const glow = clamp(glowRaw, 0, 2) * glowEn * 0.42

  /* 4. 边框 / 画框 */
  const frameMode = v.outerFrameMode
  const frameOn = on(v, ['overlayFrame', 'lineArt', 'showAxisLine'])
  const frameOp = frameMode === 'none' || frameMode === undefined ? (frameOn ? 1 : 0) : 1

  /* 5. 暗场：压暗底色，让字浮起来 */
  const washRaw = num(v, ['darkField', 'sky', 'unlitOpacity', 'blockOpacity'])
  const wash = washRaw === null ? 0 : clamp(washRaw, 0, 1) * 0.55

  /* 6. 运动速度：Folia 用 cameraSpeed / motionAmount / motionSpeed 这类，值越大越快 */
  const speedRaw = num(v, ['cameraSpeed', 'motionAmount', 'motionSpeed', 'riseSpeed', 'spin', 'decay', 'cameraIntensity', 'glyphMotion', 'typographyMotion', 'depthPan', 'audioReactivity'])
  const speed = speedRaw === null ? 1 : clamp(speedRaw === 0 ? 1 : speedRaw, 0.4, 2.4)

  /* 7. 纯净模式：只要字，装饰全关 */
  const bare = on(v, ['textOnly', 'showOnlyText'])

  const all = bare ? 0 : 1

  /**
   * 8. 动感效果（v2.10.168）
   *
   * 面板上这一组在 Folia 里是独立的「智能节拍」子系统（效果 id 形如
   * sonnet.lensTear / machi.neonPulse），每条 {on, strength, parts}。
   * 这里把它们合成一组幅度变量，方便以后接上节拍分析时直接消费；
   * Anc 目前没有节拍层，所以 --fx-bk 恒 0，画面上不会有假动作。
   */
  const beatAmt = (onKey: string, amountKey: string, gain: number): number => {
    if (v[onKey] !== true) return 0
    const i = typeof v[amountKey] === 'number' ? v[amountKey] : 1
    return clamp(i, 0, 2) * gain
  }
  // 推镜：花火的随拍推镜、商籁的推镜裂光
  const beatPush = Math.max(
    beatAmt('beat_beatPulse_on', 'beat_beatPulse_strength', 0.05),
    beatAmt('beat_lensTear_on', 'beat_lensTear_strength', 0.035)
  )
  // 发光：霓虹随拍、推镜裂光合成的持续亮度起伏
  const beatGlow = Math.max(
    beatAmt('beat_neonPulse_on', 'beat_neonPulse_strength', 0.55),
    beatAmt('beat_lensTear_on', 'beat_lensTear_strength', 0.4)
  )
  // 三条各有独立通道，别混进同一层，否则不同档看起来一样
  const beatBurst = beatAmt('beat_beatBursts_on', 'beat_beatBursts_strength', 1)
  const beatFlash = beatAmt('beat_screenFlash_on', 'beat_screenFlash_strength', 1)
  // 墨染 / 涟漪 / 鼓面
  const beatInk = beatAmt('beat_inkFlash_on', 'beat_inkFlash_strength', 2.4)
  const beatRipple = Math.max(
    beatAmt('beat_drumRipple_on', 'beat_drumRipple_strength', 1),
    beatAmt('beat_ripple_on', 'beat_ripple_strength', 1)
  )
  const beatTilt = beatAmt('beat_drumhead_on', 'beat_drumhead_strength', 1.6)
  // 雾笺：疏雨轻车管雨/颠簸，舞潮踏拍管水母/水草/气泡/聚光灯
  const beatRain = beatAmt('beat_drizzleRide_on', 'beat_drizzleRide_parts_drizzle', 1)
  const beatBump = beatAmt('beat_drizzleRide_on', 'beat_drizzleRide_parts_bump', 1)
  const tideAmt = (key: string): number => {
    if (v.beat_aquaBeat_on !== true) return 0
    const x = v[key]
    return typeof x === 'number' ? clamp(x, 0, 2) : 0
  }
  const beatJelly = tideAmt('beat_aquaBeat_parts_jelly')
  const beatWeed = tideAmt('beat_aquaBeat_parts_weed')
  const beatBubble = tideAmt('beat_aquaBeat_parts_bubble')
  const beatSpot = tideAmt('beat_aquaBeat_parts_spot')

  return {
    '--fx-all': String(all),
    '--fx-grid-op': String(gridOn * 0.5 * all),
    '--fx-grid-size': `${(100 / gridCols).toFixed(2)}%`,
    '--fx-density': String(clamp(1 + dens, 1, 2.6)),
    '--fx-mote-op': String(moteOn * clamp(0.18 + dens * 0.22, 0, 0.62) * all),
    '--fx-glow-op': String(glow * all),
    '--fx-frame-op': String(frameOp * 0.9 * all),
    '--fx-wash-op': String(wash * all),
    '--fx-speed': String(speed),
    /* 动感效果的拍点幅度（0 = 该档没开这一项，样式表里 0 就是完全不动） */
    '--fx-beat-push': String(beatPush * all),
    '--fx-beat-glow': String(beatGlow * all),
    '--fx-beat-burst': String(beatBurst * all),
    '--fx-beat-flash': String(beatFlash * all),
    '--fx-beat-ink': String(beatInk * all),
    '--fx-beat-ripple': String(beatRipple * all),
    '--fx-beat-tilt': String(beatTilt * all),
    '--fx-beat-rain': String(beatRain * all),
    '--fx-beat-bump': String(beatBump * all),
    '--fx-beat-jelly': String(beatJelly * all),
    '--fx-beat-weed': String(beatWeed * all),
    '--fx-beat-bubble': String(beatBubble * all),
    '--fx-beat-spot': String(beatSpot * all)
  }
}
