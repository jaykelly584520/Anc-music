import { useEffect, useRef } from 'react'
import { usePlayer } from '../store'
import { coverUrl } from '../utils'
import { requestCover } from '../coverPool'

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
    let release: (() => void) | undefined
    let timeout: number | undefined
    let started = false
    const finish = (): void => {
      window.clearTimeout(timeout)
      img.onload = img.onerror = null
      release?.()
    }
    const failed = (): void => {
      finish()
      img.style.visibility = 'hidden'
      img.removeAttribute('src')
    }
    const enqueue = (): void => {
      if (release) return
      release = requestCover(() => {
        started = true
        observer?.disconnect()
        img.onload = finish
        img.onerror = failed
        // 防止远程封面一直无响应，堵住本机其他歌曲的图片请求。
        timeout = window.setTimeout(failed, 20000)
        img.style.removeProperty('visibility')
        img.src = src
      }, urgent)
    }
    if (priority || typeof IntersectionObserver === 'undefined') enqueue()
    else {
      observer = new IntersectionObserver((entries) => {
        if (started) return
        if (entries.at(-1)?.isIntersecting) enqueue()
        else {
          release?.()
          release = undefined
        }
      }, { rootMargin: '600px' })
      observer.observe(img)
    }
    return () => {
      observer?.disconnect()
      finish()
      img.removeAttribute('src')
    }
  }, [src, urgent, priority])

  // 更换曲目时隔离旧图的迟到事件，不能让上一张图出现在新歌名旁边。
  return src ? <img key={src} ref={imgRef} className={className} alt={alt} loading="eager" draggable={false} /> : null
}
