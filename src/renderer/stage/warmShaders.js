import { getScopeValues } from '../src/components/immersive/folium/paramStore'

// Never block application startup or the first paint of the lyrics panel.
// The module and the GPU's program cache are shared with the actual stage.
export function scheduleShaderWarmup() {
  let cancelled = false
  const busy = () => cancelled || document.querySelector('.anc-original-stage[data-mode="nebbia"]')
  const idle = requestIdleCallback(async () => {
    try {
      if (busy() || !(await window.fn.app.gpuInfo()).accelerated) return
      const { warmNebbiaShaders } = await import('../../../vendor/folia-0.8.4/src/components/visualizer/nebbia/nebbiaShaderWarmup')
      if (busy()) return
      const stored = getScopeValues('anc.folia:nebbia')?.value
      let settings
      try { if (typeof stored === 'string') settings = JSON.parse(stored) } catch { /* use defaults */ }
      warmNebbiaShaders(settings)
    } catch {
      // On devices without background compilation, the normal stage still builds on demand.
    }
  }, { timeout: 3200 })
  return () => { cancelled = true; cancelIdleCallback(idle) }
}
