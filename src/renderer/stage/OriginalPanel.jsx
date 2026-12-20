import React, { Suspense, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { I18nextProvider } from 'react-i18next'
import { i18n, ExternalSurface } from '../../../vendor/folia-0.8.4/src/ancHost'
import { SettingsKitThemeContext, settingsTokens } from '../../../vendor/folia-0.8.4/src/components/modal/settings/kit/kitTheme'
import { kitMotionTokens, useKitReducedMotion } from '../../../vendor/folia-0.8.4/src/components/modal/settings/kit/motion'
import { SliderRow, ToggleRow } from '../../../vendor/folia-0.8.4/src/components/visualizer/panelRows'
import {
  BEAT_EFFECT_STRENGTH_MAX, resolveBeatEffectPartStrength, resolveBeatEffectSetting
} from '../../../vendor/folia-0.8.4/src/services/beatFx/beatEffects'
import { getVisualizerRegistryEntry } from '../../../vendor/folia-0.8.4/src/components/visualizer/registry'
import { flushParams } from '../src/components/immersive/folium/paramStore'
import { useStageSettings } from './stageSettings'
import { mountStage } from './OriginalStage'

const theme = {
  name: 'Anc', primaryColor: '#f6f6f8', secondaryColor: '#a3a3ac',
  accentColor: '#ffd5a1', backgroundColor: '#131316', fontStyle: 'sans'
}
const kit = { isDaylight: false, theme }
const t = i18n.t.bind(i18n)
const stillFields = [
  ['lead', '当前句字号'], ['neighbor','前后句字号'], ['distance','行距'], ['translation','译文字号']
]
const format = n => Math.round(n * 100) + '%'

function BeatControls({ store, beatMode, openGlobal }) {
  if (!store.definitions.length) return null
  const slider = { min: 0, max: BEAT_EFFECT_STRENGTH_MAX, step: .01, format: v => v.toFixed(2), sub: true }
  const status = { analyzed: '只用已分析', off: '已关闭', on: '已开启' }[beatMode]
  return (
    <section className="anc-beat-settings">
      <header>
        <h3>动感效果</h3>
        <button type="button" onClick={openGlobal} title="前往全局设置">{status} ›</button>
      </header>
      <div className="st-card overflow-hidden bg-[var(--st-card)]">
        {store.definitions.map(def => {
          const effect = resolveBeatEffectSetting(store, def.id)
          const update = patch => store.updateEffect(def.id, patch)
          return <div key={def.id} data-effect={def.id}>
            <ToggleRow label={t(def.nameKey)} checked={effect.on} onChange={on => update({ on })} />
            {effect.on && (def.parts
              ? def.parts.map(part => <SliderRow key={part.key} {...slider} label={t(part.nameKey)}
                  value={resolveBeatEffectPartStrength(effect, part.key)}
                  onChange={v => update({ parts: { ...effect.parts, [part.key]: v } })} />)
              : <SliderRow {...slider} label="强度" value={effect.strength} onChange={strength => update({ strength })} />)}
          </div>
        })}
      </div>
      <p>{beatMode === 'off' ? '全局动感已关闭，调节值仍会保留。'
        : beatMode === 'analyzed' ? '仅已分析的歌曲随拍。可在「全局」开启新歌分析。'
        : '根据本机分析的节拍和频段变化估算，首次分析需要一些时间。'}</p>
    </section>
  )
}

function Panel({ mode, store, beatMode, openGlobal }) {
  const { adapter, value, actions, change, reset } = store
  const entry = getVisualizerRegistryEntry(mode)
  const reduced = useKitReducedMotion()
  const settings = {
    [adapter.settingsKey]: value,
    [adapter.settingsSetterKey]: change,
    [adapter.settingsResetterKey]: reset,
    ...actions
  }
  return (
    <SettingsKitThemeContext.Provider value={kit}>
      <div className="st-window" style={{ ...settingsTokens(false,theme), ...kitMotionTokens(reduced) }}
        onPointerUpCapture={flushParams} onBlur={flushParams}>
        {mode === 'still' ?
          <section className="anc-still-settings">
            <h3>静态排版</h3>
            <div className="st-card overflow-hidden bg-[var(--st-card)]">
              {stillFields.map(([key,label]) => <SliderRow key={key} label={label} value={value[key]} min={.55} max={1.5}
                step={.01} format={format} onChange={v=>change({[key]:v})} />)}
            </div>
          </section>
        : entry.renderSettingsPanel({
            ...kit, t, tuning: value, settings, onTuningChange: change,
            controlCardBg: 'bg-[var(--st-card)]', rangeInputClass: 'w-full',
            onSliderCommit: flushParams
          })}
        <BeatControls store={store} beatMode={beatMode} openGlobal={openGlobal} />
      </div>
    </SettingsKitThemeContext.Provider>
  )
}

export default function OriginalPanel({ mode, label, layout, settings, backgroundMode, beatMode, openGlobal, resetOnly = false }) {
  const [target, setTarget] = useState(null)
  const [notice, setNotice] = useState('')
  const mount = useCallback(host => { if (host) setTarget(mountStage(host)) }, [])
  const store = useStageSettings({ mode, settings, layout })
  useEffect(() => {
    const status = event => setNotice(event.detail)
    window.addEventListener('anc:stage-message', status)
    return () => { window.removeEventListener('anc:stage-message', status); flushParams() }
  }, [])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 2400)
    return () => clearTimeout(id)
  }, [notice])
  function reset() {
    store.reset()
    flushParams()
    setNotice(label + '已恢复默认动画')
  }
  return (
    <>
      <div className="anc-options-head">
        <span>{label}</span>
        <button type="button" className="imm-pn-mini" onClick={reset} aria-label={'恢复' + label + '默认动画'}>
          {resetOnly ? '恢复默认动画' : '默认'}
        </button>
      </div>
      {notice && <div role="status" className="anc-options-notice">{notice}</div>}
      {!resetOnly && (
        <div ref={mount} className="anc-options" data-mode={mode}>
          {target && createPortal(
            <I18nextProvider i18n={i18n}>
              <ExternalSurface.Provider value={backgroundMode === 'url' || backgroundMode === 'wallpaper'}>
                <Suspense fallback={null}><Panel mode={mode} store={store} beatMode={beatMode} openGlobal={openGlobal} /></Suspense>
              </ExternalSurface.Provider>
            </I18nextProvider>, target)}
        </div>
      )}
    </>
  )
}
