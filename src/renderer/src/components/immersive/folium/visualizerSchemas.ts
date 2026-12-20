/**
 * Folia 17 档视觉器参数表（v2.10.119 · 按 registry 逐档对表）
 *
 * 三份真值，全部来自只读源码，不是猜的：
 *   1. 键集合 / 类型 / 区间 / 枚举 —— `registry-CKgdvLfB.js` 里每个 mode 注册对象的 `modKeys`。
 *      number = `P(a,b[,step])`、boolean = `N` / `Yr`、select = `M([...])` / `Xr([...])`。
 *   2. 出厂默认值 —— `noLyricLines-9-5St4vo.js` @216000-223200 的 defaults 常量块
 *      （fe=共享/classic、pe=cadenza、j=partita、me=fume、M=claddagh、he=cappella、ge=tilt、
 *        _e=pendolo、N=sonnet、ye=tempera、be=lumiere、je=diorama、Ie=monet、_c=hanabi），
 *      外加 registry 里 machi(Oi) / noLyricLines 里 nebbia(Gc) 两个整对象。
 *   3. 中文标签 —— 同文件 zh-CN locale 的 `options.<mode><Key>` 词条。
 *
 * 与 Folia 一致的两处「没有参数」：cadenza 与 still 的注册对象里根本没有 modKeys，
 * Folia 面板对它们显示 lyricStyleNoOptions（「这个样式没有参数」），这里同样留空表。
 *
 * 键名一律与 Folia 逐字相同 —— 面板改的、落盘的、渲染读的是同一个名字。
 */
import type { FoliumParam } from './param'

const s = (
  key: string,
  label: string,
  group: string,
  defaultValue: string,
  options: Array<[string, string]>
): FoliumParam => ({
  key,
  label,
  group,
  type: 'select',
  defaultValue,
  options: options.map(([value, l]) => ({ value, label: l }))
})

const n = (
  key: string,
  label: string,
  group: string,
  defaultValue: number,
  min: number,
  max: number,
  step = 0.01
): FoliumParam => ({ key, label, group, type: 'number', defaultValue, min, max, step })

const b = (key: string, label: string, group: string, defaultValue: boolean): FoliumParam => ({
  key,
  label,
  group,
  type: 'boolean',
  defaultValue
})

export const FOLIA_VISUALIZER_SCHEMAS: Record<string, FoliumParam[]> = {
  tune: [
    s('scene', '场景', '像素舞台', 'auto', [
      ['auto', '跟随歌曲'], ['flight', '飞行'], ['hills', '山丘'], ['room', '房间'], ['snow', '雪景']
    ]),
    s('character', '角色', '像素舞台', 'original', [
      ['original', '原版'], ['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['deepseek', 'DeepSeek'],
      ['gemini', 'Gemini'], ['folia', 'Folia'], ['kimi', 'Kimi'], ['glm', 'GLM']
    ]),
    b('keywordColors', '关键词着色', '歌词', true)
  ],
  metaphor: [
    n('cutPace', '剪辑节奏', '镜头', 1, .4, 2),
    n('cameraMotion', '镜头运动', '镜头', 1, 0, 2),
    b('transitions', '换句转场', '镜头', true),
    n('flow', '墨迹流动', '印刷', 1, 0, 2),
    n('blobs', '墨滴数量', '印刷', 1, 0, 2),
    n('halftone', '网点尺寸', '印刷', 1, .5, 2.5),
    n('grain', '纸面颗粒', '印刷', 1, 0, 2),
    b('negative', '反色镜头', '印刷', true),
    b('flip', '翻转底色', '印刷', false),
    b('keywordColors', '关键词着色', '印刷', false)
  ],
  /* Folia cadenza 注册对象无 modKeys（defaults `pe` 仅含 render/fontScale/widthRatio/
     motionAmount/glowIntensity/beamIntensity，面板不出本档行） */
  cadenza: [],

  cappella: [
    b('showEmoMessages', '显示表情包', '显示', true),
    s('avatarSource', '头像来源', '显示', 'cover', [
      ['cover', '封面'],
      ['builtin', '内置'],
      ['color', '纯色']
    ])
  ],

  claddagh: [
    n('focusScaleRatio', '主歌词放大倍率', '效果', 0.65, 0, 1.5),
    n('radiusScale', '轨道半径', '效果', 1, 0.5, 1.5),
    n('ellipseTiltDeg', '轨道倾斜度', '效果', 45, 0, 60),
    b('showAxisLine', '中间轴线', '显示', true),
    n('letterSpacingOffset', '主歌词字符间距', '排版', 0, -5, 20),
    n('positionX', '左右位置', '排版', 0, -40, 40),
    n('positionY', '上下位置', '排版', 0, -40, 40),
    b('showTranslation', '显示翻译', '排版', false),
    n('translationScale', '翻译放大倍率', '排版', 1, 0.5, 2),
    n('translationLetterSpacingOffset', '翻译字符间距', '排版', 0, -5, 20)
  ],

  classic: [
    b('enableWordRotation', '逐字旋转', '排版', true),
    b('useLegacyLayout', '排版模式（关 = 自适应，开 = 旧版）', '排版', false),
    n('breathingFloatMultiplier', '呼吸浮动范围', '排版', 1, 0, 2),
    n('wordSpacing', '单词间距', '排版', 0.7, 0, 2),
    b('avoidOverlap', '防止文字重叠', '排版', true)
  ],

  diorama: [
    n('cameraSpeed', '镜头速度', '效果', 1, 0.55, 1.85),
    n('motionAmount', '运动幅度', '效果', 1, 0.4, 1.6),
    n('audioReactivity', '点云音频响应', '效果', 1, 0, 1.5),
    n('particleDensity', '点云密度', '效果', 576, 96, 576, 24),
    n('particleScale', '点云整体体积', '效果', 1, 0.5, 2),
    b('particleGlowEnabled', '粒子辉光', '效果', true),
    n('particleGlowIntensity', '粒子辉光强度', '效果', 0.65, 0.2, 1.5),
    b('showParticles', '背景粒子', '显示', true),
    n('backgroundParticleCircumference', '背景粒子环数', '效果', 28, 4, 48, 2),
    n('backgroundParticleRadial', '背景粒子径向层', '效果', 2, 1, 4, 1),
    b('glowEnabled', '辉光', '效果', true),
    n('glowIntensity', '辉光强度', '效果', 1, 0.1, 1.5),
    b('soulEnabled', '灵魂层', '效果', true),
    n('soulIntensity', '灵魂强度', '效果', 1, 0.1, 1.5),
    b('soulActiveEnabled', '灵魂出窍跟唱', '效果', false),
    b('gradientEnabled', '渐变', '效果', false),
    n('gradientIntensity', '渐变强度', '效果', 1, 0.1, 1.5),
    b('keywordColoringEnabled', '关键字着色', '效果', true)
  ],

  fume: [
    b('hidePrintSymbols', '隐藏打印方块', '显示', false),
    b('disableGeometricBackground', '关几何背景', '显示', true),
    n('backgroundObjectOpacity', '世界背景物体透明度', '效果', 0.5, 0, 1),
    n('textHoldRatio', '文字停留比例', '效果', 1, 0, 1),
    n('cameraSpeed', '摄影机移动速度', '效果', 1, 0.55, 1.85),
    s('cameraTrackingMode', '摄影机追焦方式', '效果', 'smooth', [
      ['stepped', '跳步'],
      ['smooth', '平滑']
    ]),
    n('glowIntensity', '当前句辉光强度', '效果', 1, 0, 1.8),
    n('heroScale', '大标题比例', '排版', 1, 0.82, 1.32)
  ],

  hanabi: [
    s('colorMode', '配色', '效果', 'mixed', [
      ['theme', '主题色'],
      ['vivid', '鲜艳'],
      ['mixed', '混合']
    ]),
    n('sparkAmount', '火花数量', '效果', 1, 0, 2),
    n('ornamentAmount', 'MG 装饰件', '效果', 1, 0, 2),
    n('textMotion', '文字动作', '效果', 1, 0, 2),
    n('blockOpacity', '字底色块', '效果', 1, 0, 1),
    n('riseSpeed', '上升', '效果', 1, 0, 2),
    n('spin', '旋转', '效果', 1, 0, 2),
    n('ambient', '环境火星', '效果', 1, 0, 2),
    n('glow', '烟花辉光', '效果', 1, 0, 2),
    n('bloom', '整体辉光', '效果', 0.8, 0, 2),
    n('chorusBloom', '副歌辉光', '效果', 1.3, 0, 2),
    b('launches', '升空尾迹', '效果', true),
    b('overlayFrame', '画框', '显示', true),
    b('textOnly', '仅显示歌词文字', '显示', false),
    n('sky', '夜空', '效果', 0.85, 0, 1),
    n('collage', 'PV 拼贴', '效果', 1, 0, 2)
  ],

  lumiere: [
    n('lightIntensity', '光强', '效果', 1, 0.3, 2),
    n('audioResponse', '随音乐变亮', '效果', 1, 0, 2),
    n('fogDensity', '烟雾浓度', '效果', 1, 0, 2),
    n('darkField', '暗场强度', '效果', 0.75, 0, 1),
    n('moteAmount', '浮尘数量', '效果', 1, 0, 2),
    n('bloom', '图形辉光', '效果', 1, 0, 2),
    n('textBloom', '文字辉光', '效果', 1, 0, 2),
    n('unlitOpacity', '未唱字透明度', '效果', 0.22, 0.05, 0.6),
    n('windowNeighbors', '邻行', '效果', 2, 1, 2, 1),
    n('decay', '崩解强度', '效果', 1, 0, 2),
    n('echo', '背景歌词', '效果', 1, 0, 2),
    b('lineArt', '线稿', '显示', true),
    b('frontBokeh', '前景散景', '效果', true),
    b('trails', '所有换位都走轨迹线', '效果', true),
    b('hideTrails', '隐藏轨迹线', '显示', false),
    b('seamlessTransitions', '轨迹过渡', '效果', true),
    b('overlayFrame', '画框', '显示', true),
    b('textOnly', '仅显示歌词文字', '显示', false),
    b('keywordColors', '关键字着色', '效果', true),
    b('themeIcons', '主题图标', '显示', true),
    n('themeColorMix', '主题色占比', '效果', 0.3, 0, 1)
  ],

  machi: [
    s('scene', '场景', '效果', 'auto', [
      ['auto', '自动'],
      ['konbini', '便利店'],
      ['station', '车站'],
      ['kowloon', '九龙']
    ]),
    s('timeOfDay', '时间', '效果', 'auto', [
      ['auto', '自动'],
      ['day', '白天'],
      ['dusk', '黄昏'],
      ['night', '夜晚']
    ]),
    s('weather', '天气', '效果', 'auto', [
      ['auto', '自动'],
      ['clear', '晴'],
      ['rain', '雨'],
      ['snow', '雪'],
      ['fog', '雾']
    ]),
    /* v2.10.180：这里原本还有第二份 s('scene', …)（默认 'store'，值域
       auto/store/gas/block/bar）。同一个 key 出现两次时 useVisualizerValues 取最后一份，
       于是 tuning.scene 变成 'store'；而 runtime 的 STAGES 只有 konbini/station/kowloon，
       `STAGES['store'].resolveArt` 直接抛 TypeError，整档黑屏（面板却仍写「全部接通」）。
       舞台值域以 runtime 为准，重复项已删。 */
    s('camera', '视角', '镜头', 'default', [
      ['default', '默认视角'],
      ['custom', '自定义视角']
    ]),
    b('motion', '运镜', '镜头', false),
    n('motionSpeed', '运镜速度', '镜头', 1, 0.25, 3, 0.05),
    /* v2.10.182：Folia 的 aperture 是 8 档真实 f 值（registry `yi=[1.4,2,2.8,4,5.6,8,11,16]`，
       出厂默认 f/8）。这里原来写成 n(…, 2, 0, 7, 1) —— 默认 2、区间 0..7，
       而 runtime 的景深系数是 `n=8/aperture`：f/2 算出 n=4（Folia 是 n=1），
       焦平面窄 4 倍、弥散圆大 4 倍，于是整屏全糊、只剩一条极窄的中景清晰。
       三个特殊舞台（便利店 / 车站 / 九龙）都是同一套数值，所以全都糊。 */
    s('aperture', '光圈 f/', '景深', '8', [
      ['1.4', 'f/1.4'],
      ['2', 'f/2'],
      ['2.8', 'f/2.8'],
      ['4', 'f/4'],
      ['5.6', 'f/5.6'],
      ['8', 'f/8'],
      ['11', 'f/11'],
      ['16', 'f/16']
    ]),
    n('dof', '景深强度', '景深', 1, 0, 2, 0.05),
    n('dofRange', '清晰范围', '景深', 1, 0.3, 3, 0.05),
    n('tiltShift', '移轴', '景深', 0.3, 0, 1, 0.05),
    s('focus', '对焦', '景深', 'center', [
      ['center', '画面中心'],
      ['lyrics', '歌词屏'],
      ['manual', '手动']
    ]),
    n('focusOffset', '对焦前后', '景深', 0, -10, 10),
    b('simulatedBeat', '模拟节拍', '灯光', true),
    /* 画质：Folia 面板这一段有两个「跟随全局」按钮（阴影 / 倒影的分辨率跟随），
       在 Anc 没有独立的分辨率层，做成同义的 select「自动」 */
    s('qualityPreset', '预设', '画质', 'high', [
      ['high', '高'],
      ['balanced', '平衡'],
      ['low', '低']
    ]),
    s('shadowQuality', '阴影', '画质', 'high', [
      ['off', '关'],
      ['low', '低'],
      ['high', '高']
    ]),
    s('reflectionQuality', '倒影', '画质', 'high', [
      ['off', '关'],
      ['low', '低'],
      ['high', '高']
    ]),
    b('glowBars', '辉光与光条', '画质', true),
    b('autoDegrade', '自动降级', '画质', true)
  ],

  monet: [
    b('keywordColoringEnabled', '关键词着色', '效果', true),
    b('showDescription', '歌曲描述', '显示', true),
    s('descriptionVisibility', '描述显示', '显示', 'auto', [
      ['auto', '自动'],
      ['always', '常显'],
      ['hidden', '隐藏']
    ]),
    s('portraitSource', '右侧肖像来源', '头像来源', 'cover', [
      ['cover', '封面'],
      ['none', '关闭']
    ]),
    /* 组件真键是 showPortraitDragHanger（boolean），三态在 Monet.tsx 里没有对应分支 */
    b('showPortraitDragHanger', '立绘拖挂显示', '头像来源', true),
    b('showAudioVisualization', '音频图案', '显示', true),
    s('audioStyle', '频谱样式', '效果', 'bar', [
      ['bar', '柱状'],
      ['line', '线形']
    ]),
    n('fontScale', '字体缩放', '排版', 1.2, 0.7, 1.5),
    /* 组件分支写的是 'polaire'，不是 'rectangular' */
    s('portraitStyle', '封面形状', '效果', 'square', [
      ['square', '方形'],
      ['polaire', '拍立得']
    ]),
    b('mirrorLayout', '歌词左右镜像', '排版', false)
  ],

  /* 雾笺：47 项照 Folia 面板逐组对齐（v2.10.167）。
     分组名用面板上的原标题：窗外显示 / 雾上写字 / 出现 / 消失 / 构图 / 车窗与街景 / 前面的玻璃；
     面板上不显示但 runtime 真吃的内部键（水母、露珠、融雪）也留在表里，归到最近的那一组。 */
  nebbia: [
    s('behind', '窗外', '窗外显示', 'night', [
      ['night', '雨夜街景'],
      ['aquarium', '梦海流萤'],
      ['backdrop', '背景']
    ]),
    b('behindSpot', '聚光灯', '窗外显示', true),
    b('behindBlocks', '楼群', '窗外显示', true),
    b('behindGlow', '光斑', '窗外显示', true),
    b('behindLights', '车灯', '窗外显示', true),
    b('behindRoad', '马路', '窗外显示', true),
    s('rain', '窗外的雨', '窗外显示', 'slant', [
      ['slant', '斜着'],
      ['straight', '竖直'],
      ['off', '不下']
    ]),
    n('jellies', '水母数量', '窗外显示', 16, 0, 24, 1),
    n('jellySize', '水母大小', '窗外显示', 1, 0.5, 1.8),
    n('bubbles', '气泡', '窗外显示', 0.6, 0, 1),

    n('strokeWidth', '笔画粗细', '雾上写字', 0.09, 0.04, 0.16, 0.005),
    n('writeSpeed', '书写速度', '雾上写字', 1, 0.4, 2.5, 0.05),
    n('jitter', '手写歪斜', '雾上写字', 0.6, 0, 1.5, 0.05),
    n('warp', '手写变形', '雾上写字', 0.6, 0, 1.5, 0.05),
    n('doodle', '句尾画图标', '雾上写字', 0.3, 0, 1, 0.05),
    n('mist', '雾气浓度', '雾上写字', 0.75, 0.2, 1, 0.01),
    n('hold', '下一句开始后保持', '雾上写字', 0.1, 0, 6, 0.1),
    n('refog', '重新起雾用时', '雾上写字', 1, 0.5, 12, 0.5),
    b('credits', '片尾写曲名和歌手', '雾上写字', true),

    b('appearFinger', '手指书写', '出现', true),
    b('appearFade', '慢慢显现', '出现', true),
    b('appearBreath', '哈气后书写', '出现', false),

    b('vanishRefog', '慢慢起雾', '消失', true),
    b('vanishWipe', '手指抹掉', '消失', false),

    b('layoutStrip', '横条', '构图', true),
    b('layoutTwoRows', '两行错落', '构图', true),
    b('layoutThreeRows', '三行错落', '构图', true),
    b('layoutCross', '十字', '构图', true),
    b('layoutPillar', '竖柱', '构图', true),
    b('layoutMasthead', '刊头', '构图', true),
    b('layoutBadge', '徽章', '构图', true),
    b('layoutColumns', '竖排几列', '构图', true),
    b('layoutRing', '环绕', '构图', true),

    n('busSpeed', '车速', '车窗与街景', 1, 0, 3, 0.05),
    n('neon', '霓虹', '车窗与街景', 1, 0, 2, 0.05),
    n('bump', '颠簸', '车窗与街景', 1, 0, 2.5, 0.05),
    n('spot', '聚光灯', '车窗与街景', 0.5, 0, 2, 0.05),
    n('spotX', '聚光灯位置', '车窗与街景', 0.8, 0, 1, 0.01),

    s('glass', '玻璃上的水', '前面的玻璃', 'rain', [
      ['rain', '雨窗'],
      ['dew', '凝露'],
      ['snow', '融雪']
    ]),
    n('rainHit', '雨点打在玻璃上', '前面的玻璃', 1, 0, 3, 0.05),
    n('rainBig', '吐字时的大雨点', '前面的玻璃', 1, 0, 2, 0.05),
    n('dew', '露珠', '前面的玻璃', 1, 0, 1.5),
    n('dewSize', '露珠大小', '前面的玻璃', 1, 0.5, 2),
    n('dewGlint', '露珠反光', '前面的玻璃', 1, 0, 2),
    n('snow', '雪量', '前面的玻璃', 1, 0, 3),
    n('snowSize', '雪片大小', '前面的玻璃', 1, 0.5, 2),
    n('snowMelt', '融雪速度', '前面的玻璃', 1, 0.25, 3)
  ],

  partita: [
    b('showGuideLines', '辅助线', '显示', true),
    b('useSemanticLayout', '语义排布', '排版', true),
    n('staggerMin', '错位最小值', '排版', 20, 0, 180),
    n('staggerMax', '错位最大值', '排版', 100, 0, 180),
    b('avoidOverlap', '防止文字重叠', '排版', true)
  ],

  pendolo: [
    n('wheelCenterX', '轮盘水平位置 (0 = 左边缘)', '效果', 0, -0.2, 0.4),
    n('arcRadius', '轮盘半径', '效果', 0.42, 0.25, 0.8),
    n('arcAngleDeg', '弧度角度', '效果', 100, 40, 160),
    n('tickSnappiness', '擒纵咬合力度', '效果', 2, 0.5, 2),
    n('activeScale', '聚焦句缩放', '排版', 1.25, 1, 1.6),
    s('showGearDecor', '机械齿轮饰线', '效果', 'subtle', [
      ['none', '无'],
      ['subtle', '克制'],
      ['full', '完整']
    ]),
    b('showCenterGradient', '齿轮中央深色渐变', '效果', true),
    b('showCoverOnWatchFace', '表盘显示专辑封面', '显示', false),
    b('enableLineGlow', '线条发光效果', '效果', false),
    b('mirrorLayout', '歌词左右镜像', '排版', false),
    n('tiltDeg', '表盘倾斜', '效果', 0, -70, 70),
    n('tiltAxisDeg', '倾斜轴方向 (0 = 水平)', '效果', 0, -90, 90),
    n('parallaxDepth', '分层视差（倾斜或轮心视角时生效）', '效果', 1, 0, 2),
    b('hubView', '轮心视角（顺着刻度针看）', '显示', false),
    n('hubViewHeight', '视角高度', '效果', 1.4, 0.4, 3),
    n('hubViewBack', '视角后退距离', '效果', 1.2, 0.2, 3)
  ],

  sonnet: [
    n('cameraIntensity', '镜头运动强度', '效果', 1, 0, 2),
    n('typographyMotion', '文字动势', '效果', 1, 0, 2),
    n('mgDensity', '背景短线密度', '效果', 1, 0, 2),
    b('showOnlyText', '仅显示文字', '显示', false),
    b('showGuide', '轨迹线', '显示', true),
    b('showBackgroundMg', '主场景', '显示', true),
    b('showFixedGeo', '文字浮标', '显示', true),
    b('showGiantDecorativeText', '巨型装饰镂空文字', '显示', true),
    b('showBackgroundDecor', '背景装饰', '显示', true),
    b('enableTransitions', '场景转场', '效果', true),
    s('outerFrameMode', '外层边框', '显示', 'full', [
      ['none', '完全隐藏'],
      ['frame', '仅显示框架'],
      ['full', '完全显示']
    ]),
    b('postProcessEnabled', '整体后处理滤镜', '后处理', false),
    n('postProcessGrain', '胶片颗粒', '后处理', 0.2, 0, 1),
    n('postProcessContrast', '对比度增强', '后处理', 0, 0, 1),
    n('postProcessRgbShift', 'RGB 色差', '后处理', 0, 0, 1),
    n('postProcessHalftone', '半调网点', '后处理', 0, 0, 1),
    n('postProcessVignette', '暗角', '后处理', 0.85, 0, 2),
    n('postProcessLensDistortion', '透镜扭曲', '后处理', 0.3, 0, 2),
    n('postProcessLensDispersion', '透镜色散', '后处理', 0.6, 0, 1),

    /* Folia 官方 mod「K3Panel 商籁深度精调」v1.0.1 的那 11 个倍率（mods/k3panel/client.mjs）。
       它们不是 tuning 字段，而是 runtime 的 modulation 通道（createSonnetPixiRuntime 里
       `mod=e=>Lt(this.options.modulation,e)` 逐个乘进去）；1 = 原版观感。
       改这些**不能**走 setTuning —— setTuning 比对不等就 rebuildScenes 整场重建，
       拖一下滑杆全场闪一次；modulation 是每帧读的数字，只走 setModulation。 */
    n('cameraScale', '相机幅度', '相机与运动', 1, 0, 3),
    n('motionScale', '逐字入场幅度', '相机与运动', 1, 0, 3),
    n('breathScale', '呼吸浮动', '相机与运动', 1, 0, 3),
    n('parallaxScale', '3D 视差', '相机与运动', 1, 0, 3),
    n('mgSwimScale', '动图漂移', '相机与运动', 1, 0, 3),
    n('driftScale', '间隙漂移', '相机与运动', 1, 0, 3),
    n('caScale', '色差强度', '相机与运动', 1, 0, 3),
    n('ghostScale', '残影扩散', '相机与运动', 1, 0, 3),
    n('transitionMotionScale', '转场位移 · 缩放', '转场', 1, 0, 3),
    n('transitionBlurScale', '转场模糊', '转场', 1, 0, 3),
    n('transitionGlitchScale', '转场故障', '转场', 1, 0, 3)
  ],

  /* Folia still 注册对象只有 {mode,order,labelKey,previewSeed,glyph,command,background,render}，
     连 defaults 都没有，自然也没有 modKeys（面板显示「这个样式没有参数」） */
  still: [],

  tempera: [
    n('cameraIntensity', '镜头运动强度', '效果', 1, 0, 2),
    n('glyphMotion', '逐字动势', '效果', 1, 0, 2),
    b('wholeLineLyrics', '整句显示歌词', '排版', false),
    n('glyphSettleStretch', '逐字入场时序', '效果', 0.5, 0, 1),
    n('depthOfField', '景深', '效果', 1, 0, 2),
    n('depthPan', '镜头平移', '效果', 1, 0, 2),
    n('glyphDepth', '歌词远近', '效果', 1, 0, 2),
    s('colorMode', '色彩模式', '效果', 'duo', [
      ['duo', '双色'],
      ['mono', '单色'],
      ['gradient', '渐变']
    ]),
    b('showBlocks', '色块场景', '显示', true),
    b('showDecor', '装饰元素', '显示', true),
    b('showCornerMarks', '边角线框', '显示', true),
    b('textInversion', '文字动态反色', '效果', true),
    s('layerImageDepth', '图层位置', '效果', 'back', [
      ['back', '在后'],
      ['front', '在前']
    ]),
    n('layerImageFrequency', '出现频率', '效果', 0.6, 0, 1),
    b('enableTransitions', '场景转场', '效果', true),
    b('postProcessEnabled', '整体后处理滤镜', '后处理', true),
    n('postProcessGrain', '胶片颗粒', '后处理', 0.2, 0, 1),
    n('postProcessContrast', '对比度增强', '后处理', 0, 0, 1),
    n('postProcessRgbShift', 'RGB 色差', '后处理', 0, 0, 1),
    n('postProcessVignette', '暗角', '后处理', 0.85, 0, 2),
    n('postProcessLensDistortion', '透镜扭曲', '后处理', 0.3, 0, 2)
  ],

  tilt: [
    n('splitProbability', '分行概率', '效果', 0.75, 0, 1),
    n('tiltStyleProbability', '斜体强调概率', '效果', 0.35, 0, 1),
    s('colorScheme', '配色方案', '效果', 'default', [
      ['default', '默认'],
      ['swap', '互换'],
      ['accentAll', '全强调色'],
      ['primaryAll', '全主色']
    ])
  ],

  /* Folia 官方 mod `visualizer52hz@1.0.1` 的 5 个 settings，key 与 client.mjs 注册的
     settings 逐字相同（stage 里 `ctx.getSettings()` 直接按这些 key 取值）。
     区间/步长/默认值照 mod 的 manifest，不是估的。 */
  rings: [
    n('reach', '扩散速度', '年轮', 1, 0.4, 2, 0.05),
    n('beatSensitivity', '节拍灵敏度', '年轮', 1, 0.4, 2.5, 0.05),
    n('sensitivity', '响度灵敏度', '年轮', 1, 0.2, 3, 0.05),
    n('opacity', '波纹不透明度', '年轮', 0.8, 0.1, 1),
    /* mod 自己的字号；沉浸层的「字号」还会再叠一层（与原版 builtin 档一致） */
    n('fontScale', '年轮字号（叠加）', '排字', 1, 0.6, 1.6)
  ],

  aurora: [
    n('hueStart', '起始色相', '虹彩', 136, 0, 360, 1),
    n('hueWidth', '色谱跨度', '虹彩', 172, 0, 360, 1),
    n('aura', '高光强度', '逐字', .38, 0, .9),
    n('bounce', '文字上浮', '逐字', .07, 0, .24),
    b('reverseHue', '反向渐变', '虹彩', false)
  ],
  bravais: [
    n('glide', '漂移速度', '磁贴墙', 1, 0, 3, .05),
    n('depthShade', '边缘暗度', '磁贴墙', 1, 0, 1),
    b('showNeighbors', '显示前后句', '歌词', true),
    b('selectCover', '点击封面切歌', '交互', true)
  ]
}

/**
 * Folia 每档「歌词动画」页最上面那两块（v2.10.167 照面板逐档抓的真值）。
 *
/**
 * 「渲染」块：Folia 只在 10 档里有（sonnet/tempera/lumiere/hanabi/nebbia/fume/monet/
 * cadenza/pendolo/diorama），其余档面板上根本没有这一段，所以按档挂，不硬塞。
 *
 * v2.10.171：Folia 这一段本来是「画布分辨率 + 画布抗锯齿」两项。抗锯齿在 Folia 走
 * Pixi 的 MSAA，Anc 的特效档是浏览器 2D canvas/自带 WebGL runtime，创建上下文时没有
 * 可切换的抗锯齿开关 —— 与其留一根拖了也不动的滑杆，这里直接把这项去掉，只保留真能
 * 改像素密度的分辨率。
 */
const RENDER_BLOCK = (): FoliumParam[] => [
  s('lyricCanvasResolution', '歌词画布分辨率', '渲染', 'auto', [
    ['auto', '跟随全局'],
    ['1', '1x'],
    ['1.5', '1.5x'],
    ['2', '2x']
  ])
]

/**
 * 「渲染」块只在**倍率真能落地**的档里出现。
 *
 * Folia 这一段本来挂在 10 档上（sonnet/tempera/lumiere/hanabi/nebbia/fume/monet/
 * cadenza/pendolo/diorama）。但 Anc 这边分两类：
 *   - 自建画布的档（浮名 fume、时计 pendolo、雾笺 nebbia）—— dpr 里真的乘了倍率，
 *     切 1x/2x 画布像素数当场变（实测 3840×2160 ↔ 7680×4320）；
 *   - 画布由 vendor runtime 自己建的档（sonnet/tempera/lumiere/hanabi/monet/cadenza/
 *     diorama）—— runtime 接受 renderScale 却按自己的像素预算出图，改了不变。
 * 后一类里留着这根滑杆就是假控件，所以干脆不列（v2.10.171）。
 */
const RENDER_MODES = new Set(['nebbia', 'fume', 'pendolo'])

/**
 * 每档专属的「动感效果」块。
 *
 * 键名不是本档 tuning 里的字段，而是 Folia 独立「智能节拍」子系统的效果 id
 * （落盘在 localStorage `visualizer_smart_beat`，形如
 *  `{"mode":"cached","enabled":false,"effects":{"nebbia.drizzleRide":{"on":false,"strength":1}}}`
 * ）。真实 id 与面板标签的对应，取自 Folia 主包里的效果清单：
 *
 *   sonnet.lensTear    推镜裂光      diorama.ripple     水镜涟漪
 *   pendolo.drumhead   仿真鼓面      pendolo.gearBeats  齿轮随拍（本面板未单列）
 *   tempera.inkFlash   墨染奥行      hanabi.beatBursts  随拍开花
 *   hanabi.beatPulse   随拍推镜      machi.neonPulse    霓虹随拍
 *   machi.drumRipple   鼓点涟漪      machi.screenFlash  大屏闪拍
 *   nebbia.drizzleRide 疏雨轻车      nebbia.aquaBeat    舞潮踏拍
 *
 * 每条效果在 Folia 里是 `{ on, strength, parts? }`，parts 是它下面那几个细分
 * 强度（雾笺的雨点/颠簸、水母/水草/气泡/聚光灯；水草在 runtime 里叫 weed）。
 * 这里用 `beat_<id>_on / _strength / _parts_<part>` 扁平命名，因为 CSS 变量名
 * 不能带点。
 *
 * 注意：Anc 还没有智能节拍这一层，这 26 项目前只存值、不驱动画面 ——
 * 面板上照 Folia 原样列出来（免得以后接上又要重排），但不计入「已接入」。
 */
const BEAT_BLOCK: Record<string, FoliumParam[]> = {
  sonnet: [
    b('beat_lensTear_on', '推镜裂光', '动感效果', true),
    n('beat_lensTear_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ],
  tempera: [
    b('beat_inkFlash_on', '墨染奥行', '动感效果', true),
    n('beat_inkFlash_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ],
  hanabi: [
    b('beat_beatBursts_on', '随拍开花', '动感效果', true),
    n('beat_beatBursts_strength', '强度', '动感效果', 1, 0, 2, 0.05),
    b('beat_beatPulse_on', '随拍推镜', '动感效果', true),
    n('beat_beatPulse_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ],
  machi: [
    b('beat_neonPulse_on', '霓虹随拍', '动感效果', true),
    n('beat_neonPulse_strength', '强度', '动感效果', 1, 0, 2, 0.05),
    b('beat_drumRipple_on', '鼓点涟漪', '动感效果', true),
    n('beat_drumRipple_strength', '强度', '动感效果', 1, 0, 2, 0.05),
    b('beat_screenFlash_on', '大屏闪拍', '动感效果', true),
    n('beat_screenFlash_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ],
  nebbia: [
    b('beat_drizzleRide_on', '疏雨轻车', '动感效果', true),
    n('beat_drizzleRide_parts_drizzle', '雨点强度', '动感效果', 1, 0, 2, 0.05),
    n('beat_drizzleRide_parts_bump', '颠簸强度', '动感效果', 1, 0, 2, 0.05),
    b('beat_aquaBeat_on', '舞潮踏拍', '动感效果', true),
    n('beat_aquaBeat_parts_jelly', '水母', '动感效果', 1, 0, 2, 0.05),
    n('beat_aquaBeat_parts_weed', '水草', '动感效果', 1, 0, 2, 0.05),
    n('beat_aquaBeat_parts_bubble', '气泡', '动感效果', 1, 0, 2, 0.05),
    n('beat_aquaBeat_parts_spot', '聚光灯', '动感效果', 1, 0, 2, 0.05)
  ],
  pendolo: [
    b('beat_drumhead_on', '仿真鼓面', '动感效果', true),
    n('beat_drumhead_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ],
  diorama: [
    b('beat_ripple_on', '水镜涟漪', '动感效果', true),
    n('beat_ripple_strength', '强度', '动感效果', 1, 0, 2, 0.05)
  ]
}

/**
 * 确实没有落点的键：**值存下来了，但传不到任何会读它的层**。
 *
 * 判据不是「代码里出现过这个字符串」，而是「值最终有没有到会消费它的那一层」：
 * 原生桥接档的参数经各档 styles/<Name>.tsx 合并进 tuning 后交给 vendor runtime，
 * runtime 不认的键就是死键。为了不再出现「面板全绿、画面不动」，这里逐档列清楚。
 *
 * v2.10.181 现状：只有 machi 的「自动降级」是死键 ——
 * runtime 的降级链是内置的、恒开、不可关，没有可开关入口。
 */
const NO_LAYER_KEYS: Record<string, Record<string, string>> = {
  machi: {
    autoDegrade:
      'machi 的降级链写在 runtime 内部且恒开（SSAA→FXAA、倍率回落、关辉光/景深），没有开关入口，此项不改变任何画面'
  }
}

const NO_LAYER_NOTE = (mode: string, key: string): string | undefined => NO_LAYER_KEYS[mode]?.[key]

/** Anc 扩展设置与旧版偏好迁移使用的参数表。 */
export function visualizerSchema(mode: string): FoliumParam[] {
  const base = FOLIA_VISUALIZER_SCHEMAS[mode] ?? []
  const beat = BEAT_BLOCK[mode] ?? []
  const render = RENDER_MODES.has(mode) ? RENDER_BLOCK() : []
  /* 顺序照 Folia 面板：动感效果 → …本档参数… → 渲染（渲染在面板最下面） */
  const all = [...beat, ...base, ...render]
  /* 没有落点的项统一打 inert：面板置灰并写明为什么，不再算进「已接入」 */
  return all.map((p) => {
    const explicit = NO_LAYER_NOTE(mode, p.key)
    if (explicit) return { ...p, inert: p.inert ?? explicit }
    if (p.inert) return p
    /* 原生桥接档整表进 tuning，都算有落点；其余档看通用键与本档额外键 */
    if (NATIVE_TUNING_MODES.has(mode)) return p
    if (WIRED_ANY.has(p.key)) return p
    return { ...p, inert: 'Anc 没有这一层的对应渲染，此项先存值不起效' }
  })
}

/**
 * v2.10.171 起这张表为空：原先只剩「画布抗锯齿」一项，但它已在面板上整项移除
 * （2D canvas / 自带 WebGL runtime 没有可切换的抗锯齿开关，见 RENDER_BLOCK 注释）。
 * 保留这个空集合是为了 drivenKeys 的判定形状不变，将来若真有做不到的项再往里放。
 */
const DOM_UNSUPPORTED = new Set<string>()

/** 某档参数里真正能影响排字几何的那些（渲染层会消费） */
export const GEOMETRY_KEYS = [
  'fontScale',
  'letterSpacingOffset',
  'translationLetterSpacingOffset',
  'positionX',
  'positionY',
  'showTranslation',
  'translationScale',
  'mirrorLayout',
  'wordSpacing',
  'breathingFloatMultiplier',
  'avoidOverlap',
  'enableWordRotation',
  'useLegacyLayout',
  'heroScale',
  'activeScale',
  'wholeLineLyrics',
  'textOnly'
] as const

export type GeometryKey = (typeof GEOMETRY_KEYS)[number]

/**
 * 真正被渲染层消费的键。
 *
 * 1. 原生桥接档（Folia chunk 直跑）：下面 NATIVE_TUNING_MODES 里这几档，bridge 把
 *    paramStore 的 visualizer:<mode> 整表 spread 进 Folia 的 tuning 直接交给 runtime，
 *    所以它们的每一条都真的生效 —— 条数等于表长。
 * 2. 全档通用：Immersive 的 geo 直接读，写成 --imm-fs / --imm-ls / --imm-dx …
 * 3. 每档细则：写在 --fp-<kebab> 后由 styles.css 的该档规则消费，或进了 FrostGL。
 */
const NATIVE_TUNING_MODES = new Set([
  'tune',
  'metaphor',
  'diorama',
  'hanabi',
  'machi',
  'lumiere',
  'nebbia',
  'sonnet',
  'tempera',
  'pendolo'
])

/**
 * 这些档在组件里把整张参数表 spread 成 `tuning` 并逐项读（不再直读模块常量），
 * 所以表里每条都能影响画面，只是没有走 Folia runtime 桥接。
 */
const FULL_TUNING_MODES = new Set([
  'monet',
  'pendolo',
  'claddagh',
  'partita',
  'cadenza',
  'cappella',
  'fume'
])

const BASE_DRIVEN = [
  // 1. 排字几何
  'fontScale',
  'letterSpacingOffset',
  'translationLetterSpacingOffset',
  'translationScale',
  'positionX',
  'positionY',
  'mirrorLayout',
  'showTranslation',
  // 2. 原子装饰层
  'showGuideLines',
  'showGuide',
  'showFixedGeo',
  'showBackgroundMg',
  'showBlocks',
  'showDecor',
  'showCornerMarks',
  'showAxisLine',
  'showGiantDecorativeText',
  'mgDensity',
  // 尘点 / 粒子密度
  'particleDensity',
  'particleScale',
  'moteAmount',
  'sparkAmount',
  'ambient',
  'showParticles',
  'showBackgroundDecor',
  // 光晕 / 泛光
  'glowIntensity',
  'glowEnabled',
  'particleGlowEnabled',
  'bloom',
  'textBloom',
  'glow',
  'chorusBloom',
  'soulEnabled',
  'soulIntensity',
  // 画框
  'overlayFrame',
  'lineArt',
  'outerFrameMode',
  // 暗场
  'darkField',
  'sky',
  'unlitOpacity',
  'blockOpacity',
  // 运动速度（动画时长）
  'cameraSpeed',
  'motionAmount',
  'motionSpeed',
  'riseSpeed',
  'spin',
  'decay',
  'cameraIntensity',
  'glyphMotion',
  'typographyMotion',
  'depthPan',
  'audioReactivity',
  // 纯字模式
  'textOnly',
  'showOnlyText',
  // 渲染倍率（Immersive 写进 fxScale，改特效档 canvas 的像素密度）
  'lyricCanvasResolution'
]

// 时计：摆线弧度由 arcRadius / arcAngleDeg / tiltDeg / wheelCenterX 真实画出来
const PENDOLO_DRIVEN = ['arcRadius', 'arcAngleDeg', 'tiltDeg', 'wheelCenterX', 'activeScale']

/**
 * 各档在渲染层真有消费点的键（用 .tools/key_usage.mjs 扫出来的，不是凭空判断）。
 * 这些档不走 Folia runtime 桥接，参数要靠组件/样式表自己读，所以逐档列。
 */
const EXTRA_DRIVEN: Record<string, string[]> = {
  lumiere: ['lightIntensity', 'fogDensity', 'unlitOpacity'],
  pendolo: PENDOLO_DRIVEN,
  /* 52Hz：4 个年轮参数全由 mod 的 shader/节拍检测消费；fontScale 在 BASE_DRIVEN 里 */
  rings: ['reach', 'beatSensitivity', 'sensitivity', 'opacity'],
  aurora: ['hueStart', 'hueWidth', 'aura', 'bounce', 'reverseHue'],
  bravais: ['glide', 'depthShade', 'showNeighbors', 'selectCover'],
  /* 古典：逐字旋转 / 排版模式 / 呼吸幅度 / 词距 / 防重叠都在 ImmLyricLine 里读 */
  classic: ['enableWordRotation', 'useLegacyLayout', 'breathingFloatMultiplier', 'wordSpacing', 'avoidOverlap'],
  /* 群唱：情绪消息与头像来源 */
  cappella: ['showEmoMessages', 'avatarSource'],
  /* 回环：轨道三步（半径倍率 / 椭圆倾角 / 焦点倍率）+ 轴线 */
  claddagh: ['focusScaleRatio', 'radiusScale', 'ellipseTiltDeg', 'showAxisLine'],
  /* 浮名：印刷符号 / 几何底 / 背景物体透明度 / 吐字停顿 / 机位 */
  fume: [
    'hidePrintSymbols',
    'disableGeometricBackground',
    'backgroundObjectOpacity',
    'textHoldRatio',
    'cameraSpeed',
    'cameraTrackingMode',
    'glowIntensity',
    'heroScale'
  ],
  /* 莫奈：关键字着色 / 说明行 / 肖像来源与样式 / 频谱样式 / 立绘拖挂（Monet.tsx 566 行真分支） */
  monet: [
    'keywordColoringEnabled',
    'showDescription',
    'descriptionVisibility',
    'portraitSource',
    'showPortraitDragHanger',
    'showAudioVisualization',
    'audioStyle',
    'portraitStyle'
  ],
  /* 云阶：引导线 + 错落区间 + 语义排布（开=按词块切，关=逐字） */
  partita: ['showGuideLines', 'staggerMin', 'staggerMax', 'avoidOverlap', 'useSemanticLayout'],
  /* 倾诉：分句概率 / 倾斜样式概率 / 配色 */
  tilt: ['splitProbability', 'tiltStyleProbability', 'colorScheme']
}

/** 通用键 + 各档额外键的并集：判断某个键在 Anc 到底有没有落点 */
const WIRED_ANY = new Set([...BASE_DRIVEN, ...Object.values(EXTRA_DRIVEN).flat()])

export function drivenKeys(mode: string): Set<string> {
  /* 口径：改动真的能看出画面变化。三个来源并起来：
       1. 通用几何/装饰键（BASE_DRIVEN）
       2. 本档额外接通的键（EXTRA_DRIVEN）
       3. 本档 schema 里除 NO_LAYER_KEYS 判死之外的项
     第 3 条是唯一能压过「原生桥接档整表放行」的口径 —— 不压的话面板永远报「全部接通」，
     用户拖了没反应还以为是自己的问题。
     动感效果（beat_*）由节拍驱动层消费（--fx-bk × --fx-beat-* 在 styles.css 里相乘），
     暂停时 --fx-bk 恒 0 所以看不出动作，但它是真接上的，不算死键。 */
  const out = new Set([...BASE_DRIVEN, ...(EXTRA_DRIVEN[mode] ?? [])])
  const beatKeys = new Set((BEAT_BLOCK[mode] ?? []).map((b) => b.key))
  for (const p of visualizerSchema(mode)) {
    if (NO_LAYER_NOTE(mode, p.key) || DOM_UNSUPPORTED.has(p.key)) continue
    if (NATIVE_TUNING_MODES.has(mode) || FULL_TUNING_MODES.has(mode)) out.add(p.key)
    else if (beatKeys.has(p.key)) out.add(p.key)
  }
  return out
}

/** 本档参数里已经被渲染消费的条数（面板标题用它，别在面板里另算一份） */
export function drivenCount(mode: string): number {
  const keys = drivenKeys(mode)
  return visualizerSchema(mode).filter((p) => keys.has(p.key)).length
}
