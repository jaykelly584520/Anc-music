import { useEffect, useState } from 'react'
import { usePlayer } from '../store'
import { albumName, artistNames, coverKey, fmtTime, qualityLabel, trackDuration } from '../utils'
import Cover from './Cover'
import { useOverlayLayer } from '../hooks/overlayStack'

/** 取字符串型未知字段，空值一律返回 null，避免把 undefined 显示成 "undefined" */
function str(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return null
}

function fileSize(bytes: number | undefined): string | null {
  if (typeof bytes !== 'number' || bytes <= 0) return null
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 歌曲信息：右键菜单「歌曲信息」打开的独立弹窗（只读，不回写标签） */
export default function TrackInfoDialog(): React.JSX.Element | null {
  const track = usePlayer((s) => {
    const live = s.queue[s.index]
    return live?.audioSpec?.stream && live.guid === s.infoTrack?.guid &&
      live.sourcePlatform === s.infoTrack?.sourcePlatform ? live : s.infoTrack
  })
  const closeInfo = usePlayer((s) => s.closeInfo)
  const [copied, setCopied] = useState(false)

  // v2.11.9：Esc 走统一浮层栈——弹窗开着时只关弹窗，不会连带把下面的队列一起收掉
  useOverlayLayer('track-info', Boolean(track), closeInfo)
  useEffect(() => {
    if (!track) {
      setCopied(false)
      return
    }
  }, [track])

  if (!track) return null

  const spec = track.audioSpec ?? {}
  const bitRate = typeof spec.bitRate === 'number' && spec.bitRate > 0 ? `${spec.estimatedBitRate ? '约 ' : ''}${Math.round(spec.bitRate / 1000)} kbps` : null
  const sampleRate =
    typeof spec.sampleRate === 'number' && spec.sampleRate > 0
      ? `${(spec.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`
      : null
  const channels = typeof spec.channels === 'number' && spec.channels > 0 ? String(spec.channels) : null
  const size = fileSize(spec.streamBytes || track.size)
  const duration = fmtTime(trackDuration(track) / 1000)
  const quality = qualityLabel(track) || null
  const catalog = spec.stream && track.catalogSpec ? qualityLabel({ ...track, audioSpec: track.catalogSpec }) : ''
  const compare = Boolean(quality && catalog && catalog !== quality)
  const localPath = str(track.localPath)
  const year = str(track.album?.year)
  const genre = str(track.album?.genre) ?? str((track as Record<string, unknown>).genre)
  const artists = track.artists ?? []
  const primaryArtist = artistNames(track)

  // 只显示真实存在的字段，避免一大片「—」
  const specs: Array<[string, string | null]> = [
    [spec.stream ? '播放音质' : '音质', compare ? null : quality],
    [spec.estimatedBitRate ? '平均码率' : '码率', quality?.includes('kbps') ? null : bitRate],
    ['采样率', quality?.includes('kHz') ? null : sampleRate],
    ['声道', channels],
    [spec.stream && !spec.streamBytes ? '原文件大小' : '大小', size],
    ['时长', duration]
  ].filter(([, v]) => Boolean(v)) as Array<[string, string | null]>

  const copyPath = async (): Promise<void> => {
    if (!localPath) return
    try {
      await navigator.clipboard.writeText(localPath)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="sinfo-mask" onMouseDown={(e) => e.target === e.currentTarget && closeInfo()}>
      <div className="sinfo" role="dialog" aria-modal="true" aria-label="歌曲信息">
        <div className="sinfo-head">
          <span className="sinfo-title">歌曲信息</span>
          <button className="sinfo-x" onClick={closeInfo} aria-label="关闭">
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="sinfo-body">
          <div className="sinfo-cover-card">
            <div className="sinfo-cover">
              <Cover coverId={coverKey(track)} alt="" size={420} />
            </div>
          </div>

          <div className="sinfo-right">
            <div className="sinfo-group">
              <div className="sinfo-line">
                <span className="k">名称</span>
                <span className="v">{track.title}</span>
              </div>
              <div className="sinfo-line">
                <span className="k">专辑</span>
                <span className="v">{albumName(track)}</span>
              </div>
              <div className="sinfo-line sinfo-line-artists">
                <span className="k">歌手</span>
                {artists.length === 0 ? (
                  <span className="v">{primaryArtist || '—'}</span>
                ) : (
                  <div className="sinfo-chips">
                    {artists.map((a) => (
                      <span className="sinfo-chip" key={a.guid}>
                        {a.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {year && (
                <div className="sinfo-line">
                  <span className="k">年份</span>
                  <span className="v">{year}</span>
                </div>
              )}
              {(str(track.trackNo) || str(track.discNo)) && (
                <div className="sinfo-line">
                  <span className="k">序号</span>
                  <span className="v">
                    {[str(track.trackNo) && `曲目 ${str(track.trackNo)}`, str(track.discNo) && `光盘 ${str(track.discNo)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              )}
              {genre && (
                <div className="sinfo-line">
                  <span className="k">风格</span>
                  <span className="v">{genre}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {compare && (
          <dl className="sinfo-compare">
            <div><dt>曲库标注</dt><dd>{catalog}</dd></div>
            <div><dt>播放音质</dt><dd>{quality}</dd></div>
          </dl>
        )}
        {specs.length > 0 && (
          <div className="sinfo-specbar">
            {specs.map(([k, v]) => (
              <span className="sinfo-spec-item" key={k}>
                <i>{k}</i>
                {v}
              </span>
            ))}
          </div>
        )}

        {localPath && (
          <div className="sinfo-pathline">
            <span className="sinfo-path" title={localPath}>
              {localPath}
            </span>
            <div className="sinfo-path-acts">
              <button
                className="sinfo-copy"
                onClick={() => void window.fn.local.reveal(localPath)}
                title="打开所在文件夹"
              >
                打开文件夹
              </button>
              <button className="sinfo-copy" onClick={() => void copyPath()} title="复制路径">
                {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>
        )}

        <div className="sinfo-foot">
          <button className="sinfo-btn" onClick={closeInfo}>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
