import { usePlayer } from '../../../store'
import { readAudioBands } from '../../../analyser'
import { beatPulse } from '../../../beat/analysis'

/**
 * 智能节拍驱动（v2.10.169）
 *
 * 把拍点每帧写进根节点的 CSS 变量，让 `--fx-beat-*` 那组变量从「变量位」
 * 变成真的画面动作。两层信号取较大值：
 *
 *  - 离线层：`beat.analysis.ts` 算出的整曲拍点表 → `beatPulse`
 *    （准，能区分底鼓/踩镲，安静段落不出拍）
 *  - 实时层：`analyser.ts` 的频谱能量 → 底鼓上升沿
 *    （在线歌拿不到整曲音频、离线表算失败时兜底，保证「有音乐就有拍」）
 *
 * 不经过 React：只写 style 的自定义属性，不触发重渲染；值量化到 0.01
 * 且与上一帧相同就跳过写入，曲子安静时几乎零开销。
 */
export function attachBeatDriver(root: HTMLElement): () => void {
  let raf = 0
  let lastBk = -1
  let lastLo = -1
  let lastHi = -1

  /* 实时层：底鼓上升沿检测 */
  let prevBass = 0
  let live = 0
  let liveLo = 0
  let liveHi = 0

  const tick = (): void => {
    raf = requestAnimationFrame(tick)

    const playing = usePlayer.getState().playing
    if (playing) {
      const bands = readAudioBands()
      const bass = bands.bass / 255
      const treble = bands.treble / 255
      const rise = bass - prevBass
      /* 明显抬升才算一拍，避免持续噪声一直顶着 */
      if (rise > 0.1) {
        live = Math.min(1, rise * 2.4)
        liveLo = Math.min(1, bass * 1.4)
        liveHi = Math.min(1, treble * 1.6)
      }
      prevBass = bass
      live *= 0.9
    } else {
      prevBass = 0
      live *= 0.9
    }

    const bk = Math.max(beatPulse.value, live)
    const q = Math.round(bk * 100) / 100
    if (q !== lastBk) {
      lastBk = q
      root.style.setProperty('--fx-bk', String(q))
    }
    /* 频带侧重：离线表有值时用它，否则用实时层的底鼓/踩镲 */
    const lo = Math.round((beatPulse.value >= live ? beatPulse.lo : liveLo) * 100) / 100
    if (lo !== lastLo) {
      lastLo = lo
      root.style.setProperty('--fx-bk-lo', String(lo))
    }
    const hi = Math.round((beatPulse.value >= live ? beatPulse.hi : liveHi) * 100) / 100
    if (hi !== lastHi) {
      lastHi = hi
      root.style.setProperty('--fx-bk-hi', String(hi))
    }
  }

  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}
