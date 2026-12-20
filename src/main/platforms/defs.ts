import { spotifyProbe, ytmusicProbe, appleProbe } from './globalProfiles'
import type { Session } from 'electron'
import { UA, type PlatformDef, type ProbeResult } from './types'

/** 首页也有评论者和推荐作者。只读当前账号对象内的昵称，不把公共内容当账号。 */
function currentAccount(html: string): string | null {
  const flag = /"(?:isLogin|isLoggedIn|loggedIn|is_login)"\s*:\s*(true|false|0|1)\b/.exec(html)?.[1]
  if (flag === 'false' || flag === '0') return null
  const profiles = /"(currentUser|loginUser|loginUserInfo|current_user|login_user|userInfo|user_info)"\s*:\s*\{/g
  for (const match of html.matchAll(profiles)) {
    const field = match[1]
    if ((field === 'userInfo' || field === 'user_info') && !flag) continue
    const start = match.index! + match[0].length - 1
    const raw = html.slice(start, start + 16384)
    // 匹配对象边界时跳过字符串，例如昵称中的引号或大括号。
    let depth = 0
    let end = 0
    for (const token of raw.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
      if (token[0] === '{') depth++
      if (token[0] === '}' && --depth === 0) {
        end = token.index! + 1
        break
      }
    }
    try {
      const user = JSON.parse(raw.slice(0, end))
      const name = user.nickname ?? user.nickName ?? user.nick
      if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 120)
    } catch {
      // 可能是脚本片段，继续找结构完整的账号数据。
    }
  }
  return null
}

/** 站内 fetch：带 UA 与 Referer，失败一律返回 null 不抛 */
async function textOf(sess: Session, url: string, referer: string): Promise<string | null> {
  try {
    const r = await sess.fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer },
      signal: AbortSignal.timeout(4500), cache: 'no-store'
    })
    if (!r.ok || (r.url && new URL(r.url).origin !== new URL(url).origin)) return null
    return currentAccount(await r.text())
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 网易云
const neteaseProbe = async (sess: Session): Promise<ProbeResult | null> => {
  try {
    const r = await sess.fetch('https://music.163.com/api/nuser/account/get', {
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' },
      signal: AbortSignal.timeout(4500), cache: 'no-store', redirect: 'error'
    })
    if (!r.ok) return null
    const j = (await r.json()) as {
      profile?: { nickname?: string; userId?: number; avatarUrl?: string }
    }
    const p = j?.profile
    if (!p || !Number.isSafeInteger(p.userId) || !(Number(p.userId) > 0)) return null
    return {
      account: p.nickname || `用户 ${p.userId}`,
      detail: `网易云 · UID ${p.userId}`,
      avatar: p.avatarUrl
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 酷狗
const kugouProbe = async (sess: Session): Promise<ProbeResult | null> => {
  const nick = await textOf(sess, 'https://www.kugou.com/', 'https://www.kugou.com/')
  return nick ? { account: nick, detail: '酷狗 · 网页会话' } : null
}

// ---------------------------------------------------------------- QQ 音乐
const qqProbe = async (sess: Session): Promise<ProbeResult | null> => {
  const nick = await textOf(sess, 'https://y.qq.com/n/ryqq/profile', 'https://y.qq.com/')
  return nick ? { account: nick, detail: 'QQ音乐 · 网页会话' } : null
}

// ---------------------------------------------------------------- 波点（酷我体系）
const bodianProbe = async (sess: Session): Promise<ProbeResult | null> => {
  const nick = await textOf(sess, 'https://bodian.kuwo.cn/', 'https://bodian.kuwo.cn/')
  return nick ? { account: nick, detail: '波点 · 网页会话' } : null
}

// ---------------------------------------------------------------- 自建服务器
/** Navidrome / Subsonic / Audio Station / Emby / Jellyfin 都不用 cookie 会话，探测恒为 null */
const serverProbe = async (): Promise<ProbeResult | null> => null

export const PLATFORM_DEFS: PlatformDef[] = [
  {
    id: 'netease',
    name: '网易云',
    color: '#E60026',
    mark: '云',
    loginUrl: 'https://music.163.com/',
    homeUrl: 'https://music.163.com/',
    cookieNames: ['MUSIC_U'],
    cookieHosts: ['.music.163.com'],
    windowTitle: '登录 网易云音乐',
    clickText: '登录',
    methods: '扫码 / 手机号 / 邮箱（站内登录页）',
    probe: neteaseProbe
  },
  {
    id: 'kugou',
    name: '酷狗',
    color: '#2C6BF3',
    mark: 'K',
    loginUrl: 'https://login-user.kugou.com/login/',
    homeUrl: 'https://www.kugou.com/',
    cookieNames: ['KuGoo', 'token'],
    cookieHosts: ['.kugou.com'],
    windowTitle: '登录 酷狗音乐',
    methods: '扫码 / 手机号 / 账号密码',
    probe: kugouProbe
  },
  {
    id: 'qq',
    name: 'QQ音乐',
    color: '#1EBE4C',
    mark: 'Q',
    loginUrl: 'https://y.qq.com/',
    homeUrl: 'https://y.qq.com/',
    cookieNames: ['qm_keyst', 'qqmusic_key'],
    cookieHosts: ['.qq.com', '.y.qq.com'],
    windowTitle: '登录 QQ 音乐',
    clickText: '登录',
    methods: 'QQ / 微信扫码',
    probe: qqProbe
  },
  {
    id: 'spotify',
    name: 'Spotify',
    color: '#1ED760',
    mark: 'S',
    loginUrl: 'https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F',
    homeUrl: 'https://open.spotify.com/',
    cookieNames: ['sp_dc'],
    cookieHosts: ['.spotify.com'],
    windowTitle: '登录 Spotify',
    methods: '账号密码 / Google / Apple / Facebook',
    probe: spotifyProbe
  },
  {
    id: 'ytmusic',
    name: 'YT Music',
    color: '#F5194C',
    mark: 'Y',
    loginUrl:
      'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F&hl=zh-CN',
    homeUrl: 'https://music.youtube.com/',
    cookieNames: ['__Secure-3PSID', 'SID'],
    cookieHosts: ['.youtube.com', '.google.com'],
    windowTitle: '登录 YouTube Music',
    methods: 'Google 账号',
    probe: ytmusicProbe
  },
  {
    id: 'apple',
    name: 'Apple Music',
    color: '#FA2B56',
    mark: 'A',
    loginUrl: 'https://music.apple.com/cn/login',
    homeUrl: 'https://music.apple.com/cn/',
    cookieNames: ['media-user-token'],
    cookieHosts: ['.apple.com'],
    windowTitle: '登录 Apple Music',
    methods: 'Apple ID（含双重认证）',
    probe: appleProbe
  },
  {
    id: 'bodian',
    name: '波点',
    color: '#1FBFA8',
    mark: '波',
    loginUrl: 'https://bodian.kuwo.cn/',
    homeUrl: 'https://bodian.kuwo.cn/',
    cookieNames: ['kw_token', 'p3'],
    cookieHosts: ['.kuwo.cn'],
    windowTitle: '登录 波点音乐',
    clickText: '登录',
    methods: '酷我账号（波点用酷我体系）',
    probe: bodianProbe
  },
  {
    id: 'qishui',
    name: '汽水',
    color: '#1F5C4A',
    mark: '汽',
    loginUrl: '',
    homeUrl: 'https://qishui.douyin.com/',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '汽水音乐',
    methods: '抖音扫码授权',
    probe: async () => null
  },
  // ------------------------------------------------------------ 自建 / 第三方音乐服务器
  // 这五种不是「打开站方登录页」那套，而是「填服务器地址 + 账号密码」，
  // 所以 cookieNames / cookieHosts 都留空，probe 永远返回 null —— 它们的「已连接」
  // 状态由主进程按 servers.ts 里的配置判断，不走 cookie 探测。
  {
    id: 'navidrome',
    name: 'Navidrome',
    color: '#3D5AFE',
    mark: 'N',
    loginUrl: '',
    homeUrl: '',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '连接 Navidrome',
    methods: '服务器地址 + 账号密码（Subsonic 协议）',
    probe: serverProbe
  },
  {
    id: 'subsonic',
    name: 'Subsonic',
    color: '#0B7285',
    mark: 'S',
    loginUrl: '',
    homeUrl: '',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '连接 Subsonic',
    methods: '服务器地址 + 账号密码（Subsonic 协议）',
    probe: serverProbe
  },
  {
    id: 'audiostation',
    name: 'Audio Station',
    color: '#2B8A3E',
    mark: '群',
    loginUrl: '',
    homeUrl: '',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '连接 Audio Station',
    methods: '群晖 NAS 地址 + 账号密码（Audio Station WebAPI）',
    probe: serverProbe
  },
  {
    id: 'emby',
    name: 'Emby',
    color: '#52B54B',
    mark: 'E',
    loginUrl: '',
    homeUrl: '',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '连接 Emby',
    methods: '服务器地址 + 账号密码（Emby API）',
    probe: serverProbe
  },
  {
    id: 'jellyfin',
    name: 'Jellyfin',
    color: '#AA5CC3',
    mark: 'J',
    loginUrl: '',
    homeUrl: '',
    cookieNames: [],
    cookieHosts: [],
    windowTitle: '连接 Jellyfin',
    methods: '服务器地址 + 账号密码（Emby API 兼容）',
    probe: serverProbe
  }
]

export const DEF_BY_ID = new Map(PLATFORM_DEFS.map((d) => [d.id, d]))
