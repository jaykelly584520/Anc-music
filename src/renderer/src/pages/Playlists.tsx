import { playlistStation } from '../../../shared/sodaRadio'
import { useState } from 'react'
import { api, canEditNas } from '../api'
import AppleShelves from './AppleShelves'
import CardGrid from '../components/CardGrid'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { coverKey } from '../utils'
import { IconMusic, IconPlus } from '../components/Icons'

export default function Playlists(): React.JSX.Element {
  const apple = usePlayer(s=>s.source === 'apple')
  return apple ? <div className="am-home"><AppleShelves expanded /></div> : <OtherPlaylists/>
}

function OtherPlaylists(): React.JSX.Element {
  const navigate = usePlayer((s) => s.navigate)
  const nasRev = usePlayer((s) => s.nasRev)
  const source = usePlayer((s) => s.source)
  const isNas = source === 'fnos'
  const soda = source === 'qishui'
  const playCollection = usePlayer(s => s.playCollection)
  const { data, loading, error, reload } = useAsync(async () => {
    const list = await api.allPlaylists()
    if (!isNas || !canEditNas()) return list
    // 飞牛 /playlist/list 不返回曲目数（只有 /playlist/detail 里才有 trackCount），
    // 不补一层的话卡片上永远看不出这个歌单有几首（2026-12-08 实测确认）。
    // 歌单数量通常个位数，逐个补详情代价可接受，失败就退回不显示。
    return Promise.all(
      list.map(async (pl) => {
        if (typeof pl.trackCount === 'number' || pl.sourcePlatform || !canEditNas(pl.guid)) return pl
        try {
          const d = await api.playlistDetail(pl.guid)
          return { ...pl, trackCount: d.trackCount }
        } catch {
          return pl
        }
      })
    )
  }, [nasRev, source])

  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  const openCreate = (): void => {
    if (!isNas || !canEditNas()) return
    setName('')
    setErrMsg('')
    setCreating(true)
  }

  const doCreate = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed || busy || !isNas || !canEditNas()) return
    setBusy(true)
    setErrMsg('')
    try {
      const pl = await api.playlistCreate(trimmed)
      setCreating(false)
      const state = usePlayer.getState()
      if (!canEditNas() || state.nasRev !== nasRev || state.route.name !== 'playlists') return
      reload()
      if (pl?.guid) navigate({ name: 'playlist', guid: pl.guid })
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : '创建失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在读取歌单…
      </div>
    )
  }
  if (error) return <div className="empty">{error}</div>

  const playlists = data ?? []
  const stations = playlists.filter(pl => pl.guid.startsWith('pl:qishui:p:scene-')).length

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{soda ? stations === playlists.length ? '场景电台' : '歌单与电台' : '歌单'}</div>
          <div className="page-desc">{soda && stations > 0
            ? [playlists.length > stations ? `${playlists.length - stations} 个歌单` : '', `${stations} 个电台`].filter(Boolean).join(' · ')
            : `共 ${playlists.length} 个`}</div>
        </div>
        {isNas && (
          <button className="btn btn-primary" onClick={openCreate}>
            <IconPlus size={15} /> 新建歌单
          </button>
        )}
      </div>
      {playlists.length ? (
        <CardGrid
          wide={!soda}
          items={playlists.map((pl) => ({
            key: pl.guid,
            coverId: coverKey(pl),
            title: pl.name,
            sub: pl.trackCount ? `${pl.trackCount} 首` : undefined,
            onPlay: soda ? () => { void playCollection(() => api.playlistTracks(pl.guid), 'play', playlistStation(pl.guid)) } : undefined,
            onOpen: () => navigate({ name: 'playlist', guid: pl.guid })
          }))}
        />
      ) : (
        <div className="empty">{isNas ? '还没有歌单，点右上角「新建歌单」创建一个吧' : '当前音源暂无可浏览的歌单'}</div>
      )}

      {isNas && creating && (
        <div className="pl-modal-mask" onClick={() => !busy && setCreating(false)}>
          <div className="pl-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pl-modal-head">
              <span>新建歌单</span>
              <button className="pl-modal-x" title="关闭" onClick={() => !busy && setCreating(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="pl-modal-cover">
              <div className="pl-cover-art">
                <IconMusic size={44} />
              </div>
              <div className="pl-cover-hint">创建后将使用默认渐变封面，可在飞牛音乐 Web 端更换</div>
            </div>
            <div className="pl-modal-field">
              <label>歌单名称</label>
              <input
                autoFocus
                placeholder="请输入歌单名称"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doCreate()
                }}
              />
            </div>
            {errMsg && <div className="pl-modal-err">{errMsg}</div>}
            <div className="pl-modal-foot">
              <button className="btn btn-ghost" onClick={() => !busy && setCreating(false)} disabled={busy}>
                取消
              </button>
              <button className="btn btn-primary" onClick={() => void doCreate()} disabled={busy || !name.trim()}>
                {busy ? '创建中…' : '确定'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
