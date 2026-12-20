import { usePlayer } from '../store'

/**
 * 迷你播放指示条（Apple Music 风）：4 根小竖条随节拍跳动。
 * 仅播放中跳动；暂停时静止，一眼看出播放状态。
 */
export default function PlayingIndicator({ size = 14, className }: { size?: number; className?: string }): React.JSX.Element {
  const playing = usePlayer((s) => s.playing)
  return (
    <span
      className={`eq-bars${playing ? ' on' : ''}${className ? ` ${className}` : ''}`}
      style={{ height: size }}
      aria-hidden
    >
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}
