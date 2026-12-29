import { useEffect, useRef } from 'react'
import { usePlayer } from '../store'
import { coverUrl } from '../utils'
import { COVER_TRANSITION_GRACE_MS, loadCover } from '../coverLoader'

interface Props {
  coverId?: string | null
  alt?: string
  size?: number
  className?: string
  /** 大图/播放条这类一眼能看见的封面插队加载，避免排在长列表后面 */
  priority?: boolean
}

/** 仅由可见范围和并发池决定何时取图。再次交给浏览器懒加载，快速滚动后
 * 屏外的六张图就可能占住全部名额，新歌封面和队列缩略图都无法开始。 */
export default function Cover({ coverId, alt = '', size = 300, className, priority }: Props): React.JSX.Element | null {
  const port = usePlayer((s) => s.proxyPort)
  const src = coverUrl(port, coverId ?? null, size)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const urgent = Boolean(priority) || size >= 400

  useEffect(() => {
    const img = imgRef.current
    if (!img || !src) return
    let observer: IntersectionObserver | undefined
    let cancel: (() => void) | undefined
    let stale: number | undefined
    let ready = false
    const clear = (): void => {
      img.style.visibility = 'hidden'
      img.removeAttribute('src')
    }
    // Only playback covers retain the previous image briefly. Reused list rows
    // must not show another song's artwork while waiting for visibility.
    if (!priority) clear()
    else if (img.hasAttribute('src')) stale = window.setTimeout(clear, COVER_TRANSITION_GRACE_MS)
    const enqueue = (): void => {
      if (cancel || ready) return
      cancel = loadCover(src, {
        urgent,
        ready: loaded => {
          ready = true
          observer?.disconnect()
          window.clearTimeout(stale)
          img.src = loaded
          img.style.removeProperty('visibility')
        },
        failed: () => {
          // Keep observing a failed list cover: scrolling it out and back in
          // starts a fresh bounded attempt, rather than leaving it blank forever.
          window.clearTimeout(stale)
          clear()
        }
      })
    }
    if (priority || typeof IntersectionObserver === 'undefined') enqueue()
    else {
      observer = new IntersectionObserver((entries) => {
        if (ready) return
        if (entries.at(-1)?.isIntersecting) enqueue()
        else {
          cancel?.()
          cancel = undefined
        }
      }, { rootMargin: '600px' })
      observer.observe(img)
    }
    return () => {
      observer?.disconnect()
      window.clearTimeout(stale)
      cancel?.()
    }
  }, [src, urgent, priority])

  // A stable element keeps the decoded old cover visible until its replacement
  // loads. loadCover cancellation prevents late events from an earlier song.
  return src ? <img ref={imgRef} className={className} alt={alt} loading="eager" draggable={false} /> : null
}
