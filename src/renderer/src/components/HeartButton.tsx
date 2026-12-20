import { changeHeart, hasHeart, heartBusy, heartLabel, useLikes } from '../favoriteActions'
import type { Track } from '../types'
import { IconHeart } from './Icons'

/** 所有页面都读同一条已确认的状态。提交期间保留原来的心形。 */
export default function HeartButton({track,size=15,className=''}:{track:Track;size?:number;className?:string}) {
  useLikes()
  const liked = hasHeart(track)
  const busy = heartBusy(track)
  const label = heartLabel(track,liked)
  return <button type="button" className={['heart-button',className,liked && 'fav'].filter(Boolean).join(' ')}
    title={busy ? '正在处理喜欢的歌曲…' : label} aria-label={label} aria-pressed={liked}
    aria-busy={busy} disabled={busy} onClick={event => { event.stopPropagation(); changeHeart(track) }}>
    <IconHeart size={size} />
  </button>
}
