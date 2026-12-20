/**
 * 参数驱动的原子装饰层（v2.10.92）
 *
 * 五个层，全部由 `--fx-*` 变量控制，不接 props、不认识档位：
 *   网格（引导线 / 几何骨架） · 光晕 · 尘点 · 画框 · 暗场
 *
 * 放在 def.Deco 之后、歌词之前（z-index 3）：它比各档自己的 Deco 更靠后，
 * 不会挡住那一档独有的东西（绘光的光柱、时计的摆线）。
 * 4K 下这五层都是 background-image + opacity，GPU 只做一次合成，不另开 canvas。
 */
export default function FoliumFx(): React.JSX.Element {
  return (
    <div className="fx" aria-hidden="true">
      <div className="fx-wash" />
      <div className="fx-glow" />
      <div className="fx-grid" />
      <div className="fx-motes" />
      <div className="fx-frame" />
    </div>
  )
}
