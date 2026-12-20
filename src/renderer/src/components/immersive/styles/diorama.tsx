import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 心象：深蓝紫雾团，靠 CSS 的径向渐变撑场面，只加一层光尘 */
const diorama: ImmStyleDef = {
  key: 'diorama',
  label: '心象',
  lyric: { align: 'center', tracking: 0.03, leading: 1.16, enter: 'scale', sung: 'color', lineEnter: 'blur', wobble: 0.45 },
  order: 40,
  swatch: STYLE_SWATCH.diorama,
  dust: ['#8b5cf6', '#4da3ff', '#c084fc']
}
export default diorama
