/**
 * 老参数表 → Folium schema（v2.10.89）
 *
 * Anc 从 2.10.83 起就有一份每档参数表（`styleParams.ts`），字段是 kind/def/min/max/v/inert。
 * Folia 的声明是 type/defaultValue/min/max/step/group/cssVar。两者的信息是等价的，
 * 差的只是名字 —— 这一层只做翻译，不重写任何一档的参数内容，
 * 所以这一版"面板换成 Folia 的渲染器"不会改变任何一档的默认观感。
 *
 * 同时补上 Folia 每档共享的 5 个排字参数（`fe` 对象）：
 *   enableWordRotation:true / breathingFloatMultiplier:1 / useLegacyLayout:false /
 *   wordSpacing:0.7 / avoidOverlap:false
 * 这 5 个在 Anc 里已经有全局开关（store 的 immersiveLyric），
 * 这里以"每档可覆盖"的形式列进 schema，值仍以全局那份为准（见 bindShared）。
 */
import type { FoliumParam, FoliumValues } from './param'
import { type StyleGroup, type StyleParam } from '../styleParams'

function toParam(p: StyleParam): FoliumParam {
  const base: FoliumParam = {
    key: p.key,
    label: p.label,
    type: 'number',
    defaultValue: p.def,
    ...(p.hint ? { description: p.hint } : {}),
    ...(p.v ? { cssVar: p.v } : {}),
    ...(p.inert ? { inert: p.inert } : {})
  }
  switch (p.kind) {
    case 'range':
      return {
        ...base,
        type: 'number',
        min: p.min ?? 0,
        max: p.max ?? 1,
        step: p.step ?? 0.01
      }
    case 'toggle':
      return { ...base, type: 'boolean' }
    case 'choice':
      return {
        ...base,
        type: 'select',
        options: (p.choices ?? []).map((c) => ({ value: c.key, label: c.label }))
      }
    default:
      return base
  }
}

/** 把一份 StyleGroup[] 翻成 FoliumParam[]（分组标题写进 group 字段） */
export function schemaFromGroups(groups: StyleGroup[]): FoliumParam[] {
  const out: FoliumParam[] = []
  for (const g of groups) {
    for (const p of g.params) {
      const param = toParam(p)
      if (g.title) param.group = g.title
      out.push(param)
    }
  }
  return out
}

/**
 * Folia 的 5 个共享排字参数（原样搬 `fe`）。
 * 它们不是"某档专属"，而是所有 visualizer 共用的排版开关；
 * Anc 把它们放在面板最上面的一组，改一次全档生效 —— 这正是 Folia 的行为。
 */
export interface SharedLayout {
  enableWordRotation: boolean
  breathingFloatMultiplier: number
  useLegacyLayout: boolean
  wordSpacing: number
  avoidOverlap: boolean
}

/** Folia `fe` 的真值 */
export const SHARED_LAYOUT_DEFAULTS: SharedLayout = {
  enableWordRotation: true,
  breathingFloatMultiplier: 1,
  useLegacyLayout: false,
  wordSpacing: 0.7,
  avoidOverlap: false
}

/** 共享参数的 schema（面板上那组"歌词排版"） */
export function sharedLayoutSchema(): FoliumParam[] {
  return [
    {
      key: 'enableWordRotation',
      label: '逐词旋转',
      type: 'boolean',
      defaultValue: SHARED_LAYOUT_DEFAULTS.enableWordRotation,
      group: '歌词排版',
      description: 'Folia：每个词到点时按散开幅度轻微转一下；关掉就是工整横排'
    },
    {
      key: 'breathingFloatMultiplier',
      label: '呼吸浮动',
      type: 'number',
      min: 0,
      max: 2,
      step: 0.01,
      defaultValue: SHARED_LAYOUT_DEFAULTS.breathingFloatMultiplier,
      group: '歌词排版',
      description: '0 = 不呼吸；Folia 三档幅度 10/14/18px，这里乘倍数'
    },
    {
      key: 'wordSpacing',
      label: '词距',
      type: 'number',
      min: 0,
      max: 2,
      step: 0.01,
      defaultValue: SHARED_LAYOUT_DEFAULTS.wordSpacing,
      group: '歌词排版',
      description: 'Folia 默认 0.70；数值是"词外溢 + 5% 字号"这一项的倍数'
    },
    {
      key: 'useLegacyLayout',
      label: '经典排版',
      type: 'boolean',
      defaultValue: SHARED_LAYOUT_DEFAULTS.useLegacyLayout,
      group: '歌词排版',
      description: '关掉逐词散开，回到一行端端正正排下来'
    },
    {
      key: 'avoidOverlap',
      label: '避让重叠',
      type: 'boolean',
      defaultValue: SHARED_LAYOUT_DEFAULTS.avoidOverlap,
      group: '歌词排版',
      description: 'Folia 的 avoidOverlap：按每个词的真实包围盒算上下探出量，行高随之撑开'
    }
  ]
}

/** 把 scope 里的值摊成 CSS 变量（Anc 的 DOM 层靠这个让参数真生效） */
export function cssVarsOf(schema: FoliumParam[], values: FoliumValues): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of schema) {
    if (!p.cssVar || p.inert) continue
    const v = values[p.key] ?? p.defaultValue
    if (v === undefined) continue
    out[`--${p.cssVar}`] = typeof v === 'boolean' ? (v ? '1' : '0') : String(v)
  }
  return out
}
