import type { Session } from 'electron'

export type PlatformId =
  | 'fnos'
  | 'apple'
  | 'netease'
  | 'kugou'
  | 'qq'
  | 'spotify'
  | 'qishui'
  /** 自建 / 第三方音乐服务器（v2.10.194 起） */
  | 'navidrome'
  | 'subsonic'
  | 'audiostation'
  | 'emby'
  | 'jellyfin'

/** 登录成功后落盘的信息（不含任何密钥：cookie 由 Electron 自己的加密存储保管） */
export interface PlatformLink {
  account: string
  detail?: string
  avatar?: string
  since: number
}

export interface ProbeResult {
  account: string
  detail?: string
  avatar?: string
}

export interface PlatformDef {
  id: PlatformId
  name: string
  color: string
  mark: string
  /** 打开登录窗口时的入口地址 */
  loginUrl: string
  /** 登录后的曲库首页（给「打开网页」按钮用） */
  homeUrl: string
  /** 命中任意一个即视为已登录态 */
  cookieNames: string[]
  /** 手动导入 cookie 时按这些域写入 */
  cookieHosts: string[]
  /** 登录窗口标题 */
  windowTitle: string
  /** 页面加载后自动点一下这个文案的元素（有的站登录是顶栏弹窗） */
  clickText?: string
  /** 给界面看的说明：这个平台靠什么方式登录 */
  methods: string
  /** 用当前会话去查是谁登录了 */
  probe: (sess: Session) => Promise<ProbeResult | null>
  /** QQ 音乐网页会话的账号标识，仅与有效登录票据一起使用。 */
  accountFromCookie?: string
}

export interface PlatformView {
  favoriteScope?: string
  id: PlatformId
  name: string
  color: string
  mark: string
  linked: boolean
  verified?: boolean
  account: string
  detail: string
  avatar?: string
  since?: number
  homeUrl: string
  methods: string
}

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
