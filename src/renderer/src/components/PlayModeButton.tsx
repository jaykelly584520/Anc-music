import { modeHint, modes } from '../playModes'
import { usePlayer } from '../store'
import { IconOrder, IconRepeat, IconRepeatOne, IconShuffle } from './Icons'

const icons = { order: IconOrder, 'repeat-all': IconRepeat, 'repeat-one': IconRepeatOne, shuffle: IconShuffle }

export default function PlayModeButton({ className, size = 18 }: {
  className: string
  size?: number
}): React.JSX.Element {
  const mode = usePlayer(s => s.mode)
  const cycle = usePlayer(s => s.cycleMode)
  const Icon = icons[mode]
  return (
    <button type="button" className={className + (mode === 'order' ? '' : ' on')}
      data-play-mode={mode} title={modeHint(mode)} aria-label={'播放模式，' + modes[mode].name}
      onClick={cycle}>
      <Icon size={size} aria-hidden="true" />
    </button>
  )
}
