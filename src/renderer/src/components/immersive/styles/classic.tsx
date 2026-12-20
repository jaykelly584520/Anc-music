import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/**
 * 流光（classic）—— Folia `Visualizer-DGB1Ki1Y.js` 的通用档，key 与 Folia 注册表逐字相同（`classic`）。
 *
 * 排字已经由 `folia/styles/Default.tsx` 同构接管（flex-wrap 一行、逐词姿态、
 * 呼吸浮动、avoidOverlap 净距），所以这里的 Deco 只留一个空壳：
 * 旧参数化路径不该再往这档画任何装饰（尤其不能画同心圆环）。
 */
const classic: ImmStyleDef = {
  key: 'classic',
  label: '流光',
  lyric: { align: 'center', tracking: 0.01, leading: 1.18, weight: 400, enter: 'fade', sung: 'color' },
  order: 5,
  swatch: STYLE_SWATCH.classic,
  dust: ['#ffffff', '#cfd8ff', '#f2f2f2'],
  Deco: () => <div className="imm-st imm-st-classic" aria-hidden="true" />
}
export default classic
