import type { AudioSpec } from '../../types'

/** 显示实际返回的声轨参数。试听和曲库标称规格均保留来源标识。 */
export function effectQuality(spec?: AudioSpec): { short: string; name: string; detail: string; rate: string } | null {
  if (!spec) return null
  const positive = (n?: number): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
  const format = String(spec.format || '').trim().toUpperCase()
  const codec = String(spec.codec || '').trim().toUpperCase()
  const kind = format && codec && !format.includes(codec) && !codec.includes(format)
    ? format + '/' + codec : format || codec
  const rate = positive(spec.bitRate) ? (spec.estimatedBitRate ? '≈' : '') + Math.round(spec.bitRate / 1000) + ' kbps' : ''
  const sample = positive(spec.sampleRate) ? Number((spec.sampleRate / 1000).toFixed(3)) + ' kHz' : ''
  const bits = positive(spec.bitDepth) ? spec.bitDepth + ' bit' : ''
  const resolution = [bits, sample].filter(Boolean).join(' / ')
  const status = spec.preview ? '试听' : spec.catalogOnly ? '最高' : ''
  const name = [status, kind, !status && rate].filter(Boolean).join(' ')
  const detail = [status && rate, resolution].filter(Boolean).join(' · ')
  // 播放条只写编码和来源。容器、码率和位深留给悬停提示与歌曲信息。
  const container = format.replace(/^AUDIO\/(X-)?/, '').split(';')[0]
  const encoding = /^PCM(?:_|$)/.test(codec) ? 'PCM' : codec
  const brief = /^(DSF|DFF)$|DSD/.test(container) ? 'DSD' : encoding || container
  // 第三方服务器偶尔会把整段编码说明放入 codec，详文仍在 name 中。
  const compact = [brief, container].find(label => label && label.length <= 8 && !/\s/.test(label))
  const short = [compact || (status ? '' : '音质'), status].filter(Boolean).join(' ')
  return name || detail ? { short, name: name || detail, detail: name ? detail : '', rate } : null
}

export const CONTROLS_IDLE_MS = 5000

/** 不依赖歌曲、窗口模式或歌词刷新。长按或拖动时延迟计时，释放后再给满五秒。 */
export function watchEffectIdle(host: Window, onChange: (hidden: boolean) => void): () => void {
  let timeout = 0
  let held: number | null = null
  let hidden = false
  const wake = (): void => {
    if (hidden) {
      hidden = false
      onChange(false)
    }
    host.clearTimeout(timeout)
    if (held !== null) return
    timeout = host.setTimeout(() => {
      hidden = true
      onChange(true)
    }, CONTROLS_IDLE_MS)
  }
  const down = (e: PointerEvent): void => {
    if (e.isPrimary && e.button === 0 && e.target instanceof Element && e.target.closest('.imm-dock')) held = e.pointerId
    wake()
  }
  const release = (e: PointerEvent): void => {
    if (held === e.pointerId) held = null
    wake()
  }
  const blur = (): void => {
    if (held === null) return
    held = null
    wake()
  }
  wake()
  const capture = { capture: true }
  host.addEventListener('pointermove', wake, capture)
  host.addEventListener('wheel', wake, capture)
  host.addEventListener('pointerdown', down, capture)
  host.addEventListener('pointerup', release, capture)
  host.addEventListener('pointercancel', release, capture)
  host.addEventListener('blur', blur)
  host.addEventListener('keydown', wake, capture)
  return () => {
    host.clearTimeout(timeout)
    host.removeEventListener('pointermove', wake, capture)
    host.removeEventListener('wheel', wake, capture)
    host.removeEventListener('pointerdown', down, capture)
    host.removeEventListener('pointerup', release, capture)
    host.removeEventListener('pointercancel', release, capture)
    host.removeEventListener('blur', blur)
    host.removeEventListener('keydown', wake, capture)
  }
}
