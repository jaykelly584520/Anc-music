import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 商籁：米色纸感，一颗星芒 + 右缘竖排小字，只留版式不画框 */
const sonnet: ImmStyleDef = {
  key: 'sonnet',
  label: '商籁',
  lyric: { align: 'center', tracking: 0.02, leading: 1.36, weight: 400, enter: 'fade', sung: 'light', lineEnter: 'fade', wobble: 0 },
  order: 10,
  swatch: STYLE_SWATCH.sonnet,
  dust: ['#f4efe2', '#fbf7ec', '#e6dcc6'],
  /** 右缘竖排：逐词抖动会把竖排撑散，所以这一档走整行路径 */
  vertical: true,
  Deco: () => (
    <div className="imm-geo" aria-hidden="true">
      <div className="geo-star" />
      <span className="geo-caption">[THEME] ANC-MUSIC</span>
    </div>
  )
}
export default sonnet
