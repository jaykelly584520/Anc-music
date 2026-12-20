import { parseGuid } from './platformLibrary.ts'
import type { Track } from './types'

/** 只移除当前账号的曲目，使用旧下标映射，保留同一首歌的多个队列位置。 */
export function withoutNas(queue: Track[], index: number, playOrder: number[]) {
  const { queue: tracks, index: current, playOrder: order, retained } =
    filterPlaybackQueue(queue, index, playOrder, t => !!(t.localPath || parseGuid(t.guid)))
  return { queue: tracks, index: current, playOrder: order, retained }
}

export function filterPlaybackQueue(
  queue: Track[], index: number, playOrder: number[], keep: (track: Track, i: number) => boolean
) {
  const tracks: Track[] = []
  const positions = new Map<number, number>()
  queue.forEach((track, i) => {
    if (keep(track, i)) {
      positions.set(i, tracks.length)
      tracks.push(track)
    }
  })
  const order = new Set<number>()
  for (const i of playOrder) {
    const position = positions.get(i)
    if (position !== undefined) order.add(position)
  }
  for (let i = 0; i < tracks.length; i++) order.add(i)
  const current = positions.get(index)
  const sequence = playOrder.length ? playOrder : queue.map((_, i) => i)
  const following = sequence.slice(sequence.indexOf(index) + 1).find(i => positions.has(i))
  return {
    queue: tracks,
    index: current ?? (following !== undefined ? positions.get(following)! : order.values().next().value ?? -1),
    hasNext: following !== undefined,
    playOrder: Array.from(order),
    retained: current !== undefined
  }
}
