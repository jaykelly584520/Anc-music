import { limitedScale } from '../src/components/immersive/renderBudget'

// The renderer receives a derived copy. All settings callbacks still write to
// the original per-style store, so a temporary drop never becomes a preference.
export function renderSettings(mode, original, level, baseScale, highDefinition, density) {
  const userScale = original.render?.scale
  const next = { ...original }
  const budget = mode === 'machi' && original.quality?.adaptive === false ? 0 : level
  if (original.render) {
    let scale = typeof userScale === 'number' ? limitedScale(userScale, budget) : baseScale
    // In these two engines the base is the texture density, not the screen DPR.
    // Avoid multiplying a 1.5x texture by 1.5 again on a native 4K canvas.
    if (highDefinition && original.textureResolution === 1.5 && userScale === 'global' && (mode === 'sonnet' || mode === 'tempera')) {
      const wanted = Math.min(3, density * baseScale)
      scale = [ .5, .75, 1, 1.5, 2 ].find(k => k * original.textureResolution >= wanted - .01) ?? 2
      if (budget >= 2) scale = limitedScale(scale, budget)
    }
    next.render = { ...original.render, scale }
  }
  // Only one governor should adjust 町景. Its local switch remains an opt-out.
  if (mode === 'machi') {
    const q = next.quality = { ...original.quality, adaptive: false }
    if (typeof q.renderScale === 'number') q.renderScale = limitedScale(q.renderScale, budget)
    if (budget && q.reflections === 'high') q.reflections = 'low'
    if (budget && q.shadows === 'high') q.shadows = 'low'
    if (budget >= 2) { q.glow = false; q.reflections = 'off'; if (q.antialias === 'ssaa') q.antialias = 'fxaa' }
    if (budget >= 3) { q.shadows = 'off'; q.antialias = 'off' }
  }
  if (!budget) return next
  const factor = [1, .68, .42, .24][budget]
  if (mode === 'lumiere' || mode === 'hanabi') {
    if (next.renderQuality !== 'low') next.renderQuality = budget === 1 ? 'balanced' : 'low'
  }
  if (mode === 'lumiere') {
    next.moteAmount *= factor
    next.fogOctaves = Math.min(next.fogOctaves, budget === 1 ? 4 : 3)
    if (budget >= 2) { next.frontBokeh = false; next.lineArt = false }
  } else if (mode === 'hanabi') {
    next.sparkAmount *= factor
    next.ornamentAmount *= factor
    next.ambient *= factor
  } else if (mode === 'diorama') {
    next.particleDensity = Math.max(1, Math.round(next.particleDensity * factor))
    next.particleGlowEnabled = false
    if (budget >= 2) next.soulEnabled = false
    if (budget >= 3) next.showParticles = false
  } else if (mode === 'sonnet') {
    next.mgDensity *= factor
    if (budget >= 2) { next.showBackgroundMg = false; next.postProcessEnabled = false }
  } else if (mode === 'tempera') {
    next.postProcessTextureCompression = true
    if (budget >= 2) { next.showDecor = false; next.postProcessEnabled = false }
  } else if (mode === 'nebbia') {
    next.bubbles *= factor
    next.snow *= factor
    next.jellies = Math.ceil(next.jellies * factor)
    if (budget >= 2) next.dewGlint = 0
  } else if (mode === 'metaphor') {
    next.grain *= factor
    if (budget >= 2) next.flow = 0
  }
  return next
}

export function renderBackground(tuning, level) {
  if (!level) return tuning
  return {
    ...tuning,
    displayMode: tuning.displayMode === 'both' ? 'mesh' : tuning.displayMode,
    overlayEnabled: false, monetStreaks: false,
    bgCommonDisableGeo: true,
    ...(level >= 2 ? { monetDriftEnabled: false, monetBlurPx: Math.min(tuning.monetBlurPx, 14),
      latentMeshSpeed: 0, latentMeshAudioSpeed: 0, latentDitherSpeed: 0, latentDitherAudioSpeed: 0 } : {})
  }
}
