import type { ApiSessions } from './sessions'

/**
 * 自建音乐服务器配置（v2.10.194）
 *
 * 和前面九个平台不同：Navidrome / Subsonic / AudioStation / Emby / Jellyfin
 * 不是「打开站方登录页 + cookie」这套，而是「填服务器地址 + 账号密码」，
 * 账号密码没法塞进 cookie 仓库，所以单独存一条 JSON。
 *
 * 存储仍然复用 ApiSessions（platforms-sessions.bin，safeStorage 加密），
 * 键名 `server:<platformId>`，值是一段 JSON 字符串 —— 这样明文密码不落盘。
 */
export type ServerPlatformId = 'navidrome' | 'subsonic' | 'audiostation' | 'emby' | 'jellyfin'

export const SERVER_PLATFORMS: ServerPlatformId[] = [
  'navidrome',
  'subsonic',
  'audiostation',
  'emby',
  'jellyfin'
]

export interface ServerConfig {
  /** 平台 id（由 getServer 自动补上） */
  id: string
  /** 规范化后的服务器根地址，例如 http://192.168.1.5:4533 */
  baseUrl: string
  username: string
  password: string
  /** Emby/Jellyfin 的 AccessToken、群晖 AudioStation 的 sid */
  token?: string
  /** Emby/Jellyfin 的 UserId */
  userId?: string
  /** 上次连通验证成功的时间 */
  checkedAt?: number
}

let bag: ApiSessions | null = null

export function initServers(sessions: ApiSessions): void {
  bag = sessions
}

const keyOf = (id: string): string => `server:${id}`

/** 用户可能只填 `192.168.1.5:4533`，也可能把 /rest 也贴进来，统一收拾干净 */
export function normBase(raw: string): string {
  let s = String(raw ?? '').trim()
  if (!s) return ''
  if (/^[a-z][\w+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) return ''
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`
  try {
    const url = new URL(s)
    if (url.username || url.password || !url.hostname) return ''
    const path = url.pathname.replace(/\/+$/, '').replace(/\/(?:rest|webapi|web\/index\.html)$/i, '')
    return url.origin + path
  } catch {
    return ''
  }
}

/** 只留 host，给设置页显示「连到哪台」 */
export function hostOf(baseUrl: string): string {
  try {
    const u = new URL(baseUrl)
    return `${u.protocol}//${u.host}`
  } catch {
    return baseUrl
  }
}

export function getServer(id: string): ServerConfig | null {
  if (!bag) return null
  const raw = bag.get(keyOf(id))
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as Partial<ServerConfig>
    const baseUrl = normBase(o.baseUrl ?? '')
    if (!baseUrl) return null
    return {
      id,
      baseUrl,
      username: String(o.username ?? ''),
      password: String(o.password ?? ''),
      token: o.token ? String(o.token) : undefined,
      userId: o.userId ? String(o.userId) : undefined,
      checkedAt: typeof o.checkedAt === 'number' ? o.checkedAt : undefined
    }
  } catch {
    return null
  }
}

export function saveServer(id: string, cfg: Omit<ServerConfig, 'id'>): ServerConfig | null {
  if (!bag) return null
  const baseUrl = normBase(cfg.baseUrl)
  if (!baseUrl) return null
  const next: ServerConfig = {
    id,
    baseUrl,
    username: String(cfg.username ?? ''),
    password: String(cfg.password ?? ''),
    token: cfg.token,
    userId: cfg.userId,
    checkedAt: cfg.checkedAt
  }
  bag.set(keyOf(id), JSON.stringify(next))
  return next
}

/** 登录后缓存 token / sid，不改地址与密码 */
export function sameAccount(a: ServerConfig, b: ServerConfig): boolean {
  return a.baseUrl === b.baseUrl && a.username === b.username && a.password === b.password
}

export function patchServer(id: string, patch: Partial<Pick<ServerConfig, 'token' | 'userId' | 'checkedAt'>>, expected?: ServerConfig): void {
  if (!bag) return
  const cur = getServer(id)
  if (!cur || (expected && !sameAccount(cur, expected))) return
  const next: ServerConfig = { ...cur, ...patch }
  bag.set(keyOf(id), JSON.stringify(next))
}

type Session = { token: string; userId?: string; name: string }
const pending = new Map<string, { cfg: ServerConfig; promise: Promise<Session> }>()

/** 首页会同时读取多个列表。对同一账户只发一次登录，刷新后也更新本轮请求的配置。 */
export async function refreshSession(
  cfg: ServerConfig, authenticate: () => Promise<Session>, rejected?: string
): Promise<Session> {
  const saved = getServer(cfg.id)
  if (rejected && saved?.token && saved.token !== rejected && sameAccount(saved, cfg)) {
    cfg.token = saved.token
    cfg.userId = saved.userId
    return { token: saved.token, userId: saved.userId, name: cfg.username }
  }
  let task = pending.get(cfg.id)
  if (!task || !sameAccount(task.cfg, cfg)) {
    task = { cfg, promise: authenticate() }
    pending.set(cfg.id, task)
  }
  try {
    const session = await task.promise
    cfg.token = session.token
    cfg.userId = session.userId
    if (pending.get(cfg.id) === task) patchServer(cfg.id, { token: session.token, userId: session.userId }, cfg)
    return session
  } finally {
    if (pending.get(cfg.id) === task) pending.delete(cfg.id)
  }
}

export function clearServer(id: string): void {
  if (!bag) return
  bag.clear(keyOf(id))
}

/** 改了地址或账号之后，之前缓存的 token / sid 必须作废，下次请求重新登录 */
export function resetServerAuth(id: string): void {
  if (!bag) return
  const cur = getServer(id)
  if (!cur) return
  const next: ServerConfig = {
    id: cur.id,
    baseUrl: cur.baseUrl,
    username: cur.username,
    password: cur.password
  }
  bag.set(keyOf(id), JSON.stringify(next))
}

/** 给渲染层看的安全视图：密码只说「有没有」，不把明文送到界面 */
export interface ServerView {
  baseUrl: string
  username: string
  hasPassword: boolean
  checkedAt?: number
}

export function viewOf(cfg: ServerConfig | null): ServerView | null {
  if (!cfg) return null
  return {
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    hasPassword: Boolean(cfg.password),
    checkedAt: cfg.checkedAt
  }
}
