import type { ImmSpaceDef } from '../../types'

/**
 * 空：几乎没有房间。
 *
 * 整屏压到接近纯黑，只在正心留一点极弱的光、一条极细的十字线与一道几乎看不见的地平线。
 * 它的作用是「让画面自己说话」—— 颜色最浓的那几档（星云 / 极光 / 花火）放在这里最狠，
 * 而干净的几档（商籁 / 雾笺）放在这里最静。
 */
const voidSpace: ImmSpaceDef = {
  key: 'void',
  label: '空',
  order: 5,
  swatch: 'radial-gradient(80% 60% at 50% 50%, #1a1a20 0%, #08080c 46%, #000 100%)',
  rootClass: 'space-void',
  Shell: () => (
    <>
      <div className="sp-void sp-void-back" aria-hidden="true">
        <div className="sp-void-core" />
        <div className="sp-void-edge" />
      </div>

      <div className="sp-void sp-void-fore" aria-hidden="true">
        <div className="sp-void-cross" />
        <div className="sp-void-floor" />
      </div>
    </>
  )
}

export default voidSpace
