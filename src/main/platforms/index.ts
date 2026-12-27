import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { appleEditorial, applePlaylistTracks, setAppleCatalogFallback } from './api/apple'
import { createHash } from 'node:crypto'
import { setupQishui, hasQishuiAccount, qishui } from './api/qishui'
import { qqFavoritesClient } from './api/qqFavorites'
import { kugouFavoritesClient } from './api/kugouFavorites'
import { DEF_BY_ID, PLATFORM_DEFS } from './defs'
import { PlatformVault } from './vault'
import { ApiSessions } from './api/sessions'
import { LYRIC_PLATFORMS, QR_PLATFORMS, forget, initApi, lyric, profileOf, qrPoll, qrStart } from './api'
import {
  LIBRARY_PLATFORMS,
  netFavorites, netSetFavorite,
  albumMeta as libAlbumMeta,
  albumTracks as libAlbumTracks,
  playlistMeta as libPlaylistMeta,
  home as libHome,
  playlistTracks as libPlaylistTracks,
  search as libSearch,
  stream as libStream
} from './api/library'
import { cancelLogin, clearSession, partitionOf, probeLinked, sessionOf, webLogin } from './web'
import { AppleMusicWindow } from './appleWindow'
import { AppleEmbedded } from './appleEmbedded'
import type { AppleRect } from '../../shared/applePanel'
import { SpotifyPlayer } from './spotifyPlayer'
import type { PlayerRect, SpotifyPage } from '../../shared/spotify'
import { searchOnlineLyric, type OnlineLyricHit, type OnlineLyricResult } from '../lyrics/online'
import { usableOnlineLyric } from '../../shared/lyricParse'
import { readOwnLyric } from '../lyrics/sibling'
import { readWordBank, wordBankStats, writeWordBank } from '../lyrics/wordbank'
import { lyricCache, lyricCacheKey } from '../lyrics/cache'
import {
  clearServer,
  getServer,
  hostOf,
  initServers,
  normBase,
  patchServer,
  sameAccount,
  saveServer,
  viewOf
} from './api/servers'
import { isServerPlatform, shCatalog, shFavorites, shSetFavorite, shLyrics, shTest } from './api/selfhosted'
import { observeAudio } from './audioProbe'
import type { PlatformId, PlatformView } from './types'

type Reply<T> = { ok: true; data: T } | { ok: false; code: number; msg: string }

const OK = <T>(data: T): Reply<T> => ({ ok: true, data })
const FAIL = (msg: string, code = -1): Reply<never> => ({ ok: false, code, msg })

/** 在线歌词同键并发合并（v2.10.198）：预取与真切歌共用一次检索，不重复打接口 */
const lyricInflight = new Map<string, Promise<OnlineLyricResult>>()

/** 字级补词在跑的任务（同一首歌只跑一次，跑完就从表里删） */
const wordInflight = new Map<string, Promise<OnlineLyricHit | null>>()

/** 补不到字级的键，记一天内别重复查（否则每次切回这首都要白打 4 秒接口） */
const wordMiss = new Map<string, number>()
const WORD_MISS_TTL = 24 * 60 * 60 * 1000

/**
 * 后台补字级（v2.11.12）
 *
 * 在线取词永远是「谁先到谁赢」：网易云 0.3s 给整句、分数够就收工，酷狗那 2.5s 的
 * KRC 根本没机会露头 —— 这就是「库里几乎看不到逐字」的结构性原因。
 * 这里不改前台的等待，而是在整句已经上屏之后，后台再用 wordOnly 重查一遍：
 * 命中就写进字级库并推给渲染层热替换，没命中什么也不做。
 */
function upgradeToWordLevel(args: {
  title: string
  artist: string
  durationSec: number
  key: string
  neteaseCookie: string
}): void {
  if (wordInflight.has(args.key)) return
  const last = wordMiss.get(args.key)
  if (last != null && Date.now() - last < WORD_MISS_TTL) return
  const job = searchOnlineLyric({
    title: args.title,
    artist: args.artist,
    durationSec: args.durationSec,
    neteaseCookie: args.neteaseCookie,
    wordOnly: true
  })
    .then(({ hit, incomplete }) => {
      if (!hit) {
        if (!incomplete) wordMiss.set(args.key, Date.now())
        return null
      }
      /* 用**本地曲目**的标题/歌手/时长写库：库的键要和播放时查的键一致，
         拿平台那边的标题写库，下一轮就查不回来了 */
      lyricCache.put(args.key, hit)
      try {
        writeWordBank({
          raw: hit.raw,
          source: hit.source,
          title: args.title,
          artist: args.artist,
          durationSec: args.durationSec,
          savedAt: Date.now()
        })
      } catch {
        /* 落盘失败不影响本次热替换 */
      }
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed())
          w.webContents.send('lyrics:word-level', {
            ...hit,
            /* 带上本地曲目的身份：平台标题常带自己的后缀（(Live)/(Remastered)），
               渲染层拿它比对会认不出正在播的这首 */
            localTitle: args.title,
            localArtist: args.artist,
            localDurationSec: args.durationSec
          })
      }
      return hit
    })
    .catch(() => null)
    .finally(() => {
      wordInflight.delete(args.key)
    })
  wordInflight.set(args.key, job)
}

/**
 * 多平台账号的 IPC 层（v2.10.134）
 *
 * 两条通道并存，和 Folia 的结构对齐：
 *  1. 真接口通道（netease / kugou）：主进程直接调平台扫码接口，cookie 进 safeStorage 加密仓库；
 *  2. 官方登录页通道（其余平台）：内嵌站方登录页 + 独立加密会话分区。
 *  3. 歌词通道：netease / kugou / qq 真实歌词接口，输出统一 lrc / krc 逐字模型。
 */
export function registerPlatformIpc(getWin: () => BrowserWindow | null): void {
  setAppleCatalogFallback((url, init) => sessionOf('apple').fetch(url, init))
  const vault = new PlatformVault()
  let appleVerified = false
  let appleLoggingOut = false
  const sessions = new ApiSessions()
  initApi(sessions)
  initServers(sessions)
  setupQishui(sessions, {
    available: () => safeStorage.isEncryptionAvailable(),
    seal: text => safeStorage.encryptString(text).toString('base64'),
    open: data => safeStorage.decryptString(Buffer.from(data, 'base64'))
  })

  const views = (): PlatformView[] =>
    PLATFORM_DEFS.map((d) => {
      const scope = (...values: string[]) => createHash('sha256').update(JSON.stringify([d.id, ...values])).digest('hex')
      // 旧版汽水网页占位账号不能代表扫码会话。
      const link = d.id === 'qishui' && !hasQishuiAccount(sessions) ? undefined : vault.get(d.id)
      /* 自建服务器没有 cookie，会话／地址／账号密码存在 servers.ts 里 */
      if (isServerPlatform(d.id)) {
        const srv = getServer(d.id)
        return {
          id: d.id,
          name: d.name,
          color: d.color,
          mark: d.mark,
          linked: Boolean(srv),
          favoriteScope: srv ? scope(srv.baseUrl, srv.username) : undefined,
          account: srv ? srv.username || '已配置' : '',
          detail: srv ? `${hostOf(srv.baseUrl)}${srv.checkedAt ? ' · 已验证' : ' · 未验证'}` : '',
          verified: Boolean(srv?.checkedAt),
          homeUrl: srv ? srv.baseUrl : d.homeUrl,
          methods: d.methods
        }
      }
      // 早期版本在平台未返回身份时也会保存「平台名 账号」。
      const placeholder = link?.account === `${d.name} 账号` || link?.account === '酷狗账号' || link?.account === '抖音账号'
      return {
        id: d.id,
        name: d.name,
        color: d.color,
        mark: d.mark,
        linked: Boolean(link),
        favoriteScope: link ? scope(link.account, String(link.since)) : undefined,
        verified: d.id === 'apple' ? appleVerified && Boolean(link) : Boolean(link) && !placeholder,
        account: link?.account ?? '',
        detail: link?.detail ?? '',
        avatar: link?.avatar,
        since: link?.since,
        homeUrl: d.homeUrl,
        methods: d.methods
      }
    })

  const broadcast = (): void => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('platforms:changed')
    }
  }

  ipcMain.handle('platforms:list', () => OK(views()))

  const spotify = new SpotifyPlayer(partitionOf('spotify'))
  app.once('before-quit', spotify.close)
  const mainSender = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => {
    const win = getWin()
    return win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame &&
      event.senderFrame === event.sender.mainFrame ? win : null
  }
  ipcMain.handle('platforms:spotify', async (event, action: string, page: SpotifyPage, query?: string, current?: boolean) => {
    const win = mainSender(event)
    if (!win) return FAIL('无法打开 Spotify')
    try {
      switch (action) {
        case 'prepare': await spotify.prepare(win); break
        case 'load': case 'reload': await spotify.load(win, page, query, action === 'reload'); break
        case 'browser': await spotify.browser(page, query, current === true); break
        case 'close': spotify.close(); break
        default: return FAIL('不支持的 Spotify 操作')
      }
      return OK(true)
    } catch { return FAIL('无法加载 Spotify 官方播放器，请检查网络或改用浏览器。') }
  })
  ipcMain.on('platforms:spotify-bounds', (event, bounds: PlayerRect | null) => {
    const win = mainSender(event)
    if (win) spotify.bounds(win, bounds)
  })

  // The official web player renders the account after page load. A record from a
  // previous run is not proof that the current Apple Music session is signed in.
  const appleChanged = (profile: import('./types').ProbeResult | null): void => {
    if (appleLoggingOut) return
    appleVerified = Boolean(profile)
    if (profile) vault.set('apple', profile)
    else vault.delete('apple')
    broadcast()
  }
  const apple = process.platform === 'win32'
    ? new AppleEmbedded(getWin, appleChanged)
    : new AppleMusicWindow(partitionOf('apple'), appleChanged)
  app.once('before-quit', () => apple.close())
  ipcMain.handle('platforms:apple-stop', event => {
    if (mainSender(event)) apple.stopPlayback()
  })
  ipcMain.on('platforms:apple-bounds', (event, area: AppleRect | null) => {
    if (mainSender(event) && apple instanceof AppleEmbedded) apple.bounds(area)
  })
  ipcMain.on('platforms:apple-command', (event, action: unknown) => {
    if (mainSender(event) && apple instanceof AppleEmbedded) apple.command(action)
  })
  ipcMain.handle('platforms:apple-play', (event, region, id, request, volume) => {
    if (!mainSender(event) || !(apple instanceof AppleEmbedded) || appleLoggingOut ||
        (region !== 'cn' && region !== 'tw') || typeof id !== 'string') return FAIL('无法启动内置播放')
    try { apple.play(region, id, request, volume); return OK(true) }
    catch { return FAIL('无法启动 Apple Music，请重试') }
  })
  ipcMain.handle('platforms:apple-lists', async (event, region, section, id: string) => {
    if (!mainSender(event) || (region !== 'cn' && region !== 'tw') || typeof id !== 'string' || id.length > 150)
      return FAIL('歌单参数无效')
    try {
      if (section === 'editorial') return id
        ? OK(await applePlaylistTracks(id,region)) : OK({playlists:await appleEditorial(region)})
      if (section !== 'personal' || !(apple instanceof AppleEmbedded) || appleLoggingOut) return FAIL('请在 Anc 内登录 Apple Music')
      return OK(await apple.library(region, id))
    } catch(e) { return libErr(e, '无法读取 Apple Music 歌单') }
  })
  ipcMain.handle('platforms:apple-open', (event, url?: string) => {
    if (!mainSender(event) || (url !== undefined && typeof url !== 'string')) return FAIL('请求无效')
    if (appleLoggingOut) return FAIL('正在退出 Apple Music，请稍后重试')
    try {
      apple.open(url)
      return OK(true)
    } catch { return FAIL('无法打开 Apple Music 网页播放器') }
  })

  ipcMain.handle('platforms:login', async (event, id: PlatformId) => {
    const def = DEF_BY_ID.get(id)
    if (!def || id === 'fnos' || !def.loginUrl) return FAIL('此音源不支持内嵌登录')
    if (isServerPlatform(id)) {
      return FAIL('自建服务器没有网页登录：在设置页「自建服务器」里填地址和账号密码')
    }
    try {
      if (id === 'apple') {
        if (appleLoggingOut) return FAIL('正在退出 Apple Music，请稍后重试')
        if (!mainSender(event)) return FAIL('请求无效')
        apple.open()
        return OK({ linked: appleVerified, message: '登录后会自动更新账号状态' })
      }
      const r = await webLogin(def, getWin(), Boolean(vault.get(id)))
      if (!r.linked) {
        const why =
          r.reason === 'timeout'
            ? '等了 8 分钟没等到登录完成，窗口已关闭'
            : r.reason === 'load-failed'
              ? '登录页打不开（网络或站方拦截）'
              : r.reason === 'unverified'
                ? '平台未确认账号，请检查网络或重新登录'
                : '登录窗口已关闭'
        return OK({ linked: false, reason: r.reason, message: why })
      }
      if (QR_PLATFORMS.includes(id)) forget(id)
      const link = vault.set(id, { account: r.account, detail: r.detail, avatar: r.avatar }, true)
      broadcast()
      return OK({ linked: true, account: link.account, detail: link.detail ?? '', since: link.since })
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '打开登录窗口失败')
    }
  })

  ipcMain.handle('platforms:qr-cancel', async (_e, id: PlatformId, token: string) => {
    if (id === 'qishui' && typeof token === 'string' && token) await qishui().cancel(token)
    return OK(true)
  })
  /** 扫码授权 */
  ipcMain.handle('platforms:qr-start', async (_e, id: PlatformId) => {
    if (!QR_PLATFORMS.includes(id)) return FAIL('这个平台没有扫码接口，请用官方登录窗')
    try {
      const r = await qrStart(id)
      return OK(r)
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '二维码没拿到')
    }
  })

  /** 扫码：轮询状态，成功即落库 */
  ipcMain.handle('platforms:qr-poll', async (_e, id: PlatformId, key: string) => {
    if (!QR_PLATFORMS.includes(id)) return FAIL('这个平台没有扫码接口')
    try {
      const st = await qrPoll(id, String(key ?? ''))
      if (st.state === 'ok') {
        const link = vault.set(id, {
          account: st.account || '已登录',
          detail: st.detail || '',
          avatar: st.avatar
        }, true)
        broadcast()
        return OK({ state: st.state, message: st.message, link })
      }
      return OK({ state: st.state, message: st.message })
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '查询扫码状态失败')
    }
  })

  ipcMain.handle('platforms:sync', async (event, id: PlatformId, region?: 'cn' | 'tw') => {
    const def = DEF_BY_ID.get(id)
    if (!def) return FAIL('未知平台')
    try {
      if (id === 'apple') {
        if (appleLoggingOut) return FAIL('正在退出 Apple Music，请稍后重试')
        if (!mainSender(event)) return FAIL('请求无效')
        const p = await (apple instanceof AppleEmbedded ? apple.verify(region) : apple.verify())
        if (!p || !appleVerified) return FAIL('暂未确认登录状态，请打开内置 Apple Music 查看。')
        return OK(vault.get('apple'))
      }
      if (isServerPlatform(id)) {
        const srv = getServer(id)
        if (!srv) return FAIL('还没配服务器地址')
        const t = await shTest(id)
        const current = getServer(id)
        if (!current || !sameAccount(srv, current)) return FAIL('配置已更改，请重新验证')
        patchServer(id, { checkedAt: Date.now() }, srv)
        const link = vault.set(id, {
          account: srv.username || t.name,
          detail: `${hostOf(srv.baseUrl)} · ${t.detail}`
        })
        broadcast()
        return OK(link)
      }
      if (id === 'qishui' || (QR_PLATFORMS.includes(id) && sessions.get(id))) {
        const p = await profileOf(id)
        if (!p) return FAIL('本机没有这个平台的凭据，先扫码登录')
        const link = vault.set(id, { account: p.account, detail: p.detail, avatar: p.avatar })
        broadcast()
        return OK(link)
      }
      const p = await probeLinked(def)
      if (!p) return FAIL('未能验证网页账号，请检查网络或重新登录')
      const link = vault.set(id, { account: p.account, detail: p.detail, avatar: p.avatar })
      broadcast()
      return OK(link)
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '同步失败')
    }
  })

  ipcMain.handle('platforms:logout', async (event, id: PlatformId) => {
    const def = DEF_BY_ID.get(id)
    if (!def) return FAIL('未知平台')
    if (id === 'apple' && appleLoggingOut) return FAIL('正在退出 Apple Music')
    try {
      if (id === 'apple') {
        if (!mainSender(event)) return FAIL('请求无效')
        appleLoggingOut = true
        if (apple instanceof AppleEmbedded) await apple.logout()
        else apple.close()
        appleVerified = false
      }
      cancelLogin(id)
      if (id === 'spotify') spotify.close()
      if (isServerPlatform(id)) clearServer(id)
      if (id === 'qishui') await qishui().logout()
      if (LYRIC_PLATFORMS.includes(id)) forget(id)
      await clearSession(id)
      vault.delete(id)
      broadcast()
      return OK(true)
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '退出登录失败')
    } finally {
      if (id === 'apple') appleLoggingOut = false
    }
  })

  /** 歌词：统一返回行级 + 逐字（KRC）模型，供全屏歌词引擎直接用 */
  ipcMain.handle('platforms:lyric', async (_e, id: PlatformId, query: string, trackId?: string) => {
    try {
      if (isServerPlatform(id) && trackId) return OK({ raw: await shLyrics(id, String(trackId)) })
      if (!LYRIC_PLATFORMS.includes(id)) return FAIL('没有原生歌词接口')
      return OK(await lyric(id, String(query ?? ''), trackId))
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '暂时无法获取歌词')
    }
  })

  /**
   * 在线歌词（v2.10.193，v2.10.195 起带磁盘缓存）
   *
   * 给「本地曲目」按歌名 + 歌手 + 时长去多源搜歌词。
   * 同一首第二次放（含重启后）直接命中磁盘缓存，不再打网络 —— 这是「在线歌词加载慢」的解法。
   * force=true 时跳过缓存强制重查（设置页「重新抓取」走这条）。
   */
  ipcMain.handle(
    'lyrics:online',
    async (_e, args: { title?: string; artist?: string; durationSec?: number; force?: boolean }) => {
      const title = String(args?.title ?? '').trim()
      const artist = String(args?.artist ?? '').trim()
      const durationSec = Number(args?.durationSec ?? 0) || 0
      const key = lyricCacheKey(title, artist, durationSec)
      /* 整句一上屏就安排后台补字级；词已经是字级就不用了 */
      const kickWord = (wordLevel: boolean): void => {
        if (wordLevel) return
        upgradeToWordLevel({ title, artist, durationSec, key, neteaseCookie: sessions.get('netease') ?? '' })
      }
      try {
        if (!args?.force) {
          const cached = lyricCache.get(key)
          if (cached && !cached.hit) return FAIL('三个在线源都没有匹配的歌词（来自本地歌词缓存，改词后可用「重新抓取」强查）')
          if (cached?.hit && usableOnlineLyric(cached.hit.raw, durationSec || cached.hit.durationSec || 0)) {
            kickWord(Boolean(cached.hit.wordLevel))
            return OK({ ...cached.hit, cached: true })
          }
        }
        /* v2.10.198 同键合并：
           预取（下一首）和真切歌会几乎同时发同一个请求，以前是各打一份，
           等于接口翻倍、两次都慢。现在同一首歌只跑一次，两边等同一个结果。 */
        let job = lyricInflight.get(key)
        if (!job) {
          job = searchOnlineLyric({
            title,
            artist,
            durationSec,
            neteaseCookie: sessions.get('netease') ?? ''
          })
            .then((result) => {
              // 超时与网络错误不能覆盖已有歌词，也不能阻止下次重新请求。
              if (result.hit || (!result.incomplete && !lyricCache.get(key)?.hit)) lyricCache.put(key, result.hit)
              return result
            })
            .finally(() => {
              lyricInflight.delete(key)
            })
          lyricInflight.set(key, job)
        }
        const { hit, incomplete } = await job
        if (!hit && incomplete) return FAIL('部分歌词源暂时不可用', -2)
        if (!hit) return FAIL('三个在线源都没有匹配的歌词')
        kickWord(Boolean(hit.wordLevel))
        return OK(hit)
      } catch (e) {
        return FAIL(e instanceof Error ? e.message : '在线歌词检索失败')
      }
    }
  )

  /** 歌词缓存统计：设置页「缓存」里显示条数与占用 */
  ipcMain.handle('lyrics:cache-stats', () => OK(lyricCache.stats()))

  /**
   * 歌曲自带的歌词（v2.10.200/201）：先读音频内嵌标签（FLAC 的 LYRICS / MP3 的 USLT），
   * 没有再找同目录同名的 .lrc / .txt / .krc。都没有才由渲染层去联网 —— 「自带优先」的落点。
   */
  ipcMain.handle('lyrics:sibling', (_e, args: { filePath?: string }) => {
    try {
      const hit = readOwnLyric(String(args?.filePath ?? ''))
      if (!hit) return FAIL('这首歌没有自带的歌词')
      return OK(hit)
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '读取自带歌词失败')
    }
  })

  /**
   * 字级歌词库（v2.11.12）：曲库里补到的「真逐字」歌词，存在 userData\wordlyrics 下。
   * 渲染层取词时排在自带词之后、在线之前 —— 命中就用，零网络、零延迟。
   */
  ipcMain.handle(
    'lyrics:wordbank',
    (_e, args: { title?: string; artist?: string; durationSec?: number }) => {
      try {
        const hit = readWordBank(
          String(args?.title ?? ''),
          String(args?.artist ?? ''),
          Number(args?.durationSec ?? 0) || 0
        )
        if (!hit) return FAIL('字级库里没有这首')
        return OK(hit)
      } catch (e) {
        return FAIL(e instanceof Error ? e.message : '读字级库失败')
      }
    }
  )

  ipcMain.handle('lyrics:wordbank-stats', () => OK(wordBankStats()))

  /** 清空歌词缓存：下次每首都会重新联网取一次 */
  ipcMain.handle('lyrics:cache-clear', () => {    try {
      return OK({ removed: lyricCache.clear() })
    } catch (e) {
      return FAIL(e instanceof Error ? e.message : '清理歌词缓存失败')
    }
  })

  ipcMain.handle('platforms:cancel', (_e, id: PlatformId) => OK(cancelLogin(id)))

  /* ------------------------------------------------------------------ *
   * 自建服务器配置通道（v2.10.194）
   * Navidrome / Emby / Jellyfin 需要地址 + 账号密码，
   * 这三个 handler 负责读写配置与连通验证。密码只在主进程里，界面只拿到「有没有」。
   * ------------------------------------------------------------------ */
  ipcMain.handle('platforms:server-get', (_e, id: PlatformId) => {
    if (!isServerPlatform(id)) return FAIL('不是自建服务器来源')
    return OK(viewOf(getServer(id)))
  })

  ipcMain.handle(
    'platforms:server-save',
    (_e, id: PlatformId, input: { baseUrl?: string; username?: string; password?: string }) => {
      if (!isServerPlatform(id)) return FAIL('不是自建服务器来源')
      const baseUrl = normBase(String(input?.baseUrl ?? ''))
      if (!baseUrl) return FAIL('请填写有效的 HTTP 或 HTTPS 服务器地址，账号密码需单独填写')
      const username = String(input?.username ?? '').trim()
      if (!username) return FAIL('请填写服务器账号')
      const prev = getServer(id)
      const typed = String(input?.password ?? '')
      const unchanged = prev && prev.baseUrl === baseUrl && prev.username === username
      if (!typed && prev?.password && !unchanged) return FAIL('地址或账号已变更，请重新输入密码')
      const password = typed || (unchanged ? prev.password : '')
      const saved = saveServer(id, { baseUrl, username, password })
      if (!saved) return FAIL('地址格式不对')
      vault.delete(id)
      broadcast()
      return OK(viewOf(saved))
    }
  )

  ipcMain.handle('platforms:server-test', async (_e, id: PlatformId) => {
    if (!isServerPlatform(id)) return FAIL('不是自建服务器来源')
    const srv = getServer(id)
    if (!srv) return FAIL('先把服务器地址和账号密码保存下来')
    try {
      const t = await shTest(id)
      const current = getServer(id)
      if (!current || !sameAccount(srv, current)) return FAIL('配置已更改，请重新验证')
      patchServer(id, { checkedAt: Date.now() }, srv)
      vault.set(id, {
        account: srv.username || t.name,
        detail: `${hostOf(srv.baseUrl)} · ${t.detail}`
      })
      broadcast()
      return OK({ name: t.name, detail: t.detail })
    } catch (e) {
      patchServer(id, { checkedAt: undefined }, srv)
      broadcast()
      return FAIL(e instanceof Error ? e.message : '连接失败')
    }
  })

  ipcMain.handle('platforms:server-clear', (_e, id: PlatformId) => {
    if (!isServerPlatform(id)) return FAIL('不是自建服务器来源')
    clearServer(id)
    vault.delete(id)
    broadcast()
    return OK(true)
  })

  /* ------------------------------------------------------------------ *
   * 曲库通道（v2.10.137）：设置里选定哪个平台，主界面的歌曲/专辑/歌单/搜索
   * 就走这一层取该平台的真实数据。cookie 从加密仓库取，没有也能用匿名接口。
   * ------------------------------------------------------------------ */
  const libErr = (e: unknown, fallback: string): Reply<never> =>
    FAIL(e instanceof Error ? e.message : fallback, -2)

  const qqLikes = () => {
    const account = vault.get('qq')
    if (!account) throw new Error('请先登录 QQ 音乐')
    const session = sessionOf('qq')
    return qqFavoritesClient((url,init) => session.fetch(url,{...init,credentials:'include',redirect:'error'}),
      () => vault.get('qq') === account)
  }
  const kgLikes = () => {
    const cookie = sessions.get('kugou')
    const account = vault.get('kugou')
    if (!account || !cookie) throw new Error('同步酷狗喜欢需要使用酷狗扫码登录')
    return kugouFavoritesClient(cookie,() => vault.get('kugou') === account && sessions.get('kugou') === cookie)
  }
  const changing = new Set<string>()
  ipcMain.handle('platforms:set-favorite', async (event, id: PlatformId, trackId: string, liked: boolean, scope: string,
    metadata?: {title?:string;albumId?:string}) => {
    if (!mainSender(event) || typeof trackId !== 'string' || !trackId.trim() || trackId.length > 512 ||
        /[\u0000-\u001f]/.test(trackId) || ['.', '..'].includes(trackId) || typeof liked !== 'boolean' ||
        !DEF_BY_ID.has(id) || !scope) return FAIL('无效的收藏操作')
    const current = () => views().find(v => v.id === id)?.favoriteScope === scope
    if (!current()) return FAIL('账号已切换，请刷新后再收藏')
    const key = id === 'kugou' ? id : id + ':' + trackId
    if (changing.has(key)) return FAIL('上一条收藏操作正在同步')
    changing.add(key)
    try {
      if (id === 'qishui') await qishui().setFavorite(trackId, liked)
      else if (id === 'qq') await qqLikes().set(trackId,liked)
      else if (id === 'kugou') await kgLikes().set(trackId,liked,metadata)
      else if (id === 'netease') {
        const cookie = sessions.get(id)
        await netSetFavorite(trackId, liked, cookie, cookie ? undefined : (url, init) =>
          sessionOf(id).fetch(url, { ...init, credentials: 'include', redirect: 'error' }),
          () => current() && cookie === sessions.get(id))
      } else if (isServerPlatform(id)) await shSetFavorite(id, trackId, liked)
      else return FAIL('请在该平台的官方播放器中管理喜欢的歌曲')
      if (!current()) return FAIL('账号状态已变更，请重新读取收藏')
      return OK({ id: trackId, liked })
    } catch (error) { return libErr(error, '平台未确认同步，请刷新后重试') }
    finally { changing.delete(key) }
  })

  ipcMain.handle('platforms:favorites', async (event, id: PlatformId, offset: number = 0) => {
    if (event.sender !== getWin()?.webContents || !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        !DEF_BY_ID.has(id) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) return FAIL('收藏请求无效')
    const account = vault.get(id)
    const server = isServerPlatform(id) ? getServer(id) : undefined
    try {
      if (id === 'qishui') return OK(await qishui().favorites(offset))
      if (id === 'qq') return OK(await qqLikes().list(offset))
      if (id === 'kugou') return OK(await kgLikes().list(offset))
      if (isServerPlatform(id)) {
        const data = await shFavorites(id, offset)
        const now = getServer(id)
        if (!server || !now || server.baseUrl !== now.baseUrl || server.username !== now.username) return FAIL('服务器账号已切换')
        return OK(data)
      }
      if (id === 'netease') {
        const cookie = sessions.get(id)
        const web = !cookie && account ? sessionOf(id) : null
        const data = await netFavorites(cookie, web ? (url, init) =>
          web.fetch(url, { ...init, credentials: 'include', redirect: 'error' }) : undefined, offset)
        if (account !== vault.get(id) || sessions.get(id) !== cookie) return FAIL('网易云账号已切换')
        return OK(data)
      }
      return FAIL('当前音源可在官方播放器中查看收藏')
    } catch (e) { return libErr(e, '无法读取平台收藏') }
  })

  ipcMain.handle('platforms:lib-search', async (_e, id: PlatformId, kw: string, region?: 'cn' | 'tw') => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的曲库接口还没接')
    try {
      return OK(await libSearch(id, String(kw ?? ''), sessions.get(id) ?? '', region))
    } catch (e) {
      return libErr(e, '搜索失败')
    }
  })

  ipcMain.handle('platforms:server-catalog', async (event, id: string, kind: unknown) => {
    if (!mainSender(event) || !isServerPlatform(id) ||
      (kind !== 'songs' && kind !== 'albums' && kind !== 'playlists')) return FAIL('曲库参数无效')
    try { return OK(await shCatalog(id, kind)) }
    catch (error) { return libErr(error, '读取个人曲库失败') }
  })
  ipcMain.handle('platforms:lib-home', async (_e, id: PlatformId, region?: 'cn' | 'tw', part?: 'songs' | 'albums') => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的曲库接口还没接')
    try {
      return OK(await libHome(id, sessions.get(id) ?? '', region, part))
    } catch (e) {
      return libErr(e, '取首页失败')
    }
  })
  ipcMain.handle('platforms:qishui-radio', async (_e, station: unknown) => {
    try { return OK(await qishui().radio(station)) }
    catch (e) { return libErr(e, '获取汽水推荐失败') }
  })
  ipcMain.handle('platforms:lib-artist', async (_e, id: PlatformId, artistId: string) => {
    if (id !== 'qishui') return FAIL('音源暂未提供歌手页')
    try { return OK(await qishui().artist(String(artistId ?? ''))) }
    catch (e) { return libErr(e, '读取歌手失败') }
  })

  ipcMain.handle('platforms:lib-playlist-tracks', async (_e, id: PlatformId, pid: string) => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的歌单接口还没接')
    try {
      return OK(await libPlaylistTracks(id, String(pid ?? ''), sessions.get(id) ?? ''))
    } catch (e) {
      return libErr(e, '取歌单曲目失败')
    }
  })

  ipcMain.handle('platforms:lib-album-tracks', async (_e, id: PlatformId, aid: string, region?: 'cn' | 'tw') => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的专辑接口还没接')
    try {
      return OK(await libAlbumTracks(id, String(aid ?? ''), sessions.get(id) ?? '', region))
    } catch (e) {
      return libErr(e, '取专辑曲目失败')
    }
  })

  ipcMain.handle('platforms:lib-playlist-meta', async (_e, id: PlatformId, pid: string) => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的歌单接口还没接')
    try {
      return OK(await libPlaylistMeta(id, String(pid ?? ''), sessions.get(id) ?? ''))
    } catch (e) {
      return libErr(e, '取歌单详情失败')
    }
  })

  ipcMain.handle('platforms:lib-album-meta', async (_e, id: PlatformId, aid: string, region?: 'cn' | 'tw') => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台的专辑接口还没接')
    try {
      return OK(await libAlbumMeta(id, String(aid ?? ''), sessions.get(id) ?? '', region))
    } catch (e) {
      return libErr(e, '取专辑详情失败')
    }
  })

  ipcMain.handle('platforms:lib-stream', async (event, id: PlatformId, trackId: string, requestId: number) => {
    if (!LIBRARY_PLATFORMS.includes(id)) return FAIL('这个平台还不支持在线播放')
    try {
      // 网页登录沿用平台自己的分区，只向该平台的播放接口发请求。扫码凭据始终留在主进程。
      const cookie = LYRIC_PLATFORMS.includes(id) ? sessions.get(id) : ''
      const web = id !== 'qishui' && !cookie && vault.get(id) && LYRIC_PLATFORMS.includes(id) ? sessionOf(id) : null
      const stream = await libStream(id, String(trackId ?? ''), cookie,
        web ? (url, init) => web.fetch(url, { ...init, credentials: 'include', redirect: 'error' }) : undefined)
      if (Number.isSafeInteger(requestId) && stream.url) {
        const sender = event.sender
        observeAudio(stream.url, spec => {
          if (!sender.isDestroyed()) sender.send('platforms:audio-spec', requestId, spec)
        })
      }
      return OK(stream)
    } catch (e) {
      return libErr(e, '取播放地址失败')
    }
  })
}
