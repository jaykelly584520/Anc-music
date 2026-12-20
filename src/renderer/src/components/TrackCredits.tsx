import { useId, useRef } from 'react'
import { usePlayer } from '../store'
import type { Track } from '../types'
import { artistNames } from '../utils'
import { creditRoute, type CreditKind } from '../trackDestination'

export function TrackCredits({ track, compact = false }: { track: Track; compact?: boolean }): React.JSX.Element {
  const names = track.artists?.filter(a => a.name?.trim()) ?? []
  const artist = artistNames(track).trim() || '未知艺人'
  const album = track.album?.name?.trim() || (typeof track.albumName === 'string' ? track.albumName.trim() : '')
  const hasAlbum = Boolean(album && album !== '未知专辑')
  const group = names.length > 1
  const pickerId = useId()
  const picker = useRef<HTMLDivElement>(null)
  const open = (kind: CreditKind, label: string, guid?: string): void => {
    const player = usePlayer.getState()
    picker.current?.hidePopover()
    const route = creditRoute(track, player.source, kind, label, guid)
    if (!route) { player.openInfo(track); return }
    player.browseFromPlayer(route)
  }
  const content = <>
    <button type="button" className="np-link np-bar-link" title={artist}
      aria-label={group ? '选择艺人 ' + artist : '查看艺人 ' + artist}
      popoverTarget={group ? pickerId : undefined}
      onClick={e => {
        if (!group) { open('artist', names[0]?.name ?? artist, names[0]?.guid); return }
        if (picker.current) {
          const rect = e.currentTarget.getBoundingClientRect()
          picker.current.style.left = Math.max(10, Math.min(rect.left - 10, innerWidth - 248)) + 'px'
          picker.current.style.bottom = innerHeight - rect.top + 8 + 'px'
          picker.current.style.maxHeight = Math.max(80, Math.min(rect.top - 20, 250)) + 'px'
        }
      }}>{artist}</button>
    {hasAlbum && <>
      <span aria-hidden="true" className={compact ? 'pb-separator' : 'np-meta-sep'}>·</span>
      <button type="button" className="np-link pb-album" title={album} aria-label={'查看专辑 ' + album}
        onClick={() => open('album', album, track.album?.guid)}>{album}</button>
    </>}
  </>
  return <>
    {compact ? <div className={hasAlbum ? 'pb-byline has-album' : 'pb-byline'}>{content}</div> : content}
    {group && <div ref={picker} popover="auto" id={pickerId} className="credit-picker" aria-label="选择艺人">
      {names.map((a, i) => <button type="button" key={i} onClick={() => open('artist', a.name, a.guid)}>{a.name}</button>)}
    </div>}
  </>
}
