import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'

/** 时计：钟摆的弧从底部荡上来，刻度一圈一圈，时间被拉成一条摆线。 */
const pendolo: ImmStyleDef = {
  key: 'pendolo',
  label: '时计',
  lyric: { align: 'left', tracking: 0.02, leading: 1.18, enter: 'fade', sung: 'span', lineEnter: 'slide', wobble: 0.2 },
  order: 100,
  swatch: STYLE_SWATCH.pendolo,
  dust: ['#ffecc4', '#e0b070', '#fff6dd'],
  Deco: () => (
    <div className="imm-st imm-st-pendolo" aria-hidden="true">
      {/* 摆线弧（v2.10.92）：SVG 上半圆 + dash 截段
       * 半径 arcRadius → 圆的大小；张角 arcAngleDeg → dash 长度；tiltDeg → 整弧倾斜；
       * wheelCenterX → 轮心横移。全部由本档参数直驱，不是贴图。 */}
      <svg className="pen-arc" viewBox="0 0 1000 1000" aria-hidden="true">
        <circle cx="500" cy="1000" r="500" />
      </svg>
      <svg className="pen-arc pen-arc-in" viewBox="0 0 1000 1000" aria-hidden="true">
        <circle cx="500" cy="1000" r="500" />
      </svg>
      <b />
      <i />
      <u />
    </div>
  )
}
export default pendolo
