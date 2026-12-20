import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import {
  canSync, choosePlaylist, deviceLikes, favoriteKey, favoritePlaylist, hasAccount,
  likesNote, syncFavorites, useAccountVersion, useLikes
} from '../favoriteActions'
import { favoritePlaylistId } from '../favoriteData'
import { openAppleMusic } from '../applePlayback'
import { usePlayer } from '../store'
import { sourceTitle } from '../components/accounts/AccountHub'
import { IconHeart, IconPlay, IconRefresh, IconShuffle } from '../components/Icons'
import SortSelect from '../components/SortSelect'
import { sortTracks, SORTS, type SortKey } from '../trackSort'
import TrackList from '../components/TrackList'
import { toTrack } from './LocalMusic'
import { artistNames } from '../utils'
import type { LocalTrack, Track } from '../types'
import type { PlatformSource } from '../platformLibrary'
import './favorites.css'

type Tab = 'account' | 'linked' | 'local'

export default function Favorites() {
  const source = usePlayer(s => s.source)
  const authed = usePlayer(s => s.authed)
  const version = useAccountVersion()
  const rev = usePlayer(s => s.nasRev)
  return <Shelf key={[source, version, rev, authed].join('/')} source={source} />
}

function Shelf({source}: {source: PlatformSource}) {
  const title = sourceTitle(source)
  const likeRev = useLikes()
  const syno = source === 'audiostation'
  const linked = hasAccount(source)
  const active = canSync(source)
  const key = favoriteKey(source) + ':playlist'
  const [playlist, setPlaylist] = useState(() => {
    try { return syno ? favoritePlaylist() : localStorage.getItem(key) || '' } catch { return '' }
  })
  const [query, setQuery] = useState('')
  const [sort,setSort] = useState<SortKey>('default')
  const [input, setInput] = useState('')
  const [message, setMessage] = useState('')
  const [lists, setLists] = useState<{name:string; id:string}[]>([])
  const [loading, setLoading] = useState(false)
  const [extra, setExtra] = useState<Track[]>([])
  const [refresh, setRefresh] = useState(0)
  const [tab, setTab] = useState<Tab>(() => source === 'fnos' && !linked ? 'local' : 'account')
  const currentGuid = usePlayer(s => s.queue[s.index]?.guid)
  const play = usePlayer(s => s.playQueue)
  const shuffle = usePlayer(s => s.playShuffle)
  const navigate = usePlayer(s => s.navigate)
  const tabs: [Tab, string][] = [['account', source !== 'apple' && (linked || source === 'fnos' || syno) ? title + '收藏' : '本机喜欢']]
  if (['netease','qq','kugou'].includes(source)) tabs.push(['linked', '关联歌单'])
  tabs.push(['local', '本地音乐'])
  const localVersion = tab === 'local' ? likeRev : 0
  const canRead = tab === 'local' || (tab === 'linked' ? !!playlist : active)
  function reload() { setRefresh(v => v + 1) }
  function select(next: Tab) {
    if (next === tab) return
    setMessage(''); setQuery(''); setInput(''); setExtra([]); setTab(next)
  }
  useEffect(() => {
    if (tab !== 'local') return
    return window.fn.local.onLocalChanged(reload)
  }, [tab])
  useEffect(() => {
    if (!syno || !linked || tab !== 'account') return
    let done = false
    void window.fn.platforms.favoritePlaylists().then(result => {
      if (done) return
      if (!result?.ok) setMessage(result?.msg || '无法列出个人歌单，请检查连接。')
      else setLists(result.data)
    }).catch(() => { if (!done) setMessage('无法列出个人歌单，请检查连接。') })
    return () => { done = true }
  }, [syno,linked,tab,refresh])
  useEffect(() => {
    let done = false
    if (!canRead) { setLoading(false); return }
    const load = async (): Promise<Track[]> => {
      if (tab === 'account') {
        await syncFavorites(source,true)
        return []
      }
      if (tab === 'linked') return (await api.playlistTracks('pl:' + source + ':p:' + playlist)).list
      const result = await window.fn.local.list()
      if (!result?.ok) throw new Error('无法读取本地音乐')
      const byId = new Map<string, LocalTrack>((result.data.tracks as LocalTrack[]).map(t => [t.guid,t]))
      return [...deviceLikes('local').keys()].reverse().flatMap(id => byId.has(id) ? [toTrack(byId.get(id)!)] : [])
    }
    setLoading(true); setMessage('')
    void load().then(data => { if (!done) setExtra(data) }).catch(err => {
      if (!done && tab !== 'account') setMessage(err instanceof Error ? err.message : '暂时无法读取收藏，请稍后重试。')
    }).finally(() => { if (!done) setLoading(false) })
    return () => { done = true }
  }, [source, tab, playlist, refresh, localVersion, canRead])
  function bind(value: string) {
    try {
      const id = syno ? lists.find(l => l.id === value)?.id : favoritePlaylistId(source, value)
      if (value && !id) { setMessage('请选择个人歌单，或输入此平台的歌单编号或完整链接。'); return }
      if (syno) { choosePlaylist(id || ''); return }
      if (id) localStorage.setItem(key, id)
      else localStorage.removeItem(key)
      setPlaylist(id || ''); setInput(''); setMessage(''); setExtra([])
    } catch { setMessage('本机无法保存歌单设置，请检查存储空间。') }
  }
  const rows = useMemo(() => {
    if (tab !== 'account') return extra
    const tracks = [...deviceLikes(source).values()]
    return active ? tracks : tracks.reverse()
  },[source,tab,likeRev,extra,active])
  const tracks = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q ? rows.filter(t => [t.title,artistNames(t),t.album?.name].join(' ').toLowerCase().includes(q)) : rows
    return sortTracks(filtered,sort)
  }, [rows, query,sort])
  const notice = message || (tab === 'account' ? likesNote(source) : '')
  const info = tab === 'local' ? '本地文件的喜欢仅保存在这台设备。'
    : tab === 'linked' ? '查看指定歌单。点红心会加入喜欢，解除关联会保留原歌单。'
    : source === 'apple' ? '本页显示本机标记。账号收藏请在 Apple Music 资料库的「喜爱的歌曲」播放列表中查看。'
    : !linked ? source === 'fnos' || syno ? '登录后可同步服务器的喜欢。' : '未登录，喜欢仅保存在本机。登录后将显示账号收藏，访客收藏不会自动上传。'
    : syno ? '选定一张个人歌单后，点红心会同步添加或移除这张歌单中的歌曲。解除关联会保留歌单。'
    : '已关联' + title + '。点红心会同时更改本机喜欢和账号收藏。'
  return <section className="likes-page">
    <div className="page-head">
      <div><div className="page-title">喜欢的歌曲</div>
        <div className="page-desc">{tab === 'local' ? '本地音乐' : title}{rows.length ? ' · ' + rows.length + ' 首' : ''}</div>
      </div>
      <div className="page-head-actions">
        {canRead && <button className="page-refresh" disabled={loading} onClick={reload}>
          <IconRefresh size={15} className={loading ? 'spin' : ''}/>刷新</button>}
        {!!tracks.length && <>
          <button className="page-refresh" onClick={() => shuffle(tracks)}><IconShuffle size={15}/>随机播放</button>
          <button className="btn btn-primary" onClick={() => play(tracks, 0)}><IconPlay size={14}/>播放全部</button>
        </>}
      </div>
    </div>
    <div className="likes-tools">
      <div className="likes-tabs" role="group" aria-label="收藏来源">
        {tabs.map(([id,name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => select(id)}>{name}</button>)}
      </div>
      {!!rows.length && <div className="likes-filter"><SortSelect value={sort} options={SORTS} onChange={setSort} />
      <input type="search" value={query} aria-label="在喜欢的歌曲中搜索" placeholder="搜索歌名、歌手、专辑" onChange={e => setQuery(e.target.value)} /></div>}
    </div>
    <div className="likes-help">{info}</div>
    {(tab === 'linked' || syno && linked && tab === 'account') && <form className="likes-bind" onSubmit={e => { e.preventDefault(); bind(input.trim()) }}>
      {syno ? <select value={input} aria-label="选择群晖个人歌单" onChange={e => setInput(e.target.value)}>
        <option value="">{lists.find(p => p.id === playlist)?.name || '选择群晖个人歌单'}</option>
        {lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select> : <input value={input} onChange={e => setInput(e.target.value)} placeholder={title + '歌单编号或完整链接'} aria-label="歌单链接或编号"/>}
      <button className="btn btn-primary" type="submit" disabled={loading || !input.trim()}>{syno ? '设为喜欢歌单' : playlist ? '更换歌单' : '关联歌单'}</button>
      {playlist && <button className="btn btn-ghost" type="button" disabled={loading} onClick={() => bind('')}>解除关联</button>}
    </form>}
    {tab === 'account' && source === 'apple' && <button className="btn btn-primary" onClick={() => void openAppleMusic('library').catch(() => setMessage('无法打开 Apple Music 资料库'))}>打开 Apple Music 资料库</button>}
    {!linked && tab === 'account' && source !== 'apple' && <button className="btn btn-ghost" onClick={() => navigate({name:'settings'})}>登录{title}</button>}
    {notice && <div role="status" className="likes-notice">{notice}
      {canRead && <button className="ac-link" onClick={reload}>重试</button>}
      <button className="ac-link" onClick={() => navigate({name:'settings'})}>音源与账号</button></div>}
    {tracks.length ? <TrackList tracks={tracks} currentGuid={currentGuid} onPlay={i => play(tracks,i)} />
      : loading ? <div className="loading"><div className="spinner"/>正在读取收藏…</div>
      : !notice && (canRead || tab === 'account' && !syno && source !== 'fnos') ? <div className="likes-empty">
        <IconHeart size={32}/>{rows.length ? '未找到匹配的歌曲' : tab === 'linked' ? '关联的歌单还没有歌曲' : '点歌曲旁的心形，喜欢的歌就会出现在这里。'}
      </div> : null}
  </section>
}
