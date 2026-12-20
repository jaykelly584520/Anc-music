import { useLayoutEffect, useMemo } from 'react'
import { readBeatTable } from '../src/beat/analysis'
import { setBeatBands, useVisualizerSettingsStore } from '../../../vendor/folia-0.8.4/src/ancHost'
import {
  beatEffectPartId, isBeatEffectLive, resolveBeatEffectPartStrength, resolveBeatEffectSetting
} from '../../../vendor/folia-0.8.4/src/services/beatFx/beatEffects'
import {
  beginBeatFxTrack, setBeatFxEvents, setBeatFxIntensities, setBeatFxLiveEffects, stopBeatFx, tickBeatFx
} from '../../../vendor/folia-0.8.4/src/services/beatFx/beatFxLive'

// An explicit practice rhythm for the built-in demo only. Never play a fabricated
// rhythm on a real song with no beat cache.
const rehearsal = {
  beats: Array.from({length: 80}, (_, i) => ({
    t: i * .475, s: i % 4 === 0 ? .95 : .54, lo: i % 4 === 0 ? .8 : .2,
    mid: i % 4 === 0 ? .16 : .65, hi: i % 4 === 0 ? .04 : .15
  }))
}

function attach(key, table) {
  const { beats, envelope } = table
  const drums = { times: new Float64Array(beats.length), strengths: new Float32Array(beats.length), kinds: new Uint8Array(beats.length) }
  let lastAccent = -Infinity
  let barPos = null
  const events = beats.map(({ t, s, lo, mid, hi }, i) => {
    drums.times[i] = t
    drums.strengths[i] = s
    drums.kinds[i] = lo >= Math.max(mid, hi) ? 0 : mid >= hi ? 1 : 2
    // Salient bass attacks act as accents. Don't impose a fixed 4/4 bar on a recording.
    const accent = t - lastAccent > .57 && lo >= .36 && s >= .45
    if (accent) { lastAccent = t; barPos = 0 }
    else if (barPos !== null) barPos++
    return { t, kind: accent ? 'downbeat' : 'beat', barPos, impact: s, tone: {low: lo, mid, high: hi} }
  })
  setBeatBands({ key, drums, envelope })
  setBeatFxEvents(key, events, 'anc', '本机频谱分析')
}

export function useStageBeat({ trackId, text, preview, quality }, { effects, definitions }) {
  const mode = text.beatMode === 'analyzed' ? 'cached' : text.beatMode
  const demo = preview && trackId.startsWith('preview:')
  const active = mode !== 'off' && definitions.length > 0 && definitions.some(d => effects[d.id]?.on !== false)
  const session = useMemo(() => ({ key: active ? trackId : null, table: null, demo, currentTime: 0, paused: true, ended: false }),
    [active, trackId, demo, mode])
  useLayoutEffect(() => {
    useVisualizerSettingsStore.setState({ lyricRenderQuality: { scale: quality.scale, antialias: text.antialias } })
  }, [quality.scale, text.antialias])
  useLayoutEffect(() => {
    const smartBeat = { mode, effects }
    useVisualizerSettingsStore.setState({ smartBeat })
    const live = {}
    let strength = 0
    for (const def of definitions) {
      if (!isBeatEffectLive(smartBeat, def)) continue
      const setting = resolveBeatEffectSetting(smartBeat, def.id)
      live[def.id] = setting.strength
      if (def.source === 'beats') strength = Math.max(strength, setting.strength)
      for (const part of def.parts ?? []) {
        live[beatEffectPartId(def.id, part.key)] = resolveBeatEffectPartStrength(setting, part.key)
      }
    }
    setBeatFxLiveEffects(live)
    setBeatFxIntensities(strength, strength)
    return () => setBeatFxLiveEffects({})
  }, [mode, definitions, effects])
  useLayoutEffect(() => {
    session.table = null
    if (session.key) beginBeatFxTrack(session.key)
    return () => { stopBeatFx(); setBeatBands(null) }
  }, [session])
  return session
}

export function sampleBeat(session, seconds, playing) {
  if (!session.key) return
  const table = session.demo ? rehearsal : readBeatTable(session.key)
  if (table && session.table !== table) {
    session.table = table
    attach(session.key, table)
  }
  session.currentTime = seconds
  session.paused = !playing
  tickBeatFx(session, null)
}
