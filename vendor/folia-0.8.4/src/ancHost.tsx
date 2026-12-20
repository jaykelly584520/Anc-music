// Anc-music host, separate from upstream Folia. Only the stage is mounted.
// No account access, player chrome, mod loader, remote lyrics service or storage from Folia.
import React, { createContext } from 'react'
import { motionValue, useMotionValue, useReducedMotion } from 'framer-motion'
import { createInstance } from 'i18next'
import { create } from 'zustand'
import { DEFAULT_SMART_BEAT_SETTINGS } from './types'
import { DEFAULT_LYRIC_RENDER_QUALITY } from './utils/lyricRenderQuality'

import translations from './zh-CN.json'
export const i18n = createInstance()
void i18n.init({
  lng: 'zh-CN', fallbackLng: false, initAsync: false, interpolation: { escapeValue: false },
  resources: { 'zh-CN': { translation: translations } }
})


const noop = () => {}
const chrome = { pointer: { move: noop, leave: noop, down: noop, cancel: noop }, backButton: null }
export const usePlayerChrome = () => chrome
export const ExternalSurface = createContext(false)
export const useSurfaceShowing = () => React.useContext(ExternalSurface)
export const useAppViewStore = (select: Function) => select({ view: 'player' })
export const useVideoLayerSettingsStore = (select: Function) => select({ videoLayerEnabled: false })
export const usePlayerSubtitleBottomPx = (hidden: boolean) => {
  const offset = useMotionValue(hidden ? 24 : 120)
  React.useLayoutEffect(() => { offset.set(hidden ? 24 : 120) }, [hidden, offset])
  return offset
}
export const usePlayerSubtitleYieldsToDock = () => false
export const VideoLayer = () => null
export const MachiCameraBar = () => null
export const FoliumStageLayerSlot = () => null
export const useVisualizerSettingsStore = create(() => ({
  smartBeat: DEFAULT_SMART_BEAT_SETTINGS, lyricRenderQuality: DEFAULT_LYRIC_RENDER_QUALITY, visualizerFrameRate: 'off'
}))
export const useMotionSettingsStore = (select: Function) => select({ reduce: useReducedMotion() })
export const resolveReducedMotion = (state: { reduce?: boolean }) => Boolean(state.reduce)
export const readStoredTuning = ({defaults}: { defaults: object }) => defaults
const none = Object.freeze({})
export const useFoliumTunings = () => none

// The Anc-music beat worker supplies a local frequency-band estimate for one track at a time.
export const beatImpact = motionValue(0)
export const downbeatImpact = motionValue(0)
type Bands = {
  key: string
  drums: { times: Float64Array; strengths: Float32Array; kinds: Uint8Array }
  envelope?: { fps: number; db: Float32Array; top: number; onsets: Uint32Array }
}
let bands: Bands | null = null
export const setBeatBands = (value: Bands | null) => { bands = value }
export const getDrumHits = (key: string | null) => bands?.key === key ? bands.drums : null
export const getVocalEnvelope = (key: string | null) => bands?.key === key ? bands.envelope ?? null : null
export const isGpuAnalysisActive = () => false
export const DRUM_KICK = 0, DRUM_SNARE = 1, DRUM_HAT = 2, VOCAL_FPS = 50
export const isInterludeLine = (line: { fullText: string }) => line.fullText === '......'

export { getFromCache, removeFromCache, saveToCache } from './ancArtwork'
export const usePlayerChromeSettingsStore = (select: Function) => select({ transparentPlayerBackground: React.useContext(ExternalSurface), enablePlayerPageNativeBlur: false })
export const markHoverTooltipShown = noop
export function setStatusMessage(message: { text: string }) {
  window.dispatchEvent(new CustomEvent('anc:stage-message', { detail: message.text }))
}

// Use a native menu so its popup and keyboard handling work inside Anc's modal dialog.
export function CustomSelect({ value, options, onChange, onOpen, disabled, ariaLabelledBy, ariaLabel }: any) {
  return <select value={value} disabled={disabled} aria-labelledby={ariaLabelledBy} aria-label={ariaLabel}
    onPointerDown={onOpen} onChange={event => onChange(event.target.value)} className="anc-kit-select">
    {options.map(({value, label}: any) => <option value={value} key={value}>{label}</option>)}
  </select>
}

export function ThemedDialog({ isOpen, onClose, title, description, closeDisabled, closeDisabledTitle,
  children, headerActions, footer }: any) {
  const ref = React.useRef<HTMLDialogElement>(null)
  React.useLayoutEffect(() => {
    const dialog = ref.current
    if (!isOpen || !dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [isOpen])
  if (!isOpen) return null
  return <dialog ref={ref} className="anc-kit-dialog" aria-label={title}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => {
      event.stopPropagation()
      if (!closeDisabled && event.target === ref.current) {
        const r = ref.current!.getBoundingClientRect()
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose()
      }
    }}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); if (!closeDisabled) onClose() }}>
    <header><b>{title}</b>{headerActions}
      <button type="button" aria-label="完成" title={closeDisabledTitle} disabled={closeDisabled} onClick={onClose}>完成</button>
    </header>
    <p>{description}</p>
    <div className="anc-kit-body">{children}</div>
    <footer>{footer}</footer>
  </dialog>
}
