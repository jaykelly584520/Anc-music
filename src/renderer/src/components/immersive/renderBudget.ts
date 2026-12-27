/** Transient workload only. These levels never replace saved style settings. */
export type RenderLevel = 0 | 1 | 2 | 3
export type RenderScale = .5 | .75 | 1 | 1.5 | 2
export type RequestedScale = 'hd' | RenderScale
export const LEVEL_LABELS = ['完整效果', '精简装饰', '减轻渲染', '流畅优先'] as const

// The preview lays out text on a virtual stage and scales it down in CSS.
// Round UP to a supported shader resolution so we still cover every visible pixel.
export type PreviewScale = .5 | .75 | 1
export function previewRenderScale(zoom: number): PreviewScale {
  if (!(zoom > 0)) return 1
  return zoom <= .5 ? .5 : zoom <= .75 ? .75 : 1
}

/** Avoid making a 4K display draw an 8K framebuffer by default. This input is
 * the physical pixel count, including Windows scaling and Electron zoom. */
export function hdScale(width: number, height: number, dpr: number): RenderScale {
  const pixels = width * height * dpr * dpr
  if (!Number.isFinite(pixels) || pixels <= 0) return 1
  return pixels * 2.25 <= 9_000_000 && dpr <= 2 ? 1.5 : 1
}

export function limitedScale(requested: RenderScale, level: RenderLevel): RenderScale {
  if (level >= 3 && requested > .75) return .75
  return level >= 2 && requested > 1 ? 1 : requested
}

/** Frame times from the visible player only. Average across two slow windows,
 * require longer sustained headroom to recover, back off after a failed recovery.
 * A long single stall, loading, dragging, hiding and seeks start a fresh window. */
export function createFrameBudget(initialLevel: RenderLevel = 0) {
  let level = initialLevel
  let prev = -1
  let resumeAt = 0
  let start = -1
  let frames = 0
  let slow = 0
  let pressure = 0
  let smooth = 0
  let lastRecovery = -Infinity
  let recoveryGoal = 10
  let fps = 0

  function reset(now: number, grace = 1600) {
    resumeAt = now + grace
    start = prev = -1
    frames = slow = pressure = smooth = 0
    fps = 0
  }

  function frame(now: number) {
    if (!Number.isFinite(now) || now < resumeAt) return level
    if (prev < 0) { prev = start = now; return level }
    const dt = now - prev
    prev = now
    if (dt <= 0) return level
    if (dt > 750) { reset(now, 600); return level }
    if (dt >= 29) slow++
    frames++
    const elapsed = now - start
    if (elapsed < 1200) return level
    fps = Math.round(1000 * frames / elapsed)
    const drops = slow / frames
    // One hitch can't step the detail down. Measurements must agree for ~2.4 s.
    const loaded = fps < 45 || drops > .21
    const stable = fps >= 54 && drops < .055
    pressure = loaded ? pressure + 1 : 0
    smooth = stable ? smooth + 1 : 0
    frames = slow = 0
    start = now
    if (pressure >= 2 && level < 3) {
      if (now - lastRecovery < 10_000) recoveryGoal = Math.min(60, recoveryGoal * 2)
      level = (level + 1) as RenderLevel
      reset(now, 2100)
    } else if (level > 0 && smooth >= recoveryGoal) {
      level = (level - 1) as RenderLevel
      lastRecovery = now
      reset(now, 2300)
    } else if (level === 0 && smooth > 20) recoveryGoal = 10
    return level
  }
  return { frame, reset, get fps() { return fps }, get level() { return level } }
}
