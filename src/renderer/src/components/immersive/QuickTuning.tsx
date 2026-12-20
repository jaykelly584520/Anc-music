import { useEffect, useId, useRef, useState } from 'react'
import { usePlayer, type ImmTuning } from '../../store'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useOverlayLayer } from '../../hooks/overlayStack'
import Slider from '../Slider'

const presentation = [
  ['motion', '原版动效'], ['sweep', '清晰逐字'], ['line', '整句阅读']
] as const
const layout = [['center', '居中'], ['left', '左对齐'], ['stagger', '错落']] as const

// Coalesce expensive texture rebuilds while a thumb is in flight. The final pointer
// value and keyboard steps are committed before focus leaves this control.
function Dial({ name, label, value, min, max }: {
  name: 'fontScale' | 'intensity'
  label: string
  value: number
  min: number
  max: number
}): React.JSX.Element {
  const apply = usePlayer(s => s.setImmersiveTuning)
  const [draft, setDraft] = useState<number | null>(null)
  const pending = useRef<number | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const dragging = useRef(false)
  const format = (n: number): string => name === 'intensity' ? (n / 100).toFixed(2) + '×' : n + '%'
  const commit = (): void => {
    window.clearTimeout(timer.current)
    const next = pending.current
    pending.current = null
    setDraft(null)
    if (next !== null && next / 100 !== value) apply({ [name]: next / 100 })
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const end = (): void => {
    dragging.current = false
    commit()
  }
  const current = draft ?? Math.round(value * 100)
  return (
    <div className="imm-tune-row" onPointerDownCapture={e => { dragging.current = e.isPrimary && e.button === 0 }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <span className="imm-tune-label">{label}</span>
      <Slider className="imm-tune-slider" ariaLabel={label} min={min} max={max} step={1}
        value={current} format={format} onChange={n => {
          pending.current = n
          if (!dragging.current) return commit()
          setDraft(n)
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(commit, 80)
        }} />
      <span className="imm-tune-val">{format(current)}</span>
    </div>
  )
}

export default function QuickTuning({ label, cinema, tuning, hasLyrics }: {
  label: string
  cinema: boolean
  tuning: ImmTuning
  hasLyrics: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const update = usePlayer(s => s.setImmersiveTuning)
  const native = !cinema && tuning.presentation === 'motion'
  const close = (): void => setOpen(false)
  useClickOutside(ref, open, close, '.imm-tune-away')
  useOverlayLayer('imm-tune', open, () => {
    if (ref.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
    close()
  })
  useEffect(() => {
    if (!open) return
    const outside = (e: FocusEvent): void => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) setOpen(false)
    }
    window.addEventListener('focusin', outside)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('focusin', outside)
      window.removeEventListener('blur', close)
    }
  }, [open])

  return <>
    {open && <div className="imm-tune-away" aria-hidden="true" onClick={close}
      onContextMenu={e => { e.preventDefault(); close() }} />}
    <div ref={ref} className={'imm-tune-wrap' + (open ? ' open' : '')}>
      <button type="button" ref={trigger} className={'imm-tune-btn' + (open ? ' on' : '')}
        onClick={e => {
          if (e.detail > 0) e.currentTarget.blur()
          setOpen(!open)
        }}
        title="画面微调" aria-label="画面微调" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.2 4.4h5M10.6 4.4h3.2M2.2 11.6h3.2M8.6 11.6h5.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="8.9" cy="4.4" r="1.7" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="6.6" cy="11.6" r="1.7" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open && (
        <div className="imm-tune" id={id} role="dialog" aria-label="画面微调">
          <div className="imm-tune-head">
            <span>画面微调 <small>{cinema ? '滚动歌词' : label}</small></span>
            <button type="button" className="imm-tune-reset" onClick={() => update({
              intensity: 1, fontScale: 1, layout: 'center', ...(!cinema && { presentation: 'motion' as const })
            })}>恢复默认</button>
          </div>
          <Dial name="intensity" label={native ? '强度' : '光感'} min={40} max={200} value={tuning.intensity} />
          <Dial name="fontScale" label="字号" min={80} max={140} value={tuning.fontScale} />
          {hasLyrics && !cinema && <div className="imm-tune-row">
            <span className="imm-tune-label">显示</span>
            <div className="imm-tune-segs" role="group" aria-label="歌词显示">
              {presentation.map(([key, text]) => (
                <button key={key} type="button" className="imm-tune-seg"
                  aria-pressed={tuning.presentation === key} onClick={() => update({ presentation: key })}>{text}</button>
              ))}
            </div>
          </div>}
          {hasLyrics && <div className="imm-tune-row">
            <span className="imm-tune-label">排版</span>
            <div className="imm-tune-segs" role="group" aria-label="歌词排版">
              {layout.map(([key, text]) => (
                <button key={key} type="button" className="imm-tune-seg"
                  title={native ? '切换到清晰逐字 · ' + text : text}
                  aria-pressed={!native && tuning.layout === key}
                  onClick={() => update(native ? { presentation: 'sweep', layout: key } : { layout: key })}>{text}</button>
              ))}
            </div>
          </div>}
        </div>
      )}
    </div>
  </>
}
