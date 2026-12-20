// The editor and the live stage must agree. Apply these starting values only when a
// style has not been customized, or when the listener explicitly restores defaults.
const startingValues = {
  sonnet: { cameraIntensity: .84, typographyMotion: .87, mgDensity: .76 },
  tempera: { cameraIntensity: .82, glyphMotion: .86, depthOfField: .62,
    glyphDepth: .74, glyphSettleStretch: .34, postProcessGrain: .13, postProcessLensDistortion: .18 },
  lumiere: { lightIntensity: .91, audioResponse: .83, fogDensity: .78, textBloom: .5,
    bloom: .82, unlitOpacity: .38, windowNeighbors: 1, echo: .75 },
  hanabi: { glow: .73, bloom: .66, chorusBloom: .91, textMotion: .89, ornamentAmount: .84 },
  machi: { focus: 'lyrics', tiltShift: .14, dof: .78 },
  nebbia: { jitter: .34, warp: .36, hold: .65, refog: 2.55, writeSpeed: 1.18, strokeWidth: .085, spot: .33 },
  metaphor: { cameraMotion: .74, grain: .59, halftone: .78, flow: .87 },
  cadenza: { fontScale: 1.06, glowIntensity: .54, motionAmount: .87, widthRatio: .76 },
  partita: { staggerMin: 15, staggerMax: 71, avoidOverlap: true },
  fume: { backgroundObjectOpacity: .33, heroScale: .88, glowIntensity: .62, textHoldRatio: .82 },
  tilt: { splitProbability: .59, tiltStyleProbability: .27 },
  claddagh: { ellipseTiltDeg: 34, focusScaleRatio: .6, letterSpacingOffset: 1 },
  monet: { fontScale: 1.12 },
  pendolo: { activeScale: 1.34, tickSnappiness: 2.4, arcAngleDeg: 92 },
  diorama: { glowIntensity: .58, soulIntensity: .48, motionAmount: .74, particleGlowIntensity: .46 },
  still: { lead: 1, neighbor: .9, distance: .82, translation: .93 }
}

export function withReadingDefaults(mode, adapter) {
  const overrides = startingValues[mode]
  if (!overrides) return adapter
  const defaults = { ...adapter.defaults }
  for (const [key, value] of Object.entries(overrides)) {
    if (Object.hasOwn(defaults, key)) defaults[key] = value
  }
  return { ...adapter, defaults }
}

// Some effects use a camera and cannot wrap a long verse. Scale a whole song once,
// never in the middle of a move. Other stages already measure and wrap their own text.
export function stageTypeScale(mode, lines) {
  if (mode === 'cappella') return 1.1
  if (!['metaphor','sonnet','tempera','claddagh','fume','partita','classic','tilt'].includes(mode)) return 1
  const spans = lines.map(l => {
    const s = l.text.trim()
    const wide = s.match(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0
    return wide + (s.length - wide) * .54
  }).sort((a,b) => a-b)
  const length = spans[Math.floor(spans.length * .87)] || 0
  const dense = Math.min(1, Math.max(0, (length - 13) / 16))
  switch (mode) {
    case 'metaphor': return .9 - .14 * dense
    case 'tempera': return .95 - .11 * dense
    case 'sonnet': return .94 - .12 * dense
    case 'fume': return .99 - .14 * dense
    default: return 1 - .09 * dense
  }
}


// The quick dial is a multiplier on the style's own editable controls. Never write
// these derived numbers back: an adjustment or a quality change must not accumulate.
const response = {
  sonnet:   { cameraIntensity:[0,2], typographyMotion:[0,2], mgDensity:[0,2] },
  tempera:  { cameraIntensity:[0,2], glyphMotion:[0,2] },
  lumiere:  { audioResponse:[0,2], lightIntensity:[.3,2] },
  hanabi:   { textMotion:[0,2], spin:[0,2], sparkAmount:[0,2] },
  machi:    { motionSpeed:[.25,3] },
  nebbia:   { warp:[0,1.5], dewGlint:[0,2] },
  metaphor: { cameraMotion:[0,2] },
  cadenza:  { motionAmount:[0,1.6], glowIntensity:[0,1.5] },
  fume:     { glowIntensity:[0,1.8] },
  diorama:  { motionAmount:[.4,1.6], glowIntensity:[.1,1.5] },
  classic:  { breathingFloatMultiplier:[0,2] }
}

export function applyIntensity(mode, value, intensity) {
  if (intensity === 1 || !response[mode] || !Number.isFinite(intensity)) return value
  const result = { ...value }
  // Leave headroom for the native calm / normal / chaotic motion profiles.
  const amount = Math.sqrt(Math.max(.4, Math.min(2, intensity)))
  for (const [key, [min,max]] of Object.entries(response[mode])) {
    if (Number.isFinite(value[key])) result[key] = Math.max(min, Math.min(max, value[key] * amount))
  }
  return result
}
