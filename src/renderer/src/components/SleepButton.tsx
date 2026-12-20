import { useEffect, useState } from 'react'
import { usePlayer } from '../store'
import { useOverlayLayer } from '../hooks/overlayStack'

const OPTS: number[] = [15, 30, 45, 60, 90]

const two = (n: number): string => `${n}`.padStart(2, '0')

/**
 * v2.11.0 睡眠定时器（播放条右侧的月亮按钮）。
 *
 * 到点不硬停：store 里走 1.6s 长淡出再 pause，淡变由 GainNode 的音频时钟推进，
 * 主线程再卡也不会卡在「音量 0 但还在播」的中间态。
 */
export default function SleepButton(): React.JSX.Element {
  const sleepEndsAt = usePlayer((s) => s.sleepEndsAt)
  const setSleepTimer = usePlayer((s) => s.setSleepTimer)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // v2.11.9：睡眠弹窗入浮层栈，Esc 只收它
  useOverlayLayer('sleep-pop', open, () => setOpen(false))

  useEffect(() => {
    if (!sleepEndsAt) return undefined
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [sleepEndsAt])

  const leftMs = sleepEndsAt ? Math.max(0, sleepEndsAt - now) : 0
  const active = sleepEndsAt != null && leftMs > 0
  const leftText = `${two(Math.floor(leftMs / 60000))}:${two(Math.floor((leftMs % 60000) / 1000))}`

  return (
    <div className="sleep-wrap">
      <button
        className={`icon-btn${active ? ' on' : ''}`}
        title={active ? `睡眠定时：还剩 ${leftText}（点击修改/取消）` : '睡眠定时器'}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5 8.6 8.6 0 1 0 11.1 20.5 8.6 8.6 0 0 0 9.4 3.5Z" />
        </svg>
        {active && <span className="sleep-left">{leftText}</span>}
      </button>

      {open && (
        <div className="sleep-pop" onMouseLeave={() => setOpen(false)}>
          <div className="sleep-pop-title">到点淡出暂停</div>
          {OPTS.map((m) => (
            <button
              key={m}
              className="sleep-opt"
              onClick={() => {
                setSleepTimer(m)
                setOpen(false)
              }}
            >
              {m} 分钟后
            </button>
          ))}
          <button
            className="sleep-opt cancel"
            disabled={!active}
            onClick={() => {
              setSleepTimer(null)
              setOpen(false)
            }}
          >
            取消定时
          </button>
        </div>
      )}
    </div>
  )
}
