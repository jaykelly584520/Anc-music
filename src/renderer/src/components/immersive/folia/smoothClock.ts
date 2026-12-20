/**
 * 平滑时钟（给 Folia runtime 的 `currentTime.get()` 用）。
 *
 * 为什么需要：Folia 的每个 Visualizer runtime 都在 **每一帧** 读 `options.currentTime.get()`
 * 来推进字级高亮、光带和逐字姿态。而 Anc 状态里的 `currentTime` 来自 audio 的 `timeupdate`，
 * 实测约 **4Hz**。直接把 4Hz 的值喂给 runtime，效果是：60fps 下连续 15 帧时间不动、
 * 然后突然跳一个字，所有依赖时间的特效都变成 250ms 一跳的台阶。
 *
 * v2.10.199 改口径：**直接锚在音频时钟上**（`audio.currentTime`）。
 * 以前是「拿 4Hz 的旧值 + `performance.now()` 插值」，那两个毛病一直在：
 *   1) seek / 暂停 / 换曲后要等下一次 timeupdate 才知道时间跳了，这最多 250ms 里
 *      字还在旧位置往前走 —— 用户感知就是「某些样式歌词时间对不上」；
 *   2) 墙钟（performance.now）和音频时基不是同一个钟，掉帧、音频设备抖动、
 *      倍速播放都会累积偏差，几分钟就偏出半句。
 * 音频时钟每帧读一次是纯取值、不触发重排，是精确的。
 * 只有在「音频没在推进」（暂停 / 演示模式没有真实音源）时才退回调用方给的值。
 */
import { liveAudioPlaying, liveAudioTime } from '../../../store'
import { playbackTime } from '../lyricPlayback'

export interface SmoothClock {
  get: () => number
}

export function createSmoothClock(source: () => number, isPaused: () => boolean): SmoothClock {
  return {
    get(): number {
      /* 有真实音频在播就以音频时钟为准；暂停时用调用方给的（可能是 seek 后的挂起位置） */
      return playbackTime(source(), !isPaused() && liveAudioPlaying() ? liveAudioTime() : undefined)
    }
  }
}
