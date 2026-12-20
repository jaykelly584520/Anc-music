/** 主播放器、普通歌词和特效歌词使用同一个顺序和中文名称。 */
export type PlayMode = 'order' | 'repeat-all' | 'repeat-one' | 'shuffle'

/** 在队列内操作播放与音量时，保留展开的列表供核对下一首。 */
export const queueControls = '[data-queue-toggle],.player :is(.pb-buttons,.pb-mode,.pb-volume,.progress-row)'

export const modes: Record<PlayMode, { name: string; next: PlayMode }> = {
  order: { name: '顺序播放', next: 'repeat-all' },
  'repeat-all': { name: '列表循环', next: 'repeat-one' },
  'repeat-one': { name: '单曲循环', next: 'shuffle' },
  shuffle: { name: '随机播放', next: 'order' }
}

export function modeHint(mode: PlayMode): string {
  const { name, next } = modes[mode]
  return name + ' · 点击切换为' + modes[next].name
}
