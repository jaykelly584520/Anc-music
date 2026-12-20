/** 查询与正文共用一个时限。慢候选超时时，保留已经到达的正文与原始排名。 */
export async function fetchRankedLyrics<T>(
  search: Promise<Array<() => Promise<T | null>>>,
  ms: number
): Promise<{ candidates: T[]; incomplete: boolean }> {
  return new Promise((resolve) => {
    let closed = false
    const results: (T | null)[] = []
    function finish(incomplete: boolean): void {
      if (closed) return
      closed = true
      clearTimeout(timer)
      resolve({ candidates: results.filter((c): c is T => c != null), incomplete })
    }
    const timer = setTimeout(() => finish(true), ms)
    void search.then(async (tasks) => {
      // 搜索已超时就不再启动正文请求。
      if (closed) return
      const states = await Promise.allSettled(tasks.map(async (request, index) => {
        const doc = await request()
        if (!closed) results[index] = doc
      }))
      finish(states.some((result) => result.status === 'rejected'))
    }).catch(() => finish(true))
  })
}
