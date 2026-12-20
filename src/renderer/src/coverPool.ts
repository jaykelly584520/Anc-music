/**
 * 封面请求并发池。
 *
 * 曲库/歌单页一次可能渲染上百个 <img>，若同时发起请求，慢的封面会挤占连接，
 * 首屏几张（用户真正看见的）反而排队在后面。这里把并发压到 6 路，
 * 先进先出排队，保证先进入视口的封面先拿到连接。
 */
const LIMIT = 6

let active = 0
const waiting: Array<() => void> = []

// 返回的清理函数可以撤销排队，也能归还已借出的槽位。完成、失败和卸载只会归还一次。
export function requestCover(start: () => void, urgent = false): () => void {
  let state: 'queued' | 'loading' | 'done' = 'queued'
  const run = (): void => {
    state = 'loading'
    active++
    start()
  }
  if (active < LIMIT) run()
  else if (urgent) waiting.unshift(run)
  else waiting.push(run)

  return () => {
    if (state === 'done') return
    if (state === 'queued') {
      const i = waiting.indexOf(run)
      if (i >= 0) waiting.splice(i, 1)
    } else {
      active--
    }
    state = 'done'
    if (active < LIMIT) waiting.shift()?.()
  }
}

export function poolStats(): { active: number; waiting: number } {
  return { active, waiting: waiting.length }
}

/** 调试钩子：--anc-debug 起的开发实例里可以直接看并发池占用情况 */
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__ancCoverPool = poolStats
}
