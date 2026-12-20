import type { ImmStyleKey } from '../../store'

/**
 * 每档自己的子菜单参数（v2.10.83）
 *
 * 这份东西照 Folia 的「歌词动画」页做的：那一页不是一列通用滑杆，而是
 * 按当前选中的样式换一整套分组 —— 绘光有「光 / 氛围 / 歌词 / 主题 / 性能」，
 * 凝彩有「色彩 / 字形 / 后处理 / 画布图片」，町景有「场景 / 天气 / 镜头 / 画质」。
 * 换一档，右栏的分组和控件全换。
 *
 * 为什么是数据表而不是每档一个文件：这是纯配置（标签 + 范围 + 默认值），
 * 没有渲染逻辑；档位的实现仍然在 styles/ 下每档一个目录，互不干涉。
 *
 * `v` 字段 = 这项参数接到的 CSS 变量名（不含 --）。
 * 没写 `v` 的，说明 Folia 那边是 WebGL 渲染管线的参数（纹理分辨率、后处理、
 * 抗锯齿、超采样……），Anc 是 DOM/CSS 渲染，物理上没有那一层 ——
 * 面板照原样列出来，但置灰并写明原因，不做假的「调了没反应」。
 */
export interface StyleParam {
  key: string
  label: string
  kind: 'range' | 'toggle' | 'choice'
  def: number | boolean | string
  min?: number
  max?: number
  step?: number
  /** 显示几位小数；0 = 整数 */
  digits?: number
  choices?: { key: string; label: string }[]
  /** 接到的 CSS 变量名（不含 --），没有就是本机无对应渲染层 */
  v?: string
  /** 说明气泡 */
  hint?: string
  /** 置灰原因：填了就渲染成不可调，并显示这句原因 */
  inert?: string
}

export interface StyleGroup {
  /** 不填 = 无标题的组（Folia 面板第一组没有标题） */
  title?: string
  params: StyleParam[]
}

const R = (
  key: string,
  label: string,
  def: number,
  min: number,
  max: number,
  o: Partial<StyleParam> = {}
): StyleParam => ({ key, label, kind: 'range', def, min, max, step: 0.01, digits: 2, ...o })

const T = (key: string, label: string, def: boolean, o: Partial<StyleParam> = {}): StyleParam => ({
  key,
  label,
  kind: 'toggle',
  def,
  ...o
})

const C = (
  key: string,
  label: string,
  def: string,
  choices: { key: string; label: string }[],
  o: Partial<StyleParam> = {}
): StyleParam => ({ key, label, kind: 'choice', def, choices, ...o })

const NO_WEBGL = 'Folia 这一项在它自己的 WebGL 场景里算；Anc 的 GL 层这版只做封面后处理，这一项还没接进去'
/** 关键词染色和 GL 无关：Folia 是按 CJK 匹配策略给关键词单独上色，Anc 还没有词表 */
const NO_KEYWORD = 'Folia 按关键词匹配策略给个别词单独上色；Anc 还没有关键词词表，这一项先留着'

const Q = (label: string, keys: [string, string, string] = ['full', 'balanced', 'low']): StyleParam =>
  C('quality', label, keys[0], [
    { key: keys[0], label: 'Full' },
    { key: keys[1], label: 'Balanced' },
    { key: keys[2], label: 'Low' }
  ], { inert: NO_WEBGL })

/* ------------------------------------------------------------------ *
 * 18 档
 * ------------------------------------------------------------------ */
export const STYLE_PARAMS: Record<ImmStyleKey, StyleGroup[]> = {
  // These two stages only use the upstream renderer's tuning schema.
  tune: [],
  metaphor: [],
  /* 绘光 —— 用户的截图就是这一档的「歌词动画」页 */
  lumiere: [
    {
      params: [
        R('audio', '随音乐变亮', 1, 0, 2, { v: 'imm-audio', hint: '0 = 光强不随音乐变化' }),
        R('glow', '图形辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        R('textGlow', '文字辉光', 1, 0, 2, { v: 'ly-glow' })
      ]
    },
    {
      title: '氛围',
      params: [
        R('dark', '暗场强度', 0.75, 0, 1, { v: 'imm-dark', hint: '压暗光后面的共享背景；浅色主题始终保留暗场' }),
        R('fog', '烟雾浓度', 1, 0, 2, { v: 'imm-fog' }),
        R('fogDetail', '烟雾细节', 5, 1, 8, { v: 'imm-fog-oct', step: 1, digits: 0 }),
        R('mote', '浮尘数量', 1, 0, 2, { v: 'imm-mote' }),
        T('bokeh', '前景散景', true, { v: 'imm-bokeh' })
      ]
    },
    {
      title: '歌词',
      params: [
        R('unlit', '未唱字透明度', 0.45, 0, 1, { v: 'ly-unlit' }),
        T('echo', '背景歌词', true, { v: 'imm-echo' }),
        R('decay', '溶解强度', 0.5, 0, 1, { v: 'ly-decay' }),
        T('keyword', '关键词配色', true, { inert: NO_KEYWORD })
      ]
    },
    {
      title: '主题',
      params: [R('themeMix', '主题色占比', 0.6, 0, 1, { v: 'imm-theme-mix' })]
    },
    {
      title: '性能',
      params: [Q('画质')]
    }
  ],

  /* 商籁 —— 竖排 */
  sonnet: [
    {
      title: '可见元素',
      params: [
        T('decor', '背景装饰', true, { v: 'imm-decor' }),
        R('mg', '背景线密度', 1, 0, 2, { v: 'imm-mg' }),
        T('giant', '巨型装饰字', true, { v: 'imm-ghost' }),
        T('guide', '辅助线', false, { v: 'imm-guide' }),
        T('onlyText', '仅歌词', false, { inert: '会与竖排画框冲突，这一版不放开' })
      ]
    },
    {
      title: '动效与构图',
      params: [
        R('camera', '镜头强度', 1, 0, 2, { v: 'imm-camera' }),
        T('transitions', '场景转场', true, { v: 'imm-transition' }),
        R('typography', '字形动效', 1, 0, 2, { v: 'ly-motion' })
      ]
    },
    {
      title: '后处理',
      params: [
        R('grain', '颗粒', 0.2, 0, 1, { v: 'imm-grain' }),
        R('vignette', '晕影', 0.35, 0, 1, { v: 'imm-vignette' }),
        R('contrast', '对比', 1, 0, 2, { v: 'imm-contrast' })
      ]
    },
    {
      title: '渲染质量',
      params: [
        Q('纹理分辨率'),
        T('autoFont', '字号自动计算', true, {
          inert: '商籁按 Folia 的口径自动算字号，通用字号设置在这一档无效'
        })
      ]
    }
  ],

  /* 凝彩 */
  tempera: [
    {
      title: '色彩',
      params: [
        C('colorMode', '色彩模式', 'gradient', [
          { key: 'mono', label: '单色' },
          { key: 'duo', label: '双色' },
          { key: 'gradient', label: '渐变' }
        ], { v: 'imm-color-mode' }),
        R('dof', '景深', 1, 0, 2, { v: 'imm-dof' }),
        R('depthStrength', '景深强度', 1, 0, 2, { inert: NO_WEBGL })
      ]
    },
    {
      title: '字形',
      params: [
        R('glyph', '字形运动', 1, 0, 2, { v: 'ly-motion' }),
        R('settle', '入场节奏', 1, 0, 2, { v: 'ly-enter-scale' }),
        T('wholeLine', '整行显示', false, { v: 'ly-whole-line' }),
        T('blocks', '色块', true, { v: 'imm-blocks' }),
        T('corners', '角标', true, { v: 'imm-corners' }),
        T('decor', '装饰', true, { v: 'imm-decor' })
      ]
    },
    {
      title: '后处理',
      params: [
        R('grain', '颗粒', 0.15, 0, 1, { v: 'imm-grain' }),
        R('vignette', '晕影', 0.3, 0, 1, { v: 'imm-vignette' })
      ]
    },
    {
      title: '画布图片',
      params: [
        C('imageAlign', '图片对齐', 'center', [
          { key: 'tl', label: '左上' }, { key: 'tc', label: '上' }, { key: 'tr', label: '右上' },
          { key: 'ml', label: '左' }, { key: 'center', label: '居中' }, { key: 'mr', label: '右' },
          { key: 'bl', label: '左下' }, { key: 'bc', label: '下' }, { key: 'br', label: '右下' }
        ], { v: 'imm-img-align' }),
        R('imageOpacity', '图片透明度', 0.5, 0, 1, { v: 'imm-img-op' }),
        R('imageRate', '出现率', 0.6, 0, 1, { v: 'imm-img-rate' })
      ]
    }
  ],

  /* 町景 */
  machi: [
    {
      title: '场景',
      params: [
        C('scene', '场景', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'konbini', label: '便利店' },
          { key: 'walled', label: '城寨酒吧' }, { key: 'gas', label: '加油站' }
        ], { v: 'imm-scene' }),
        C('time', '时段', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'day', label: '白天' },
          { key: 'dusk', label: '黄昏' }, { key: 'night', label: '夜晚' }
        ], { v: 'imm-time' }),
        C('weather', '天气', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'clear', label: '晴' },
          { key: 'rain', label: '雨' }, { key: 'snow', label: '雪' }, { key: 'fog', label: '雾' }
        ], { v: 'imm-weather' })
      ]
    },
    {
      title: '镜头',
      params: [
        R('cameraSpeed', '镜头速度', 1, 0, 2, { v: 'imm-camera' }),
        R('viewZoom', '视距', 1, 0.6, 1.6, { v: 'imm-zoom' }),
        R('dof', '景深', 0.5, 0, 1, { v: 'imm-dof' }),
        T('tiltShift', '移轴', false, { inert: NO_WEBGL })
      ]
    },
    {
      title: '光影',
      params: [
        R('glow', '霓虹辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        T('reflections', '反射', true, { v: 'imm-reflect' }),
        T('shadows', '阴影', true, { v: 'imm-shadow' }),
        T('neonPulse', '霓虹脉冲', true, { v: 'imm-pulse' })
      ]
    },
    {
      title: '画质',
      params: [
        Q('画质'),
        R('renderScale', '渲染缩放', 1, 0.5, 1.5, { inert: NO_WEBGL }),
        T('adaptive', '自动降级', true, { inert: 'Anc 不做自动降帧，4K 下固定跑满' })
      ]
    }
  ],

  /* 雾笼（Folia 雾笺） */
  nebbia: [
    {
      title: '书写',
      params: [
        C('appear', '出现方式', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'write', label: '写入' },
          { key: 'fade', label: '淡入' }, { key: 'breathe', label: '呼吸' }
        ], { v: 'ly-enter' }),
        C('fade', '淡出方式', 'mix', [
          { key: 'fog', label: '雾' }, { key: 'fingers', label: '指' }, { key: 'mix', label: '混合' }
        ], { v: 'ly-decay' }),
        C('glass', '玻璃样式', 'rain', [
          { key: 'rain', label: '雨' }, { key: 'dew', label: '露' }, { key: 'snow', label: '雪' }
        ], { v: 'imm-glass' })
      ]
    },
    {
      title: '构图',
      params: [
        C('layout', '构图', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'ribbon', label: '缎带' }, { key: 'lines2', label: '双行' },
          { key: 'lines3', label: '三行' }, { key: 'cross', label: '十字' }, { key: 'orbit', label: '环' },
          { key: 'pillar', label: '柱' }, { key: 'badge', label: '徽记' }, { key: 'header', label: '页眉' },
          { key: 'columns', label: '分栏' }
        ], { v: 'ly-layout' })
      ]
    },
    {
      title: '手写',
      params: [
        R('jitter', '手写歪斜', 0.5, 0, 1, { v: 'ly-jitter' }),
        R('warp', '手写变形', 0.2, 0, 1, { inert: NO_WEBGL })
      ]
    },
    {
      title: '天气',
      params: [
        R('mist', '雾气', 0.5, 0, 1, { v: 'imm-fog' }),
        R('snow', '雪', 0, 0, 1, { v: 'imm-snow' }),
        R('dew', '露', 0, 0, 1, { v: 'imm-dew' }),
        R('neon', '霓虹', 0.4, 0, 1, { v: 'imm-fx-glow' })
      ]
    }
  ],

  /* 莫奈 */
  monet: [
    {
      title: '人像',
      params: [
        C('portrait', '人像来源', 'cover', [
          { key: 'cover', label: '封面' }, { key: 'custom', label: '自定义' }, { key: 'off', label: '关' }
        ], { v: 'imm-portrait' }),
        C('portraitStyle', '人像样式', 'rect', [
          { key: 'rect', label: '矩形' }, { key: 'square', label: '方形' }
        ], { v: 'imm-portrait-style' }),
        C('layout', '布局', 'full', [
          { key: 'full', label: '全屏叠层' }, { key: 'half', label: '半屏' }
        ], { v: 'imm-layout' }),
        T('mirror', '镜像布局', false, { v: 'imm-mirror' })
      ]
    },
    {
      title: '背景',
      params: [
        R('blur', '背景模糊', 1, 0, 2, { v: 'imm-blur' }),
        R('drift', '背景漂移', 1, 0, 2, { v: 'imm-drift' }),
        R('grayscale', '灰度', 0, 0, 1, { v: 'imm-grayscale' }),
        R('sat', '饱和度', 1, 0, 2, { v: 'imm-sat' }),
        R('overlay', '叠层浓度', 0.5, 0, 1, { v: 'imm-overlay' }),
        T('streaks', '笔触条纹', true, { v: 'imm-streaks' })
      ]
    },
    {
      title: '音频',
      params: [
        T('audio', '音频图形', true, { v: 'imm-audio-bar' }),
        C('audioStyle', '图形样式', 'bar', [
          { key: 'bar', label: '柱' }, { key: 'line', label: '线' }
        ], { v: 'imm-audio-style' })
      ]
    },
    {
      title: '文字',
      params: [
        T('keyword', '关键词配色', true, { inert: NO_KEYWORD }),
        T('description', '显示简介', false, { v: 'imm-desc' })
      ]
    }
  ],

  /* 时计 */
  pendolo: [
    {
      title: '轮盘',
      params: [
        R('wheelX', '轮心横移', 0, -0.2, 0.2, { v: 'imm-wheel-x' }),
        R('arcRadius', '弧半径', 0.72, 0.4, 1, { v: 'imm-arc-r' }),
        R('arcAngle', '弧角', 110, 20, 180, { v: 'imm-arc-a', step: 1, digits: 0 }),
        R('tilt', '倾斜', 12, 0, 40, { v: 'imm-tilt', step: 1, digits: 0 })
      ]
    },
    {
      title: '歌词',
      params: [
        R('activeScale', '激活放大', 1.4, 1, 2, { v: 'imm-active-scale' }),
        T('glow', '弧线辉光', true, { v: 'imm-fx-glow' }),
        R('parallax', '视差深度', 1, 0, 2, { v: 'imm-parallax' })
      ]
    }
  ],

  /* 群唱（Anc 叫群唱，Folia 的 cappella） */
  claddagh: [
    {
      title: '头像',
      params: [
        C('avatar', '头像来源', 'cover', [
          { key: 'cover', label: '封面' }, { key: 'custom', label: '自定义' },
          { key: 'color', label: '色块' }, { key: 'builtin', label: '内置' }
        ], { v: 'imm-avatar' }),
        R('avatarScale', '头像大小', 1, 0.8, 1.4, { v: 'imm-avatar-scale' }),
        T('emo', '显示表情', true, { v: 'imm-emo' })
      ]
    },
    {
      title: '歌词',
      params: [
        R('ellipseTilt', '椭圆倾斜', 14, 0, 40, { v: 'imm-tilt', step: 1, digits: 0 }),
        R('focusRatio', '聚焦比', 1.3, 1, 2, { v: 'imm-active-scale' }),
        R('letterSpacing', '字距偏移', 0.05, -0.1, 0.3, { v: 'ly-track' }),
        T('axis', '显示轴线', false, { v: 'imm-guide' })
      ]
    }
  ],

  /* 浮名（Folia 的 tilt） */
  fume: [
    {
      title: '字形',
      params: [
        C('scheme', '配色方案', 'a', [
          { key: 'a', label: '方案 A' }, { key: 'b', label: '方案 B' },
          { key: 'c', label: '方案 C' }, { key: 'd', label: '方案 D' }
        ], { v: 'imm-scheme' }),
        R('split', '拆分概率', 0.35, 0, 1, { v: 'ly-split' }),
        R('style', '样式概率', 0.4, 0, 1, { v: 'ly-style' }),
        R('scale', '主角放大', 1, 0.9, 1.4, { v: 'imm-active-scale' }),
        R('hold', '文字停留比', 0.5, 0, 1, { v: 'ly-hold' })
      ]
    },
    {
      title: '镜头',
      params: [
        R('cameraSpeed', '镜头速度', 1, 0, 2, { v: 'imm-camera' }),
        R('glow', '辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        T('geo', '几何背景', true, { v: 'imm-mg' }),
        T('hidePrint', '隐藏印花字符', false, { v: 'imm-hideprint' })
      ]
    }
  ],

  /* 云阶（Folia 的 fume：镜头速度 / 跟随 / 辉光 / 主角放大 / 停留 / 几何背景） */
  cappella: [
    {
      title: '镜头',
      params: [
        R('cameraSpeed', '镜头速度', 1, 0, 2, { v: 'imm-camera' }),
        C('tracking', '跟随模式', 'auto', [
          { key: 'auto', label: '自动' }, { key: 'lock', label: '锁定' }, { key: 'drift', label: '漂移' }
        ], { v: 'imm-tracking' }),
        R('heroScale', '主角放大', 1, 0.9, 1.4, { v: 'imm-active-scale' }),
        R('hold', '文字停留比', 0.5, 0, 1, { v: 'ly-hold' })
      ]
    },
    {
      title: '画面',
      params: [
        R('glow', '辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        T('geo', '几何背景', true, { v: 'imm-mg' }),
        T('hidePrint', '隐藏印花字符', false, { v: 'imm-hideprint' }),
        R('density', '密度', 1, 0, 2, { v: 'imm-density' })
      ]
    }
  ],

  /* 回环（Folia 的 claddagh） */
  classic: [
    {
      title: '环',
      params: [
        R('radius', '半径缩放', 1, 0.6, 1.6, { v: 'imm-arc-r' }),
        R('posX', '位置 X', 0, -0.3, 0.3, { v: 'imm-pos-x' }),
        R('posY', '位置 Y', 0, -0.3, 0.3, { v: 'imm-pos-y' }),
        R('tilt', '倾斜', 14, 0, 40, { v: 'imm-tilt', step: 1, digits: 0 })
      ]
    },
    {
      title: '文字',
      params: [
        R('focusRatio', '聚焦放大', 1.3, 1, 2, { v: 'imm-active-scale' }),
        R('letterSpacing', '字距偏移', 0.05, -0.1, 0.3, { v: 'ly-track' }),
        T('axis', '显示轴线', false, { v: 'imm-guide' }),
        T('next', '显示下一句', true, { v: 'imm-sub' })
      ]
    }
  ],

  /* 倾诉 */
  partita: [
    {
      title: '布局',
      params: [
        T('guides', '辅助线', false, { v: 'imm-guide' }),
        T('semantic', '语义布局', true, { v: 'imm-semantic' })
      ]
    },
    {
      title: '错峰',
      params: [
        R('staggerMin', '错峰最小', 0.1, 0, 1, { v: 'ly-stagger-min' }),
        R('staggerMax', '错峰最大', 0.5, 0, 1, { v: 'ly-stagger-max' })
      ]
    }
  ],

  /* 心象 */
  diorama: [
    {
      title: '几何',
      params: [
        C('geoMode', '几何模式', 'a', [
          { key: 'a', label: '模式 A' }, { key: 'b', label: '模式 B' }, { key: 'c', label: '模式 C' },
          { key: 'd', label: '模式 D' }, { key: 'e', label: '模式 E' }, { key: 'f', label: '模式 F' }
        ], { v: 'imm-geo-mode' }),
        R('density', '密度', 1, 0, 2, { v: 'imm-density' }),
        R('motion', '动效量', 1, 0, 2, { v: 'ly-motion' })
      ]
    },
    {
      title: '光影',
      params: [
        R('glow', '辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        T('gradient', '渐变', true, { v: 'imm-gradient' }),
        T('ripple', '涟漪', true, { v: 'imm-ripple' }),
        T('keyword', '关键词配色', true, { inert: NO_KEYWORD })
      ]
    }
  ],

  /* 流光 */
  cadenza: [
    {
      title: '流光',
      params: [
        R('speed', '流速', 1, 0, 2, { v: 'imm-camera' }),
        R('glow', '光带辉光', 1, 0, 2, { v: 'imm-fx-glow' }),
        R('mote', '浮尘数量', 1, 0, 2, { v: 'imm-mote' }),
        R('dark', '暗场强度', 0.6, 0, 1, { v: 'imm-dark' })
      ]
    }
  ],

  /* 静止 */
  still: [
    {
      title: '静止',
      params: [
        R('dark', '暗场强度', 0.8, 0, 1, { v: 'imm-dark' }),
        R('grain', '颗粒', 0.12, 0, 1, { v: 'imm-grain' }),
        R('unlit', '未唱字透明度', 0.35, 0, 1, { v: 'ly-unlit' }),
        R('decay', '溶解强度', 0.3, 0, 1, { v: 'ly-decay' })
      ]
    }
  ],

  /* 无尽磁贴 */
  bravais: [
    {
      title: '墙',
      params: [
        C('wall', '墙型', 'endless', [
          { key: 'endless', label: '无尽' }, { key: 'grid', label: '网格' }
        ], { v: 'imm-wall' }),
        R('density', '封面密度', 1, 0.6, 2, { v: 'imm-density' }),
        R('gap', '缝隙', 1, 0, 2, { v: 'imm-gap' })
      ]
    },
    {
      title: '接缝与背衬',
      params: [
        T('seam', '接缝过渡', true, { v: 'imm-seam' }),
        R('backdropBlur', '背衬模糊', 1, 0, 2, { v: 'imm-blur' }),
        T('backdropLyrics', '背衬歌词', true, { v: 'imm-echo' }),
        T('edges', '堆叠边缘', false, { v: 'imm-edges' })
      ]
    },
    {
      title: '交互',
      params: [
        R('drag', '拖动惯性', 1, 0, 2, { v: 'imm-drag' }),
        T('click', '点击跳转', true, { v: 'imm-click' })
      ]
    }
  ],

  /* 52Hz：这档的参数不在 CSS 变量体系里 —— mod 的 5 个 settings 由
     folium/visualizerSchemas.ts 的 `rings` 表接管（面板「本档参数」读的是那份），
     所以这张旧表留空，避免两处各写一份。 */
  rings: [],

  /* 虹光：mod 的 client.mjs 一个 settings 都没注册（它把色相/亮度写死在
     `paintSpans` 里，只有字号走 ctx.getDisplay().lyricsFontScale），
     所以本档没有专属参数，面板会显示「本档无可调参数」——这是 mod 的本来设计。 */
  aurora: [],

  /* 花火 */
  hanabi: [
    {
      title: '绽放',
      params: [
        R('density', '花火密度', 1, 0, 2, { v: 'imm-density' }),
        R('bloom', '绽放大小', 1, 0, 2, { v: 'imm-fx-glow' }),
        R('colorMix', '配色占比', 0.6, 0, 1, { v: 'imm-theme-mix' }),
        T('trails', '拖尾', true, { v: 'imm-trails' })
      ]
    }
  ],

  /* 镜台 */
  tilt: [
    {
      title: '镜台',
      params: [
        C('scheme', '配色方案', 'a', [
          { key: 'a', label: '方案 A' }, { key: 'b', label: '方案 B' },
          { key: 'c', label: '方案 C' }, { key: 'd', label: '方案 D' }
        ], { v: 'imm-scheme' }),
        R('split', '拆分概率', 0.35, 0, 1, { v: 'ly-split' }),
        R('style', '样式概率', 0.4, 0, 1, { v: 'ly-style' })
      ]
    }
  ]
}

/* ------------------------------------------------------------------ *
 * Folia 的 11 键调参系统（v2.10.86）
 *
 * 从 Folia 源码 `registry-CKgdvLfB.js` 抠出来的：每档的 def 都带 foliumTunables，
 * 键集合 18 档完全一样，就是下面这 11 个。Folia 不是「每档一套参数」，而是
 * **同一组键，各档声明自己的 {min, max, identity}**（`tunings-B-XEI3Im.js` 注册时
 * 校验区间重叠，identity 就是默认值，缺省取 clamp(identity)）。
 * Anc 以前是每档各写不同键 —— 那才是「架构不一样」的实质点，这版补上。
 *
 * 已取到的范围：sonnet 的 11 键全为 {min:0,max:3,identity:1}（源码变量 Qu）。
 * 其余 17 档的 foliumTunables 定义在各自实现 chunk 内，未取到；这版统一用这组
 * 公开值，不编造数值，也不假装逐档抄完。
 * ------------------------------------------------------------------ */

export type TuneKey =
  | 'cameraScale'
  | 'motionScale'
  | 'breathScale'
  | 'parallaxScale'
  | 'mgSwimScale'
  | 'driftScale'
  | 'caScale'
  | 'ghostScale'
  | 'transitionMotionScale'
  | 'transitionBlurScale'
  | 'transitionGlitchScale'

export const TUNE_MIN = 0
export const TUNE_MAX = 3
/** Folia 的默认值字段名就叫 identity */
export const TUNE_IDENTITY = 1

/**
 * 11 键 → 中文名 + 真接到的 CSS 变量（不含 --）。
 * 没有 `v` 的键只登记、暂不驱动渲染，面板上不冒充已接线。
 */
export const TUNE_ROWS: { key: TuneKey; label: string; v?: string; hint: string }[] = [
  { key: 'cameraScale', label: '镜头缩放', v: 'imm-camera', hint: '背景整体推近拉远（走 GL uniform，不是 CSS 缩放）' },
  { key: 'motionScale', label: '动效幅度', v: 'imm-motion', hint: '整套动效的统一倍数，1 = Folia 默认' },
  { key: 'breathScale', label: '呼吸幅度', v: 'imm-breath-scale', hint: '歌词呼吸浮动的幅度倍数' },
  { key: 'parallaxScale', label: '视差强度', v: 'imm-parallax', hint: '背景跟随指针的位移量' },
  {
    key: 'mgSwimScale',
    label: '字形游动',
    hint: 'Folia 让字随时间长出一点游走；Anc 的歌词走弹簧几何，这一版还没独立接这一层（改了不会有变化）'
  },
  { key: 'driftScale', label: '光尘漂移', v: 'imm-drift', hint: '浮尘 / 光带的漂移速度' },
  { key: 'caScale', label: '色散强度', v: 'imm-ca', hint: 'RGB 三通道错位，在 GL 浮点里做' },
  { key: 'ghostScale', label: '残影强度', v: 'imm-ghost', hint: '换歌时上一张封面的叠影浓度' },
  { key: 'transitionMotionScale', label: '过渡位移', v: 'imm-tr-motion', hint: '换档时旧色那层退场的位移量' },
  { key: 'transitionBlurScale', label: '过渡模糊', v: 'imm-tr-blur', hint: '换档时旧帧的模糊半径' },
  { key: 'transitionGlitchScale', label: '过渡故障', v: 'imm-tr-glitch', hint: '换档时的撕裂幅度' }
]

/** 11 键做成一组：插在这一档自己分组的前面，就是 Folia 右栏的第一组 */
export function tuneGroup(): StyleGroup {
  return {
    title: '调参（Folia 11 键）',
    params: TUNE_ROWS.map<StyleParam>((r) => ({
      key: r.key,
      label: r.label,
      kind: 'range',
      def: TUNE_IDENTITY,
      min: TUNE_MIN,
      max: TUNE_MAX,
      step: 0.01,
      digits: 2,
      v: r.v,
      hint: `${r.hint}　·　Folia 范围 ${TUNE_MIN}–${TUNE_MAX}，默认 ${TUNE_IDENTITY}`
    }))
  }
}

/** 面板要显示的全部分组：11 键在前，这一档自己定的分组在后 */
export function paramsOf(key: ImmStyleKey): StyleGroup[] {
  return [tuneGroup(), ...(STYLE_PARAMS[key] ?? [])]
}

/** 某一档的默认参数表 */
export function defaultParams(key: ImmStyleKey): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {}
  for (const g of paramsOf(key)) for (const p of g.params) out[p.key] = p.def
  return out
}

/** 取某一档里带 CSS 变量的参数所对应的变量名 */
export function cssVarsOf(key: ImmStyleKey): string[] {
  const out: string[] = []
  for (const g of paramsOf(key)) for (const p of g.params) if (p.v) out.push(p.v)
  return out
}
