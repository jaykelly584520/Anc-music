/**
 * v2.11.0：均衡器的「设置 → 音频图」小总线。
 *
 * 为什么要单独一层：analyser.ts 已经 import 了 store（读 audio / bindFadeGain），
 * 如果 store 再反向 import analyser 就成了循环依赖，模块初始化顺序不受控。
 * 这里只做值暂存 + 回调注册，两边都只依赖它：
 * - store：pushEq(on, bands)  —— 用户改设置时推一把
 * - analyser：registerEq(fn)  —— 音频图建好（或模块加载）时注册，并立刻补放最近一次值
 */

type EqApply = (on: boolean, bands: number[]) => void

const FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
let wantOn = false
let wantBands: number[] = [...FLAT]
let apply: EqApply | null = null

export function pushEq(on: boolean, bands?: number[]): void {
  wantOn = on === true
  if (Array.isArray(bands) && bands.length >= 10) wantBands = bands.slice(0, 10).map((v) => Number(v) || 0)
  apply?.(wantOn, wantBands)
}

export function registerEq(fn: EqApply): void {
  apply = fn
  fn(wantOn, wantBands)
}

export function currentEq(): { on: boolean; bands: number[] } {
  return { on: wantOn, bands: [...wantBands] }
}
