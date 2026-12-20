import { useEffect, useRef, useState } from 'react'
import { usePlayer } from '../store'
import { delegatesApple, useAppleMode } from '../applePlayback'
import HeartButton from './HeartButton'
import type { Track } from '../types'
import { albumName, artistNames, coverKey, fmtTime, qualityLabel, qualityIsHiRes, trackDuration } from '../utils'
import Cover from './Cover'
import { IconFolder, IconMore, IconPlay } from './Icons'

interface Props {
  tracks: Track[]
  currentGuid?: string
  onPlay: (index: number) => void
}

const STEP = 200

export default function TrackList({ tracks, currentGuid, onPlay }: Props): React.JSX.Element {
  const [limit, setLimit] = useState(STEP)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const playing = usePlayer((s) => s.playing)
  const queue = usePlayer((s) => s.queue)
  const openCtx = usePlayer((s) => s.openCtx)
  const [appleMode] = useAppleMode()
  useEffect(() => {
    setLimit(STEP)
  }, [tracks])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setLimit((prev) => Math.min(tracks.length, prev + STEP))
        }
      },
      { rootMargin: '500px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [tracks.length, limit])

  if (!tracks.length) {
    return <div className="empty">这里还没有歌曲</div>
  }

  const visible = tracks.slice(0, limit)
  const streams = new Map(queue.filter(t => t.audioSpec?.stream).map(t => [t.guid, t]))

  return (
    <div className="tracklist">
      <div className="tr-head">
        <div style={{ textAlign: 'center' }}>#</div>
        <div>标题</div>
        <div>专辑</div>
        <div style={{ textAlign: 'right' }}>时长</div>
      </div>

      {visible.map((listed, i) => {
        const track = streams.get(listed.guid) ?? listed
        const official = delegatesApple(track, appleMode)
        const quality = official ? (appleMode === 'browser' ? '浏览器 ↗' : '内置播放') : qualityLabel(track, true)
        const isCurrent = currentGuid === track.guid
        return (
          <div
            key={`${track.guid}-${i}`}
            className={`tr-row${isCurrent ? ' playing' : ''}`}
            onClick={(e) => { if (e.detail <= 1) onPlay(i) }}
            onContextMenu={(e) => {
              e.preventDefault()
              openCtx({ x: e.clientX, y: e.clientY, track, list: tracks, index: i })
            }}
          >
            <div className="tr-idx">
              {isCurrent && playing ? (
                <div className="eq">
                  <span />
                  <span />
                  <span />
                </div>
              ) : (
                <span>{i + 1}</span>
              )}
            </div>

            <div className="tr-main">
              <div className="tr-thumb">
                <Cover coverId={coverKey(track)} size={80} alt="" />
                <div className="tr-thumb-play">
                  <IconPlay size={14} />
                </div>
              </div>
              <div className="tr-text">
                <div className="tr-title">{track.title}</div>
                <div className="tr-sub tr-meta">
                  <span>{artistNames(track)}</span>
                  {quality && <small className={qualityIsHiRes(track) ? 'hires' : ''} title={official ? '使用 Apple Music 订阅播放' : qualityLabel(track)}>{quality}</small>}
                </div>
              </div>
            </div>

            <div className="tr-album">{track.album?.name || (track.sourcePlatform ? '' : albumName(track))}</div>
            <div className="tr-dur">{official ? (track.audioSpec?.fullDurationMs ? fmtTime(track.audioSpec.fullDurationMs / 1000) : '—') : fmtTime(trackDuration(track) / 1000)}</div>

            {/* hover 浮现：打开文件夹（仅本地曲目）+ 收藏 + 更多 */}
            <div className="tr-actions">
              {track.localPath && (
                <button
                  title="打开所在文件夹"
                  onClick={(e) => {
                    e.stopPropagation()
                    void window.fn.local.reveal(track.localPath as string)
                  }}
                >
                  <IconFolder size={15} />
                </button>
              )}
              {(track.sourcePlatform || track.localPath || !track.guid.startsWith('pl:')) && (
                <HeartButton track={track} size={15} />
              )}
              <button
                title="更多操作"
                onClick={(e) => {
                  e.stopPropagation()
                  openCtx({ x: e.clientX - 180, y: e.clientY + 10, track, list: tracks, index: i })
                }}
              >
                <IconMore size={15} />
              </button>
            </div>
          </div>
        )
      })}

      {limit < tracks.length && <div ref={sentinelRef} style={{ height: 1 }} />}
    </div>
  )
}
