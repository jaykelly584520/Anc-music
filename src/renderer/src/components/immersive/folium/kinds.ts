/**
 * Folium 扩展点表（v2.10.89）
 *
 * 逐条搬自 Folia 的 `kinds-BH-z2A0D.js`：它把"可以加东西的地方"定义成 10 个 kind，
 * 每个 kind 带用途说明、是否只影响界面、所需权限，以及 mount（挂载名 → 容器名）。
 *
 * 为什么照搬而不是自造：这一层决定"加第 19 档要动几个文件"。
 * Folia 的答案是 0 个 —— 丢一个目录进来，注册表按 kind 自动发现，
 * 绘制挂到 `visualizer`、设置挂到 `visualizer-settings`，壳完全不认识档名。
 *
 * Anc 现在的 18 档也按这套挂：
 *   visualizers  → 全屏歌词的绘制层 + 歌词样式面板里的该档参数页
 *   backgrounds  → 背景选择器的 6 格 + 每格自己的参数页
 *   tunings      → 通用 11 键（cameraScale/motionScale/…）的参数页
 *   stageLayers  → 放映厅里压在画面上的层（进度条、封面环这类）
 */
export type FoliumKind =
  | 'visualizers'
  | 'tunings'
  | 'commands'
  | 'backgrounds'
  | 'stageLayers'
  | 'settingsSections'
  | 'playerPanelTabs'
  | 'homeTabs'
  | 'progressButtons'
  | 'progressLayers'
  | 'styles'

export interface FoliumKindSpec {
  /** 用途（写给自己看的一句话，和 Folia 的 use 同义） */
  use: string
  /** true = 只影响界面，不影响画面/音频输出 */
  uiOnly: boolean
  /** 需要的权限；null = 不限 */
  permission: string | null
  /** 挂载名 → 容器名。空对象 = 这个 kind 不往界面上挂东西（纯命令/样式） */
  mounts: Record<string, string>
}

export const KINDS: Record<FoliumKind, FoliumKindSpec> = {
  visualizers: {
    use: '歌词动画模式',
    uiOnly: false,
    permission: null,
    mounts: { visualizer: 'visualizer', 'visualizer-settings': 'settings' }
  },
  tunings: {
    use: '给声明了 Folium 可调键的内置模式调参',
    uiOnly: false,
    permission: null,
    mounts: { tuning: 'settings' }
  },
  commands: {
    use: '命令：出现在命令面板',
    uiOnly: true,
    permission: null,
    mounts: {}
  },
  backgrounds: {
    use: '背景类型（出现在背景选择器，预览与导出同样生效）',
    uiOnly: false,
    permission: null,
    mounts: { background: 'background', 'background-settings': 'settings' }
  },
  stageLayers: {
    use: '播放页图层',
    uiOnly: true,
    permission: 'stageLayers',
    mounts: { 'stage-layer': 'stageLayer' }
  },
  settingsSections: {
    use: '自己的设置，显示在设置面板里展开后的区域',
    uiOnly: false,
    permission: null,
    mounts: { 'settings-section': 'settings' }
  },
  playerPanelTabs: {
    use: '播放器面板的标签页',
    uiOnly: true,
    permission: null,
    mounts: { 'panel-tab': 'panelTab' }
  },
  homeTabs: {
    use: '首页导航末尾的整页',
    uiOnly: true,
    permission: null,
    mounts: { 'home-tab': 'homeTab' }
  },
  progressButtons: {
    use: '进度条左右的按钮',
    uiOnly: true,
    permission: null,
    mounts: { 'progress-button': 'progressButton' }
  },
  progressLayers: {
    use: '叠在进度条轨道上的图层',
    uiOnly: true,
    permission: null,
    mounts: { 'progress-layer': 'progressLayer' }
  },
  styles: {
    use: '模组 CSS，只针对公开 part',
    uiOnly: true,
    permission: null,
    mounts: {}
  }
}

export const KIND_NAMES: FoliumKind[] = Object.keys(KINDS) as FoliumKind[]

/** 所有 mount 名一次性摊平（Folia 的 `i` 导出） */
export const MOUNT_CONTAINERS: Record<string, string> = Object.assign(
  {},
  ...KIND_NAMES.map((k) => KINDS[k].mounts)
)

/**
 * 反查：某个 kind 下，"settings" 这个容器挂的是哪个 mount 名。
 * 找不到就抛错，文案与 Folia 一致（kinds.ts: <kind> has no container with the words "<container>"）。
 */
export function resolveMount(kind: FoliumKind, container: string): string {
  const mounts = KINDS[kind].mounts
  const found = Object.keys(mounts).find((k) => mounts[k] === container)
  if (found === undefined) {
    throw new Error(`kinds.ts: ${kind} has no container with the words "${String(container)}"`)
  }
  return found
}
