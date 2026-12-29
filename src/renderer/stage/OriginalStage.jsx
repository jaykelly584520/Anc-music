// Anc-music ↔ Folia v0.8.4. Only the renderer tree crosses this boundary.
// Playback, lyrics, cover permissions, the clock and every window action stay with Anc-music.
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { I18nextProvider } from 'react-i18next'
import { motionValue } from 'framer-motion'
import VisualizerRenderer from '../../../vendor/folia-0.8.4/src/components/visualizer/VisualizerRenderer'
import { StageReadyContext } from '../../../vendor/folia-0.8.4/src/components/visualizer/styleTransition/VisualizerStyleTransition'
import { getVisualizerRegistryEntry } from '../../../vendor/folia-0.8.4/src/components/visualizer/registry'
import { ExternalSurface, i18n } from '../../../vendor/folia-0.8.4/src/ancHost'
import css from '../../../vendor/folia-0.8.4/src/stage.css?inline'
import { apiBackground, originalLines, stageTheme } from './adapt'
import { readAudioBands, readStageSpectrum } from '../src/analyser'
import { liveAudioPlaying, liveAudioTime } from '../src/store'
import PreviewLoading from '../src/components/immersive/PreviewLoading'
import { useStageSettings } from './stageSettings'
import { sampleBeat, useStageBeat } from './stageBeat'
import { renderSettings, renderBackground } from './stageQuality'
import { useArtworkOwner, useStageArt } from './artwork'
import { applyIntensity, stageTypeScale } from './readingProfiles'
import FocusLyrics, { usesFocus } from '../src/components/immersive/FocusLyrics'
import { usePreference } from '../src/usePreference'
import { filterLyricDecorations, filterLyricDecorationTuning, LYRIC_DECORATION_KEYS } from '../src/lyricDecorations'


const bands = ['bass', 'lowMid', 'mid', 'vocal', 'treble']
function clockSource(position) {
  const audioBands = Object.fromEntries(bands.map(key => [key, motionValue(0)]))
  audioBands.spectrum = motionValue(new Uint8Array(1024))
  return { currentTime: motionValue(position), audioPower: motionValue(0), audioBands }
}

function usePlaybackSignals(position, playing, preview, beat) {
  const [clock] = useState(() => clockSource(position))
  const raw = useRef(position)
  const update = useCallback(() => {
    const live = !preview && playing && liveAudioPlaying()
    const seconds = live ? liveAudioTime() : raw.current
    sampleBeat(beat, seconds, playing)
    clock.currentTime.set(seconds)
    if (!playing) return
    const sample = readAudioBands()
    // The reference playback bridge emits 0…255. Its shaders and scene directors
    // already perform their own normalization and onset detection.
    clock.audioPower.set(sample.power)
    for (const key of bands) clock.audioBands[key].set(sample[key])
    const bins = readStageSpectrum()
    if (bins) clock.audioBands.spectrum.set(bins)
  }, [clock, playing, preview, beat])
  useLayoutEffect(() => { raw.current = position; update() }, [position, update])
  useLayoutEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(draw)
    function draw() {
      update()
      frame = requestAnimationFrame(draw)
    }
    return () => cancelAnimationFrame(frame)
  }, [playing, update])
  return clock
}

// Same React instance and same root as the rest of Anc-music. A shadow tree
// limits Tailwind's reset, animations and utilities to the music stage.
let sheet
export function mountStage(host) {
  if (host.shadowRoot) return host.shadowRoot.querySelector('.folia-mount')
  const root = host.attachShadow({ mode: 'open' })
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
  }
  root.adoptedStyleSheets = [sheet]
  const node = document.createElement('div')
  node.className = 'folia-mount'
  root.append(node)
  return node
}

export default function OriginalStage(props) {
  const { mode, trackId, position, duration, playing, active, idle, panelOpen, text,
    tuning, lyrics, background, backgroundMode, customImage, onSeek,
    songTitle, songArtist, songAlbum, coverUrl, preview = false } = props
  const [target, setTarget] = useState(null)
  const [ready, setReady] = useState(false)
  const announce = useCallback(() => setReady(true), [])
  const mount = useCallback(host => { if (host) setTarget(mountStage(host)) }, [])
  const store = useStageSettings(props)
  const beat = useStageBeat(props, store)
  const clock = usePlaybackSignals(position, playing, preview && trackId.startsWith('preview:'), beat)
  const lines = useMemo(() => originalLines(lyrics, duration), [lyrics, duration])
  const [colors] = usePreference(LYRIC_DECORATION_KEYS.colors, 'yes')
  const [icons] = usePreference(LYRIC_DECORATION_KEYS.icons, 'yes')
  const theme = useMemo(() => filterLyricDecorations(stageTheme(text, tuning.intensity), colors === 'yes', icons === 'yes'),
    [text, tuning.intensity, colors, icons])
  const external = backgroundMode === 'url' || backgroundMode === 'wallpaper'
  useArtworkOwner()
  const art = useStageArt()
  const { level, scale } = props.quality
  const density = window.devicePixelRatio || 1
  const config = useMemo(() => apiBackground(backgroundMode, renderBackground(background, level), customImage, art.monetBackgroundImage),
    [backgroundMode, background, customImage, art.monetBackgroundImage, level])
  const { value, change } = store
  const visualizerTunings = useMemo(() => {
    const source = mode === 'nebbia' && external ? { ...value, behind: 'backdrop' } : value
    const decorated = filterLyricDecorationTuning(source, colors === 'yes', icons === 'yes')
    return { [mode]: renderSettings(mode, applyIntensity(mode, decorated, tuning.intensity),
      level, scale, text.renderScale === 'hd', density) }
  }, [mode, value, external, level, scale, text.renderScale, density, tuning.intensity, colors, icons])
  const stillStyle = mode === 'still' ? {
    '--anc-still-lead': value.lead, '--anc-still-neighbor': value.neighbor,
    '--anc-still-distance': value.distance, '--anc-still-translation': value.translation
  } : undefined

  const typeScale = useMemo(() => stageTypeScale(mode, lyrics), [mode, lyrics])
  const fontScale = text.fontSize * tuning.fontScale * typeScale
  const subtitleTheme = useMemo(() => text.subInheritFont ? theme : { ...theme, fontStyle: 'sans', fontFamily: undefined },
    [text.subInheritFont, theme])
  const rows = [text.subFirstLine === 'original' ? 'current' : 'translation']
  if (text.subRows > 1) rows.push(text.subSubLine === 'translation' && rows[0] !== 'translation' ? 'translation' : 'next')
  if (text.subRows > 2) rows.push('next')
  const subtitleOverlayLayout = rows.join('+') + (text.subPreviewNext ? '' : '|only')
  const focused = usesFocus(tuning, lyrics)
  const hidden = focused || (['monet', 'pendolo', 'still'].includes(mode) ? text.subHidden : !text.bottomSubtitle)
  const entry = getVisualizerRegistryEntry(mode)
  return (
    <>
    <div ref={mount} className="anc-original-stage" data-origin="folia-0.8.4" data-mode={mode}
      data-line={active} data-focused={focused} data-playing={playing ? '1' : '0'} data-preview={preview ? '1' : '0'}
      data-preview-source={preview ? (trackId.startsWith('preview:') ? 'sample' : 'live') : undefined}
      style={{ background: external ? 'transparent' : theme.backgroundColor, ...stillStyle }}>
      {target && createPortal(
        <I18nextProvider i18n={i18n}>
          <ExternalSurface.Provider value={external}>
            <StageReadyContext.Provider value={announce}>
            <VisualizerRenderer
              {...clock} {...art} mode={mode} lines={lines} duration={duration}
              currentLineIndex={active} seed={trackId}
              songTitle={focused ? undefined : songTitle} songArtist={focused ? undefined : songArtist}
              songAlbum={focused ? undefined : songAlbum} coverUrl={coverUrl} theme={theme} subtitleTheme={subtitleTheme}
              isPreviewMode={preview} previewScale={props.previewScale} isPlayerChromeHidden={idle || preview}
              showText={!focused} paused={!playing} staticMode={false} animateStyleSwitch={!preview}
              lyricsFontScale={fontScale} subtitleFontScale={text.subScale}
              visualizerOpacity={text.textOpacity} hideTranslationSubtitle={hidden}
              showSubtitleTranslation={!hidden} subtitleContentMode={hidden ? 'none' : 'translation'}
              subtitleOverlayLayout={subtitleOverlayLayout}
              subtitleOverlayOpacity={!focused && text.bottomSubtitle ? text.subOpacity : 0} showHarmonySubtitle={!focused && text.harmonyShow}
              harmonySubtitleBackground={text.harmonyBg} subtitleOverlayBackground={text.subBg}
              subtitleUpcomingLyricsBlur={text.subBlur} isPanelOpen={panelOpen}
              background={config} visualizerTunings={visualizerTunings}
              onVisualizerTuningChange={preview ? undefined : change}
              onMonetTuningChange={preview ? undefined : change}
              onLyricLineSeek={!focused && !preview && entry.seeksOnLineClick ? onSeek : undefined}
            />
            </StageReadyContext.Provider>
          </ExternalSurface.Provider>
        </I18nextProvider>, target)}
    </div>
    {focused && <FocusLyrics {...props} sample={preview && trackId.startsWith('preview:')} />}
    {!focused && !ready && (preview ? <PreviewLoading mode={mode} /> :
      <div className="anc-stage-arriving">{lyrics[active]?.text || songTitle || '音乐播放中'}</div>)}
    </>
  )
}
