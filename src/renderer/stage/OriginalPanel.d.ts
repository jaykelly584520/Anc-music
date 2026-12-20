import type { OriginalStageProps } from './OriginalStage'
export default function OriginalPanel(props: Pick<OriginalStageProps, 'mode' | 'layout' | 'settings' | 'backgroundMode'> & {
  label: string
  beatMode: 'off' | 'analyzed' | 'on'
  openGlobal: () => void
  resetOnly?: boolean
}): React.JSX.Element
