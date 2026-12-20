import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 云阶：一层层往上收的台阶，每级边缘挂一层薄光，像合唱声部逐层抬起。 */
const cappella: ImmStyleDef = {
  key: 'cappella',
  label: '云阶',
  lyric: { align: 'left', tracking: 0.05, leading: 1.28, enter: 'rise', sung: 'light', lineEnter: 'slide', wobble: 0.25 },
  order: 50,
  swatch: STYLE_SWATCH.cappella,
  dust: ['#cfe4ff', '#8fb6ff', '#e8f4ff'],
  Deco: () => (
    <div className="imm-st imm-st-cappella" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default cappella
