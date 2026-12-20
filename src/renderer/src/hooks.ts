import { useCallback, useEffect, useState } from 'react'

interface AsyncState<T> {
  data: T | null
  loading: boolean
  error: string
}

/** 轻量异步加载钩子：依赖变化自动重跑，可手动 reload */
export function useAsync<T>(
  loader: () => Promise<T>,
  deps: unknown[]
): AsyncState<T> & { reload: () => void } {
  const key = JSON.stringify(deps)
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: '' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    loader()
      .then((data) => {
        if (alive) setState({ data, loading: false, error: '' })
      })
      .catch((e: unknown) => {
        if (alive) setState({ data: null, loading: false, error: e instanceof Error ? e.message : '加载失败' })
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
