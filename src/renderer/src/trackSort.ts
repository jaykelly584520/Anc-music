import { artistNames, trackDuration } from './utils'
import type { Track } from './types'

export type SortKey = 'default' | 'title' | 'artist' | 'album' | 'dur-long' | 'dur-short'

export const SORTS: [SortKey, string][] = [
  ['default', '默认排序'],
  ['title', '按标题 A→Z'],
  ['artist', '按歌手'],
  ['album', '按专辑'],
  ['dur-long', '时长 长→短'],
  ['dur-short', '时长 短→长']
]

export const sortTracks = (list: Track[], sort: SortKey): Track[] => {
  const arr = [...list]
  switch (sort) {
    case 'title':
      return arr.sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    case 'artist':
      return arr.sort((a, b) => artistNames(a).localeCompare(artistNames(b), 'zh'))
    case 'album':
      return arr.sort((a, b) => (a.album?.name ?? '').localeCompare(b.album?.name ?? '', 'zh'))
    case 'dur-long':
      return arr.sort((a, b) => trackDuration(b) - trackDuration(a))
    case 'dur-short':
      return arr.sort((a, b) => trackDuration(a) - trackDuration(b))
    default:
      return arr
  }
}
