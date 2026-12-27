import type { ImmStyleKey, ImmBgMode, ImmBgTuning, ImmText, ImmLyricOpts, ImmTuning } from '../src/store'
import type { LrcLine } from '../src/types'
import type { FoliumValues } from '../src/components/immersive/folium/param'

export interface OriginalStageProps {
  mode: ImmStyleKey
  trackId: string
  songTitle?: string
  songArtist?: string
  songAlbum?: string
  coverUrl?: string
  lyrics: readonly LrcLine[]
  duration: number
  position: number
  playing: boolean
  active: number
  idle: boolean
  panelOpen: boolean
  text: ImmText
  quality: { level: 0 | 1 | 2 | 3; scale: .5 | .75 | 1 | 1.5 | 2; fps: number }
  layout: ImmLyricOpts
  tuning: ImmTuning
  settings: FoliumValues
  backgroundMode: ImmBgMode
  background: ImmBgTuning
  customImage?: string
  onSeek: (time: number) => void
  preview?: boolean
  previewScale?: import('../src/components/immersive/renderBudget').PreviewScale
}
export default function OriginalStage(props: OriginalStageProps): React.JSX.Element
