import { BrowserWindow, session } from 'electron'
import { UA, type PlatformDef, type PlatformId, type ProbeResult } from './types'

/**
 * 内嵌登录窗口（v2.10.133）
 *
 * 每个平台一个独立会话分区（persist:anc-plat-<id>），登录页就是平台自己的官网登录页：
 * 扫码、手机号、第三方授权都由站点自己渲染，我们不模拟、不伪造任何登录协议。
 * 登录成功的判定：该分区里出现该平台的鉴权 cookie，再用会话带 cookie 去查账号信息。
 */

const PARTITION = (id: PlatformId): string => `persist:anc-plat-${id}`

export type LoginResult =
  | { linked: true; account: string; detail?: string; avatar?: string }
  | { linked: false; reason: string }

interface ActiveLogin {
  finish: (r: LoginResult) => void
}

const active = new Map<PlatformId, ActiveLogin>()

export function partitionOf(id: PlatformId): string {
  return PARTITION(id)
}

export function sessionOf(id: PlatformId): Electron.Session {
  return session.fromPartition(PARTITION(id))
}

/** 关掉正在等的登录窗口（界面的「取消」按钮 / 关闭应用时用） */
export function cancelLogin(id: PlatformId): boolean {
  const a = active.get(id)
  if (!a) return false
  a.finish({ linked: false, reason: 'cancelled' })
  return true
}

export function cancelAll(): void {
  for (const id of Array.from(active.keys())) cancelLogin(id)
}

const bareHost = (host: string): string => host.replace(/^\./, '').toLowerCase()
const within = (host: string, domain: string): boolean => host === domain || host.endsWith('.' + domain)
const allowedHost = (def: PlatformDef, host: string): boolean =>
  def.cookieHosts.some(h => within(host, bareHost(h)))

// 只检查能发往曲库首页的凭据。设备标识和第三方授权页的同名 cookie 不代表该站已登录。
async function authCookies(def: PlatformDef) {
  const empty = { tickets: [] as string[], account: '' }
  try {
    const host = new URL(def.homeUrl).hostname
    const all = await sessionOf(def.id).cookies.get({ url: def.homeUrl })
    const valid = all.filter(c => {
      const domain = bareHost(c.domain || '')
      return domain && allowedHost(def, domain) && (c.hostOnly ? host === domain : within(host, domain)) &&
        c.value.trim() && (c.expirationDate === undefined || c.expirationDate > Date.now() / 1000)
    })
    const accounts = new Set(valid.filter(c => c.name === def.accountFromCookie)
      .map(c => c.value.trim().replace(/^o/i, '')))
    // QQ 同一分区若出现多个不同的账号，等登录状态稳定后再验证。
    if (accounts.size > 1) return empty
    const [id] = accounts
    const account = id && /^[1-9]\d{3,}$/.test(id) ? id : ''
    // 只有明确知道是同一 QQ 账号时才允许验证期间刷新票据值。
    const tickets = valid.filter(c => def.cookieNames.includes(c.name))
      .map(c => JSON.stringify([c.domain, c.path, c.name, account ? null : c.value])).sort()
    return { tickets, account }
  } catch {
    return empty
  }
}

/** 请求期间退出或换号时，不能把旧请求的账号写回新会话。 */
async function resolveProfile(def: PlatformDef, before: Awaited<ReturnType<typeof authCookies>>): Promise<ProbeResult | null> {
  if (!before.tickets.length) return null
  let profile: ProbeResult | null = null
  try {
    profile = await def.probe(sessionOf(def.id))
  } catch {
    // 网页可能暂时无法返回昵称，仍需重新确认当前会话。
  }
  const after = await authCookies(def)
  if (before.account !== after.account || before.tickets.length !== after.tickets.length ||
    !before.tickets.every((key, i) => key === after.tickets[i])) return null
  if (profile?.account?.trim()) return profile
  if (def.id === 'qq' && after.account) return { account: 'QQ ' + after.account, detail: 'QQ音乐 · 网页会话' }
  return null
}

/**
 * 打开平台自己的登录页，等它登录成功。
 * 窗口当成一个可关闭的普通窗口（不是模态），龙爷想关就关，不会卡住主界面。
 */
export function webLogin(
  def: PlatformDef,
  parent: BrowserWindow | null,
  _alreadyLinked: boolean
): Promise<LoginResult> {
  cancelLogin(def.id)

  return new Promise<LoginResult>((resolve) => {
    const win = new BrowserWindow({
      width: 1020,
      height: 800,
      minWidth: 720,
      minHeight: 560,
      parent: parent ?? undefined,
      modal: false,
      show: true,
      autoHideMenuBar: true,
      backgroundColor: '#17171c',
      title: def.windowTitle,
      webPreferences: {
        partition: PARTITION(def.id),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false
      }
    })
    // 登录页按真实 Chrome 的 UA 打开：Electron 的默认 UA 会被 Google 等站判成不安全的内置浏览器
    win.webContents.setUserAgent(UA)

    let settled = false
    let closed = false
    let checking = false
    let poll: ReturnType<typeof setTimeout> | undefined
    const clicks = new Set<ReturnType<typeof setTimeout>>()
    const deadline = setTimeout(() => finish({ linked: false, reason: 'timeout' }), 8 * 60 * 1000)
    const finish = (r: LoginResult): void => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      clearTimeout(poll)
      for (const timer of clicks) clearTimeout(timer)
      if (active.get(def.id)?.finish === finish) active.delete(def.id)
      resolve(r)
      if (!win.isDestroyed()) win.destroy()
    }
    active.set(def.id, { finish })

    // 关窗时复用正在进行的验证，取消、超时与重新打开窗口则立即使该结果失效。
    const check = async (): Promise<void> => {
      if (settled || checking) return
      checking = true
      const before = await authCookies(def)
      if (settled) return
      const profile = await resolveProfile(def, before)
      checking = false
      if (settled) return
      if (profile) finish({ linked: true, ...profile })
      else if (closed) finish({ linked: false, reason: before.tickets.length ? 'unverified' : 'closed' })
      else poll = setTimeout(check, before.tickets.length ? 4000 : 800)
    }

    win.on('closed', () => {
      closed = true
      clearTimeout(poll)
      void check()
    })

    // 站内弹窗（第三方授权）统一在同一窗口里打开，避免弹一堆窗口又抓不到 cookie
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (!settled && /^https?:\/\//i.test(url)) void win.loadURL(url).catch(() => undefined)
      return { action: 'deny' }
    })

    // 顶栏「登录」按钮的站（网易云 / QQ音乐）：页面加载完顺手点开登录浮层。
    // 这些站是 SPA，顶栏要等脚本渲染完才出现，所以隔几秒再补点几次。
    win.webContents.on('did-finish-load', () => {
      const t = def.clickText
      if (!t) return
      for (const timer of clicks) clearTimeout(timer)
      clicks.clear()
      const tryClick = (): void => {
        if (settled || win.isDestroyed() || !win.webContents.getURL().startsWith(new URL(def.loginUrl).origin + '/')) return
        void win.webContents
          .executeJavaScript(
            `(() => {
              const nodes = Array.from(document.querySelectorAll('a,button,span,div'));
              const el = nodes.find((n) => (n.textContent || '').trim() === ${JSON.stringify(t)} && n.offsetParent !== null);
              if (el) { el.click(); return true; }
              return false;
            })()`,
            false
          )
          .catch(() => false)
      }
      for (const d of [0, 600, 1600, 3200, 6000]) {
        clicks.add(setTimeout(tryClick, d))
      }
    })

    void win.loadURL(def.loginUrl).catch((error) => {
      if (!closed && error?.code !== 'ERR_ABORTED') finish({ linked: false, reason: 'load-failed' })
    })
    poll = setTimeout(check, 800)
  })
}

/** 用现有会话再探一次账号（「同步数据」用） */
export async function probeLinked(def: PlatformDef): Promise<ProbeResult | null> {
  return resolveProfile(def, await authCookies(def))
}

/** 退出登录：把这个平台的会话数据整个清掉 */
export async function clearSession(id: PlatformId): Promise<void> {
  const sess = sessionOf(id)
  try {
    await sess.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'shadercache', 'cachestorage', 'serviceworkers']
    })
  } catch {
    /* 分区块本来就没有数据 */
  }
  try {
    await sess.clearCache()
  } catch {
    /* 忽略 */
  }
}

/** 把 `a=1; b=2` / 多行 / JSON 解析成 cookie 列表 */
export function parseCookieInput(raw: string): { name: string; value: string }[] {
  return cookieRows(raw).map(({ name, value }) => ({ name, value }))
}

function cookieRows(raw: string): { name: string; value: string; domain?: string }[] {
  const text = (raw || '').trim()
  if (!text) return []
  // JSON：数组 [{name,value}] 或对象 {name:value}
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const j = JSON.parse(text) as unknown
      if (Array.isArray(j)) {
        return j
          .map((x) => (x && typeof x === 'object' ? (x as { name?: string; value?: string; domain?: string }) : null))
          .filter((x): x is { name: string; value: string; domain?: string } => Boolean(x?.name))
          .map((x) => ({ name: String(x.name), value: String(x.value ?? ''), domain: x.domain }))
      }
      if (j && typeof j === 'object') {
        return Object.entries(j as Record<string, unknown>).map(([name, value]) => ({
          name,
          value: String(value ?? '')
        }))
      }
    } catch {
      /* 不是 JSON，继续按文本解析 */
    }
  }
  const out: { name: string; value: string }[] = []
  for (const line of text.split(/\r?\n|;/)) {
    const kv = line.trim()
    if (!kv) continue
    const i = kv.indexOf('=')
    if (i <= 0) continue
    const name = kv.slice(0, i).trim()
    const value = kv.slice(i + 1).trim().replace(/^"|"$/g, '')
    if (name) out.push({ name, value })
  }
  return out
}

/** 手动导入的 cookie 写进该平台的分区 */
export async function importCookies(def: PlatformDef, raw: string): Promise<number> {
  const home = new URL(def.homeUrl).hostname
  const pairs = cookieRows(raw).filter(c => c.domain === undefined || (
    typeof c.domain === 'string' && allowedHost(def, bareHost(c.domain)) && within(home, bareHost(c.domain))
  ))
  const auth = (c: { name: string; value: string }): boolean => def.cookieNames.includes(c.name) && Boolean(c.value.trim())
  if (!pairs.some(auth)) return 0
  const sess = sessionOf(def.id)
  let n = 0
  let written = false
  for (const c of pairs) {
    // 导出文件里的凭据保留原域；纯文本仅发往当前音源，不复制到第三方账号域。
    for (const host of c.domain ? [c.domain] : def.cookieHosts.filter(h => within(home, bareHost(h)))) {
      const bare = bareHost(host)
      try {
        await sess.cookies.set({
          url: `https://${bare}/`,
          name: c.name,
          value: c.value,
          domain: host,
          path: '/',
          secure: true,
          sameSite: 'no_restriction'
        })
        n++
        if (auth(c)) written = true
      } catch {
        /* 某一个 cookie 写不进去就跳过 */
      }
    }
  }
  return written ? n : 0
}
