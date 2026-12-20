/** 在线微调只允许这里列出的数值和纯色，不接受脚本、CSS 文本或网址。 */
export interface AppearancePatch {
  accent?: string
  accentEnd?: string
  lyricFocus?: number
  translation?: number
  heroPeriod?: number
}

export interface UpdateView {
  current: string
  status: 'idle' | 'checking' | 'unpublished' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  checkedAt?: number
  next?: string
  size?: number
  notes?: string
  progress?: number
  error?: string
  auto: boolean
  style?: AppearancePatch
  revision?: number
  canRestore?: boolean
  visualOnly?: boolean
  atQuit?: boolean
}

export type UpdateAction = 'check' | 'download' | 'cancel' | 'apply' | 'restart' | 'restore' | 'atQuit' | 'defer'

export function validAppearance(value: unknown): value is AppearancePatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  if (entries.length === 0) return false
  return entries.every(([key, v]) => {
    if (key === 'accent' || key === 'accentEnd') return typeof v === 'string' && /^#[a-f\d]{6}$/i.test(v)
    if (typeof v !== 'number' || !Number.isFinite(v)) return false
    switch (key) {
      case 'lyricFocus': return v >= 0.44 && v <= 0.7
      case 'translation': return v >= 0.67 && v <= 0.94
      case 'heroPeriod': return v >= 58 && v <= 180
      default: return false
    }
  })
}
