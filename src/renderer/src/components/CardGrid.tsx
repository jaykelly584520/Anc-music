import { usePlayer } from '../store'
import { coverKey } from '../utils'
import CollectionCover from './CollectionCover'
import { IconPause, IconPlay } from './Icons'

export interface CardItem {
  key: string
  coverId?: string | null
  title: string
  sub?: string
  round?: boolean
  onOpen: () => void
  onPlay?: () => void
}

/**
 * 封面磁贴网格（专辑 / 艺人 / 歌单）——借 Folia 的磁贴语汇，尺寸与版心一律不动：
 * - 悬停时整块往外弹一格、露一道发丝描边，播放键从下方升上来；
 * - 当前这一张（在放或暂停都算）常驻放大 + 白描边 + 「正在播放」角标，那颗键就地变暂停／继续，翻别的页面回来仍看得见在放哪张；
 * - 进来时按顺序错开 26ms 淡入，只给前 24 张排延迟，几千张的专辑页不会排队动画。
 */
export default function CardGrid({ items, wide }: { items: CardItem[]; wide?: boolean }): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const toggle = usePlayer((s) => s.toggle)
  const cur = queue[index]
  const curKey = cur?.album ? coverKey(cur.album) : null

  return (
    <div className={`grid${wide ? ' wide' : ''}`}>
      {items.map((item, i) => {
        // 停在这里的是「当前这一张」，暂停也算：暂停后磁贴仍留描边与按键，就地能继续
        const isCurrent = Boolean(curKey && item.coverId === curKey)
        return (
          <div
            key={item.key}
            className={`card${item.round ? ' round' : ''}${isCurrent ? ' is-current' : ''}`}
            style={{ '--i': Math.min(i, 24) } as React.CSSProperties}
            onClick={item.onOpen}
          >
            <div className={`art-wrap${item.round ? ' round' : ''}`}>
              <div className="art">
                <CollectionCover guid={item.key} coverId={item.coverId} alt={item.title} size={420} />
                {isCurrent && playing && (
                  <span className="card-now">
                    <i />
                    <i />
                    <i />
                    正在播放
                  </span>
                )}
              </div>
              {/* v2.11.9：播放键挪到 .art 外面（.art 挂了 content-visibility:auto，
                  子元素在跳过态不参与命中测试，按钮会变成「看得见点不动」） */}
              {isCurrent ? (
                <button
                  className="card-play is-current"
                  title={playing ? '暂停' : '继续播放'}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggle()
                  }}
                >
                  {playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                </button>
              ) : (
                item.onPlay && (
                  <button
                    className="card-play"
                    title="播放"
                    onClick={(e) => {
                      e.stopPropagation()
                      item.onPlay?.()
                    }}
                  >
                    <IconPlay size={16} />
                  </button>
                )
              )}
            </div>
            <div className="card-title">{item.title}</div>
            {item.sub !== undefined && <div className="card-sub">{item.sub}</div>}
          </div>
        )
      })}
    </div>
  )
}
