import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 倾诉：一列一列细密的横线，像信纸上的字行，暖棕底把人往里收。 */
const partita: ImmStyleDef = {
  key: 'partita',
  label: '倾诉',
  lyric: { align: 'left', tracking: 0.005, leading: 1.42, weight: 400, enter: 'fade', sung: 'span', lineEnter: 'fade', wobble: 0.08 },
  order: 70,
  swatch: STYLE_SWATCH.partita,
  dust: ['#f0dfbc', '#c9a978', '#8c7048'],
  Deco: () => (
    <div className="imm-st imm-st-partita" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default partita
