import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ListMusic, RefreshCw } from 'lucide-react'
import { appleLists } from '../platformLibrary'
import { api } from '../api'
import { openAppleMusic, useAppleMode, useAppleRegion } from '../applePlayback'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { coverKey } from '../utils'
import Cover from '../components/Cover'
import { IconPlay } from '../components/Icons'
import './appleHome.css'

type Props = { count?:number; expanded?:boolean }

function Shelf({personal, count = 6, expanded}: Props & {personal:boolean}) {
  const [region] = useAppleRegion()
  const [mode] = useAppleMode()
  const navigate = usePlayer(s=>s.navigate)
  const play = usePlayer(s=>s.playCollection)
  const [offset,setOffset] = useState(0)
  const [session,refresh] = useState(0)
  useEffect(()=>{
    return personal ? window.fn.platforms.onChanged(()=>refresh(n=>n+1)) : undefined
  },[personal])
  const {data,loading,error,reload} = useAsync(async()=>{
    if (personal && mode==='browser') return []
    return appleLists(personal?'personal':'editorial',region)
  },[region,mode,session,personal])
  const lists = loading ? [] : data ?? []
  const size = personal ? Math.max(2, Math.ceil(count*.63)) : count
  const max = Math.max(0,lists.length-size)
  const start = expanded ? 0 : Math.min(max,offset)
  const title = personal ? '我的歌单' : '官方推荐歌单'
  const open = () => void openAppleMusic(error.includes('登录')?'login':'playlists')
    .catch(()=>usePlayer.setState({audioError:'打开 Apple Music 资料库失败'}))
  return <section className={'am-lists '+(personal?'am-personal':'am-editorial')} aria-label={title}>
    <div className="am-heading">
      <h2>{title}</h2>
      {!loading && <button className="am-list-refresh" aria-label={'刷新'+title} onClick={reload}><RefreshCw size={13}/></button>}
      {!expanded && lists.length>size && <>
        <button className="am-all" onClick={()=>navigate({name:'playlists'})}>全部 {lists.length}<ChevronRight size={13}/></button>
        <button className="am-step" aria-label={'上一组'+title} disabled={!start} onClick={()=>setOffset(Math.max(0,start-size))}><ChevronLeft size={14}/></button>
        <button className="am-step" aria-label={'下一组'+title} disabled={start===max} onClick={()=>setOffset(Math.min(max,start+size))}><ChevronRight size={14}/></button>
      </>}
      {personal && lists.length > 0 && <button className="am-all" onClick={open}>资料库<ChevronRight size={13}/></button>}
    </div>
    {lists.length ? <div className="am-list-grid" data-all={expanded||undefined}
      style={expanded ? undefined : {gridTemplateColumns:'repeat('+size+',minmax(0,1fr))'}}>
      {lists.slice(start, expanded ? undefined : start+size).map(list=>
        <div className="am-list" key={list.guid}>
          <button className="am-list-open" title={list.name} onClick={()=>navigate({name:'playlist',guid:list.guid})}>
            <span className="am-thumbnail"><ListMusic size={personal?19:26}/><Cover coverId={coverKey(list)} size={personal?128:300}/></span>
            <b dir="auto">{list.name}</b>
          </button>
          <button className="am-list-play" aria-label={'播放歌单 '+list.name}
            onClick={()=>void play(()=>api.playlistTracks(list.guid))}><IconPlay size={13}/></button>
        </div>)}
    </div> : <div className="am-list-status" role="status">
      <ListMusic size={17}/>
      {loading ? '正在读取'+title+'…' : error || (personal ? mode === 'browser' ? '个人歌单可在系统浏览器中查看' : '资料库暂无歌单' : '暂时没有推荐歌单')}
      {!loading && (personal && (!error || error.includes('登录')) ?
        <button onClick={open}>{error ? '前往登录' : '查看资料库'}</button> :
        <button onClick={reload}>重试</button>)}
    </div>}
  </section>
}

export default function AppleShelves(props:Props) {
  return <>
    <Shelf {...props} personal />
    <Shelf {...props} personal={false} />
  </>
}
