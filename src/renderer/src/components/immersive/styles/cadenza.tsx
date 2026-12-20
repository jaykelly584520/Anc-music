import type { ImmStyleDef } from '../types'
import { STYLE_SWATCH } from '../../immSwatch'
import LyricStage from '../../LyricStage'

/** 流光：自己接管整个舞台（大字号歌词 + 进度 + 控制），不吃通用封面列 */
const cadenza: ImmStyleDef = {
  key: 'cadenza',
  label: '流光',
  lyric: { align: 'center', tracking: 0.08, scale: 1.04, leading: 1.12, enter: 'rise', sung: 'glow', lineEnter: 'fade', wobble: 0.4 },
  order: 35,
  swatch: STYLE_SWATCH.cadenza,
  // 流光整屏都是封面取色，舞台色板必须跟着封面走：由这一档自己声明
  paletteArt: true,
  // 这一档自带整屏舞台，页脚会压歌词
  hideFoot: true,
  Scene: ({
    track,
    lines,
    active,
    currentTime,
    duration,
    playing,
    palette,
    onSeek,
    onToggle,
    onNext,
    onPrev
  }) => (
    <LyricStage
      track={track}
      lines={lines}
      active={active}
      currentTime={currentTime}
      duration={duration}
      playing={playing}
      palette={palette}
      onSeek={onSeek}
      onToggle={onToggle}
      onNext={onNext}
      onPrev={onPrev}
    />
  )
}
export default cadenza
