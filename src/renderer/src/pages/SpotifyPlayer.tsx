import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Route } from '../types'
import type { SpotifyPage } from '../../../shared/spotify'
import { usePlayer } from '../store'
import { IconHeart, IconRefresh } from '../components/Icons'
import './spotify-player.css'

export const spotifyRoute = (r: Route) =>
  ['home','favorites','search','songs','playlists','albums','artists'].includes(r.name)

export default function SpotifyPlayer({route,blocked}: {route: Route; blocked: boolean}) {
  const host = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<SpotifyPage>(route.name === 'songs' ? 'favorites' : route.name as SpotifyPage)
  const [text,setText] = useState(route.name === 'search' ? route.q : '')
  const [query,setQuery] = useState(text)
  const [revision, setRevision] = useState(0)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const covered = usePlayer(s => !!(s.infoTrack || s.ctx))
  const nav = usePlayer(s => s.navigate)
  const playing = usePlayer(s => s.playing || s.pendingPlay)
  const toggle = usePlayer(s => s.toggle)
  const visible = !blocked && !covered && !playing && !loading && !error
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    const failure = () => {
      if (live) { setLoading(false); setError('Spotify 官方播放器加载失败，请重试或在浏览器中打开。') }
    }
    const off = window.fn.platforms.onSpotifyFailed(failure)
    void window.fn.platforms.spotify(revision ? 'reload' : 'load', page, query)
      .then(result => {
        if (!live) return
        if (result.ok) setLoading(false)
        else failure()
      }).catch(failure)
    return () => { live = false; off() }
  },[page,query,revision])
  useLayoutEffect(() => {
    const el = host.current
    const bounds = window.fn.platforms.spotifyBounds
    if (!el || !visible) { bounds(null); return }
    const update = () => {
      const {x,y,width,height} = el.getBoundingClientRect()
      bounds({x,y,width,height})
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    window.addEventListener('resize',update)
    window.addEventListener('scroll',update,true)
    const frame = requestAnimationFrame(update)
    update()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize',update)
      window.removeEventListener('scroll',update,true)
      bounds(null)
    }
  },[visible])
  const browser = async () => {
    try {
      const result = await window.fn.platforms.spotify('browser', page, query, true)
      if (!result.ok) throw Error()
    } catch { setError('无法打开浏览器，请检查默认浏览器设置。') }
  }
  return <section className="spotify-page" aria-label="Spotify 官方播放器">
    <div className="spotify-toolbar">
      <strong>Spotify</strong>
      <form onSubmit={e => {
        e.preventDefault()
        if (page === 'search' && text.trim() === query) setRevision(v => v+1)
        setPage('search'); setQuery(text.trim())
      }}>
        <input type="search" placeholder="搜索 Spotify 或粘贴分享链接" value={text}
          onChange={e=>setText(e.target.value)} aria-label="搜索 Spotify" maxLength={250} autoFocus={route.name === 'search'} />
        <button className="btn btn-ghost">搜索</button>
      </form>
      <button className="btn btn-ghost" onClick={() => { setPage('favorites'); nav({name:'favorites'}) }}>
        <IconHeart size={14}/>喜欢的歌曲
      </button>
      <button className="btn btn-ghost" onClick={() => { setPage('login'); setText(''); setQuery('') }}>登录</button>
      <button className="btn btn-ghost" onClick={() => void browser()}>浏览器 ↗</button>
      <button className="page-refresh" title="重新加载 Spotify" aria-label="重新加载 Spotify" onClick={() => setRevision(v=>v+1)}>
        <IconRefresh size={15} className={loading ? 'spin' : ''}/>
      </button>
    </div>
    <div ref={host} className="spotify-canvas">
      {playing ? <button className="btn btn-primary" onClick={toggle}>暂停当前歌曲，返回 Spotify</button>
        : error ? <div role="alert">{error} <button className="ac-link" onClick={() => setRevision(v => v + 1)}>重试</button></div>
        : loading ? <div className="loading" role="status"><div className="spinner"/>正在加载 Spotify…</div> : null}
    </div>
    <div className="spotify-foot">请在 Spotify 官方播放器中播放和管理喜欢的歌曲。若登录受限或只能试听，可切换到浏览器。</div>
  </section>
}
