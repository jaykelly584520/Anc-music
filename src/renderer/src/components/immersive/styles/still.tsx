import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 静止：近乎全黑，只留一点灰的中心，什么都不动 —— 让字自己待着。 */
const still: ImmStyleDef = {
  key: 'still',
  label: '静止',
  lyric: { align: 'center', tracking: 0.02, leading: 1.24, weight: 300, enter: 'none', sung: 'light', lineEnter: 'none', wobble: 0 },
  order: 130,
  swatch: STYLE_SWATCH.still,
  dust: ['#b8bec9', '#8a8f98', '#d8dce4'],
  Deco: () => (
    <div className="imm-st imm-st-still" aria-hidden="true">
      <b />
      <i />
    </div>
  )
}
export default still
