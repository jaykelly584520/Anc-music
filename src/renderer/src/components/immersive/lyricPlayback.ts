/** 音频未就绪或暂停拖动时，播放器状态才是目标位置。所有时间都以秒为单位。 */
export function playbackTime(position: number, live: number | undefined): number {
  if (live !== undefined && Number.isFinite(live) && live >= 0) return live
  return Number.isFinite(position) ? Math.max(0, position) : 0
}

type EffectLine = { startTime: number; text?: string; fullText?: string }

/** 直接定位最新起点，向前、向后拖动都不沿用上一帧的行号。空白分隔行不占字幕。 */
export function activeLineOf(lines: readonly EffectLine[], time: number): number {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].startTime <= time) lo = mid + 1
    else hi = mid
  }
  for (let i = lo - 1; i >= 0; i--) {
    if ((lines[i].text ?? lines[i].fullText)?.trim()) return i
  }
  // 前奏显示第一句待唱。
  for (let i = lo; i < lines.length; i++) {
    if ((lines[i].text ?? lines[i].fullText)?.trim()) return i
  }
  return -1
}

/** 仅顺序换句保留跟随动效。暂停定位或跨句时，镜头不能再经过旧句。 */
export function snapLyricCamera(previous: number, next: number, paused: boolean): boolean {
  return paused || previous < 0 || next < previous || next > previous + 1
}

/** 镜台只用首行和总行数识别新歌词，额外区分同一首歌的时间偏移、换词和逐字修订。 */
export function createDioramaSeed() {
  let previous: readonly unknown[] | undefined
  let revision = 0
  return (song: string, lines: readonly unknown[]): string => {
    if (previous && previous !== lines) revision++
    previous = lines
    return revision ? `${song}#${revision}` : song
  }
}

type LyricShortcut = Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'repeat' | 'isComposing' |
  'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>

/** 单独按 L 始终留给全局收藏。 */
export function shouldToggleLyrics(e: LyricShortcut, editing: boolean): boolean {
  return !editing && !e.defaultPrevented && !e.repeat && !e.isComposing && e.ctrlKey &&
    !e.altKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'l'
}
