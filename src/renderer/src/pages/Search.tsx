import { useEffect, useRef, useState } from 'react'
import { api, resetLibraryCache } from '../api'
import { openAppleMusic } from '../applePlayback'
import CardGrid from '../components/CardGrid'
import TrackList from '../components/TrackList'
import { usePlayer } from '../store'
import type { Album, Artist, Playlist, Track } from '../types'
import { artistNames, coverKey, pickStr } from '../utils'
import { IconSearch } from '../components/Icons'

type Tab = 'tracks' | 'albums' | 'artists' | 'playlists'

interface Result {
  note?: string
  warning?: string
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  playlists: Playlist[]
}

// 会话内搜索结果缓存：同样的词再搜直接命中，不再等 NAS 接口
const searchCache = new Map<string, Result>()
const cachePut = (key: string, value: Result): void => {
  searchCache.set(key, value)
  if (searchCache.size > 40) {
    const first = searchCache.keys().next().value
    if (first !== undefined) searchCache.delete(first)
  }
}

/**
 * 同一个词的四路请求在途表。
 * 快速输入时上一个词往往还没回，React 会为新词再发一轮；命中同一词的重复输入
 * 则完全复用同一个 Promise，避免把 NAS 打成串行队列。
 */
const inflight = new Map<string, Promise<Result>>()

export default function Search(): React.JSX.Element {
  const route = usePlayer((s) => s.route)
  const navigate = usePlayer((s) => s.navigate)
  const playQueue = usePlayer((s) => s.playQueue)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const nasRev = usePlayer((s) => s.nasRev)
  const source = usePlayer((s) => s.source)
  const isNas = source === 'fnos'
  const soda = source === 'qishui'
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined

  const initial = route.name === 'search' ? route.q : ''
  const [q, setQ] = useState(initial)
  const [debounced, setDebounced] = useState(initial)
  const [selection, setTab] = useState<Tab | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // 保留上一次结果，输入新词时先显示旧数据避免整页白屏等待
  const [data, setData] = useState<Result | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const retry = <button className="section-more" onClick={() => {
    resetLibraryCache()
    setAttempt(n => n + 1)
  }}>重新加载</button>

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 320)
    return () => clearTimeout(timer)
  }, [q])

  // NAS 曲库变动后搜索结果缓存作废，避免删掉的歌还在结果里
  useEffect(() => {
    searchCache.clear()
    setData(null)
    setTab(null)
  }, [nasRev, source])

  useEffect(() => {
    setError('')
    setTab(null)
    if (!debounced) {
      setData(null)
      setLoading(false)
      return
    }
    const key = `${source}|${nasRev}|${debounced}`
    const cached = source === 'apple' ? undefined : searchCache.get(key)
    if (cached) {
      setData(cached)
      setLoading(false)
      return
    }

    let alive = true
    setLoading(true)

    const run = async (): Promise<Result> => {
      // Apple 目录已在 API 层按地区和关键词短时复用，不要把空结果或部分失败缓存到会话结束。
      if (source === 'apple') {
        const page = await api.appleSearch(debounced)
        return { tracks: page.tracks.list, albums: page.albums.list, artists: [], playlists: [],
          note: page.catalogNote, warning: page.trackError || page.albumError }
      }
      // 同一轮请求在切换音源前一并发出，避免前一首歌的搜索词被带到新音源。
      const tracks = api.searchTracks(debounced).then((page) => {
        if (alive && page.list.length) {
          setData({ tracks: page.list, albums: [], artists: [], playlists: [] })
        }
        return page
      })
      const [t, a, ar, pl] = await Promise.allSettled([
        tracks,
        api.searchAlbums(debounced),
        api.searchArtists(debounced),
        api.searchPlaylists(debounced)
      ])
      const result = {
        tracks: t.status === 'fulfilled' ? t.value.list : [],
        albums: a.status === 'fulfilled' ? a.value.list : [],
        artists: ar.status === 'fulfilled' ? ar.value.list : [],
        playlists: pl.status === 'fulfilled' ? pl.value.list : []
      }
      const failure = [t, a, ar, pl].find((part) => part.status === 'rejected')
      if (failure && !Object.values(result).some((items) => items.length)) throw failure.reason
      if (!failure && alive) cachePut(key, result)
      return result
    }

    // 同一个词已经在途就直接复用它，别把 NAS 打成串行队列
    const job = inflight.get(key) ?? run()
    inflight.set(key, job)
    void job
      .then((r) => {
        inflight.delete(key)
        if (!alive) return
        setData(r)
        setLoading(false)
      })
      .catch((err: unknown) => {
        inflight.delete(key)
        if (!alive) return
        setData(null)
        setError(err instanceof Error ? err.message : '搜索暂不可用，请稍后重试')
        setLoading(false)
      })

    return () => {
      alive = false
    }
  }, [debounced, nasRev, source, attempt])

  const counts = {
    tracks: data?.tracks.length ?? 0,
    albums: data?.albums.length ?? 0,
    artists: data?.artists.length ?? 0,
    playlists: data?.playlists.length ?? 0
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const preferred = route.name === 'search' && debounced === initial ? route.tab : undefined
  const tab: Tab = selection ?? (preferred && counts[preferred] ? preferred
    : counts.tracks ? 'tracks' : counts.albums && !soda ? 'albums'
    : counts.artists && (isNas || soda) ? 'artists' : 'playlists')

  return (
    <>
      <div className="page-head">
        <div style={{ width: '100%' }}>
          <div className="page-title" style={{ marginBottom: 16 }}>
            搜索
          </div>
          <div className="search-box">
            <IconSearch size={16} />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isNas ? '搜索歌曲、专辑、艺人、歌单' : soda ? '搜索汽水歌曲、歌手或歌单' : source === 'apple' ? '搜索公开目录中的歌曲、专辑' : '搜索歌曲、专辑、歌单'}
              spellCheck={false}
            />
            {source === 'apple' && q.trim() && <button className="section-more" type="button"
              onClick={() => void openAppleMusic({search:q}).catch(() => usePlayer.setState({audioError:'无法打开 Apple Music，请检查播放方式'}))}>
              在 Apple Music 搜索
            </button>}
            {q && (
              <button style={{ color: 'var(--text-3)', fontSize: 12 }} onClick={() => setQ('')}>
                清除
              </button>
            )}
          </div>
        </div>
      </div>

      {!debounced && <div className="empty">输入关键词开始搜索</div>}

      {debounced && loading && total === 0 && (
        <div className="loading">
          <div className="spinner" />
          搜索中…
        </div>
      )}

      {debounced && !loading && total === 0 && <div className="empty">
        {error || data?.warning || '没有找到与「' + debounced + '」相关的内容'} {(error || source === 'apple') && retry}
      </div>}

      {debounced && !loading && total > 0 && data?.warning && <div className="section-head" role="status">
        {data.warning}{retry}
      </div>}
      {debounced && !loading && total > 0 && data?.note && <div className="page-desc">{data.note}</div>}

      {debounced && total > 0 && (
        <>
          <div className="chips">
            {(
              [
                ['tracks', '歌曲'],
                ['albums', '专辑'],
                ['artists', '艺人'],
                ['playlists', '歌单']
              ] as [Tab, string][]
            ).filter(([key]) => source === 'apple' ? key === 'tracks' || key === 'albums' : soda ? key !== 'albums' : isNas || key !== 'artists').map(([key, label]) => (
              <button key={key} className={`chip${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
                {label} {counts[key] > 0 ? counts[key] : ''}
              </button>
            ))}
          </div>

          {tab === 'tracks' &&
            (counts.tracks ? (
              <TrackList tracks={data?.tracks ?? []} currentGuid={currentGuid} onPlay={(i) => playQueue(data?.tracks ?? [], i)} />
            ) : (
              <div className="empty">没有匹配的歌曲</div>
            ))}

          {tab === 'albums' &&
            (counts.albums ? (
              <CardGrid
                wide
                items={(data?.albums ?? []).map((album) => ({
                  key: album.guid,
                  coverId: coverKey(album),
                  title: album.name,
                  sub: artistNames(album),
                  onOpen: () => navigate({ name: 'album', guid: album.guid })
                }))}
              />
            ) : (
              <div className="empty">没有匹配的专辑</div>
            ))}

          {tab === 'artists' &&
            (counts.artists ? (
              <CardGrid
                items={(data?.artists ?? []).map((artist) => ({
                  key: artist.guid,
                  coverId: pickStr(artist, ['coverId', 'coverGuid']) ?? artist.guid,
                  title: artist.name,
                  round: true,
                  onOpen: () => navigate({ name: 'artist', guid: artist.guid })
                }))}
              />
            ) : (
              <div className="empty">没有匹配的艺人</div>
            ))}

          {tab === 'playlists' &&
            (counts.playlists ? (
              <CardGrid
                wide
                items={(data?.playlists ?? []).map((pl) => ({
                  key: pl.guid,
                  coverId: coverKey(pl),
                  title: pl.name,
                  sub: pl.trackCount ? `${pl.trackCount} 首` : undefined,
                  onOpen: () => navigate({ name: 'playlist', guid: pl.guid })
                }))}
              />
            ) : (
              <div className="empty">没有匹配的歌单</div>
            ))}
        </>
      )}
    </>
  )
}
