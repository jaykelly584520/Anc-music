import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, canEditNas } from '../api'
import { removalFor, trackOrigin, type Removal } from '../trackRemoval'
import RemoveTrackDialog, { originName } from './RemoveTrackDialog'
import { isPlatformGuid } from '../platformLibrary'
import { usePlayer, type CtxMenu } from '../store'
import type { Playlist } from '../types'
import { useOverlayLayer } from '../hooks/overlayStack'

type Toast = { text: string; kind: 'ok' | 'err' }

/** 歌曲右键菜单：播放 / 下一首播放 / 加入播放列表 / 收藏 / 添加到歌单 / 查看专辑 / 查看歌手 / 歌曲信息 */
export default function TrackContextMenu(): React.JSX.Element | null {
  const ctx = usePlayer((s) => s.ctx)
  const source = usePlayer(s => s.source)
  const queue = usePlayer(s => ctx ? s.queue : null)
  const [pending, setPending] = useState<{ ctx: CtxMenu; plan: Removal } | null>(null)
  const nasTrack = Boolean(source === 'fnos' && ctx && trackOrigin(ctx.track) === 'fnos' && canEditNas(ctx.track.guid))
  const closeCtx = usePlayer((s) => s.closeCtx)
  const navigate = usePlayer(s => s.browseFromPlayer)
  const playQueue = usePlayer((s) => s.playQueue)
  const playNext = usePlayer((s) => s.playNext)
  const enqueue = usePlayer((s) => s.enqueue)
  const openInfo = usePlayer((s) => s.openInfo)

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [showSub, setShowSub] = useState(false)
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [favSet, setFavSet] = useState<Set<string> | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // 打开时先按原始坐标渲染，再在布局阶段测量尺寸收拢进窗口
  // （关键：菜单必须先渲染出来 menuRef 才有元素可量，首次打开也要收拢）
  useLayoutEffect(() => {
    if (!ctx) {
      setPos(null)
      setShowSub(false)
      return
    }
    const el = menuRef.current
    let { x, y } = ctx
    if (el) {
      // 入场缩放只影响视觉，不应缩小用于避让播放条的布局尺寸。
      const width = el.offsetWidth
      const height = el.offsetHeight
      if (ctx.above) {
        x = Math.max(8, x - width)
        y = Math.max(8, y - height)
      }
      if (x + width + 8 > window.innerWidth) x = Math.max(8, window.innerWidth - width - 8)
      if (y + height + 8 > window.innerHeight) y = Math.max(8, window.innerHeight - height - 8)
    }
    setPos((prev) => (prev && prev.x === x && prev.y === y ? prev : { x, y }))
  }, [ctx, nasTrack])

  // 懒加载收藏列表与歌单列表
  useEffect(() => {
    setFavSet(null)
    setPlaylists(null)
    setShowSub(false)
    if (!nasTrack) return
    let current = true
    void api
      .favorites()
      .then((res) => { if (current) setFavSet(new Set(res.list.map((t) => t.guid))) })
      .catch(() => { /* 失败时保留曲目自带状态 */ })
    void api
      .playlists()
      .then((res) => {
        if (current) setPlaylists(res.list.filter((p) => !p.isDaily && !p.sourcePlatform && canEditNas(p.guid)))
      })
      .catch(() => { if (current) setPlaylists([]) })
    return () => { current = false }
  }, [ctx?.track.guid, nasTrack])

  // 点击外部 / Esc 关闭（v2.11.9：Esc 交给统一浮层栈，菜单开着时只关菜单）
  useOverlayLayer('ctx-menu', Boolean(ctx), closeCtx)
  useEffect(() => {
    if (!ctx) return
    const onDown = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement)?.closest('.ctx-menu')) closeCtx()
    }
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [ctx, closeCtx])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(t)
  }, [toast])

  if (pending) return <RemoveTrackDialog {...pending} done={message => {
    setPending(null)
    if (message) setToast({ text: message, kind: 'ok' })
  }} />
  if (!ctx) return toast ? <div className={`ctx-toast ${toast.kind}`}>{toast.text}</div> : null
  const plan = removalFor(ctx, queue!, source)
  const origin = originName(plan.origin)
  const hint = plan.kind === 'local' ? '从本地音乐删除，可选择保留文件'
    : plan.kind === 'nas' ? '删除飞牛曲库里的文件'
    : plan.kind === 'queue' ? '只从播放队列删除这首' + origin + '歌曲'
    : origin + '曲库不支持直接删除，请在播放队列中选择要移除的歌曲'
  const { track, list, index } = ctx
  const at = pos ?? { x: ctx.x, y: ctx.y }
  const isFav = track.isFavorite === true || (favSet?.has(track.guid) ?? false)

  const act = (fn: () => void): void => {
    closeCtx()
    fn()
  }

  const toggleFav = async (): Promise<void> => {
    closeCtx()
    if (!nasTrack || !canEditNas(track.guid)) return
    try {
      if (isFav) {
        await api.favoriteRemove(track.guid)
        setToast({ text: '已取消收藏', kind: 'ok' })
      } else {
        await api.favoriteAdd(track.guid)
        setToast({ text: '已收藏 ♡', kind: 'ok' })
      }
      usePlayer.setState((s) => ({
        queue: s.queue.map((t) => (t.guid === track.guid ? { ...t, isFavorite: !isFav } : t))
      }))
    } catch (e) {
      setToast({ text: `操作失败：${e instanceof Error ? e.message : '未知错误'}`, kind: 'err' })
    }
  }

  const addToPlaylist = async (pl: Playlist): Promise<void> => {
    closeCtx()
    if (!nasTrack || pl.sourcePlatform || !canEditNas(track.guid, pl.guid)) return
    try {
      await api.playlistAddTracks(pl.guid, [track.guid])
      setToast({ text: `已添加到「${pl.name}」`, kind: 'ok' })
    } catch (e) {
      setToast({ text: `添加失败：${e instanceof Error ? e.message : '未知错误'}`, kind: 'err' })
    }
  }

  const album = track.album
  const artist = track.artists?.[0]

  return (
    <>
      <div
        ref={menuRef}
        className="ctx-menu"
        data-above={ctx.above || undefined}
        data-keep-open
        style={{ left: at.x, top: at.y }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button className="ctx-item" onClick={() => act(() => playQueue(list, index))}>
          播放
        </button>
        <button className="ctx-item" onClick={() => act(() => playNext([track]))}>
          下一首播放
        </button>
        <button className="ctx-item" onClick={() => act(() => enqueue([track]))}>
          加入播放列表
        </button>
        <div className="ctx-sep" />
        {nasTrack && (
          <>
            <button className="ctx-item" onClick={() => void toggleFav()}>
              {isFav ? '取消收藏' : '收藏'}
            </button>
            <div
              className="ctx-item ctx-has-sub"
              onMouseEnter={() => setShowSub(true)}
              onMouseLeave={() => setShowSub(false)}
            >
              添加到歌单
              <span className="ctx-arrow">‹</span>
              {showSub && (
                <div className="ctx-sub">
                  {playlists === null && <div className="ctx-item ctx-disabled">加载中…</div>}
                  {playlists?.length === 0 && <div className="ctx-item ctx-disabled">还没有歌单</div>}
                  {playlists?.map((pl) => (
                    <button key={pl.guid} className="ctx-item" title={pl.name} onClick={() => void addToPlaylist(pl)}>
                      {pl.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="ctx-sep" />
          </>
        )}
        {album?.guid && (nasTrack || isPlatformGuid(album.guid)) && (
          <button className="ctx-item" onClick={() => act(() => navigate({ name: 'album', guid: album.guid }))}>
            查看专辑
          </button>
        )}
        {nasTrack && artist?.guid && (
          <button className="ctx-item" onClick={() => act(() => navigate({ name: 'artist', guid: artist.guid }))}>
            查看歌手
          </button>
        )}
        {track.localPath && (
          <button
            className="ctx-item"
            onClick={() =>
              act(() => {
                void window.fn.local.reveal(track.localPath as string)
              })
            }
          >
            打开所在文件夹
          </button>
        )}
        <button type="button" className="ctx-item ctx-danger" title={hint}
          disabled={plan.kind === 'unavailable'} data-removal={plan.kind}
          onClick={() => act(() => setPending({ ctx, plan }))}>
          删除
        </button>
        <button className="ctx-item" onClick={() => openInfo(track)}>
          歌曲信息
        </button>
      </div>

      {toast && <div className={`ctx-toast ${toast.kind}`}>{toast.text}</div>}
    </>
  )
}
