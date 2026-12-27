import type { ReactNode } from 'react'
import { usePlayer } from '../store'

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

export default function FxMenu({ current }: { current: string }): React.JSX.Element {
  const open = usePlayer(s => s.setImmersive)
  return (
    <div className="np-fx">
      <button className="np-fx-btn" title={'普通歌词样式 · ' + current} aria-label="特效"
        aria-haspopup="dialog" onClick={() => open('editor')}>
        <span className="np-fx-glyph" aria-hidden="true">
          <svg viewBox="0 0 22 14" width="21" height="13" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="5.4" cy="3.8" r="2.3" />
            <path d="M9.6 3.8H18.6" />
            <path d="M2.4 10.2H11.4" />
            <circle cx="15.6" cy="10.2" r="2.3" />
          </svg>
        </span>
      </button>
    </div>
  )
}
