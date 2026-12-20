import { memo } from 'react'

/**
 * 全屏画框：四角装订线 + 正心细十字。
 * 只有线和角，没有框、没有描边，纯版式语言 —— 让画面像一张排好的版。
 */
export default memo(function ImmFrame({
  cross = true,
  caption
}: {
  cross?: boolean
  caption?: string | null
}): React.JSX.Element {
  return (
    <div className="imm-frame" aria-hidden="true">
      <i className="fr-corner fr-tl" />
      <i className="fr-corner fr-tr" />
      <i className="fr-corner fr-bl" />
      <i className="fr-corner fr-br" />
      {cross && <i className="fr-cross" />}
      {caption ? <span className="fr-caption">{caption}</span> : null}
    </div>
  )
})
