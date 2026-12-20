/**
 * 平台接口层的最小 HTTP 封装（v2.10.134）
 *
 * Folia 的做法是：每个平台跑一个本地 API 后端（netease / qq / kugou 各自的 npm SDK）。
 * 我们没有那些后端进程，就把它们的「真实接口地址 + 请求形态」照抄到主进程里，
 * 统一走这里发请求：同一个 UA、同一个超时、同一个 cookie 拼接方式。
 */

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const UA_ANDROID =
  'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi'

export interface ApiRes {
  status: number
  text: string
  json: unknown
  cookies: string[]
}

export type SessionFetch = (url: string, init: RequestInit) => Promise<Response>

interface ReqInit {
  sessionFetch?: SessionFetch
  method?: 'GET' | 'POST' | 'DELETE'
  headers?: Record<string, string>
  body?: string
  cookie?: string
  timeout?: number
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export async function req(url: string, init: ReqInit = {}): Promise<ApiRes> {
  const headers: Record<string, string> = { 'User-Agent': UA, ...(init.headers ?? {}) }
  if (init.cookie) headers['Cookie'] = init.cookie
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), init.timeout ?? 15000)
  try {
    const send = init.sessionFetch ?? fetch
    const r = await send(url, {
      method: init.method ?? 'GET',
      headers,
      body: init.body,
      signal: ctrl.signal
    })
    const text = await r.text()
    return {
      status: r.status,
      text,
      json: parseJson(text),
      cookies: readCookies(r)
    }
  } finally {
    clearTimeout(timer)
  }
}

function readCookies(r: Response): string[] {
  const anyR = r as unknown as { headers: { getSetCookie?: () => string[] } }
  const raw = anyR.headers.getSetCookie?.() ?? []
  return raw.map((c) => c.split(';')[0].trim()).filter(Boolean)
}

export const mergeCookie = (base: string, add: string[]): string => {
  const jar = new Map<string, string>()
  for (const part of `${base}; ${add.join('; ')}`.split(';')) {
    const kv = part.trim()
    if (!kv) continue
    const i = kv.indexOf('=')
    if (i < 0) continue
    jar.set(kv.slice(0, i), kv.slice(i + 1))
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

export const pickCookie = (cookie: string, keys: string[]): string => {
  const map = new Map<string, string>()
  for (const part of cookie.split(';')) {
    const kv = part.trim()
    const i = kv.indexOf('=')
    if (i > 0) map.set(kv.slice(0, i), kv.slice(i + 1))
  }
  return keys.map((k) => (map.has(k) ? `${k}=${map.get(k)}` : '')).filter(Boolean).join('; ')
}

export const hasAnyCookie = (cookie: string, keys: string[]): boolean => {
  for (const part of cookie.split(';')) {
    const k = part.split('=')[0]?.trim()
    if (k && keys.includes(k)) return true
  }
  return false
}
