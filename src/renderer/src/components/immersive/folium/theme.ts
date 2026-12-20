/**
 * Folium 主题（v2.10.89）
 *
 * 逐条搬自 Folia `FoliumMountHost-B9rPszwz.js` 里的 `T` 与 `Q`：
 *   T = 默认主题（bg / primary / accent / secondary / fontStyle / animationIntensity）
 *   Q = 主题 → CSS 变量（--folium-bg / --folium-primary / --folium-secondary / --folium-accent / --folium-font）
 *
 * 意义：任何一档拿到的都只是"一份颜色 + 一套字体 + 一个动效档位"，
 * 它不关心颜色从哪来（封面取色 / 预设 / 自选图）。壳负责把封面取色翻译成 theme。
 * 这样"换歌换色"只有一处逻辑，18 档都不必各写一遍。
 */

export type FoliumFontStyle = 'sans' | 'serif' | 'mono'
export type FoliumAnimationIntensity = 'calm' | 'normal' | 'chaotic'

export interface FoliumWordColor {
  word: string
  color: string
}

export interface FoliumTheme {
  name: string
  backgroundColor: string
  primaryColor: string
  accentColor: string
  secondaryColor: string
  fontStyle: FoliumFontStyle
  /** 指定字体族（优先于 fontStyle 的兜底栈） */
  fontFamily?: string
  fontFamilyStack?: string[]
  fontWeight?: number
  animationIntensity: FoliumAnimationIntensity
  wordColors?: FoliumWordColor[]
  /** 浅色场景（日间）：视觉器要把暗角、阴影方向反过来 */
  isDaylight?: boolean
}

/** Folia 的原样默认值：深灰底、近白主字、近白强调、灰次要字 */
export const FOLIUM_DEFAULT_THEME: FoliumTheme = {
  name: 'default',
  backgroundColor: '#09090b',
  primaryColor: '#fafafa',
  accentColor: '#fafafa',
  secondaryColor: '#a1a1aa',
  fontStyle: 'sans',
  animationIntensity: 'normal'
}

const SANS = '"Inter","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif'
const SERIF = '"Songti SC","Noto Serif SC","Source Han Serif SC",Georgia,serif'
const MONO = '"JetBrains Mono","SF Mono",ui-monospace,monospace'

export function foliumFontFamily(theme: FoliumTheme): string {
  if (theme.fontFamily) return theme.fontFamily
  if (theme.fontFamilyStack && theme.fontFamilyStack.length > 0) {
    return theme.fontFamilyStack.map((f) => (f.includes('"') ? f : `"${f}"`)).join(',')
  }
  if (theme.fontStyle === 'mono') return MONO
  if (theme.fontStyle === 'serif') return SERIF
  return SANS
}

/** 主题 → CSS 变量（Folia 的 `Q(theme)`，键名一字不差） */
export function themeVars(theme: FoliumTheme): Record<string, string> {
  return {
    '--folium-bg': theme.backgroundColor,
    '--folium-primary': theme.primaryColor,
    '--folium-secondary': theme.secondaryColor,
    '--folium-accent': theme.accentColor,
    '--folium-font': foliumFontFamily(theme)
  }
}

/** 补全缺省字段（Folia 的 `E(theme, isDaylight)`） */
export function normalizeTheme(input?: Partial<FoliumTheme> | null, isDaylight = false): FoliumTheme {
  const base = input ?? {}
  return {
    name: base.name ?? FOLIUM_DEFAULT_THEME.name,
    backgroundColor: base.backgroundColor ?? FOLIUM_DEFAULT_THEME.backgroundColor,
    primaryColor: base.primaryColor ?? FOLIUM_DEFAULT_THEME.primaryColor,
    accentColor: base.accentColor ?? FOLIUM_DEFAULT_THEME.accentColor,
    secondaryColor: base.secondaryColor ?? FOLIUM_DEFAULT_THEME.secondaryColor,
    fontStyle: base.fontStyle ?? FOLIUM_DEFAULT_THEME.fontStyle,
    ...(base.fontFamily ? { fontFamily: base.fontFamily } : {}),
    ...(base.fontFamilyStack && base.fontFamilyStack.length > 0
      ? { fontFamilyStack: [...base.fontFamilyStack] }
      : {}),
    ...(base.fontWeight === undefined ? {} : { fontWeight: base.fontWeight }),
    animationIntensity: base.animationIntensity ?? FOLIUM_DEFAULT_THEME.animationIntensity,
    ...(base.wordColors && base.wordColors.length > 0 ? { wordColors: [...base.wordColors] } : {}),
    isDaylight: base.isDaylight ?? isDaylight
  }
}

/**
 * 封面取色 → theme。Anc 的 palette 是三个 hsl 字符串（c1 强调 / c2 主 / c3 底），
 * 这里按 Folia 的语义翻一次：accent←c1、primary←c2、background←c3、secondary←c2 降不透明度后的近似值。
 */
export interface PaletteTriple {
  c1: string
  c2: string
  c3: string
}

export function themeFromPalette(palette: PaletteTriple, base?: Partial<FoliumTheme>): FoliumTheme {
  const merged = normalizeTheme({ ...base, name: base?.name ?? 'palette' })
  return {
    ...merged,
    backgroundColor: palette.c3,
    primaryColor: palette.c2,
    accentColor: palette.c1,
    secondaryColor: palette.c2
  }
}
