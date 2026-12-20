import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 莫奈：几团蓝绿紫的色斑叠在一起，边缘化得很软，睡莲池那种湿光。 */
const monet: ImmStyleDef = {
  key: 'monet',
  label: '莫奈',
  lyric: { align: 'center', tracking: 0.05, leading: 1.2, weight: 500, enter: 'blur', sung: 'glow', lineEnter: 'fade', wobble: 0.35 },
  order: 90,
  swatch: STYLE_SWATCH.monet,
  dust: ['#8fb0dc', '#96c4a0', '#b28cc4'],
  Deco: () => (
    <div className="imm-st imm-st-monet" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default monet
