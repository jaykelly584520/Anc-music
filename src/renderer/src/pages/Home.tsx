import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { api, canEditNas } from '../api'
import CardGrid from '../components/CardGrid'
import Cover from '../components/Cover'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import type { Playlist, Track } from '../types'
import { artistNames, coverKey, pickStr } from '../utils'
import { IconHeart, IconMore, IconPlay, IconShuffle } from '../components/Icons'

function dailyHeading(name: string): [string, string] {
  const m = name.match(/^\s*(.+?)\s*(\d{1,2})-(\d{1,2})\s*$/)
  return m ? [m[1], `${Number(m[2])}月${Number(m[3])}日`] : [name, '今日精选']
}

export default function Home(): React.JSX.Element {
  const navigate = usePlayer((s) => s.navigate)
  const playQueue = usePlayer((s) => s.playQueue)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined
  const openCtx = usePlayer((s) => s.openCtx)
  const nasRev = usePlayer((s) => s.nasRev)
  const source = usePlayer(s => s.source)
  const platform = source !== 'fnos'
  const soda = source === 'qishui'

  // 行 hover 按钮：收藏 / 更多
  const toggleFav = async (track: Track): Promise<void> => {
    const isFav = track.isFavorite === true
    try {
      if (isFav) await api.favoriteRemove(track.guid)
      else await api.favoriteAdd(track.guid)
      usePlayer.setState((s) => ({
        queue: s.queue.map((t) => (t.guid === track.guid ? { ...t, isFavorite: !isFav } : t))
      }))
    } catch {
      /* 忽略 */
    }
  }

  const { data, loading, error } = useAsync(async () => {
    const [albums, playlists, artists, history, recommendations] = await Promise.all([
      platform ? api.albums(1, 12) : api.albums(1, 12).catch(() => ({ list: [], total: 0 })),
      api.playlists(1, 12).catch(() => ({ list: [], total: 0 })),
      api.artists(1, 12).catch(() => ({ list: [], total: 0 })),
      api.history().catch(() => ({ list: [], total: 0 })),
      platform ? api.tracks(1, 20) : undefined
    ])
    return { albums, playlists, artists, history, recommendations: recommendations?.list }
  }, [nasRev, source])

  const albums = data?.albums.list ?? []
  const playlists = data?.playlists.list ?? []
  const artists = data?.artists.list ?? []
  const history = data?.history.list ?? []
  const stations = soda ? data?.recommendations : undefined

  // 「最新加入」：入库时间在飞牛曲库全量里，要翻页拉全库才知道谁最新，
  // 因此首屏先渲染，稍后再补这块，避免首页加载被拖慢
  const [recent, setRecent] = useState<Track[]>([])
  const added = platform ? (data?.recommendations ?? []).slice(0, 12) : recent
  useEffect(() => {
    if (platform) return
    let alive = true
    const timer = window.setTimeout(() => {
      api
        .recentAdded(nasRev, 12)
        .then((list) => {
          if (alive) setRecent(list)
        })
        .catch(() => {
          /* 忽略 */
        })
    }, 400)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [nasRev, platform])

  // 今日推荐：优先每日推荐歌单，否则取第一个歌单
  const daily: Playlist | undefined = soda ? undefined : playlists.find((p) => p.isDaily === true) ?? playlists[0]

  // 拼贴墙引擎已抽到独立 HeroCollage 组件（自带池子加载与换图调度），
  // Home 主组件不再随拼贴换图 setState 而整页重渲染
  const [collageReady, setCollageReady] = useState(false)
  // 专辑池可用的独立探测：HeroCollage 只在 showHero 为真时挂载，而它又是唯一会回调
  // collageReady 的地方，形成「歌单为空 → hero 不渲染 → 拼贴不挂载 → 永远不就绪 → hero
  // 永远不显示」的死锁。这里先用一条轻量 album probe 消肿：曲库有专辑就把 hero 放出来，
  // 哪怕每日推荐歌单为空，也照常显示「音乐漫游」拼贴墙。
  const [roamReady, setRoamReady] = useState(false)
  useEffect(() => {
    if (soda) return
    let alive = true
    api
      .albums(1, 1)
      .then((r) => {
        if (alive && (r.total ?? 0) >= 6) setRoamReady(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [nasRev, soda])
  const playCollection = usePlayer((s) => s.playCollection)
  const playPlaylist = (guid: string): Promise<void> => playCollection(() => api.playlistTracks(guid))
  const surprise = (): Promise<void> =>
    playCollection(() => stations?.length ? Promise.resolve({list: stations, total: stations.length}) :
      daily ? api.playlistTracks(daily.guid) : api.tracks(1, 200), 'random')
  const playAlbum = useCallback(
    async (guid: string): Promise<void> => {
      const at = stations?.findIndex(t => t.guid === guid) ?? -1
      if (stations && at >= 0) { playQueue(stations, at); return }
      if (!soda) await playCollection(() => api.albumTracks(guid), 'roam')
    },
    [playCollection, playQueue, soda, stations]
  )

  const onCollageReady = useCallback(() => setCollageReady(true), [])

  // 每日推荐 + 漫游合并区块：有每日推荐、或拼贴池就绪时展示
  const [headline, dateLabel] = dailyHeading(daily?.name ?? '')
  const showHero = soda ? Boolean(stations?.length) : Boolean(daily) || roamReady || collageReady

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在加载曲库…
      </div>
    )
  }

  if (error) {
    return <div className="empty">{error}</div>
  }

  return (
    <>
      {showHero && (
        <section className="hero" key={soda ? 'soda-' + nasRev : daily?.guid ?? 'roam'}>
          <HeroCollage onPlayAlbum={playAlbum} onReady={onCollageReady} tracks={stations} />
          <div className="hero-shade" />
          <div className="hero-content">
          <div className="hero-tag">{soda ? '汽水音乐' : daily ? dateLabel : '发现音乐'}</div>
            {daily && (
              <>
                <div className="hero-title">{headline}</div>
                <div className="hero-sub">
                  {daily.trackCount ? `${daily.trackCount} 首 · ` : ''}{platform ? '平台精选歌单' : '根据你的曲库每日更新'}
                </div>
                <div className="hero-actions">
                  <button className="hero-btn primary" onClick={() => void playPlaylist(daily.guid)}>
                    <IconPlay size={15} /> 开始播放
                  </button>
                  <button className="hero-btn ghost" onClick={() => void surprise()}>
                    <IconShuffle size={15} /> 随便听听
                  </button>
                </div>
              </>
            )}
            {!daily && (
              <>
                <div className="hero-title">{soda ? '为你推荐' : '音乐漫游'}</div>
                <div className="hero-sub">{soda ? `${stations?.length} 首 · 点击封面直接播放` : '点击封面播放专辑，或随机听听曲库里的歌'}</div>
                <div className="hero-actions">
                  {soda && stations?.length ? <button className="hero-btn primary" onClick={() => playQueue(stations, 0)}>
                    <IconPlay size={15} /> 开始播放
                  </button> : null}
                  <button className={soda ? 'hero-btn ghost' : 'hero-btn primary'} onClick={() => void surprise()}>
                    <IconShuffle size={15} /> 随便听听
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div className="section-title">最近播放</div>
            <button className="section-more" onClick={() => navigate({ name: 'recent-played' })}>
              查看全部
            </button>
          </div>
          <div className="mini-tracks">
            {history.slice(0, 12).map((track, i) => (
              <div
                key={`${track.guid}-${i}`}
                className={`mini-row${track.guid === currentGuid ? ' playing' : ''}`}
                onClick={() => playQueue(history, i)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openCtx({ x: e.clientX, y: e.clientY, track, list: history, index: i })
                }}
              >
                <div className="mini-cover">
                  <Cover coverId={coverKey(track)} size={80} alt="" />
                </div>
                <div className="mini-text">
                  <div className="mini-title">{track.title}</div>
                  <div className="mini-sub">{artistNames(track)}</div>
                </div>
                <div className="mini-actions">
                  <button
                    className={track.isFavorite ? 'fav' : ''}
                    title={track.isFavorite ? '取消收藏' : '收藏'}
                    onClick={(e) => {
                      e.stopPropagation()
                      void toggleFav(track)
                    }}
                  >
                    <IconHeart size={14} />
                  </button>
                  <button
                    title="更多操作"
                    onClick={(e) => {
                      e.stopPropagation()
                      openCtx({ x: e.clientX - 180, y: e.clientY + 10, track, list: history, index: i })
                    }}
                  >
                    <IconMore size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {added.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div className="section-title">{platform ? '推荐歌曲' : '最新加入'}</div>
            <button className="section-more" onClick={() => navigate({ name: platform ? 'songs' : 'recent-added' })}>
              查看全部
            </button>
          </div>
          <div className="mini-tracks">
            {added.map((track, i) => (
              <div
                key={`${track.guid}-${i}`}
                className={`mini-row${track.guid === currentGuid ? ' playing' : ''}`}
                onClick={() => playQueue(added, i)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openCtx({ x: e.clientX, y: e.clientY, track, list: added, index: i })
                }}
              >
                <div className="mini-cover">
                  <Cover coverId={coverKey(track)} size={80} alt="" />
                </div>
                <div className="mini-text">
                  <div className="mini-title">{track.title}</div>
                  <div className="mini-sub">{artistNames(track)}</div>
                </div>
                <div className="mini-actions">
                  <button
                    disabled={!canEditNas(track.guid)}
                    style={canEditNas(track.guid) ? undefined : { display: 'none' }}
                    className={track.isFavorite ? 'fav' : ''}
                    title={track.isFavorite ? '取消收藏' : '收藏'}
                    onClick={(e) => {
                      e.stopPropagation()
                      void toggleFav(track)
                    }}
                  >
                    <IconHeart size={14} />
                  </button>
                  <button
                    title="更多操作"
                    onClick={(e) => {
                      e.stopPropagation()
                      openCtx({ x: e.clientX - 180, y: e.clientY + 10, track, list: added, index: i })
                    }}
                  >
                    <IconMore size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {albums.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div className="section-title">最新专辑</div>
            <button className="section-more" onClick={() => navigate({ name: 'albums' })}>
              查看全部
            </button>
          </div>
          <CardGrid
            items={albums.map((album) => ({
              key: album.guid,
              coverId: coverKey(album),
              title: album.name,
              sub: artistNames(album),
              onOpen: () => navigate({ name: 'album', guid: album.guid }),
              onPlay: () => void playAlbum(album.guid)
            }))}
          />
        </section>
      )}

      {playlists.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div className="section-title">{soda ? '歌单与场景电台' : '发现歌单'}</div>
            <button className="section-more" onClick={() => navigate({ name: 'playlists' })}>
              查看全部
            </button>
          </div>
          <div className="card-row">
            {playlists.slice(0, 12).map((pl) => (
              <div key={pl.guid} className="card wide-card" onClick={() => navigate({ name: 'playlist', guid: pl.guid })}>
                <div className="art">
                  <Cover coverId={coverKey(pl) ?? null} alt={pl.name} size={420} />
                </div>
                <div className="card-title">{pl.name}</div>
                {pl.trackCount ? <div className="card-sub">{pl.trackCount} 首歌曲</div> : null}
              </div>
            ))}
          </div>
        </section>
      )}

      {artists.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div className="section-title">艺人</div>
            <button className="section-more" onClick={() => navigate({ name: 'artists' })}>
              查看全部
            </button>
          </div>
          <CardGrid
            items={artists.map((artist) => ({
              key: artist.guid,
              coverId: pickStr(artist, ['coverId', 'coverGuid']) ?? artist.guid,
              title: artist.name,
              sub: artist.albumCount ? `${artist.albumCount} 张专辑` : undefined,
              round: true,
              onOpen: () => navigate({ name: 'artist', guid: artist.guid })
            }))}
          />
        </section>
      )}
    </>
  )
}

type RoamAlbum = { guid: string; cover: string; name: string }
type Cell = { a: RoamAlbum; phase: 'idle' | 'out' | 'in' }

/** 首页拼贴墙（Cover Flow 漫游背景）：池子加载、消散/飞入换图引擎全部内聚在此组件，
 *  换图 setState 不再触发 Home 主组件（最近播放/专辑/歌单列表）的重渲染 */
const HeroCollage = memo(function HeroCollage({
  onPlayAlbum,
  onReady, tracks
}: {
  onPlayAlbum: (guid: string) => void
  onReady: () => void
  tracks?: Track[]
}): React.JSX.Element | null {
  const playQueue = usePlayer((s) => s.playQueue)
  const collageCfg = usePlayer((s) => s.config)
  const speedMult = { slow: 0.5, normal: 1, fast: 1.8 }[collageCfg.collageSpeed ?? 'normal']
  const selectedEffects = (collageCfg.collagePaused ? [] : collageCfg.collageEffects?.length
    ? collageCfg.collageEffects
    : ['dissolve']) as Array<'drift' | 'dissolve' | 'wave' | 'fly'>
  const hasDrift = selectedEffects.includes('drift')
  const hasWave = selectedEffects.includes('wave')
  const hasFly = selectedEffects.includes('fly')
  const hasDissolve = selectedEffects.includes('dissolve')
  const swapActive = hasFly || hasDissolve
  const [gridCols, setGridCols] = useState(0)
  // 格子数：漂移要够长才无缝循环；网格档固定两排，列数按墙的实际宽度实测
  const wantCells = hasDrift ? 40 : Math.max(6, gridCols * 2)

  const [pool, setPool] = useState<RoamAlbum[]>([])
  const [cells, setCells] = useState<Cell[]>([])
  const poolRef = useRef<RoamAlbum[]>([])
  const cellsRef = useRef(cells)
  cellsRef.current = cells
  const readyRef = useRef(false)
  const wallRef = useRef<HTMLDivElement>(null)

  // 网格档列数实测：格子按主视觉高度派生，宽度能放几列就铺几列，绝不出半截砖
  const wallMounted = pool.length >= 6
  useEffect(() => {
    const el = wallRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = (): void => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      const tile = Math.ceil((h - 8) / 2)
      el.style.setProperty('--tile', tile + 'px')
      const cols = Math.max(3, Math.ceil((w + 8) / (tile + 8)))
      setGridCols((prev) => (prev === cols ? prev : cols))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [wallMounted])

  // 换图引擎：一次只换一格、优先右半侧（左侧是标题区），节奏放慢到"呼吸"级，
  // 避免多格同时闪造成的廉价跳帧感
  useEffect(() => {
    if (!swapActive) return
    const swapOne = (): void => {
      if (document.hidden || wallRef.current?.parentElement?.matches(':hover, :focus-within') ||
          window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const cur = cellsRef.current
      if (!cur.length) return
      const idle = cur.map((c, i) => (c.phase === 'idle' ? i : -1)).filter((i) => i >= 0)
      if (!idle.length) return
      const right = idle.filter((i) => i >= cur.length * 0.35)
      const from = right.length ? right : idle
      const idx = from[Math.floor(Math.random() * from.length)]
      setCells((prev) => prev.map((c, i) => (i === idx ? { ...c, phase: 'out' } : c)))
      window.setTimeout(() => {
        const p = poolRef.current
        setCells((prev) =>
          prev.map((c, i) => {
            if (i !== idx || c.phase !== 'out') return c
            if (!p.length) return { ...c, phase: 'idle' }
            const used = new Set(prev.map((x) => x.a.guid))
            const cands = p.filter((x) => !used.has(x.guid))
            const next = (cands.length ? cands : p)[Math.floor(Math.random() * (cands.length ? cands.length : p.length))]
            return { a: next, phase: 'in' }
          })
        )
      }, 620)
      window.setTimeout(() => {
        setCells((prev) => prev.map((c, i) => (i === idx && c.phase === 'in' ? { ...c, phase: 'idle' } : c)))
      }, 1180)
    }
    // 慢=3.2 秒一格、适中=1.6 秒、快=0.9 秒
    const t = window.setInterval(swapOne, 3400 / speedMult)
    return () => window.clearInterval(t)
  }, [swapActive, speedMult])

  // 按当前布局模式同步格子数量（切漂移/网格、改特效时自动增减，不会留下半截砖）
  useEffect(() => {
    if (pool.length < 6) return
    const want = hasDrift ? Math.min(wantCells, pool.length) : wantCells
    setCells((prev) => {
      if (prev.length === want) return prev
      if (prev.length > want) return prev.slice(0, want)
      const extra = Array.from({ length: want - prev.length }, (_, i) => pool[(prev.length + i) % pool.length])
      return [...prev, ...extra.map((a) => ({ a, phase: 'idle' as const }))]
    })
  }, [pool, wantCells, hasDrift])

  // 池子加载：随机抓 3 页专辑，按 guid 去重，45 秒刷新
  useEffect(() => {
    if (tracks) {
      const unique = new Map(tracks.filter(t => t.coverId).map(t => [t.coverId!,
        { guid: t.guid, name: t.title, cover: t.coverId! }]))
      const pool = [...unique.values()]
      poolRef.current = pool
      setPool(pool)
      setCells([])
      return
    }
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const probe = await api.albums(1, 1)
        const total = probe.total ?? 0
        if (!total || !alive) return
        const pages = Math.ceil(total / 60)
        const picks = new Set<number>()
        while (picks.size < Math.min(3, pages)) picks.add(Math.floor(Math.random() * pages) + 1)
        const lists = await Promise.all([...picks].map((p) => api.albums(p, 60).catch(() => ({ list: [], total: 0 }))))
        // 按 guid 去重：不同页可能返回同一张专辑，同屏封面绝不允许重复
        const seen = new Set<string>()
        const chosen = lists
          .flatMap((l) => l.list)
          .filter((a) => {
            if (!coverKey(a) || seen.has(a.guid)) return false
            seen.add(a.guid)
            return true
          })
          .sort(() => Math.random() - 0.5)
          .slice(0, 200)
          .map((a) => ({ guid: a.guid, cover: coverKey(a)!, name: a.name }))
        if (alive && chosen.length >= 6) {
          setPool(chosen)
          poolRef.current = chosen
          if (!readyRef.current) {
            readyRef.current = true
            onReady()
          }
        }
      } catch {
        /* 忽略 */
      }
    }
    void load()
    const timer = setInterval(load, 45000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [onReady, tracks])

  if (pool.length < 6) return null

  const renderFxTile = (c: Cell, row: number, col: number, key: string): React.JSX.Element => {
    const style: Record<string, string | number> = { '--wd': `${((row + col) * 0.22).toFixed(2)}s` }
    if (hasFly && c.phase === 'out') {
      style['--fx'] = `${((Math.random() * 2 - 1) * 460).toFixed(0)}px`
      style['--fy'] = `${((Math.random() * 2 - 1) * 460).toFixed(0)}px`
      style['--fr'] = `${((Math.random() * 2 - 1) * 26).toFixed(0)}deg`
    }
    if (hasFly && c.phase === 'in') {
      const edge = Math.floor(Math.random() * 4)
      style['--ix'] = edge === 0 ? '-480px' : edge === 1 ? '480px' : `${((Math.random() * 2 - 1) * 320).toFixed(0)}px`
      style['--iy'] = edge === 2 ? '-420px' : edge === 3 ? '420px' : `${((Math.random() * 2 - 1) * 320).toFixed(0)}px`
      style['--ir'] = `${((Math.random() * 2 - 1) * 20).toFixed(0)}deg`
    }
    return (
      <div
        key={key}
        className={`collage-cell${c.phase !== 'idle' ? ` ${c.phase}` : ''}`}
        style={style as React.CSSProperties}
        title={`播放「${c.a.name}」`}
        onClick={() => onPlayAlbum(c.a.guid)}
      >
        <Cover coverId={c.a.cover} size={300} alt="" />
      </div>
    )
  }

  return (
    <div
      ref={wallRef}
      className={`hero-collage lay-${hasDrift ? 'drift' : 'grid'} fx-${hasFly ? 'fly' : 'dissolve'}${hasWave ? ' fx-wave' : ''}`}
      style={{ '--collage-speed': speedMult } as React.CSSProperties}
    >
      {hasDrift
        ? [
            cells.slice(0, Math.ceil(cells.length / 2)),
            cells.slice(Math.ceil(cells.length / 2))
          ].map((row, rowIdx) => (
            <div className={`collage-row${rowIdx === 1 ? ' rev' : ''}`} key={rowIdx}>
              {/* 每行不重复封面，拼接副本只在屏幕外用于无缝循环 */}
              {[...row, ...row].map((c, i) =>
                renderFxTile(c, rowIdx, i % Math.max(1, row.length), `d${rowIdx}-${i}`)
              )}
            </div>
          ))
        : cells.map((c, i) => renderFxTile(c, i % 2, Math.floor(i / 2), `g${i}`))}
    </div>
  )
})
