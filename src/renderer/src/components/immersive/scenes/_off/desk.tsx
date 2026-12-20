import type { ImmSpaceDef } from '../../types'

/**
 * 输入：把全屏当成一台「正在写的机器」。
 *
 * 内容是页面正文，压在画面上半部；底下不是控制条，而是一条等宽的字幕行
 * （细刻度 + 一根会呼吸的光标），左侧还有一列行号刻痕。
 * 这一档最适合配滚动歌词 —— 歌词一行行往下走，像在被敲出来。
 */
const desk: ImmSpaceDef = {
  key: 'desk',
  label: '输入',
  order: 4,
  swatch: 'linear-gradient(180deg, #15151a 0%, #0c0c11 54%, #17171d 100%)',
  rootClass: 'space-desk',
  Shell: () => (
    <>
      <div className="sp-desk sp-desk-back" aria-hidden="true">
        <div className="sp-desk-room" />
        <div className="sp-desk-strip" />
        <div className="sp-desk-top" />
      </div>

      <div className="sp-desk sp-desk-fore" aria-hidden="true">
        {/* 左侧行号刻痕 */}
        <div className="sp-desk-gutter" />
        {/* 底部字幕行：一条等宽基线 + 一行小刻度 */}
        <div className="sp-desk-rule" />
        <div className="sp-desk-caret" />
      </div>
    </>
  )
}

export default desk
