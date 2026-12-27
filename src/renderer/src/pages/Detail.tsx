import { playlistStation } from '../../../shared/sodaRadio'
import { api } from '../api'
import { openAppleMusic, useAppleMode } from '../applePlayback'
import TrackList from '../components/TrackList'
import CollectionCover from '../components/CollectionCover'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import type { Album, Artist, Playlist, Track } from '../types'
import { artistNames, coverKey, fmtTime, trackDuration } from '../utils'

interface Props {
  kind: 'album' | 'artist' | 'playlist'
  guid: string
}

type AnyDetail = Album | Artist | Playlist

const KIND_LABEL: Record<Props['kind'], string> = {
  album: '专辑',
  artist: '艺人',
  playlist: '歌单'
}

export default function Detail({ kind, guid }: Props): React.JSX.Element {
  const station = playlistStation(guid)
  const playQueue = usePlayer((s) => s.playQueue)
  const playShuffle = usePlayer((s) => s.playShuffle)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined
  const nasRev = usePlayer((s) => s.nasRev)
  const [appleMode] = useAppleMode()
  const albumId = kind === 'album' ? guid.match(/^pl:apple:a:([1-9]\d*)$/)?.[1] : undefined
  const appleList = kind === 'playlist' && guid.match(/^pl:apple:p:(personal|editorial):((?:p|pl)\.[\w-]+)$/)
  const appleFallback = appleList && <button type="button" className="btn btn-ghost"
    onClick={()=>void openAppleMusic({playlistId:appleList[2],personal:appleList[1]==='personal'})
      .catch(()=>usePlayer.setState({audioError:'打开 Apple Music 歌单失败'}))}>在 Apple Music 中查看</button>
  const appleAlbum = albumId && <button type="button" className="btn btn-primary"
    onClick={() => void openAppleMusic({albumId}).catch(() => usePlayer.setState({audioError:'无法打开 Apple Music'}))}>
    在 Apple Music 打开专辑
  </button>

  const { data, loading, error, reload } = useAsync(async () => {
    const [detail, tracks] = await Promise.all([
      kind === 'album'
        ? api.albumDetail(guid)
        : kind === 'artist'
          ? api.artistDetail(guid)
          : api.playlistDetail(guid),
      kind === 'album'
        ? api.albumTracks(guid)
        : kind === 'artist'
          ? api.artistTracks(guid)
          : api.playlistTracks(guid)
    ])
    return { detail: detail as AnyDetail, tracks: tracks.list }
  }, [kind, guid, nasRev])

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在加载…
      </div>
    )
  }
  if (error) return <div className="empty">{error} <button className="btn btn-ghost" onClick={reload}>重试</button>{appleAlbum}{appleFallback}</div>

  const detail = data?.detail
  const tracks: Track[] = data?.tracks ?? []
  const official = Boolean((appleList || albumId) && appleMode !== 'preview')
  const totalMs = official && !tracks.every(t => t.audioSpec?.fullDurationMs) ? 0 :
    tracks.reduce((sum, t) => sum + (official ? t.audioSpec!.fullDurationMs! : trackDuration(t)), 0)

  const subParts: string[] = []
  if (kind === 'album') {
    subParts.push(artistNames(detail as Album))
    const year = (detail as Album)?.year ?? String((detail as Album)?.releaseDate ?? '').slice(0, 4)
    if (year) subParts.push(String(year))
  }
  const listed = kind === 'playlist' ? (detail as Playlist | undefined)?.trackCount : undefined
  subParts.push(listed && listed > tracks.length ? `可读取 ${tracks.length} 首，共收录 ${listed} 首` : `${tracks.length} 首`)
  if (totalMs > 0) subParts.push(fmtTime(totalMs / 1000))

  return (
    <>
      <div className="detail-head">
        <div className={`detail-art${kind === 'artist' ? ' round' : ''}`}>
          <CollectionCover guid={guid} coverId={detail ? coverKey(detail) : null} size={520} alt="" />
        </div>
        <div className="detail-meta">
          <div className="detail-kind">{KIND_LABEL[kind]}</div>
          <div className="detail-title">{detail?.name ?? '未知'}</div>
          <div className="detail-sub">{subParts.filter(Boolean).join(' · ')}</div>
          <div className="detail-actions">
            {albumId && appleMode === 'browser' ? appleAlbum : <>
            <button
              className="btn btn-primary"
              onClick={() => tracks.length && playQueue(tracks, 0, station)}
              disabled={!tracks.length}
            >
              播放全部
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => tracks.length && playShuffle(tracks, undefined, station)}
              disabled={!tracks.length}
            >
              随机播放
            </button>
            {appleFallback}
            </>}
          </div>
        </div>
      </div>

      <TrackList tracks={tracks} currentGuid={currentGuid} onPlay={(i) => playQueue(tracks, i, station)} />
    </>
  )
}
