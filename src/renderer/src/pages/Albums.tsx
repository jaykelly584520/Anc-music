import { useMemo, useState } from 'react'
import { api, resetLibraryCache } from '../api'
import CardGrid from '../components/CardGrid'
import SortSelect from '../components/SortSelect'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { artistNames, coverKey } from '../utils'

type SortKey = 'default' | 'name' | 'name-desc' | 'artist' | 'year-new' | 'year-old'

const albumYear = (album: { year?: number; releaseDate?: string }, fallback: number): number => {
  if (typeof album.year === 'number' && album.year > 0) return album.year
  const from = album.releaseDate?.slice(0, 4)
  return from ? parseInt(from, 10) : fallback
}

const SORTS: [SortKey, string][] = [
  ['default', '默认'],
  ['name', '专辑名 A→Z'],
  ['name-desc', '专辑名 Z→A'],
  ['artist', '按歌手'],
  ['year-new', '发行年份 新→旧'],
  ['year-old', '发行年份 旧→新']
]

export default function Albums(): React.JSX.Element {
  const navigate = usePlayer((s) => s.navigate)
  const playCollection = usePlayer((s) => s.playCollection)
  const nasRev = usePlayer((s) => s.nasRev)
  const apple = usePlayer(s => s.source === 'apple')
  const { data, loading, error, reload } = useAsync(api.allAlbums, [nasRev])

  const [sort, setSort] = useState<SortKey>('default')

  const albums = useMemo(() => {
    const list = [...(data ?? [])]
    switch (sort) {
      case 'name':
        return list.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      case 'name-desc':
        return list.sort((a, b) => b.name.localeCompare(a.name, 'zh'))
      case 'artist':
        return list.sort((a, b) => artistNames(a).localeCompare(artistNames(b), 'zh'))
      case 'year-new':
        return list.sort((a, b) => albumYear(b, 0) - albumYear(a, 0))
      case 'year-old':
        return list.sort((a, b) => albumYear(a, 9999) - albumYear(b, 9999))
      default:
        return list
    }
  }, [data, sort])

  if (loading && !data) return <div className="loading"><div className="spinner" />正在读取专辑…</div>
  if (error || (apple && !albums.length)) return <div className="empty">
    {error || 'Apple Music 暂未返回专辑榜'} <button className="section-more"
      onClick={() => { resetLibraryCache(); reload() }}>重新加载</button>
  </div>

  const playAlbum = (guid: string): Promise<void> => playCollection(() => api.albumTracks(guid))

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{apple ? '热门专辑榜' : '专辑'}</div>
          <div className="page-desc">共 {albums.length} 张</div>
        </div>
        <SortSelect value={sort} options={SORTS} onChange={setSort} />
      </div>
      {albums.length ? (
        <CardGrid
          wide
          items={albums.map((album) => ({
            key: album.guid,
            coverId: coverKey(album),
            title: album.name,
            sub: artistNames(album),
            onOpen: () => navigate({ name: 'album', guid: album.guid }),
            onPlay: () => void playAlbum(album.guid)
          }))}
        />
      ) : (
        <div className="empty">曲库里还没有专辑</div>
      )}
    </>
  )
}
