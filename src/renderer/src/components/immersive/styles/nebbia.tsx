import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 雾笼：起雾玻璃 + 窗外灯散 + 三层雨丝，光尘也改成往下落 */
const nebbia: ImmStyleDef = {
  key: 'nebbia',
  label: '雾笺',
  lyric: { align: 'center', tracking: 0.14, leading: 1.3, weight: 300, enter: 'blur', sung: 'light', lineEnter: 'blur', subOpacity: 0.72, wobble: 0.3 },
  order: 29,
  swatch: STYLE_SWATCH.nebbia,
  dust: ['#b9dcff', '#ffd9a0', '#dceeff'],
  dustFall: true,
  Deco: () => (
    <div className="imm-rain" aria-hidden="true">
      <div className="rain-sheet" />
      <div className="rain b1" />
      <div className="rain b2" />
      <div className="rain b3" />
      <div className="glass-fog" />
    </div>
  )
}
export default nebbia
