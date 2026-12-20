/**
 * 全屏歌词特效的渲染倍率（对齐 Folia 的 `lyricRenderQuality.scale`）。
 *
 * **这里曾经返回 0.6，理由是"1:1 渲染帧率只有 39–53"。那个结论是错的** ——
 * 当时的 bench 脚本每 200ms 把 currentTime 加 4.2 秒（每 200ms 强制跳一整行歌词），
 * 每次跳行都重建 scene，在 180 帧窗口里凭空造出约 12% 的长帧；同时测试窗口不在前台，
 * Chromium 对遮挡窗口做了 rAF 节流。两个缺陷叠加，把所有档的基线都压低了 8 帧以上。
 *
 * 修掉这两点后再测（2560×1440@1.5、RTX 4070、窗口前台、currentTime 连续推进、逐字时间戳）：
 *   倍率 0.6 → canvas 2304×1296（2.99MP）：lumiere 57.4 / hanabi 59.7 / machi 54.2
 *                                          nebbia 60 / sonnet 60 / tempera 60
 *   倍率 1.0 → canvas 3840×2160（8.30MP）：lumiere 56.8 / hanabi 59.0 / machi 51.4
 *                                          nebbia 59.7 / sonnet 59.7 / tempera 59.7
 * 像素量涨 2.77 倍而帧率基本不动，所以默认按物理像素 1:1 出图，与 Folia 一致。
 * （Folia 绘光档实测 canvas 3846×2015，即物理 1:1。）
 *
 * 面板「歌词画布分辨率」改的就是这个倍数：数值来自 paramStore 的
 * `visualizer:<mode>.lyricCanvasResolution`（auto/1/1.5/2），由 Immersive 写进来。
 */
let currentScale = 1
const scaleListeners = new Set<() => void>()

/** 面板改了「歌词画布分辨率」后由 Immersive 推进来；1 / 1.5 / 2 */
export function setFxRenderScale(scale: number): void {
  if (!Number.isFinite(scale) || scale <= 0) return
  const next = Math.min(2, Math.max(0.5, scale))
  if (next === currentScale) return
  currentScale = next
  for (const fn of scaleListeners) {
    try {
      fn()
    } catch {
      /* 单个订阅者出错不影响其它档 */
    }
  }
}

/** 自建 canvas 的档（浮名 / 时计）订阅它，倍率一变就按新像素密度重设画布 */
export function subscribeFxScale(cb: () => void): () => void {
  scaleListeners.add(cb)
  return () => scaleListeners.delete(cb)
}

export function fxRenderScale(): number {
  return currentScale
}

/**
 * 特效档的内部渲染质量（对齐 Folia 的 `tuning.renderQuality`）。
 *
 * Folia 的 Pixi runtime 质量表：full = graphicsScale 1 / fog 6 octaves，
 * balanced = 0.7 / 4 octaves，low = 0.5 / 3 octaves。Folia 出厂就是 **full**。
 * 这里曾经在 4K 全屏时降到 balanced 来换帧率，同样基于被污染的帧率基线；
 * 现在统一回到 full，保证几何精度与雾层细节与 Folia 一致。
 */
export function fxRenderQuality(): 'full' | 'balanced' {
  return 'full'
}
