import type { ImmSpaceDef } from '../types'

/**
 * 影院：把整个舞台放进一间放映厅。
 *
 * 拆成两层，正好夹住内容，所以壳一行 JSX 都不用改：
 *   Back（z-index 2，内容之下）：放映厅暗底、放映光锥、银幕底光
 *   Fore（z-index 12，内容之上）：布纹扫描线、顶部帷幔、两侧丝绒幕布、金色台口、灯珠、座椅剪影
 * 中间那层（z-index 10）就是 styles/ 那一维画出来的画面，等于被「投」进这块银幕。
 *
 * 它只管「屏幕在哪、多大、四周有什么」，字怎么动仍然归 styles/ 管 —— 两维正交。
 */
const cinema: ImmSpaceDef = {
  key: 'cinema',
  label: '影厅',
  order: 1,
  swatch:
    'radial-gradient(90% 70% at 50% 42%, #4a2027 0%, #2a1116 46%, #12080b 74%, #08050a 100%)',
  rootClass: 'space-cinema',
  Shell: () => (
    <>
      {/* ---------- 内容之下：放映厅本体 ---------- */}
      <div className="sp-cine sp-cine-back" aria-hidden="true">
        <div className="sp-cine-room" />
        <div className="sp-cine-beam" />
        <div className="sp-cine-screenlight" />
      </div>

      {/* ---------- 内容之上：遮挡物与五金 ---------- */}
      <div className="sp-cine sp-cine-fore" aria-hidden="true">
        {/* 银幕布纹 + 横向扫描线 */}
        <div className="sp-cine-weave" />
        {/* 顶部弧形帷幔（金色滚边 + 红色垂坠） */}
        <div className="sp-cine-valance" />
        {/* 两侧深红丝绒幕布 */}
        <div className="sp-cine-drape sp-cine-drape-l" />
        <div className="sp-cine-drape sp-cine-drape-r" />
        {/* 金色台口包边 */}
        <div className="sp-cine-proscenium" />
        {/* 台口灯珠：银幕正下方一排暖黄 */}
        <div className="sp-cine-lamps" />
        {/* 座椅剪影：越靠下越黑 */}
        <div className="sp-cine-seats" />
      </div>
    </>
  )
}

export default cinema
