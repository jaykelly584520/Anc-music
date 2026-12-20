import type { ReactElement } from 'react'
import type { ImmBgTuning } from '../src/store'

export default function NomandLayer(props: {
  cover: string | null
  uploaded?: string | null
  tuning: ImmBgTuning
  theme: { backgroundColor: string; primaryColor: string; secondaryColor: string; accentColor: string }
  playing: boolean
}): ReactElement
