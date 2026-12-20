import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 镜台：紫粉棱带，三块斜切色光交叉，配色比星云更艳 */
const tilt: ImmStyleDef = {
  key: 'tilt',
  label: '镜台',
  lyric: { align: 'right', tracking: 0.03, leading: 1.16, enter: 'rise', sung: 'color', lineEnter: 'slide', wobble: 0.3 },
  order: 120,
  swatch: STYLE_SWATCH.tilt,
  dust: ['#ff5f9e', '#8b5cf6', '#4da3ff']
}
export default tilt
