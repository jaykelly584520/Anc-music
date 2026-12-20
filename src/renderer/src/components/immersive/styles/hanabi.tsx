import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 花火：两块斜切色块 + 底部升腾的光，暖色最浓的一档 */
const hanabi: ImmStyleDef = {
  key: 'hanabi',
  label: '花火',
  lyric: { align: 'center', tracking: 0.06, scale: 1.06, leading: 1.1, enter: 'scale', sung: 'glow', lineEnter: 'blur' },
  order: 26,
  swatch: STYLE_SWATCH.hanabi,
  dust: ['#ffe9a8', '#ff8a5c', '#7ef0ff'],
  Deco: () => (
    <div className="imm-hanabi" aria-hidden="true">
      <div className="hb-block b1" />
      <div className="hb-block b2" />
      <div className="hb-rise" />
    </div>
  )
}
export default hanabi
