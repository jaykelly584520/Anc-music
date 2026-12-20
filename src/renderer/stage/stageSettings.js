// The stage and the editor subscribe to the same scope. Store the normalized
// object as one JSON field to retain nested quality and image-pool settings.
import { useMemo, useSyncExternalStore } from 'react'
import { getVisualizerTuning } from '../../../vendor/folia-0.8.4/src/components/visualizer/tuningRegistry'
import { getScopeValues, setScopeValues, subscribeScope } from '../src/components/immersive/folium/paramStore'
import { visualizerScope } from '../src/components/immersive/folium/visualizerStore'
import { tuneOf } from './adapt'
import { withReadingDefaults } from './readingProfiles'
import { getVisualizerRegistryEntry } from '../../../vendor/folia-0.8.4/src/components/visualizer/registry'
import { BEAT_EFFECT_STRENGTH_MAX, offeredBeatEffects } from '../../../vendor/folia-0.8.4/src/services/beatFx/beatEffects'

const still = Object.freeze({ lead: 1, neighbor: 1, distance: 1, translation: 1 })
const clampSize = value => Math.max(.55, Math.min(1.5, Number(value) || 1))
const stillAdapter = {
  defaults: still,
  storage: {
    read: raw => Object.fromEntries(Object.keys(still).map(k => [k, clampSize(raw?.[k])])),
    merge: (held, patch) => stillAdapter.storage.read({ ...held, ...patch })
  }
}

function createModeSettings(mode, settings, layout) {
  const entry = getVisualizerTuning(mode) ?? (mode === 'still' ? stillAdapter : undefined)
  if (!entry) throw new Error('缺少样式定义 ' + mode)
  const adapter = withReadingDefaults(mode, entry)
  const { defaults, storage } = adapter
  const scope = 'anc.folia:' + mode
  const subscribe = listener => subscribeScope(scope, listener)
  const definitions = offeredBeatEffects(getVisualizerRegistryEntry(mode).beatEffects)
  const strength = n => Number.isFinite(n) ? Math.min(BEAT_EFFECT_STRENGTH_MAX, Math.max(0, n)) : 1
  let rawFx, snapshot
  function getEffects() {
    const raw = getScopeValues(scope)?.effects
    if (snapshot && raw === rawFx) return snapshot
    rawFx = raw
    let fields
    try { fields = JSON.parse(raw ?? '{}') } catch { fields = {} }
    snapshot = {}
    for (const def of definitions) {
      const field = fields?.[def.id]
      if (!field || typeof field !== 'object') continue
      const effect = { on: field.on !== false, strength: strength(field.strength) }
      if (def.parts) effect.parts = Object.fromEntries(def.parts.map(p => [p.key, strength(field.parts?.[p.key])]))
      snapshot[def.id] = effect
    }
    return snapshot
  }
  function updateEffect(id, patch) {
    const effects = getEffects()
    setScopeValues(scope, { effects: JSON.stringify({ ...effects, [id]: { ...effects[id], ...patch } }) })
  }
  let last, resolved
  function held() {
    const value = getScopeValues(scope)?.value
    if (resolved && last === value) return resolved
    last = value
    try {
      if (typeof value === 'string') {
        const raw = JSON.parse(value)
        resolved = storage?.read(raw) ?? { ...defaults, ...raw }
      } else {
        const changes = getScopeValues(visualizerScope(mode).scope) ?? {}
        resolved = tuneOf(mode, adapter, settings, changes, layout)[mode]
      }
    } catch {
      resolved = defaults
    }
    return resolved
  }
  function hold(next) {
    if (!next || typeof next !== 'object') return
    const value = JSON.stringify(next)
    if (getScopeValues(scope)?.value === value) return
    last = value
    resolved = next
    setScopeValues(scope, { value })
  }
  function change(patch) {
    storage?.onChange?.(patch)
    hold(storage?.merge(held(), patch) ?? { ...held(), ...patch })
  }
  function reset() {
    hold(storage?.reset?.(held(), defaults) ?? defaults)
    if (getScopeValues(scope)?.effects) setScopeValues(scope, { effects: '{}' })
  }
  const actions = storage?.actions?.({ held, hold }) ?? {}
  return { adapter, held, change, reset, subscribe, actions, definitions, getEffects, updateEffect }
}

export function useStageSettings({ mode, settings, layout }) {
  const store = useMemo(() => createModeSettings(mode, settings, layout), [mode, settings, layout])
  const value = useSyncExternalStore(store.subscribe, store.held)
  const effects = useSyncExternalStore(store.subscribe, store.getEffects)
  return { ...store, value, effects }
}
