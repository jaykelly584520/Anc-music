import type { ImmSpaceDef } from '../../types'

/**
 * 沉浸：把房间收掉，只留光。
 *
 * 与 flat 的区别不在「有没有装饰」，而在「内容浮不浮」：
 * 四周压到近黑（暗角），顶部一束很宽的柔光打下来，底部一层薄雾托住内容，
 * 地平线只留一条极细的亮线 —— 于是同一档样式在这里会比铺满更「深」，主体更亮。
 */
const zen: ImmSpaceDef = {
  key: 'zen',
  label: '沉浸',
  order: 2,
  swatch: 'radial-gradient(120% 86% at 50% -10%, #2b2b36 0%, #0e0e14 52%, #020204 100%)',
  rootClass: 'space-zen',
  Shell: () => (
    <>
      {/* 内容之下：光与雾 */}
      <div className="sp-zen sp-zen-back" aria-hidden="true">
        <div className="sp-zen-glow" />
        <div className="sp-zen-floor" />
        <div className="sp-zen-vignette" />
      </div>

      {/* 内容之上：只留一条地平线，别的一概不要 */}
      <div className="sp-zen sp-zen-fore" aria-hidden="true">
        <div className="sp-zen-horizon" />
      </div>
    </>
  )
}

export default zen
