import { useEffect, useState } from 'react'
import { usePlayer } from '../store'
import type { Route } from '../types'
import { IconBack, IconClose, IconMaximize, IconMinimize, IconRestore } from './Icons'

/** 仅详情/搜索这类下级页面显示返回，顶层页无返回 */
const BACK_PAGES = new Set<Route['name']>(['album', 'artist', 'playlist', 'search'])

export default function TitleBar({ children }: { children?: React.ReactNode }): React.JSX.Element {
  const route = usePlayer((s) => s.route)
  const back = usePlayer((s) => s.back)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.fn.window.isMaximized().then((v: boolean) => setMaximized(v))
  }, [])

  const toggle = async (): Promise<void> => {
    const v = await window.fn.window.toggleMaximize()
    setMaximized(Boolean(v))
  }

  return (
    <div className="titlebar">
      {children ?? (BACK_PAGES.has(route.name) && (
        <button className="tb-back" title="返回" onClick={back}>
          <IconBack size={16} />
        </button>
      ))}
      <div className="tb-spacer" />
      <div className="win-controls">
        <button title="最小化" onClick={() => void window.fn.window.minimize()}>
          <IconMinimize />
        </button>
        <button title={maximized ? '向下还原' : '最大化'} onClick={() => void toggle()}>
          {maximized ? <IconRestore /> : <IconMaximize />}
        </button>
        <button className="close" title="关闭" onClick={() => void window.fn.window.close()}>
          <IconClose />
        </button>
      </div>
    </div>
  )
}
