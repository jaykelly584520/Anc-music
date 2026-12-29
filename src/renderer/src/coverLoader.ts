import { requestCover } from './coverPool.ts'

interface CoverImage {
  src: string
  onload: ((event: Event) => unknown) | null
  onerror: OnErrorEventHandler
  decode?(): Promise<void>
  removeAttribute(name: string): void
}

export interface CoverLoaderRuntime {
  image(): CoverImage
  schedule(callback: () => void, delay: number): number
  cancel(timer: number): void
  onOnline?(callback: () => void): () => void
}

const browserRuntime: CoverLoaderRuntime = {
  image: () => new Image(),
  schedule: (callback, delay) => window.setTimeout(callback, delay),
  cancel: timer => window.clearTimeout(timer),
  onOnline: callback => {
    window.addEventListener('online', callback)
    return () => window.removeEventListener('online', callback)
  }
}

/** Preload before committing a cover. Every attempt owns one pool slot; retries
 * wait outside the pool, and cancellation invalidates even already queued events. */
export function loadCover(
  src: string,
  options: { urgent?: boolean; ready(src: string): void; failed(): void },
  runtime: CoverLoaderRuntime = browserRuntime
): () => void {
  type Attempt = { done: boolean; image?: CoverImage; timer?: number; release?: () => void }
  let current: Attempt | undefined
  let retry: number | undefined
  let ended = false
  let cancelled = false
  let recoverable = false
  let stopReconnect: (() => void) | undefined
  let tries = 0

  const dispose = (attempt: Attempt, abort = true): void => {
    attempt.done = true
    if (attempt.timer !== undefined) runtime.cancel(attempt.timer)
    if (attempt.image) {
      attempt.image.onload = attempt.image.onerror = null
      if (abort) attempt.image.removeAttribute('src')
    }
    attempt.release?.()
    attempt.release = undefined
  }

  const start = (): void => {
    if (ended) return
    retry = undefined
    tries++
    const attempt: Attempt = { done: false }
    current = attempt
    const finish = (success: boolean): void => {
      if (ended || attempt.done) return
      dispose(attempt, !success)
      if (success) {
        ended = true
        options.ready(src)
      } else if (tries < 3) {
        retry = runtime.schedule(start, tries === 1 ? 500 : 1500)
      } else {
        ended = true
        recoverable = true
        // A terminal failure stays quiet until the connection recovers. The
        // same cover can then retry without requiring a track/page change.
        stopReconnect = runtime.onOnline?.(() => {
          if (cancelled || !recoverable || current !== attempt) return
          recoverable = false
          stopReconnect?.()
          stopReconnect = undefined
          tries = 0
          ended = false
          start()
        })
        options.failed()
      }
    }
    attempt.release = requestCover(() => {
      if (ended || attempt.done) return
      try {
        const image = runtime.image()
        attempt.image = image
        image.onload = () => {
          if (ended || attempt.done) return
          if (image.decode) image.decode().then(() => finish(true), () => finish(false))
          else finish(true)
        }
        image.onerror = () => finish(false)
        // A slow server cannot occupy one of the six pool slots indefinitely.
        attempt.timer = runtime.schedule(() => finish(false), 10000)
        image.src = src
      } catch {
        finish(false)
      }
    }, options.urgent)
    // Also handle a synchronous failure while constructing the Image.
    if (attempt.done) {
      attempt.release()
      attempt.release = undefined
    }
  }
  start()

  return () => {
    cancelled = true
    recoverable = false
    ended = true
    stopReconnect?.()
    stopReconnect = undefined
    if (retry !== undefined) runtime.cancel(retry)
    if (current) dispose(current)
  }
}

/** Keep an old cover only briefly while the new one is pending. */
export const COVER_TRANSITION_GRACE_MS = 3000
