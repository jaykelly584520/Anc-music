import { useEffect, useRef, useState } from 'react'
import { sourceTitle } from './components/accounts/AccountHub'
import Immersive from './components/Immersive'
import { leaveEffects, toggleEffectsFullscreen } from './components/immersive/enterMode'
import NowPlaying from './components/NowPlaying'
import PlayerBar from './components/PlayerBar'
import QueuePanel from './components/QueuePanel'
import Sidebar from './components/Sidebar'
import TitleBar from './components/TitleBar'
import TrackContextMenu from './components/TrackContextMenu'
import TrackInfoDialog from './components/TrackInfoDialog'
import Albums from './pages/Albums'
import Artists from './pages/Artists'
import Detail from './pages/Detail'
import Home from './pages/Home'
import Health from './pages/Health'
import LocalMusic from './pages/LocalMusic'
import Playlists from './pages/Playlists'
import Recent from './pages/Recent'
import Search from './pages/Search'
import Settings from './pages/Settings'
import Songs from './pages/Songs'
import { resetLibraryCache } from './api'
import { changeHeart, syncFavorites, updateFavoriteAccounts, useAccountVersion } from './favoriteActions'
import AppleHeartDialog from './components/AppleHeartDialog'
import ApplePlayerPanel from './components/ApplePlayerPanel'
import { useApplePanel } from './applePanel'
import Favorites from './pages/Favorites'
import SpotifyPlayer, { spotifyRoute } from './pages/SpotifyPlayer'
import { useClickOutside } from './hooks/useClickOutside'
import { overlayDepth, useOverlayLayer } from './hooks/overlayStack'
import { usePlayer } from './store'
import { queueControls } from './playModes'
import { watchPlaybackSpace } from './playbackSpace'
import { coverKey, coverUrl } from './utils'
import type { Route } from './types'
import { useOnlineUpdates } from './updates'

/** 快捷键 L：收藏 / 取消收藏当前曲目（与播放条、右键菜单同一套接口） */
function toggleFavoriteCurrent(): void {
  const st = usePlayer.getState()
  const track = st.index >= 0 ? st.queue[st.index] : undefined
  if (track) changeHeart(track)
}

/**
 * 主界面环境底（v2.10.135）：把当前封面糊成一层暖光铺在窗口最底下，
 * 侧栏/内容/播放条都是薄玻璃，底下有东西透上来才叫毛玻璃。
 * 没在放歌、拿不到封面时退回主题光晕，不会露一片死黑。
 */
function AppAmbient(): React.JSX.Element {
  const port = usePlayer((s) => s.proxyPort)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const cur = queue[index] ?? null
  const art = coverUrl(port, cur ? coverKey(cur) : null, 640)
  return (
    <div className="app-bg" aria-hidden="true">
      {art ? <div className="app-bg-art" style={{ backgroundImage: `url("${art}")` }} /> : null}
      <div className="app-bg-scrim" />
    </div>
  )
}

/** 未登录时内容区的轻量引导：不拦路，只告诉你去哪儿登录 */
function NoLibrary(): React.JSX.Element {
  return (
    <div className="nolib">
      <div className="nolib-card">
        <div className="nolib-record" aria-hidden="true" />
        <div className="nolib-title">从哪里开始听？</div>
        <p className="nolib-body">
          可连接 NAS、切换在线音源，或播放电脑里的音乐。
        </p>
        <div className="nolib-acts">
          <button
            className="btn btn-primary"
            onClick={() => usePlayer.setState({ route: { name: 'settings' }, history: [] })}
          >
            选择音源
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => usePlayer.setState({ route: { name: 'local' }, history: [] })}
          >
            播放本地音乐
          </button>
        </div>
      </div>
    </div>
  )
}

function renderPage(route: Route): React.JSX.Element {
  switch (route.name) {
    case 'home':
      return <Home />
    case 'songs':
      return <Songs title="歌曲" />
    case 'favorites':
      return <Favorites />
    case 'recent-added':
      return <Recent mode="added" />
    case 'recent-played':
      return <Recent mode="played" />
    case 'albums':
      return <Albums />
    case 'artists':
      return <Artists />
    case 'playlists':
      return <Playlists />
    case 'album':
      return <Detail kind="album" guid={route.guid} />
    case 'artist':
      return <Detail kind="artist" guid={route.guid} />
    case 'playlist':
      return <Detail kind="playlist" guid={route.guid} />
    case 'search':
      return <Search />
    case 'local':
      return <LocalMusic />
    case 'health':
      return <Health />
    case 'settings':
      return <Settings />
    default:
      return <Home />
  }
}

export default function App(): React.JSX.Element {
  const ready = usePlayer((s) => s.ready)
  const appleOpen = useApplePanel(s => s.visible)
  useOnlineUpdates()
  const authed = usePlayer((s) => s.authed)
  const source = usePlayer((s) => s.source)
  const route = usePlayer((s) => s.route)
  const favoriteVersion = useAccountVersion()
  const nasRev = usePlayer(s => s.nasRev)
  useEffect(() => {
    if (!ready) return
    const refresh = () => { void syncFavorites(source).catch(() => {}) }
    refresh()
    window.addEventListener('focus',refresh)
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 180000)
    return () => { window.removeEventListener('focus',refresh); window.clearInterval(timer) }
  }, [source, authed, ready, favoriteVersion, nasRev])
  const previousSource = useRef(source)
  const [switched, setSwitched] = useState(false)
  useEffect(() => {
    if (previousSource.current === source) return
    previousSource.current = source
    setSwitched(true)
    const timer = window.setTimeout(() => setSwitched(false), 2400)
    return () => window.clearTimeout(timer)
  }, [source])
  const theme = usePlayer((s) => s.config.theme)
  const showLyrics = usePlayer((s) => s.showLyrics)
  const showQueue = usePlayer((s) => s.showQueue)
  /**
   * v2.11.6：队列面板的「点外部关闭」不再只靠 .queue-backdrop（z-index 13）——
   * 标题栏(30)、正在播放层(50)、封面舞台(20) 这些都压在遮罩上面，点上去收不到事件，
   * 表现就是「点别处不关闭」。这里补一条按落点判定的监听，遮罩继续负责视觉压暗。
   * v2.11.7：触发器不认文案了，改认 data-queue-toggle。
   */
  const queueRef = useRef<HTMLDivElement>(null)
  useClickOutside(queueRef, showQueue, () => usePlayer.setState({ showQueue: false }), queueControls)

  /**
   * v2.11.9：Esc 走统一浮层栈（hooks/overlayStack）——队列、沉浸层队列、
   * 样式面板、右键菜单、信息弹窗、特效菜单、排序下拉、睡眠弹窗各自入栈，
   * Esc 只关栈顶那一层；栈空才落到「退出沉浸」。
   * 沉浸层那两个浮层由 Immersive 自己注册（它才是持有者），这里只挂主界面队列。
   */
  useOverlayLayer('queue', showQueue, () => usePlayer.setState({ showQueue: false }))
  const immersive = usePlayer((s) => s.immersive)
  const audioError = usePlayer((s) => s.audioError)
  const init = usePlayer((s) => s.init)

  useEffect(() => {
    void init()
  }, [init])

  // 主题：system 时跟随系统偏好
  useEffect(() => {
    const apply = (): void => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const dark = theme === 'dark' || (theme === 'system' && prefersDark)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    }
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])

  useEffect(() => {
    void updateFavoriteAccounts()
    return window.fn.platforms.onChanged(() => { resetLibraryCache(); void updateFavoriteAccounts() })
  }, [])

  // 本地和平台歌曲不依赖飞牛登录。未登录时不主动取流飞牛曲目。
  useEffect(() => {
    if (!ready) return
    const id = window.setTimeout(() => usePlayer.getState().restoreLastSession(authed), 900)
    return () => window.clearTimeout(id)
  }, [ready, authed])

  // 全局媒体键：不聚焦窗口也能播放/暂停、上一首、下一首
  useEffect(() => {
    const off = window.fn.onMediaKey((action) => {
      const st = usePlayer.getState()
      if (action === 'toggle') st.toggle()
      else if (action === 'next') st.next(false)
      else st.prev()
    })
    return () => {
      off()
    }
  }, [])

  // 登录过期
  useEffect(() => {
    const off = window.fn.onAuthExpired(() => {
      usePlayer.setState({ authed: false, authError: '登录已过期，请重新登录' })
    })
    return () => {
      off()
    }
  }, [])

  // NAS 曲库变了（删歌成功）：让列表页按 nasRev 重拉
  useEffect(() => {
    const off = window.fn.nas.onChanged(() => {
      usePlayer.getState().bumpNas()
    })
    return () => {
      off()
    }
  }, [])

  // 快捷键
  useEffect(() => watchPlaybackSpace(window, () => { if (!useApplePanel.getState().visible) usePlayer.getState().toggle() }), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (useApplePanel.getState().visible) return
      const el = e.target as HTMLElement | null
      const typing =
        !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        // v2.11.9：浮层栈非空时，栈顶那层已经在捕获阶段把 Esc 吃掉了（overlayStack.ts），
        // 这里只处理「没有任何浮层」的默认语义：退出沉浸。
        if (overlayDepth() > 0) return
        const state = usePlayer.getState()
        state.setImmersive(leaveEffects(state.immersive))
        return
      }
      // F：全屏沉浸特效开关（输入框内不触发）
      if ((e.key === 'f' || e.key === 'F') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if (e.repeat || e.isComposing) return
        const state = usePlayer.getState()
        state.setImmersive(toggleEffectsFullscreen(state.immersive))
        return
      }
      if (e.ctrlKey && e.key === 'ArrowRight' && !typing) {
        e.preventDefault()
        usePlayer.getState().next(false)
      }
      if (e.ctrlKey && e.key === 'ArrowLeft' && !typing) {
        e.preventDefault()
        usePlayer.getState().prev()
      }
      // M：静音切换
      if ((e.key === 'm' || e.key === 'M') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if (!e.repeat) usePlayer.getState().toggleMute()
        return
      }
      // L：收藏 / 取消收藏当前曲
      if ((e.key === 'l' || e.key === 'L') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if (!e.repeat) toggleFavoriteCurrent()
        return
      }
      // + / -：音量步进 5%（= 与 + 同键，- 与 _ 同键）
      if ((e.key === '=' || e.key === '+' || e.key === '-' || e.key === '_') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        const vs = usePlayer.getState()
        const step = e.key === '=' || e.key === '+' ? 0.05 : -0.05
        vs.setVolume(Math.min(1, Math.max(0, vs.volume + step)))
        return
      }
      // ← / →：快退 / 快进 5 秒（Ctrl+方向仍是切歌）
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        const vs = usePlayer.getState()
        if (!vs.queue.length) return
        const delta = e.key === 'ArrowRight' ? 5 : -5
        vs.seek(Math.max(0, Math.min(vs.duration || 0, vs.currentTime + delta)))
        return
      }
      // Ctrl+R / F5：重新拉取曲库（飞牛回收站还原、NAS 外部改动后手动同步）
      if ((e.ctrlKey && (e.key === 'r' || e.key === 'R')) || e.key === 'F5') {
        e.preventDefault()
        usePlayer.getState().bumpNas()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 播放错误提示自动消失
  useEffect(() => {
    if (!audioError) return
    const timer = setTimeout(() => usePlayer.setState({ audioError: null }), 5200)
    return () => clearTimeout(timer)
  }, [audioError])

  if (!ready) {
    return (
      <div className="app">
        <AppAmbient />
        <TitleBar />
        <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <div className="loading">
            <div className="spinner" />
            正在启动…
          </div>
        </div>
      </div>
    )
  }

  // 没登录不再整页跳登录（v2.10.132）：软件照常打开，只有内容区显示「还没连曲库」的引导，
  // 设置页永远可达，登录入口就在 设置 → 账号 里。
  return (
    <div className="app">
      <AppAmbient />
      <TitleBar />
      <div className="workspace">
        <Sidebar />
        <div className="content">
          <div className="content-scroll" key={(route.name === 'settings' ? '' : source) + JSON.stringify(route)}>
            {/* v2.10.137：曲库来源切到某个平台时，不需要飞牛登录也能浏览该平台的歌 */}
            {source === 'spotify' && spotifyRoute(route)
              ? <SpotifyPlayer route={route} blocked={!!(showQueue || showLyrics || immersive || appleOpen)} />
              : authed || route.name === 'favorites' || route.name === 'settings' || route.name === 'local' || source !== 'fnos'
                ? renderPage(route) : <NoLibrary />}
          </div>
        </div>
      </div>
      {!immersive && <PlayerBar />}
      {/* 队列面板挂在 app 根节点：放 .content 里会被层叠上下文压到遮罩下面，点了就关 */}
      {showQueue && <QueuePanel ref={queueRef} />}
      {showLyrics && <NowPlaying />}
      {immersive && <Immersive />}
      <TrackContextMenu />
      <AppleHeartDialog />
      <ApplePlayerPanel />
      <TrackInfoDialog />
      {/* 播放队列打开时：点击面板以外任意区域关闭 */}
      {showQueue && (
        <div className="queue-backdrop" onClick={() => usePlayer.setState({ showQueue: false })} />
      )}
      {switched && route.name === 'home' && !audioError &&
        <div className="toast" role="status" onClick={() => setSwitched(false)}>已切换到{sourceTitle(source)}</div>}
      {audioError && (
        <div className="toast" onClick={() => usePlayer.setState({ audioError: null })}>
          {audioError}
        </div>
      )}
    </div>
  )
}
