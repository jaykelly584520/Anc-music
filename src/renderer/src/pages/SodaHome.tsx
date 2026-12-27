import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, ListMusic, RefreshCw } from 'lucide-react'
import { SODA_FEEDS, playlistStation, type SodaFeed } from '../../../shared/sodaRadio'
import { api } from '../api'
import { platformLibrary } from '../platformLibrary'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { artistNames, coverKey } from '../utils'
import type { Playlist, Track } from '../types'
import { stationHue } from '../stationArtwork'
import Cover from '../components/Cover'
import HeartButton from '../components/HeartButton'
import PlayingIndicator from '../components/PlayingIndicator'
import { IconHeart, IconMore, IconPlay, IconShuffle } from '../components/Icons'
import './sodaHome.css'

function MyMusic({ lists }: { lists: Playlist[] }) {
  const navigate = usePlayer(s => s.navigate)
  const play = usePlayer(s => s.playCollection)
  const mine = [...lists].sort((a, b) => Number(!!b.isLiked) - Number(!!a.isLiked))
  return <section className="soda-mine">
    <div className="soda-heading">
      <h2>我的音乐</h2>
      <button onClick={() => navigate({ name: 'playlists' })}>全部歌单 <ChevronRight size={14}/></button>
    </div>
    <div className="soda-my-lists">
      {mine.slice(0, 4).map(p => <div key={p.guid} className="soda-list">
        <button className="soda-list-open" onClick={() => navigate(p.isLiked ? {name:'favorites'} : { name:'playlist', guid:p.guid })}>
          <span className="soda-art">{p.isLiked ? <IconHeart /> : <ListMusic size={17}/>}
            <Cover coverId={p.coverId} size={112} />
          </span>
          <span className="soda-info"><b>{p.name}</b>
            {p.trackCount != null && p.trackCount > 0 && <small>{p.trackCount} 首</small>}
          </span>
        </button>
        <button className="soda-icon" title={'播放' + p.name} onClick={() => void play(() => api.playlistTracks(p.guid))}>
          <IconPlay size={14}/>
        </button>
      </div>)}
    </div>
  </section>
}

const stationPreview = 12

function Stations({ stations }: { stations: Playlist[] }) {
  const play = usePlayer(s => s.playCollection)
  const navigate = usePlayer(s => s.navigate)
  const current = usePlayer(s => s.sodaQueue?.station)
  const [group, setGroup] = useState('')
  const [expanded, setExpanded] = useState(false)
  const groups = [...new Set(stations.map(p => p.radioGroup).filter((g): g is string => !!g))]
  const selected = group ? stations.filter(p => p.radioGroup === group) : stations
  return <section className="soda-stations">
    <div className="soda-heading">
      <h2>场景电台</h2>
      {groups.length > 1 && <div role="group" aria-label="电台分类" className="soda-groups">
        {['', ...groups].map(name => <button key={name} aria-pressed={name === group}
          onClick={() => { setGroup(name); setExpanded(false) }}>{name || '全部'}</button>)}
      </div>}
      {selected.length > stationPreview && <button aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        {expanded ? '收起' : '展开全部 · ' + selected.length}
      </button>}
    </div>
    <div className="soda-station-grid">
      {(expanded ? selected : selected.slice(0, stationPreview)).map(p => {
        const channel = playlistStation(p.guid)!
        return <div className="soda-station" key={p.guid} data-active={current === channel}
          style={{'--hue': stationHue(channel)} as React.CSSProperties}>
          <button title={'播放' + p.name + '电台'} className="soda-station-play"
            onClick={() => void play(async () => ({list:await platformLibrary.sodaRadio(channel)}), 'play', channel)}>
            <span className="soda-frequency" aria-hidden="true">
              <i/><i/><i/><i/><i/><i/><i/>
              {p.coverId && current !== channel && <Cover coverId={p.coverId} size={64}/>}
              <IconPlay size={14}/>
            </span>
            <span>{p.name}</span>
          </button>
          <button className="soda-icon" title={'查看' + p.name + '曲目'}
            onClick={() => navigate({name:'playlist',guid:p.guid})}><ChevronRight size={16}/></button>
        </div>
      })}
    </div>
  </section>
}

// Measure the scroll pane, not the screen. The banner, optional personal
// playlists and station rows all have different heights at different UI scales.
function useSongCapacity() {
  const grid = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(0)
  useLayoutEffect(() => {
    const list = grid.current
    const view = list?.closest<HTMLElement>('.content-scroll')
    const home = list?.closest<HTMLElement>('.soda-home')
    if (!list || !view || !home) return
    const measure = () => {
      const row = list.firstElementChild?.getBoundingClientRect().height
      if (!row || !view.clientHeight) return
      const css = getComputedStyle(list)
      const columns = css.gridTemplateColumns.split(' ').length
      const gap = parseFloat(css.rowGap) || 0
      // Exclude the variable song grid itself and any manually expanded stations.
      const stations = home.querySelector('.soda-station-grid')
      const end = stations?.children[stationPreview - 1] ?? home
      const used = end.getBoundingClientRect().bottom - view.getBoundingClientRect().top
        + view.scrollTop - list.getBoundingClientRect().height + parseFloat(getComputedStyle(view).paddingBottom)
      const rows = Math.max(3, Math.floor((view.clientHeight - used + gap + .5) / (row + gap)))
      setLimit(columns * rows)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [view, home, list, home.previousElementSibling, ...home.querySelectorAll('.soda-heading')]) {
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [])
  return { grid, limit }
}

function recommendation(feed: SodaFeed, songs: Track[]) {
  return { feed, songs, covers: songs, pages: 0, repeats: 0 }
}

type Props = { Collage: React.ComponentType<{ tracks: Track[]; onPlayAlbum: (guid: string) => void }> }

function Recommendations({ tracks, playlists, Collage }: Props & { tracks: Track[]; playlists: Playlist[] }) {
  const { grid, limit } = useSongCapacity()
  const [batch, setBatch] = useState(() => recommendation('DEFAULT', tracks))
  const { feed, songs, covers } = batch
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState<SodaFeed>()
  const [warning, setWarning] = useState('')
  const pending = useRef(0)
  const play = usePlayer(s => s.playQueue)
  const shuffle = usePlayer(s => s.playShuffle)
  const openMenu = usePlayer(s => s.openCtx)
  const currentGuid = usePlayer(s => s.queue[s.index]?.guid)
  const mine = playlists.filter(p => !playlistStation(p.guid))
  const stations = playlists.filter(p => playlistStation(p.guid))
  const playCover = useCallback((guid: string) => {
    const index = songs.findIndex(song => song.guid === guid)
    if (index >= 0) play(songs, index, feed)
  }, [songs, feed, play])
  useEffect(() => () => { ++pending.current }, [])

  // Keep already loaded pages when the pane shrinks. Only a new selection
  // replaces the cover wall. Never mutate a list handed off to the player.
  const needsMore = !loading && songs.length > 0 && songs.length < limit && batch.pages < 10 && batch.repeats < 2
  useEffect(() => {
    if (!needsMore) return
    const request = pending.current
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const page = await platformLibrary.sodaRadio(feed).catch(() => [])
      if (cancelled || pending.current !== request || !page.length) return
      const seen = new Set(songs.map(s => s.guid))
      const more: Track[] = []
      for (const song of page) {
        if (seen.has(song.guid)) continue
        seen.add(song.guid)
        more.push(song)
      }
      setBatch({ ...batch, songs: songs.concat(more), pages: batch.pages + 1,
        repeats: more.length ? 0 : batch.repeats + 1 })
    }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [batch, feed, songs, needsMore])

  async function refresh(next: SodaFeed) {
    const request = ++pending.current
    setLoading(next)
    setWarning('')
    try {
      const list = await platformLibrary.sodaRadio(next)
      if (request !== pending.current) return
      if (!list.length) { setWarning('暂时没有新推荐，请稍后再试'); return }
      setBatch(recommendation(next, list))
      setExpanded(false)
    } catch {
      if (request === pending.current) setWarning('暂时无法刷新推荐，请稍后重试')
    } finally {
      if (request === pending.current) setLoading(undefined)
    }
  }

  return <>
    {songs.length > 0 && <section className="hero" aria-label="汽水推荐">
      <Collage tracks={covers} onPlayAlbum={playCover}/>
      <div className="hero-shade" />
      <div className="hero-content">
        <div className="hero-tag">汽水音乐</div>
        <div className="hero-title">{feed === 'DEFAULT' ? '为你推荐' : SODA_FEEDS[feed] + '推荐'}</div>
        <div className="hero-sub">{songs.length} 首 · 点击封面直接播放</div>
        <div className="hero-actions">
          <button className="hero-btn primary" onClick={() => play(songs, 0, feed)}>
            <IconPlay size={15}/> 开始播放
          </button>
          <button className="hero-btn ghost soda-shuffle"
            title={feed === 'DEFAULT' ? '持续随机播放，推荐重复时从汽水场景电台补歌' : '持续随机播放' + SODA_FEEDS[feed] + '推荐'}
            onClick={() => shuffle(songs, undefined, feed)}>
            <IconShuffle size={15}/> 随便听听
          </button>
        </div>
      </div>
    </section>}

    <div className="soda-home">
      {!!mine.length && <MyMusic lists={mine}/>}
      <section aria-busy={!!loading}>
        <div className="soda-heading">
          <h2>推荐歌曲</h2>
          <div className="soda-groups soda-feeds" role="group" aria-label="推荐偏好">
            {(Object.keys(SODA_FEEDS) as SodaFeed[]).map(mode =>
              <button key={mode} aria-pressed={feed === mode} disabled={loading === mode}
                onClick={() => void refresh(mode)}>{SODA_FEEDS[mode]}</button>)}
          </div>
          <button className="soda-refresh" disabled={!!loading} onClick={() => void refresh(feed)}>
            <RefreshCw size={13} className={loading ? 'spin' : ''}/>{loading ? '换歌中…' : '换一批'}
          </button>
          {(expanded || songs.length > limit) && <button aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
            {expanded ? '收起' : '展开全部 · ' + songs.length}
          </button>}
        </div>
        {(warning || !songs.length) && <p className="soda-warning" role="status">{warning || '暂时没有推荐歌曲，可以换一批或选择电台'}</p>}
        <div className="soda-songs" ref={grid}>
          {(expanded || !limit ? songs : songs.slice(0, limit)).map((song, i) => (
            <div key={song.guid} className="soda-song" data-current={currentGuid === song.guid}
              onContextMenu={e => { e.preventDefault(); openMenu({x:e.clientX,y:e.clientY,track:song,list:songs,index:i}) }}>
              <button className="soda-song-play" aria-current={currentGuid === song.guid || undefined} title={song.title + ' · ' + artistNames(song)}
                onClick={() => play(songs, i, feed)}>
                <span className="soda-art"><IconPlay size={15}/><Cover coverId={coverKey(song)} size={110}/></span>
                <span className="soda-info">
                  <span className="soda-song-title">
                    <b dir="auto">{song.title}</b>
                    {currentGuid === song.guid && <PlayingIndicator size={13} />}
                  </span>
                  <small dir="auto">{artistNames(song)}</small>
                </span>
              </button>
              <HeartButton track={song} size={15}/>
              <button className="soda-icon" aria-label={'更多操作 · ' + song.title}
                onClick={e => { const r = e.currentTarget.getBoundingClientRect()
                  openMenu({x:r.right - 155,y:r.bottom,track:song,list:songs,index:i}) }}><IconMore size={15}/></button>
            </div>
          ))}
        </div>
      </section>
      {!!stations.length && <Stations stations={stations}/>}
    </div>
  </>
}

export default function SodaHome({ Collage }: Props) {
  const { data, loading, error, reload } = useAsync(api.sodaHome, [])
  if (loading) return <div className="loading"><div className="spinner"/>正在加载汽水音乐…</div>
  if (error || !data) return <div className="empty">{error || '汽水音乐暂不可用'} <button className="btn btn-ghost" onClick={reload}>重试</button></div>
  return <Recommendations {...data} Collage={Collage}/>
}
