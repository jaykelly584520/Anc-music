import { useRef, useState } from 'react'
import { orderedQueueRows, usePlayer } from '../store'
import { modes } from '../playModes'
import { artistNames, coverKey, fmtTime, qualityLabel, trackDuration } from '../utils'
import Cover from './Cover'
import PlayingIndicator from './PlayingIndicator'

/** 字节数 → 可读大小（MB，保留 1 位小数；<1MB 用 KB） */
function fmtSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

/**
 * 播放队列面板：按实际播放序列（playOrder）展示，
 * 第一行 = 正在播放（封面带动态播放小图标），往下依次是真实即将播放的顺序。
 * 随机模式下展示的就是随机序列的真实播放顺序。
 */
export default function QueuePanel({ ref }: { ref?: React.Ref<HTMLDivElement> }): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playOrder = usePlayer((s) => s.playOrder)
  const mode = usePlayer((s) => s.mode)
  const jumpTo = usePlayer((s) => s.jumpTo)
  const openCtx = usePlayer((s) => s.openCtx)
  const moveInQueue = usePlayer((s) => s.moveInQueue)
  const [drag, setDrag] = useState<{ from: number; guid: string; current: number } | null>(null)
  const dragFrom = drag?.from
  const [dragOver, setDragOver] = useState<number | null>(null)
  // 拖完松手浏览器可能补一个 click，这里挡掉，避免「拖动就切歌」
  const justDragged = useRef(false)
  const endDrag = (): void => {
    setDrag(null)
    setDragOver(null)
    window.setTimeout(() => { justDragged.current = false }, 0)
  }

  const rows = orderedQueueRows(queue, playOrder, index)

  return (
    <div className="queue" ref={ref}>
      <div className="queue-head">
        <div>
          <div className="queue-title">
            播放队列 <span className="queue-count">{queue.length}</span>
          </div>
          <div className="queue-sub">
            {modes[mode].name}{queue.length > 1 && ' · 拖动调整待播顺序'}
          </div>
        </div>
      </div>

      <div className="queue-list">
        {!rows.length && <div className="empty">队列是空的</div>}
        {rows.map((row, pos) => (
          <div
            key={`${row.track.guid}-${row.qIndex}`}
            className={`q-row${row.current ? ' playing' : ''}${dragFrom === row.qIndex ? ' dragging' : ''}${
              dragOver === row.qIndex && dragFrom !== row.qIndex ? ' drop' : ''
            }`}
            draggable={!row.current}
            onDragStart={(e) => {
              if (row.current) { e.preventDefault(); return }
              justDragged.current = true
              setDrag({ from: row.qIndex, guid: row.track.guid, current: index })
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('application/x-anc-queue', String(row.qIndex))
            }}
            onDragOver={(e) => {
              if (!drag) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (dragOver !== row.qIndex) setDragOver(row.qIndex)
            }}
            onDragLeave={() => setDragOver((v) => (v === row.qIndex ? null : v))}
            onDrop={(e) => {
              e.preventDefault()
              if (!drag) return
              if (drag.current === index && queue[drag.from]?.guid === drag.guid &&
                e.dataTransfer.getData('application/x-anc-queue') === String(drag.from)) {
                moveInQueue(drag.from, row.qIndex)
              }
              endDrag()
            }}
            onDragEnd={endDrag}
            onClick={() => {
              if (justDragged.current) return
              jumpTo(row.qIndex)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              openCtx({ x: e.clientX, y: e.clientY, track: row.track, list: queue, index: row.qIndex })
            }}
          >
            <div className="q-idx">{row.current ? '' : pos + 1}</div>
            <div className="q-cover">
              <Cover coverId={coverKey(row.track)} size={80} alt="" />
              {row.current && (
                <span className="q-cover-eq">
                  <PlayingIndicator size={13} />
                </span>
              )}
            </div>
            <div className="q-text">
              <div className="q-title" title={row.track.title}>{row.track.title}</div>
              <div className="q-sub">
                {[
                  artistNames(row.track),
                  qualityLabel(row.track) || String(row.track.audioSpec?.format ?? '').toUpperCase(),
                  fmtSize(row.track.size)
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div className="q-time">{fmtTime(trackDuration(row.track) / 1000)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
