import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 浮名：一缕青烟从底部升起，越往上越淡，名字浮在烟里。 */
const fume: ImmStyleDef = {
  key: 'fume',
  label: '浮名',
  lyric: { align: 'center', tracking: 0.16, leading: 1.34, weight: 300, enter: 'blur', sung: 'light', lineEnter: 'blur', subOpacity: 0.6, wobble: 0.35 },
  order: 60,
  swatch: STYLE_SWATCH.fume,
  dust: ['#c9d8cf', '#8fa89b', '#e6efe8'],
  Deco: () => (
    <div className="imm-st imm-st-fume" aria-hidden="true">
      <b />
      <i />
      <u />
    </div>
  )
}
export default fume
