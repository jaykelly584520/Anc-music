import { BrowserWindow } from 'electron'
import type { ProbeResult } from './types'
import { UA } from './types'
import { appleAccount, applePlayerTarget, appleSidebarScript, isAppleMusicPage, isApplePersonalResponse, type AppleSidebar } from './appleAccount'

type Result = ProbeResult | null

/** One Apple Music window and one persistent partition for login, verification and web playback. */
export class AppleMusicWindow {
  private win?: BrowserWindow
  private refresh?: () => void
  private wait?: { promise: Promise<Result>; finish: (profile: Result) => void }
  private readonly partition: string
  private readonly changed: (profile: Result) => void

  constructor(partition: string, changed: (profile: Result) => void) {
    this.partition = partition
    this.changed = changed
  }

  open(raw?: string): void {
    const url = applePlayerTarget(raw)
    const win = this.win
    if (!win || win.isDestroyed()) {
      this.create(true, url)
      return
    }
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) {
      win.webContents.setAudioMuted(false)
      win.show()
    }
    win.focus()
    if (raw && win.webContents.getURL() !== url) void win.loadURL(url).catch(() => {})
    else this.refresh?.()
  }

  verify(): Promise<Result> {
    if (this.wait) return this.wait.promise
    const win = this.win && !this.win.isDestroyed() ? this.win : this.create(false, applePlayerTarget())
    let resolve!: (value: Result) => void
    const promise = new Promise<Result>(r => { resolve = r })
    const finish = (profile: Result): void => {
      if (this.wait?.promise !== promise) return
      this.wait = undefined
      clearTimeout(timer)
      resolve(profile)
      // If the user opened the player while verification was running, keep it open.
      if (!win.isDestroyed() && !win.isVisible()) win.destroy()
    }
    const timer = setTimeout(() => finish(null), 25000)
    this.wait = { promise, finish }
    this.refresh?.()
    return promise
  }

  close(): void {
    const win = this.win
    this.wait?.finish(null)
    if (win && !win.isDestroyed()) win.destroy()
  }

  // 只关闭正在出声或播放媒体的官方网页，登录窗口和持久登录会话都保留。
  stopPlayback(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !win.isVisible()) return
    const wc = win.webContents
    if (!wc.isDestroyed() && isAppleMusicPage(wc.getURL()) &&
        (this.playing || wc.isCurrentlyAudible())) this.close()
  }

  private playing = false

  private create(visible: boolean, url: string): BrowserWindow {
    const win = new BrowserWindow({
      width: 1080, height: 800, minWidth: 720, minHeight: 560,
      title: 'Apple Music · 网页播放器', show: visible, autoHideMenuBar: true,
      backgroundColor: '#17171c',
      webPreferences: {
        partition: this.partition, contextIsolation: true, nodeIntegration: false,
        sandbox: true, spellcheck: false, autoplayPolicy: 'user-gesture-required'
      }
    })
    this.win = win
    const wc = win.webContents
    this.playing = false
    wc.on('media-started-playing', () => { if (this.win === win) this.playing = true })
    wc.on('media-paused', () => { if (this.win === win) this.playing = false })
    wc.setUserAgent(UA)
    if (!visible) wc.setAudioMuted(true)
    const live = (): boolean => this.win === win && !win.isDestroyed() && !wc.isDestroyed()
    let personal = false
    let account = ''
    let signedOut = 0
    let revision = 0
    let checking = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (delay: number): void => {
      if (!live()) return
      clearTimeout(timer)
      timer = setTimeout(check, delay)
    }
    const check = async (): Promise<void> => {
      if (!live() || checking) return
      if (!isAppleMusicPage(wc.getURL())) return
      const before = revision
      checking = true
      try {
        const state: AppleSidebar = await wc.executeJavaScriptInIsolatedWorld(1101, [{ code: appleSidebarScript }])
        if (!live() || revision !== before || !isAppleMusicPage(wc.getURL()) || !state) return
        const profile = appleAccount(state, personal)
        if (profile) {
          signedOut = 0
          // Keep the name while navigating between views where the sidebar is temporarily collapsed.
          if (account && profile.account === 'Apple Music 网页用户') profile.account = account
          if (account !== profile.account) this.changed(profile)
          account = profile.account
          this.wait?.finish(profile)
        } else if (state.signIn && !state.library && ++signedOut >= 3) {
          if (account || this.wait) this.changed(null)
          account = ''
          personal = false
          this.wait?.finish(null)
        } else if (!state.signIn || state.library) signedOut = 0
      } catch {
        // A navigation can invalidate the old document between the checks.
      } finally {
        checking = false
        if (live()) schedule(account && !this.wait ? 5500 : 1100)
      }
    }
    this.refresh = () => schedule(0)
    // This partition is dedicated to Apple. No request headers or content leave the web player.
    const requests = wc.session.webRequest
    requests.onCompleted({ urls: [
      'https://api.music.apple.com/v1/me/*', 'https://amp-api.music.apple.com/v1/me/*',
      'https://amp-api.music.apple.com.cn/v1/me/*'
    ] }, d => {
      if (!live() || !isAppleMusicPage(wc.getURL()) || !isApplePersonalResponse(d, wc.id)) return
      personal = true
      schedule(300)
    })
    wc.on('did-navigate', () => {
      revision++
      personal = false
      signedOut = 0
    })
    wc.on('dom-ready', () => schedule(300))
    wc.on('did-finish-load', () => schedule(300))
    wc.on('did-navigate-in-page', () => schedule(300))
    wc.setWindowOpenHandler(({ url: next }) => {
      // Sign-in popups stay in this partition. Do not silently open third-party sites.
      try {
        const u = new URL(next)
        if (live() && u.protocol === 'https:' && (u.hostname === 'apple.com' || u.hostname.endsWith('.apple.com'))) {
          void win.loadURL(next).catch(() => {})
        }
      } catch { /* ignore unsupported links */ }
      return { action: 'deny' }
    })
    win.once('closed', () => {
      clearTimeout(timer)
      if (this.win !== win) return
      this.win = undefined
      this.refresh = undefined
      requests.onCompleted(null)
      this.wait?.finish(null)
    })
    void win.loadURL(url).catch(error => {
      if (live() && error?.code !== 'ERR_ABORTED') this.wait?.finish(null)
    })
    return win
  }
}
