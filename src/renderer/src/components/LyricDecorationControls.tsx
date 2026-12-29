import { usePreference } from '../usePreference'
import { LYRIC_DECORATION_KEYS } from '../lyricDecorations'

export default function LyricDecorationControls({ keywordColorsAvailable = false }: {
  keywordColorsAvailable?: boolean
}): React.JSX.Element {
  const [colors, setColors] = usePreference(LYRIC_DECORATION_KEYS.colors, 'yes')
  const [icons, setIcons] = usePreference(LYRIC_DECORATION_KEYS.icons, 'yes')
  return (
    <div className="imm-pn-group" data-lyric-decorations>
      <div className="imm-pn-group-title">歌词装饰</div>
      <div className="imm-pn-row">
        <span className="imm-pn-row-label">关键词着色</span>
        <button type="button" className="imm-pn-toggle" data-compact="1"
          data-on={keywordColorsAvailable && colors === 'yes'} aria-pressed={keywordColorsAvailable && colors === 'yes'} aria-label="关键词着色"
          disabled={!keywordColorsAvailable}
          title={keywordColorsAvailable ? undefined : '当前主题未设置关键词颜色'}
          onClick={() => setColors(colors === 'yes' ? 'no' : 'yes')}>
          <i className="imm-pn-switch" aria-hidden="true" />
        </button>
      </div>
      {!keywordColorsAvailable && <p className="imm-pn-note">当前主题未设置关键词颜色</p>}
      <div className="imm-pn-row">
        <span className="imm-pn-row-label">歌词图标</span>
        <button type="button" className="imm-pn-toggle" data-compact="1"
          data-on={icons === 'yes'} aria-pressed={icons === 'yes'} aria-label="歌词图标"
          onClick={() => setIcons(icons === 'yes' ? 'no' : 'yes')}>
          <i className="imm-pn-switch" aria-hidden="true" />
        </button>
      </div>
      <p className="imm-pn-note">控制特效歌词中的主题图标和默认图标，保留背景与其他动画。</p>
    </div>
  )
}
