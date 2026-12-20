import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 网点：半调印刷，纸底 + 网点屏 + 一道斜切色带 */
const tempera: ImmStyleDef = {
  key: 'tempera',
  label: '凝彩',
  lyric: { align: 'left', tracking: 0.005, leading: 1.16, weight: 600, enter: 'wipe', sung: 'span', lineEnter: 'slide', wobble: 0.12 },
  order: 20,
  swatch: STYLE_SWATCH.tempera,
  dust: ['#3b3226', '#6b5a3e', '#8c7650'],
  Deco: () => (
    <div className="imm-halftone" aria-hidden="true">
      <div className="ht-paper" />
      <div className="ht-dots" />
      <div className="ht-slash" />
    </div>
  )
}
export default tempera
