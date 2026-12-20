import type { ImmSpaceDef } from '../types'

/**
 * 关：没有房间。内容照旧铺满整屏（v2.10.76 的样子）。
 * 它是这一维的原点 —— 图二的第一格，切回它就等于「不要房间，只要画面」。
 */
const flat: ImmSpaceDef = {
  key: 'flat',
  label: '关',
  order: 0,
  swatch: 'radial-gradient(120% 90% at 20% 0%, #2a2a34 0%, #101018 58%, #05050a 100%)'
}

export default flat
