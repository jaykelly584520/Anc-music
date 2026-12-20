import { api } from '../api'
import TrackList from '../components/TrackList'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'

interface Props {
  mode: 'added' | 'played'
}

/** 最近加入的 200 首 / 最近播放的 200 首 */
export default function Recent({ mode }: Props): React.JSX.Element {
  const playQueue = usePlayer((s) => s.playQueue)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined
  const nasRev = usePlayer((s) => s.nasRev)

  const { data, loading, error } = useAsync(async () => {
    if (mode === 'played') {
      const res = await api.history()
      return res.list.slice(0, 200)
    }
    // 与首页「最新加入」共用同一份全库倒排结果，从首页点进来不再重拉一遍
    return api.recentAdded(nasRev, 200)
  }, [mode, nasRev])

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在读取…
      </div>
    )
  }
  if (error) return <div className="empty">{error}</div>

  const tracks = data ?? []
  const title = mode === 'added' ? '最近加入' : '最近播放'
  const desc =
    mode === 'added'
      ? `最新入库的 ${tracks.length} 首歌曲`
      : `最近听过的 ${tracks.length} 首歌曲`

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{title}</div>
          <div className="page-desc">{desc}</div>
        </div>
      </div>
      <TrackList tracks={tracks} currentGuid={currentGuid} onPlay={(i) => playQueue(tracks, i)} />
    </>
  )
}
