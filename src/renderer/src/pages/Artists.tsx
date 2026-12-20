import { useMemo, useState } from 'react'
import { api } from '../api'
import CardGrid from '../components/CardGrid'
import SortSelect from '../components/SortSelect'
import { useAsync } from '../hooks'
import { usePlayer } from '../store'
import { pickStr } from '../utils'

type SortKey = 'default' | 'name' | 'name-desc' | 'albums' | 'tracks'

const SORTS: [SortKey, string][] = [
  ['default', '默认'],
  ['name', '名称 A→Z'],
  ['name-desc', '名称 Z→A'],
  ['albums', '专辑最多'],
  ['tracks', '歌曲最多']
]

export default function Artists(): React.JSX.Element {
  const navigate = usePlayer((s) => s.navigate)
  const nasRev = usePlayer((s) => s.nasRev)
  const { data, loading, error } = useAsync(async () => {
    // 翻页拉取全部艺人
    const first = await api.artists(1, 300)
    const all = [...first.list]
    const total = first.total ?? all.length
    for (let page = 2; all.length < total && page <= 40; page++) {
      const next = await api.artists(page, 300)
      if (!next.list.length) break
      all.push(...next.list)
    }
    return all
  }, [nasRev])

  const [sort, setSort] = useState<SortKey>('default')

  const artists = useMemo(() => {
    const list = [...(data ?? [])]
    switch (sort) {
      case 'name':
        return list.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      case 'name-desc':
        return list.sort((a, b) => b.name.localeCompare(a.name, 'zh'))
      case 'albums':
        return list.sort((a, b) => (b.albumCount ?? 0) - (a.albumCount ?? 0))
      case 'tracks':
        return list.sort((a, b) => (b.trackCount ?? 0) - (a.trackCount ?? 0))
      default:
        return list
    }
  }, [data, sort])

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        正在读取艺人…
      </div>
    )
  }
  if (error) return <div className="empty">{error}</div>

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">艺人</div>
          <div className="page-desc">共 {artists.length} 位</div>
        </div>
        <SortSelect value={sort} options={SORTS} onChange={setSort} />
      </div>
      {artists.length ? (
        <CardGrid
          items={artists.map((artist) => ({
            key: artist.guid,
            coverId: pickStr(artist, ['coverId', 'coverGuid']) ?? artist.guid,
            title: artist.name,
            sub: artist.albumCount ? `${artist.albumCount} 张专辑` : artist.trackCount ? `${artist.trackCount} 首` : undefined,
            round: true,
            onOpen: () => navigate({ name: 'artist', guid: artist.guid })
          }))}
        />
      ) : (
        <div className="empty">曲库里还没有艺人</div>
      )}
    </>
  )
}
