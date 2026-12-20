import { useEffect, useRef, useState } from 'react'
import { IconSort } from './Icons'
import { useOverlayLayer } from '../hooks/overlayStack'

interface Props<T extends string> {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}

/** 应用风格的自定义排序下拉（替代原生 select） */
export default function SortSelect<T extends string>({ value, options, onChange }: Props<T>): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // v2.11.9：下拉也算一层浮层，Esc 先收它
  useOverlayLayer('sort-dd', open, () => setOpen(false))

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const label = options.find(([k]) => k === value)?.[1] ?? '排序'

  return (
    <div className={`sort-dd${open ? ' open' : ''}`} ref={ref}>
      <button className="sort-dd-btn" onClick={() => setOpen((v) => !v)}>
        <IconSort size={14} />
        <span>{label}</span>
        <svg
          className="sort-dd-chev"
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div className="sort-dd-menu">
          {options.map(([k, l]) => (
            <button
              key={k}
              className={`sort-dd-item${k === value ? ' on' : ''}`}
              onClick={() => {
                onChange(k)
                setOpen(false)
              }}
            >
              <span>{l}</span>
              {k === value && (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
