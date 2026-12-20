import { useLayoutEffect, useRef } from 'react'
import { ArrowLeft, ChevronLeft, Library, Music2, RotateCw, Square, Play, Pause } from 'lucide-react'
import { openAppleMusic, retryAppleMusic } from '../applePlayback'
import { appleSignal, stopApplePanel, useApplePanel } from '../applePanel'
import { useOverlayLayer } from '../hooks/overlayStack'
import { pauseForApple } from '../store'
import TitleBar from './TitleBar'
import './applePlayer.css'

/** One native child view, relative to the Electron client area. Don't send any
 * screen coordinates, or assume that Chromium zoom equals Windows DPI. */
export default function ApplePlayerPanel(): React.JSX.Element | null {
  const { active, visible, playing, started, signedIn, loading, sheet, error } = useApplePanel()
  const dialog = useRef<HTMLDialogElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const collapse = () => useApplePanel.setState({ visible: false })
  useOverlayLayer('apple-player', visible, collapse)
  useLayoutEffect(() => window.fn.platforms.onAppleState?.(event => {
    if (event === 'open' || (event === 'playing' && useApplePanel.getState().active)) pauseForApple()
    appleSignal(event)
  }), [])
  useLayoutEffect(() => {
    const el = dialog.current
    if (!visible || !el) return
    el.showModal()
    return () => el.close()
  }, [visible])
  useLayoutEffect(() => {
    const host = slot.current
    if (!visible || error || !host) return
    const layout = () => {
      const b = host.getBoundingClientRect()
      const width = window.innerWidth, height = window.innerHeight
      window.fn.platforms.appleBounds({
        left: Math.max(0, b.left / width), right: Math.min(1, b.right / width),
        top: Math.max(0, b.top / height), bottom: Math.min(1, b.bottom / height)
      })
    }
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(host)
    window.addEventListener('resize', layout)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', layout)
      window.fn.platforms.appleBounds(null)
    }
  }, [visible, error])
  if (!active) return null

  const status = error ? '加载失败' : loading ? '正在加载' : playing ? '正在播放' : started ? '已暂停' : signedIn ? '已登录' : ''
  const fail = () => appleSignal('startup-error')
  const end = <button type="button" title="停止并关闭 Apple Music，保留登录状态" aria-label="停止并关闭 Apple Music"
    onClick={stopApplePanel}><Square size={12} fill="currentColor" /><span>停止</span></button>
  if (!visible) return <div className="apple-mini">
    <button type="button" onClick={() => useApplePanel.setState({visible: true})} title="返回内置播放器">
      <Music2 size={15} /><strong>Apple Music</strong>{status && <small>{status}</small>}
    </button>
    {started && !error && <button type="button" title={playing ? '暂停 Apple Music' : '继续播放 Apple Music'}
      onClick={() => window.fn.platforms.appleCommand(playing ? 'pause' : 'resume')}>
      {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
    </button>}
    {end}
  </div>
  return <dialog ref={dialog} className="apple-panel" aria-label="Apple Music 内置播放器"
    onCancel={event => { event.preventDefault(); collapse() }}>
    <TitleBar>
      <div className="apple-toolbar">
        <button type="button" className="apple-return" onClick={collapse} title="收起播放器，音乐可继续播放">
          <ArrowLeft size={16} />返回 Anc
        </button>
        <button type="button" title={sheet ? '关闭登录页' : '上一页'} onClick={() => window.fn.platforms.appleCommand('back')}>
          <ChevronLeft size={17} />
        </button>
        <button type="button" title="刷新" onClick={() => error ? void retryAppleMusic().catch(fail) : window.fn.platforms.appleCommand('reload')}>
          <RotateCw size={14}/>
        </button>
        <button type="button" title="Apple Music 首页" onClick={() => void openAppleMusic('home').catch(fail)}>
          <Music2 size={16} /><strong>Apple Music</strong>
        </button>
        <button type="button" title="我的资料库" onClick={() => void openAppleMusic('library').catch(fail)}>
          <Library size={15} /><span>资料库</span>
        </button>
        <small role="status">{status}</small>
        {end}
      </div>
    </TitleBar>
    <div className="apple-slot" ref={slot}>
      {error ? <div className="apple-failure" role="alert">
        <Music2 size={30}/>
        <strong>{error === 'no-runtime' ? '需要 Microsoft Edge WebView2 运行时'
          : error === 'navigation-error' ? '暂时连不上 Apple Music' : '内置播放器未能启动'}</strong>
        <span>{error === 'no-runtime' ? '请安装 WebView2 运行时后重试。'
          : '可重试，或回到音源设置选择其他播放方式。'}</span>
        <div>
          {error === 'no-runtime' && <button type="button" onClick={() => void window.fn.app.openExternal(
            'https://developer.microsoft.com/microsoft-edge/webview2/')}>打开微软下载页 ↗</button>}
          <button type="button" onClick={() => void retryAppleMusic().catch(fail)}>重试</button>
          <button type="button" onClick={stopApplePanel}>关闭播放器</button>
        </div>
      </div> : <div className="apple-loading"><Music2 size={29} />正在打开 Apple Music…</div>}
    </div>
  </dialog>
}
