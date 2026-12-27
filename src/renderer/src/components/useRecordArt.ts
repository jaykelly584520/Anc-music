import { usePlayer } from '../store'
import type { Track } from '../types'
import { coverKey } from '../utils'
import type { RecordSlot } from './RecordStage'

// 平台曲目可能只有专辑图。不能让不可用的 pl: 曲目编号抢在专辑图之前。
function recordCover(item: Track) {
  return item.coverId || item.coverGuid || item.album?.coverId || item.album?.coverGuid || coverKey(item)
}

export function useRecordArt() {
  const queue = usePlayer(s => s.queue)
  const index = usePlayer(s => s.index)
  const mode = usePlayer(s => s.mode)
  const playOrder = usePlayer(s => s.playOrder)
  const track = queue[index]
  // 只展示真实队列，随机模式下严格按播放顺序排列。
  const SIDE_N = 3
  const orderValid = playOrder.length === queue.length && queue.length > 0
  // 首次进入时 playOrder 可能为空、或长度对得上但里面还没有当前曲目，
  // 这时退回按队列下标直排，保证刚打开播放页就能看到唱片墙，而不是空白等切歌
  const rawPos = orderValid ? playOrder.indexOf(index) : -1
  const useOrder = orderValid && rawPos >= 0
  const curPos = useOrder ? rawPos : index
  const slotLen = useOrder ? playOrder.length : queue.length
  const cfSlots: RecordSlot[] = []
  if (curPos >= 0 && slotLen > 0) {
    const seen = new Set<number>()
    // 短队列先保留中央封面，循环时优先显示距离最近的槽位。
    for (const o of [0, 1, -1, 2, -2, SIDE_N, -SIDE_N]) {
      let p = curPos + o
      if (p < 0 || p >= slotLen) {
        // 循环/随机绕圈；顺序模式到头即止，不给虚假的下一首
        if (mode === 'order') continue
        p = ((p % slotLen) + slotLen) % slotLen
      }
      const queueIndex = useOrder ? playOrder[p] : p
      if (seen.has(queueIndex)) continue
      const t2 = queue[queueIndex]
      if (!t2) continue
      const c = recordCover(t2)
      seen.add(queueIndex)
      cfSlots.push({ index: queueIndex, o, cover: c, title: t2.title })
    }
  }

  return { cover: track ? recordCover(track) : null, slots: cfSlots }
}
