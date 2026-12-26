import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AudioLines, ChevronLeft, ChevronRight, GripHorizontal, X } from 'lucide-react'
import { useOverlayLayer } from '../hooks/overlayStack'
import { usePanelDrag } from '../hooks/usePanelDrag'
import './stylePicker.css'

export type FxItem = {
  key: string
  label: string
  swatch?: string
  preview?: (active: boolean) => ReactNode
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
}

export default function FxMenu({ groups, current }: Props): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { panel, handle } = usePanelDrag(open)
  const close = (): void => {
    setHover(null)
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

  const stepButtons = (g: FxGroup) => g.step && g.items.length > 1 && (
    <span className="np-fx-step">
      <button type="button" aria-label="上一档" title="上一款歌词特效" onClick={() => stepGroup(g, -1)}>
        <ChevronLeft size={15} aria-hidden="true" />
      </button>
      <button type="button" aria-label="下一档" title="下一款歌词特效" onClick={() => stepGroup(g, 1)}>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </span>
  )

  return (
    <div className={open ? 'np-fx open' : 'np-fx'}>
      <button
        ref={trigger}
        className={open ? 'np-fx-btn on' : 'np-fx-btn'}
        title={'特效 · ' + current}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="特效"
        onClick={() => open ? close() : setOpen(true)}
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
        <div className="np-fx-pop" role="dialog" aria-modal="true" aria-label="沉浸式歌词与播放页样式"
          ref={panel} onKeyDown={keepFocus}>
          <div className="np-fx-head">
            <button type="button" className="np-fx-handle" autoFocus {...handle}
              title="按住拖动，双击复位" aria-label="移动样式面板，方向键移动，回车复位">
              <AudioLines className="np-fx-icon" size={18} aria-hidden="true" />
              <span className="np-fx-label">{groups[0].label}</span>
              <span className="np-fx-count">{groups[0].items.length}</span>
              <GripHorizontal className="np-fx-grip" size={19} strokeWidth={1.65} aria-hidden="true" />
            </button>
            {stepButtons(groups[0])}
            <button type="button" className="np-fx-exit" aria-label="关闭样式面板" title="关闭" onClick={close}>
              <X size={16} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <div className="np-fx-scroll" onScroll={() => setHover(null)}>
            {groups.map((g, i) => (
              <div className="np-fx-group" key={g.key} data-group={g.key} role="group" aria-label={g.label}>
                {i > 0 && <div className="np-fx-row">
                  <span className="np-fx-label">{g.label}</span>
                  <span className="np-fx-count">{g.items.length}</span>
                  {stepButtons(g)}
                </div>}
                <div className="np-fx-chips">
                  {g.items.map((it) => (
                    <button
                      type="button"
                      key={it.key}
                      data-key={it.key}
                      aria-pressed={g.current === it.key}
                      className={'np-fx-chip has-swatch' + (g.current === it.key ? ' on' : '')}
                      onPointerEnter={e => { if (it.preview && e.pointerType === 'mouse' && !e.buttons) setHover(g.key + '/' + it.key) }}
                      onPointerLeave={() => setHover(null)}
                      onFocus={e => { if (it.preview && e.currentTarget.matches(':focus-visible')) setHover(g.key + '/' + it.key) }}
                      onBlur={() => setHover(null)}
                      onClick={() => { g.onPick(it.key); close() }}
                    >
                      {it.preview ? <span className="np-fx-swatch">{it.preview(hover === g.key + '/' + it.key)}</span> :
                        <i className="np-fx-swatch" style={{ background: it.swatch }} aria-hidden="true" />}
                      <span className="np-fx-chip-label">{it.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </>}
    </div>
  )
}
