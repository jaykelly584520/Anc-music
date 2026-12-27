import { Radio } from 'lucide-react'
import { playlistStation } from '../../../shared/sodaRadio'
import { stationHue } from '../stationArtwork'
import Cover from './Cover'
import './collectionCover.css'

interface Props {
  guid: string
  coverId?: string | null
  size: number
  alt: string
}

/** 汽水场景图是白色透明图标，列表与详情共用同一张彩色底图。 */
export default function CollectionCover({ guid, coverId, size, alt }: Props) {
  const station = playlistStation(guid)
  if (!station || !coverId || coverId === guid) {
    return <Cover coverId={coverId} size={size} alt={alt} />
  }
  return (
    <span className="station-art" style={{ '--hue': stationHue(station) } as React.CSSProperties}>
      <Cover coverId={coverId} size={size} alt={alt} />
      <Radio aria-hidden="true" />
    </span>
  )
}
