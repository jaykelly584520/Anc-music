import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'
import { artistNames } from '../../../utils'

/**
 * 极光 · 绘光：从顶上打下来的体积光柱 + 幽灵描边歌名 + 暖光尘。
 * 光柱、光边、地面光、两层幽灵字都在这一档自己的目录里，壳不用知道它们存在。
 */
const lumiere: ImmStyleDef = {
  key: 'lumiere',
  label: '绘光',
  lyric: { align: 'center', tracking: 0.04, leading: 1.14, weight: 500, enter: 'rise', sung: 'glow', lineEnter: 'fade' },
  order: 25,
  swatch: STYLE_SWATCH.lumiere,
  dust: ['#ffeccb', '#ffd9a3', '#fff6e8'],
  Deco: ({ track }) => (
    <div className="imm-lumi" aria-hidden="true">
      <div className="lumi-haze" />
      <div className="lumi-core" />
      <div className="lumi-edge e1" />
      <div className="lumi-edge e2" />
      <div className="lumi-floor" />
      <span className="lumi-ghost g-title" data-text={track?.title ?? ''}>
        {track?.title ?? ''}
      </span>
      <span className="lumi-ghost g-artist" data-text={track ? artistNames(track) : ''}>
        {track ? artistNames(track) : ''}
      </span>
    </div>
  )
}
export default lumiere
