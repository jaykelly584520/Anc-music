import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { GripHorizontal, X } from 'lucide-react'
import { useOverlayLayer } from '../hooks/overlayStack'
import { usePanelDrag } from '../hooks/usePanelDrag'
import './stylePicker.css'

export type FxItem = {
  key: string
  label: string
  swatch?: string
  preview?: (expanded: boolean) => ReactNode
}

export type FxGroup = {
  key: string
  label: string
  items: FxItem[]
  current: string
  step?: boolean
  onPick: (key: string) => void
}

type Props = {
  groups: FxGroup[]
  current: string
  tip?: string
}

export default function FxMenu({ groups, current, tip }: Props): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [zoom, setZoom] = useState<string | null>(null)
  useEffect(() => {
    if (!open) setHover(null)
    setZoom(null)
    if (!hover || !open) return
    const timer = window.setTimeout(() => setZoom(hover), 320)
    return () => window.clearTimeout(timer)
  }, [hover, open])
  const enlarged = hover && zoom === hover ? groups[0].items.find(item => item.key === zoom) : undefined
  const trigger = useRef<HTMLButtonElement>(null)
  const { panel, handle } = usePanelDrag(open)
  const close = (): void => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useOverlayLayer('fx-menu', open, close)

  function keepFocus(e: KeyboardEvent<HTMLDivElement>): void {
    if (e.key !== 'Tab') return
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault()
      const next = e.shiftKey ? last : first
      next.focus()
    }
  }

  const stepGroup = (group: FxGroup, direction: number): void => {
    const count = group.items.length
    const i = group.items.findIndex(item => item.key === group.current)
    group.onPick(group.items[i < 0 ? 0 : (i + direction + count) % count].key)
    close()
  }

  return (
    <div className={open ? 'np-fx open' : 'np-fx'}>
      <button
        ref={trigger}
        className={open ? 'np-fx-btn on' : 'np-fx-btn'}
        title={'特效 · ' + current}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="特效"
        onClick={() => setOpen(!open)}
      >
        <span className="np-fx-glyph" aria-hidden="true">
          <svg viewBox="0 0 22 14" width="21" height="13" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="5.4" cy="3.8" r="2.3" />
            <path d="M9.6 3.8H18.6" />
            <path d="M2.4 10.2H11.4" />
            <circle cx="15.6" cy="10.2" r="2.3" />
          </svg>
        </span>
      </button>

      {open && <>
        <div className="np-fx-dismiss" aria-hidden="true" onClick={close} />
        <div className="np-fx-pop" role="dialog" aria-modal="true" aria-label="播放页样式与沉浸式歌词"
          ref={panel} onKeyDown={keepFocus}>
          <div className="np-fx-head">
            <button type="button" className="np-fx-handle" autoFocus {...handle}
              title="按住拖动，双击复位" aria-label="移动样式面板，方向键移动，回车复位">
              <span className="np-fx-label">{groups[0].label}</span>
              <GripHorizontal size={19} strokeWidth={1.65} aria-hidden="true" />
            </button>
            <button type="button" className="np-fx-exit" aria-label="关闭样式面板" title="关闭" onClick={close}>
              <X size={16} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <div className="np-fx-scroll" onScroll={() => setHover(null)}>
            {groups.map((g, i) => (
              <div className="np-fx-group" key={g.key} data-group={g.key} role="group" aria-label={g.label}>
                {i > 0 && <div className="np-fx-row">
                  <span className="np-fx-label">{g.label}</span>
                  {g.step && g.items.length > 1 && (
                    <span className="np-fx-step">
                      <button type="button" aria-label="上一档" title="上一档" onClick={() => stepGroup(g, -1)}>‹</button>
                      <button type="button" aria-label="下一档" title="下一档" onClick={() => stepGroup(g, 1)}>›</button>
                    </span>
                  )}
                </div>}
                <div className="np-fx-chips">
                  {g.items.map((it) => (
                    <button
                      type="button"
                      key={it.key}
                      data-key={it.key}
                      aria-pressed={g.current === it.key}
                      className={'np-fx-chip has-swatch' + (g.current === it.key ? ' on' : '')}
                      onPointerEnter={e => { if (it.preview && e.pointerType === 'mouse' && !e.buttons) setHover(it.key) }}
                      onPointerLeave={() => setHover(null)}
                      onFocus={e => { if (it.preview && e.currentTarget.matches(':focus-visible')) setHover(it.key) }}
                      onBlur={() => setHover(null)}
                      onClick={() => { g.onPick(it.key); close() }}
                    >
                      {it.preview ? <span className="np-fx-swatch">{it.preview(false)}</span> :
                        <i className="np-fx-swatch" style={{ background: it.swatch }} aria-hidden="true" />}
                      <span className="np-fx-chip-label">{it.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {tip ? <p className="np-fx-tip">{tip}</p> : null}
          </div>
          {enlarged?.preview && <div key={enlarged.key} className="np-fx-zoom" aria-hidden="true">
            {enlarged.preview(true)}
          </div>}
        </div>
      </>}
    </div>
  )
}
