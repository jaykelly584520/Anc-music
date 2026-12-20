import { useRef, useState } from 'react'

interface Props {
  value: number
  max: number
  /** 下限：进度条、音量用 0，歌词偏移这类双向量可以给负值 */
  min?: number
  /** 取值步进（例如歌词偏移 0.05s）；不传则连续取值 */
  step?: number
  onChange: (v: number) => void
  className?: string
  /** 设置后支持键盘方向键、首页和末尾键，以及读屏软件。 */
  ariaLabel?: string
  /** 拖动时显示在滑块上方的气泡文案（如音量百分比、时间） */
  format?: (v: number) => string
}

export default function Slider({ value, max, min = 0, step, onChange, className, ariaLabel, format }: Props): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  // 未拖动时悬停在滑杆上：也出点位气泡（进度条用来预览将要跳到的时间点）
  const [hover, setHover] = useState(false)

  const span = max - min
  const shown = preview ?? value
  const ratio = span > 0 ? Math.min(1, Math.max(0, ((dragging ? shown : value) - min) / span)) : 0

  const quantize = (v: number): number => {
    if (!step || step <= 0) return v
    return min + Math.round((v - min) / step) * step
  }

  const posToValue = (clientX: number): number => {
    const el = trackRef.current
    if (!el) return min
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return min
    const r = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return Math.min(max, Math.max(min, quantize(min + r * span)))
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!e.isPrimary || e.button !== 0 || span <= 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const v = posToValue(e.clientX)
    setPreview(v)
    setDragging(true)
    onChange(v)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!e.isPrimary || span <= 0) return
    const v = posToValue(e.clientX)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      setPreview(v)
      setDragging(true)
      onChange(v)
    } else {
      setPreview(v)
      setHover(true)
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    e.currentTarget.releasePointerCapture(e.pointerId)
    clearPreview()
  }

  const clearPreview = (): void => {
    setPreview(null)
    setDragging(false)
    setHover(false)
  }

  const onPointerLeave = (): void => {
    if (dragging) return
    setPreview(null)
    setHover(false)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (span <= 0 || e.altKey || e.metaKey || e.ctrlKey) return
    const unit = step && step > 0 ? step : span / 100
    let next: number
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': next = value - unit; break
      case 'ArrowRight': case 'ArrowUp': next = value + unit; break
      case 'PageDown': next = value - unit * 10; break
      case 'PageUp': next = value + unit * 10; break
      case 'Home': next = min; break
      case 'End': next = max; break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
    clearPreview()
    const target = Math.min(max, Math.max(min, quantize(next)))
    if (target !== value) onChange(target)
  }

  // 气泡位置：靠近两端时往内收，避免被裁掉
  const tipLeft = Math.min(92, Math.max(8, (shown - min) / (span || 1) * 100))

  return (
    <div
      className={`slider ${className ?? ''}`}
      {...(ariaLabel && {
        role: 'slider', tabIndex: 0, 'aria-label': ariaLabel,
        'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value,
        'aria-valuetext': format?.(value), onKeyDown
      })}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={clearPreview}
      onLostPointerCapture={clearPreview}
      onPointerLeave={onPointerLeave}
    >
      <div className="slider-track" ref={trackRef}>
        <div className="slider-fill" style={{ width: `${ratio * 100}%` }} />
        <div className="slider-knob" style={{ left: `${ratio * 100}%` }} />
      </div>
      {(dragging || hover) && format && <div className="slider-tip" style={{ left: `${tipLeft}%` }}>{format(shown)}</div>}
    </div>
  )
}
