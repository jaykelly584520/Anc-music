import type { ApiSessions } from './sessions'

/** 自建服务器配置通过 ApiSessions 加密存储，键名为 server:<platformId>。 */
export const SERVER_PLATFORMS = ['navidrome', 'emby', 'jellyfin'] as const
export type ServerPlatformId = typeof SERVER_PLATFORMS[number]

/** 旧版账号留在加密存储中，读取和修改时只接受当前支持的音源。 */
export const isServerPlatform = (id: string): id is ServerPlatformId =>
  (SERVER_PLATFORMS as readonly string[]).includes(id)

export interface ServerConfig {
  /** 平台 id（由 getServer 自动补上） */
  id: string
  /** 规范化后的服务器根地址，例如 http://192.168.1.5:4533 */
  baseUrl: string
  username: string
  password: string
  /** Emby/Jellyfin 的 AccessToken */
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
    const path = url.pathname.replace(/\/+$/, '').replace(/\/(?:rest|web\/index\.html)$/i, '')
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
  if (!bag || !isServerPlatform(id)) return null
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
  if (!bag || !isServerPlatform(id)) return null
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

/** 登录后缓存 token，不改地址与密码 */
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
  if (!bag || !isServerPlatform(id)) return
  bag.clear(keyOf(id))
}

/** 改了地址或账号之后，之前缓存的 token 必须作废，下次请求重新登录 */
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
