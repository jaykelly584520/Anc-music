import { annotateLyricLines } from '../../../vendor/folia-0.8.4/src/utils/lyrics/renderHints'
import { effectSyllables } from '../src/lyricTiming'

export function originalLines(rows, duration) {
  // Preserve the source row order, including intentional rests, for the player's seek index.
  return annotateLyricLines(rows.map((line, index) => {
    const startTime = line.time
    const next = rows[index + 1]?.time
    const fullText = line.text ?? ''
    const end = next ?? (duration > startTime ? duration : startTime + 5)
    // 逐字词和整句词均由播放器排时。保留词尾空格标记，不能让演出层再拉伸一次。
    const timed = effectSyllables(line, end)
    const lastWord = timed.reduce((tail, w) => Math.max(tail, w.endTime), startTime)
    const endTime = Math.max(startTime + .001, Math.min(end, timed.length ? lastWord : end))
    const words = timed.map(w => ({
      text: w.text, startTime: w.startTime, endTime: w.endTime, syllables: [w]
    }))
    return {
      fullText, words, startTime, endTime,
      ...(line.translation?.trim() && line.translation.trim() !== fullText.trim() ? { translation: line.translation } : {})
    }
  }))
}

export function stageTheme(text, intensity) {
  return {
    name: 'Midnight Default', backgroundColor: '#09090b', primaryColor: '#f4f4f5',
    accentColor: '#f4f4f5', secondaryColor: '#71717a',
    fontStyle: text.fontFace === 'custom' ? 'sans' : text.fontFace,
    ...(text.fontFace === 'custom' ? { fontFamily: text.fontFamily.trim() } : {}),
    ...(!text.autoWeight ? {fontWeight: 500} : {}),
    animationIntensity: intensity < .75 ? 'calm' : intensity > 1.25 ? 'chaotic' : 'normal'
  }
}

export function tuneOf(mode, adapter, settings, changed, layout) {
  if (!adapter) return {}
  const patch = {}
  // Never let an old schema's factory values erase new upstream defaults. Keep
  // deliberate slider changes, after the upstream storage normalizer checks them.
  for (const key of Object.keys(changed)) {
    if (Object.hasOwn(adapter.defaults, key) && Object.hasOwn(settings, key)) patch[key] = settings[key]
  }
  if (mode === 'classic') {
    for (const [key, value] of Object.entries(layout)) {
      if (Object.hasOwn(adapter.defaults, key) && !Object.hasOwn(patch, key)) patch[key] = value
    }
  }
  const scale = Number(settings.lyricCanvasResolution)
  if (Object.hasOwn(changed, "lyricCanvasResolution") && adapter.defaults.render && [1,1.5,2].includes(scale)) {
    patch.render = { ...adapter.defaults.render, scale }
  }
  if (Object.keys(patch).length === 0) return { [mode]: adapter.defaults }
  const stored = { ...adapter.defaults, ...patch }
  return { [mode]: adapter.storage?.read(stored) ?? stored }
}

export function apiBackground(selected, b, image, monetImage) {
  // External backgrounds remain owned by Anc-music, never imported as a Folia URL.
  const external = selected === 'wallpaper' || selected === 'url'
  const mode = external ? 'latent' : selected
  return {
    mode, transparent: external,
    customImage: image ? { id: 'local', name: '自选图片', url: image } : monetImage,
    common: {
      useCoverColorBg: b.bgCommonCoverColor, opacity: b.bgCommonCoverOpacity,
      disableGeometricBackground: b.bgCommonDisableGeo, disableVignette: b.bgCommonDisableVignette
    },
    latent: { tuning: {
      displayMode: b.displayMode, colorSource: b.colorSource, dynamicOnlyInPlayer: b.latentDynamicOnly,
      enhancedBeatResponse: b.beatBoost, ditheringSpeed: b.latentDitherSpeed,
      ditheringAudioSpeed: b.latentDitherAudioSpeed, ditheringSize: b.latentDitherSize,
      ditheringOpacity: b.latentDitherOpacity, meshSpeed: b.latentMeshSpeed, meshAudioSpeed: b.latentMeshAudioSpeed,
      meshDistortion: b.meshDistortion, meshSwirl: b.meshSwirl, overlayEnabled: b.overlayEnabled,
      overlayOpacity: b.latentOverlayOpacity
    } },
    monet: { tuning: {
      backgroundSource: b.monetSource, backgroundLayout: b.monetLayout, backgroundBlurPx: b.monetBlurPx,
      backgroundOverlayOpacity: b.monetOverlayOpacity, backgroundGrayscale: b.monetGrayscale,
      backgroundSaturation: b.monetSaturation, backgroundWash: b.monetWash, backgroundHalfPaneOffsetX: b.monetHalfPaneOffsetX,
      backgroundWashColorMode: b.monetWashColorMode, backgroundWashCustomColor: b.monetWashCustomColor,
      backgroundDriftEnabled: b.monetDriftEnabled, backgroundDriftStrength: b.monetDriftStrength,
      backgroundStreaksEnabled: b.monetStreaks
    } },
    nomand: { tuning: {
      imageSource: b.nomandSource, effect: b.nomandEffect, ditheringType: b.nomandDitherType,
      coverFit: b.nomandFit, asciiScale: b.nomandAsciiScale, asciiMotion: b.nomandAsciiMotion,
      asciiOriginalColors: b.nomandAsciiOriginalColors, asciiInverted: b.nomandAsciiInverted,
      size: b.nomandSize, colorSteps: b.nomandColorSteps, originalColors: b.nomandOriginalColors,
      inverted: b.nomandInverted, flutedGlassSize: b.nomandGlassSize, flutedGlassDistortion: b.nomandGlassDistortion,
      flutedGlassBlur: b.nomandGlassBlur, paperTextureContrast: b.nomandPaperContrast,
      paperTextureRoughness: b.nomandPaperRoughness, paperTextureFiber: b.nomandPaperFiber,
      halftoneDotsSize: b.nomandDotSize, halftoneDotsRadius: b.nomandDotRadius,
      halftoneDotsContrast: b.nomandDotContrast, halftoneDotsOriginalColors: b.nomandDotOriginalColors,
      halftoneDotsInverted: b.nomandDotInverted, lensDistortionSpread: b.nomandLensSpread,
      lensDistortionBulge: b.nomandLensBulge, lensDistortionDispersion: b.nomandLensDispersion,
      overlayEnabled: b.nomandOverlayEnabled, overlayOpacity: b.nomandOverlayOpacity
    } },
    sora: { tuning: { blank: b.soraBlank } }
  }
}
