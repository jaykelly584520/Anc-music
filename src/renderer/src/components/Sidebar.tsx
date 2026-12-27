import { useEffect, useState } from 'react'
import { usePlayer } from '../store'
import type { Route } from '../types'
import logoMark from '../assets/logo-mark.png'
import logoSign from '../assets/logo-sign.png'
import { useUpdateBadge } from '../updates'
import { StudioCredit } from './StudioCredit'
import {
  IconAlbum,
  IconArtist,
  IconClock,
  IconFolder,
  IconHeart,
  IconHealth,
  IconHome,
  IconNote,
  IconPlaylist,
  IconSearch,
  IconSettings,
  IconSparkle
} from './Icons'

interface NavItem {
  key: string
  label: string
  icon: React.JSX.Element
  route: Route
}

const LIBRARY: NavItem[] = [
  { key: 'home', label: '主页', icon: <IconHome />, route: { name: 'home' } },
  { key: 'songs', label: '歌曲', icon: <IconNote />, route: { name: 'songs' } },
  { key: 'recent-added', label: '最近加入', icon: <IconSparkle />, route: { name: 'recent-added' } },
  { key: 'recent-played', label: '最近播放', icon: <IconClock />, route: { name: 'recent-played' } },
  { key: 'albums', label: '专辑', icon: <IconAlbum />, route: { name: 'albums' } },
  { key: 'artists', label: '艺人', icon: <IconArtist />, route: { name: 'artists' } },
  { key: 'playlists', label: '歌单', icon: <IconPlaylist />, route: { name: 'playlists' } },
  { key: 'favorites', label: '喜欢的歌曲', icon: <IconHeart />, route: { name: 'favorites' } },
  { key: 'local', label: '本地音乐', icon: <IconFolder />, route: { name: 'local' } },
  { key: 'health', label: '曲库体检', icon: <IconHealth />, route: { name: 'health' } }
]

/** 详情/搜索页归属的导航高亮：进专辑详情时「专辑」亮起 */
const ACTIVE_PARENT: Partial<Record<Route['name'], string>> = {
  album: 'albums',
  artist: 'artists',
  playlist: 'playlists',
  search: 'search'
}

export default function Sidebar(): React.JSX.Element {
  const route = usePlayer((s) => s.route)
  const available = useUpdateBadge()
  const source = usePlayer(s => s.source)
  const isNas = source === 'fnos'
  const navLabel = (key: string, label: string) => {
    if (source === 'apple' && key === 'songs') return '歌曲榜'
    if (source === 'apple' && key === 'albums') return '专辑榜'
    if (source === 'qishui' && key === 'playlists') return '歌单与电台'
    return label
  }
  const navigate = usePlayer((s) => s.navigate)
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    const onResize = (): void => setCollapsed(window.innerWidth < 1120)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const go = (r: Route): void => navigate(r)

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <button className="brand" type="button" aria-label="Anc 主页" onClick={() => go({ name: 'home' })}>
        <span className="brand-mark">
          <img src={logoMark} alt="" draggable={false} />
        </span>
        <span className="brand-text">
          <img className="brand-sign" src={logoSign} alt="Anc" draggable={false} />
          <i className="brand-period" aria-hidden="true" />
        </span>
      </button>

      <button
        title="搜索"
        className={`nav-item nav-search${route.name === 'search' ? ' active' : ''}`}
        onClick={() => go({ name: 'search', q: '' })}
        style={{ marginBottom: 4 }}
      >
        <span className="ico">
          <IconSearch />
        </span>
        <span className="label">搜索</span>
      </button>

      <nav aria-label="音乐库">
      {LIBRARY.filter(item => {
        if (isNas) return true
        if (source === 'spotify') return !['songs','recent-played','recent-added'].includes(item.key)
        if (source === 'qishui') return !['albums', 'recent-played', 'recent-added'].includes(item.key)
        return !['artists', 'recent-played', 'recent-added'].includes(item.key)
      }).map((item) => (
        <button
          aria-current={route.name === item.key || ACTIVE_PARENT[route.name] === item.key ? 'page' : undefined}
          data-nav={item.key}
          key={item.key}
          className={`nav-item${route.name === item.key || ACTIVE_PARENT[route.name] === item.key ? ' active' : ''}`}
          onClick={() => go(item.route)}
          title={navLabel(item.key, item.label)}
        >
          <span className="ico">{item.icon}</span>
          <span className="label">{navLabel(item.key, item.label)}</span>
        </button>
      ))}
      </nav>

      <div className="sidebar-foot">
        <button title={available ? "设置 · 有可用更新" : "设置"} className={`nav-item${route.name === 'settings' ? ' active' : ''}`} onClick={() => go({ name: 'settings' })}>
          <span className="ico">
            <IconSettings />
          </span>
          <span className="label">设置</span>
          {available && <span className="update-dot" aria-label="有可用更新" />}
        </button>
        <StudioCredit />
      </div>
    </aside>
  )
}
