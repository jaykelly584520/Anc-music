import { useEffect, useMemo, useState } from 'react'
import { api, canEditNas, clearTrackRemovals, resetLibraryCache } from '../api'
import SortSelect from '../components/SortSelect'
import TrackList from '../components/TrackList'
import { IconRefresh, IconShuffle } from '../components/Icons'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { artistNames, trackDuration } from '../utils'
import type { Track } from '../types'

interface Props {
  title: string
  desc?: string
  mode: 'all' | 'favorites'
}

type SortKey = 'default' | 'title' | 'artist' | 'album' | 'dur-long' | 'dur-short'

const SORTS: [SortKey, string][] = [
  ['default', '默认排序'],
  ['title', '按标题 A→Z'],
  ['artist', '按歌手'],
  ['album', '按专辑'],
  ['dur-long', '时长 长→短'],
  ['dur-short', '时长 短→长']
]

const sortTracks = (list: Track[], sort: SortKey): Track[] => {
  const arr = [...list]
  switch (sort) {
    case 'title':
      return arr.sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    case 'artist':
      return arr.sort((a, b) => artistNames(a).localeCompare(artistNames(b), 'zh'))
    case 'album':
      return arr.sort((a, b) => (a.album?.name ?? '').localeCompare(b.album?.name ?? '', 'zh'))
    case 'dur-long':
      return arr.sort((a, b) => trackDuration(b) - trackDuration(a))
    case 'dur-short':
      return arr.sort((a, b) => trackDuration(a) - trackDuration(b))
    default:
      return arr
  }
}

export default function Songs({ title, desc, mode }: Props): React.JSX.Element {
  const playQueue = usePlayer((s) => s.playQueue)
  const playShuffle = usePlayer((s) => s.playShuffle)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined
  const nasRev = usePlayer((s) => s.nasRev)
  const isNas = usePlayer((s) => s.source === 'fnos')
  const [sort, setSort] = useState<SortKey>('default')
  // 刷新分两步：先让飞牛重扫音乐库（外部删除/还原只有扫描后才进索引），再拉列表
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')

  const { data, loading, error, reload } = useAsync(async () => {
    if (mode === 'favorites') return (await api.favorites()).list
    return await api.allTracks()
  }, [mode, nasRev])

  const tracks = useMemo(() => sortTracks(data ?? [], sort), [data, sort])

  const syncLibrary = async (): Promise<void> => {
    if (syncing) return
    if (!isNas || !canEditNas()) {
      resetLibraryCache()
      reload()
      return
    }
    setSyncing(true)
    setSyncMsg('')
    try {
      const r = await window.fn.nas.rescan()
      if (!r?.scanOk) setSyncMsg('扫描未响应')
      // 扫描后服务端索引已重算，本地剔除记录作废（回收站还原的歌才会重新出现）
      clearTrackRemovals()
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message.slice(0, 16) : '扫描失败')
    }
    reload()
    setSyncing(false)
  }

  useEffect(() => {
    if (!syncMsg) return
    const t = setTimeout(() => setSyncMsg(''), 2600)
    return () => clearTimeout(t)
  }, [syncMsg])

  // 首次加载才让整页转圈；手动刷新时保留列表，只让按钮转
  if (loading && data === null) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在读取…
      </div>
    )
  }
  if (error) return <div className="empty">{error}</div>

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{title}</div>
          <div className="page-desc">{desc ?? `共 ${tracks.length} 首`}</div>
        </div>
        <div className="page-head-actions">
          <button
            className="page-refresh"
            title={isNas ? '让飞牛重扫音乐库并重新读取（回收站还原、NAS 外部改动后点这里）' : '重新读取当前音源的歌曲'}
            aria-label="刷新歌曲库"
            disabled={loading || syncing}
            onClick={() => void syncLibrary()}
          >
            <IconRefresh size={15} className={loading || syncing ? 'spin' : undefined} />
            <span>{syncMsg || (syncing ? '同步中…' : '刷新')}</span>
          </button>
          <button
            className="page-shuffle"
            disabled={!tracks.length}
            title="随机播放当前列表的每一首"
            onClick={() => playShuffle(tracks)}
          >
            <IconShuffle size={14} />
            <span>随机播放</span>
          </button>
          <SortSelect value={sort} options={SORTS} onChange={setSort} />
        </div>
      </div>
      <TrackList tracks={tracks} currentGuid={currentGuid} onPlay={(i) => playQueue(tracks, i)} />
    </>
  )
}
