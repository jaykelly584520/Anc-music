import { useLayoutEffect, useRef, useState } from 'react'
import { AudioLines, ChevronDown, ChevronLeft, ChevronRight, Library, RefreshCw } from 'lucide-react'
import { api } from '../api'
import { openAppleMusic, useAppleRegion } from '../applePlayback'
import appleMark from '../assets/brands/apple.png'
import Cover from '../components/Cover'
import HeartButton from '../components/HeartButton'
import { IconMore, IconMusic, IconPlay, IconShuffle } from '../components/Icons'
import PlayingIndicator from '../components/PlayingIndicator'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { artistNames, coverKey } from '../utils'
import type { Album, Track } from '../types'
import AppleShelves from './AppleShelves'
import './appleHome.css'

function RankList({ songs, start, end, columns }: {
  songs: Track[]; start: number; end: number; columns: number
}) {
  const play = usePlayer(s => s.playQueue)
  const openMenu = usePlayer(s => s.openCtx)
  const current = usePlayer(s => s.playing ? s.queue[s.index]?.guid : undefined)
  const rows = Math.ceil((end - start) / columns)
  return <div className="am-ranks" style={{ gridTemplateColumns: 'repeat(' + columns + ', minmax(0, 1fr))',
    gridTemplateRows: 'repeat(' + rows + ', auto)' }}>
    {songs.slice(start, end).map((track, i) => {
      const index = i + start
      const active = track.guid === current
      const menu = (x: number, y: number) => openMenu({ x, y, track, index, list: songs })
      return <div className="am-row" key={track.guid} data-current={active} data-first={i % rows === 0 || undefined}
        onContextMenu={e => { e.preventDefault(); menu(e.clientX, e.clientY) }}>
        <button className="am-track" onClick={() => play(songs, index)}
          aria-current={active || undefined} title={track.title + ' · ' + artistNames(track)}>
          <span className="am-number">{index + 1}</span>
          <span className="am-thumbnail"><IconMusic size={17} /><Cover coverId={coverKey(track)} size={120} />
            <span className="am-hover"><IconPlay size={14}/></span>
          </span>
          <span className="am-info">
            <span><b dir="auto">{track.title}</b>{active && <PlayingIndicator size={13} />}</span>
            <small dir="auto">{artistNames(track)}</small>
          </span>
        </button>
        <HeartButton track={track}/>
        <button className="am-more" aria-label={'更多操作 · ' + track.title} onClick={e => {
          const box = e.currentTarget.getBoundingClientRect()
          menu(box.right - 160, box.bottom)
        }}><IconMore size={15}/></button>
      </div>
    })}
  </div>
}

function FeaturedSong({ songs }: { songs: Track[] }) {
  const top = songs[0]
  const play = usePlayer(s => s.playQueue)
  const shuffle = usePlayer(s => s.playShuffle)
  const active = usePlayer(s => s.playing && s.queue[s.index]?.guid === top.guid)
  const art = coverKey(top)
  return <article className="am-feature" aria-label="榜首单曲">
    <Cover className="am-blur" coverId={art} size={112} priority />
    <div className="am-copy">
      <div className="am-tag"><AudioLines size={17} /> 榜首单曲</div>
      <h2 title={top.title} dir="auto">{top.title}</h2>
      <p dir="auto">{artistNames(top)}</p>
      <div className="am-actions">
        <button className="am-play" onClick={() => play(songs, 0)}>{active ? <PlayingIndicator /> : <IconPlay size={14}/>}播放</button>
        <button className="am-random" title="随机播放歌曲榜" aria-label="随机播放歌曲榜" onClick={() => shuffle(songs)}><IconShuffle size={17} /></button>
        <HeartButton track={top} size={17}/>
      </div>
    </div>
    <button className="am-art" onClick={() => play(songs, 0)} aria-label={'播放 ' + top.title}>
      <IconMusic size={48}/><Cover coverId={art} size={660} priority />
    </button>
  </article>
}

function AlbumShelf({ albums, count }: { albums: Album[]; count: number }) {
  const navigate = usePlayer(s => s.navigate)
  const play = usePlayer(s => s.playCollection)
  const [offset, setOffset] = useState(0)
  const last = Math.max(0, albums.length - count)
  const start = Math.min(offset, last)
  return <section className="am-shelf">
    <div className="am-heading">
      <h2>热门专辑</h2>
      <button className="am-all" onClick={() => navigate({name:'albums'})}>全部 {albums.length} <ChevronRight size={14}/></button>
      {last > 0 && <>
        <button className="am-step" aria-label="上一组专辑" disabled={start === 0}
          onClick={() => setOffset(Math.max(0, start - count))}><ChevronLeft size={16}/></button>
        <button className="am-step" aria-label="下一组专辑" disabled={start === last}
          onClick={() => setOffset(Math.min(last, start + count))}><ChevronRight size={16}/></button>
      </>}
    </div>
    <div className="am-albums" style={{gridTemplateColumns: 'repeat(' + count + ', minmax(0, 1fr))'}}>
      {albums.slice(start, start + count).map(album => <div className="am-album" key={album.guid}>
        <button className="am-open" onClick={() => navigate({name:'album',guid:album.guid})}
          title={album.name + ' · ' + artistNames(album)}>
          <span className="am-thumbnail"><IconMusic size={28}/><Cover coverId={coverKey(album)} size={384}/></span>
          <b dir="auto">{album.name}</b>
          <small dir="auto">{artistNames(album)}</small>
        </button>
        <button className="am-album-play" aria-label={'播放专辑 ' + album.name}
          onClick={() => void play(() => api.albumTracks(album.guid))}><IconPlay size={15}/></button>
      </div>)}
    </div>
  </section>
}

export default function AppleHome() {
  const navigate = usePlayer(s => s.navigate)
  const reload = usePlayer(s => s.bumpNas)
  const [region, setRegion] = useAppleRegion()
  const root = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1000)
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const resize = () => setWidth(node.clientWidth)
    const observer = new ResizeObserver(resize)
    resize()
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const chart = useAsync(() => api.allTracks(), [region])
  const shelf = useAsync(() => api.albums(1, 100), [region])
  const songs = chart.data ?? []
  const albums = shelf.data?.list ?? []
  const cols = width >= 1850 ? 3 : width >= 1210 ? 2 : 1
  const albumCount = Math.max(2, Math.round(width / 154))
  const divider = Math.min(1 + cols * 4, songs.length)
  const showLibrary = () => void openAppleMusic('library').catch(() =>
    usePlayer.setState({ audioError: '无法打开 Apple Music 资料库，请检查播放方式' }))
  const notice = (msg: string, retry: () => void) =>
    <div className="am-notice" role="status">{msg}<button onClick={retry}>重新加载</button></div>
  return <div className="am-home" ref={root}>
    <header className="am-header">
      <h1><img src={appleMark} alt="" />Apple Music</h1>
      <label className="am-market">
        {region === 'tw' ? '台湾' : '中国大陆'}<ChevronDown size={13}/>
        <select aria-label="榜单与播放地区" value={region}
          onChange={event => { setRegion(event.target.value); reload() }}>
          <option value="cn">中国大陆</option><option value="tw">台湾</option>
        </select>
      </label>
      <button className="am-library" onClick={showLibrary} aria-label="我的资料库"><Library size={16}/><span>我的资料库</span></button>
      <button className="am-step" onClick={reload} disabled={chart.loading} title="更新榜单" aria-label="更新榜单">
        <RefreshCw size={15} className={chart.loading ? 'spin' : ''}/>
      </button>
    </header>
    {chart.loading ? <div className="am-placeholder"><div className="spinner"/>正在读取歌曲榜…</div>
      : !songs.length ? notice(chart.error || '暂未返回歌曲榜', chart.reload)
      : <div className="am-lead" data-columns={cols}>
          <FeaturedSong songs={songs}/>
          <section className="am-top">
            <div className="am-heading">
              <h2>热门歌曲</h2>
              <button className="am-all" onClick={() => navigate({name:'songs'})}>全部 {songs.length}<ChevronRight size={14}/></button>
            </div>
            {divider > 1 && <RankList songs={songs} start={1} end={divider} columns={cols}/>}
          </section>
        </div>}
    <AppleShelves count={albumCount}/>
    {shelf.loading ? <div className="am-placeholder am-loading-albums" aria-label="正在加载热门专辑">
      {Array.from({length:albumCount}, (_,i) => <span key={i}/>)}
    </div> : albums.length ? <AlbumShelf albums={albums} count={albumCount}/>
      : notice(shelf.error || '暂未返回专辑榜', shelf.reload)}
    {songs.length > divider && <section className="am-rest">
      <div className="am-heading"><h2>更多热歌</h2></div>
      <RankList songs={songs} start={divider} end={songs.length} columns={Math.max(1, Math.floor(width / 312))}/>
    </section>}
  </div>
}
