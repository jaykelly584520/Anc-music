import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 町景：一条夜街。窗格一排排亮着，地面积水把招牌光摊成横条。 */
const machi: ImmStyleDef = {
  key: 'machi',
  label: '町景',
  lyric: { align: 'left', tracking: 0.015, leading: 1.18, enter: 'wipe', sung: 'color', lineEnter: 'slide', wobble: 0.2 },
  order: 27,
  swatch: STYLE_SWATCH.machi,
  dust: ['#ffd68c', '#ff9a5c', '#7fd6ff'],
  Deco: () => (
    <div className="imm-st imm-st-machi" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default machi
