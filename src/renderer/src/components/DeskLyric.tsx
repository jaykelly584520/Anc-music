import { memo, useEffect, useState } from 'react'

interface LyricBarData {
  title: string
  artist: string
  /** 当前正在唱的那一行 */
  line: string
  /** 下一行（提前给人看，像 Apple Music 的桌面歌词） */
  next: string
  playing: boolean
}

const EMPTY: LyricBarData = { title: '', artist: '', line: '', next: '', playing: false }

/**
 * 桌面歌词浮窗（v2.10.191）。
 * 这是主进程另开的透明置顶窗口（?ancLyric=1），只负责显示 ——
 * 歌词、曲名由主窗口经 IPC 推进来，这里不碰播放器，也不读本地库。
 * 拖动靠 CSS 的 -webkit-app-region: drag，锁定后关掉拖动。
 */
const DeskLyric = memo(function DeskLyric(): React.JSX.Element {
  const [data, setData] = useState<LyricBarData>(EMPTY)
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    const off = window.fn.deskLyric.onData((d) => {
      setData(d as LyricBarData)
    })
    return off
  }, [])

  const hasSong = Boolean(data.title)
  const text = data.line || (hasSong ? '♪ 间奏' : 'Anc 桌面歌词')

  return (
    <div className={`lyric-bar${locked ? ' locked' : ''}`}>
      <div className="lyric-bar-inner">
        <div className="lyric-bar-side">
          <span className="lyric-bar-dot" data-playing={data.playing ? '1' : '0'} />
        </div>
        <div className="lyric-bar-text">
          <div className="lyric-bar-line">{text}</div>
          <div className="lyric-bar-next">{data.next || (data.artist ? data.artist : '')}</div>
        </div>
        <div className="lyric-bar-actions">
          <button
            className="lyric-bar-btn"
            title={locked ? '解锁（可拖动）' : '锁定位置'}
            onClick={() => {
              const n = !locked
              setLocked(n)
              window.fn.deskLyric.setLocked(n)
            }}
          >
            {locked ? '锁' : '解'}
          </button>
          <button className="lyric-bar-btn" title="关闭浮窗" onClick={() => window.fn.deskLyric.close()}>
            ×
          </button>
        </div>
      </div>
    </div>
  )
})

export default DeskLyric
