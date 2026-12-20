import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { liveAudioPlaying, liveAudioSeeking, liveAudioTime } from '../../store'
import { createFrameBudget, hdScale, limitedScale, type RenderLevel, type RequestedScale } from './renderBudget'

const measure = () => hdScale(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1)

export function useRenderBudget({ style, guid, playing, enabled, requested }: {
  style: string
  guid?: string
  playing: boolean
  enabled: boolean
  requested: RequestedScale
}) {
  const [level, setLevel] = useState<RenderLevel>(0)
  const [hd, setHd] = useState(measure)
  const [fps, setFps] = useState(0)
  const meter = useMemo(() => createFrameBudget(), [style, enabled, requested])
  useLayoutEffect(() => {
    let id = 0
    const resize = () => {
      clearTimeout(id)
      id = window.setTimeout(() => setHd(measure()), 220)
    }
    window.addEventListener('resize', resize)
    return () => { window.removeEventListener('resize', resize); clearTimeout(id) }
  }, [])

  // A new scene gets a full-quality trial. Opening the panel, seeking and changing
  // song only suspend measurement. Never oscillate on a pause or a queue advance.
  useLayoutEffect(() => {
    setLevel(0)
    setFps(0)
  }, [meter])

  useEffect(() => {
    if (!enabled || !playing || !guid) return
    let id = 0
    let down = false
    let lastAudio = -1
    let waitingForScene = true
    let observed = meter.level
    let lastReport = 0
    const reset = () => { lastAudio = -1; meter.reset(performance.now()) }
    const release = () => { if (down) { down = false; reset() } }
    const press = () => { down = true }
    const visibility = () => { down = false; reset() }
    const draw = (time: number) => {
      id = requestAnimationFrame(draw)
      if (waitingForScene) {
        if (document.querySelector('.anc-stage-viewport .anc-stage-arriving')) { meter.reset(time); return }
        waitingForScene = false
      }
      if (document.hidden || down || liveAudioSeeking()) { meter.reset(time); lastAudio = -1; return }
      if (liveAudioPlaying()) {
        const clock = liveAudioTime()
        if (lastAudio >= 0 && (clock < lastAudio - .1 || clock - lastAudio > .65)) meter.reset(time)
        lastAudio = clock
      }
      const next = meter.frame(time)
      if (next !== observed) {
        observed = next
        setLevel(next)
      }
      if (meter.fps && time - lastReport > 2000) {
        lastReport = time
        setFps(meter.fps)
      }
    }
    meter.reset(performance.now(), 2600)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('blur', release)
    window.addEventListener('resize', reset)
    document.addEventListener('visibilitychange', visibility)
    id = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('blur', release)
      window.removeEventListener('resize', reset)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [enabled, playing, guid, meter])

  const base = requested === 'hd' ? hd : requested
  const applied = enabled ? level : 0
  return { level: applied, scale: limitedScale(base, applied), fps: enabled ? fps : 0 }
}
