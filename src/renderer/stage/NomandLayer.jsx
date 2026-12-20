// Share the same Folia v0.8.4 image pipeline with Anc's local effect styles.
import React from 'react'
import NomandBackgroundLayer from '../../../vendor/folia-0.8.4/src/components/visualizer/backgrounds/nomand/NomandBackgroundLayer'
import { apiBackground } from './adapt'

export default function NomandLayer({ cover, uploaded, tuning, theme, playing }) {
  const config = apiBackground('nomand', tuning, uploaded)
  return <NomandBackgroundLayer coverUrl={cover} monetBackgroundImage={config.customImage}
    tuning={config.nomand.tuning} theme={theme} paused={!playing} />
}
