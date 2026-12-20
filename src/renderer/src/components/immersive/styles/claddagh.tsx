import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 群唱：几排竖条并排起伏，像一群人同时开口，暖橙的光从底下托上来。 */
const claddagh: ImmStyleDef = {
  key: 'claddagh',
  label: '群唱',
  lyric: { align: 'center', tracking: 0.1, leading: 1.12, weight: 600, enter: 'scale', sung: 'glow', lineEnter: 'fade', wobble: 0.5 },
  order: 110,
  swatch: STYLE_SWATCH.claddagh,
  dust: ['#ffcea0', '#ff8f5c', '#ffe6c8'],
  Deco: () => (
    <div className="imm-st imm-st-claddagh" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default claddagh
