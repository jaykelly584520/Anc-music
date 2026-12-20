import type { ImmSpaceDef } from '../../types'

/**
 * 看板：内容不是凭空飘着，而是「挂」在一块展板上。
 *
 * Back 是一面墙（细网格 + 顶部一盏射灯打下的锥形光），
 * Fore 是板本身：一圈很细的边框、四角装订点、底部一条铭牌。
 * 板内的区域比影院窄、比影院高 —— 适合封面 + 信息竖着读。
 */
const board: ImmSpaceDef = {
  key: 'board',
  label: '看板',
  order: 3,
  swatch: 'linear-gradient(180deg, #22222a 0%, #14141b 62%, #0a0a10 100%)',
  rootClass: 'space-board',
  Shell: () => (
    <>
      <div className="sp-board sp-board-back" aria-hidden="true">
        <div className="sp-board-wall" />
        <div className="sp-board-lamp" />
      </div>

      <div className="sp-board sp-board-fore" aria-hidden="true">
        {/* 板面：极细边 + 内侧一圈暗压，像一块被打了光的卡纸 */}
        <div className="sp-board-panel" />
        {/* 四角装订点 */}
        <div className="sp-board-pins" />
        {/* 底部铭牌：只一条横线加一个小方块，不写多余字 */}
        <div className="sp-board-plate" />
      </div>
    </>
  )
}

export default board
