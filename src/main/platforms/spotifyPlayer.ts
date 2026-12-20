import { WebContentsView, shell, type BrowserWindow } from 'electron'
import { spotifyTarget, spotifyItem, spotifyBounds, spotifyNavigation, type PlayerRect, type SpotifyPage } from '../../shared/spotify'

/** 只挂载官方播放器。无 preload、无页面脚本注入、无音频转发。 */
export class SpotifyPlayer {
  private view?: WebContentsView
  private owner?: BrowserWindow
  private nextPage = ''
  private job?: Promise<void>
  private idle?: ReturnType<typeof setTimeout>
  private epoch = 0
  private readonly partition: string
  constructor(partition: string) { this.partition = partition }

  private create(owner: BrowserWindow): WebContentsView {
    if (this.owner === owner && this.view && !this.view.webContents.isDestroyed()) return this.view
    this.close()
    const view = new WebContentsView({ webPreferences: {
      partition: this.partition, contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'user-gesture-required', spellcheck: false, webSecurity: true, webviewTag: false
    } })
    this.view = view
    this.owner = owner
    view.setVisible(false)
    view.setBackgroundColor('#121212')
    owner.contentView.addChildView(view)
    owner.once('closed', this.close)
    owner.webContents.once('render-process-gone', this.close)
    owner.webContents.once('did-start-loading', this.close)
    const wc = view.webContents
    wc.setAudioMuted(true)
    wc.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    wc.session.setPermissionCheckHandler(() => false)
    wc.on('will-navigate', (e,url) => { if (!spotifyNavigation(url)) e.preventDefault() })
    wc.on('will-redirect', (e,url,_inPage,main) => { if (main && !spotifyNavigation(url)) e.preventDefault() })
    wc.setWindowOpenHandler(({ url }) => {
      if (spotifyNavigation(url) && !wc.isDestroyed()) void wc.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    wc.on('render-process-gone', () => {
      if (this.view !== view) return
      this.close()
      if (!owner.isDestroyed()) owner.webContents.send('platforms:spotify-failed')
    })
    return view
  }
  async load(owner: BrowserWindow, page: SpotifyPage, query?: string, reload = false): Promise<void> {
    const target = spotifyTarget(page, query)
    const view = this.create(owner)
    const wc = view.webContents
    if (!reload && this.nextPage === target && this.job) return this.job
    if (!reload && this.nextPage === target && spotifyNavigation(wc.getURL())) return
    if (target === wc.getURL() && !reload) { this.nextPage = target; return }
    const revision = ++this.epoch
    this.nextPage = target
    const task = (async () => {
      let ready!: () => void
      const documentLoaded = new Promise<void>(resolve => { ready = resolve })
      let status = 0
      const check = (_event: unknown, _url: string, code: number) => { status = code }
      wc.on('did-navigate',check)
      wc.once('dom-ready',ready)
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        // 首屏 DOM 可用后，封面或其他外部资源较慢不能触发 stop() 中断整个播放器。
        await Promise.race([documentLoaded, wc.loadURL(target), new Promise<never>((_,reject) => {
          timer = setTimeout(() => {
            if (this.epoch === revision && !wc.isDestroyed()) wc.stop()
            reject(Error())
          },45000)
        })])
        if (this.epoch !== revision || wc.isDestroyed() || status < 200 || status >= 400 || !spotifyNavigation(wc.getURL())) throw Error()
      } catch {
        if (this.epoch === revision) this.nextPage = ''
        throw new Error('无法加载 Spotify 官方播放器，请检查网络或改用浏览器。')
      } finally {
        clearTimeout(timer)
        if (!wc.isDestroyed()) {
          wc.off('did-navigate',check)
          wc.off('dom-ready',ready)
        }
        if (this.epoch === revision) this.job = undefined
      }
    })()
    this.job = task
    return task
  }
  /** 切换前先加载真实页面。取消切换时不保留后台播放器。 */
  async prepare(owner: BrowserWindow): Promise<void> {
    if (this.view && this.nextPage && !this.view.webContents.isDestroyed() && !this.job) return
    try { await this.load(owner,'home') }
    catch (e) { if (!this.nextPage) this.close(); throw e }
    if (this.view && !this.view.getVisible()) {
      clearTimeout(this.idle)
      this.idle = setTimeout(() => this.close(), 60_000)
    }
  }
  bounds(owner: BrowserWindow, rect: PlayerRect | null): void {
    const view = this.view
    if (this.owner !== owner || !view || view.webContents.isDestroyed()) return
    const [w,h] = owner.getContentSize()
    const bounds = rect && spotifyBounds(rect, owner.webContents.getZoomFactor(), w,h)
    if (!bounds) {
      view.setVisible(false)
      view.webContents.setAudioMuted(true)
      return
    }
    clearTimeout(this.idle)
    view.setBounds(bounds)
    view.webContents.setZoomFactor(Math.max(.67,Math.min(1, bounds.width / 980)))
    view.setVisible(true)
    view.webContents.setAudioMuted(false)
  }
  async browser(page: SpotifyPage, query?: string, current = false): Promise<void> {
    const wc = this.view?.webContents
    const item = current && wc && !wc.isDestroyed() ? spotifyItem(wc.getURL()) : undefined
    await shell.openExternal(item || spotifyTarget(page,query))
  }
  close = (): void => {
    const view = this.view
    const owner = this.owner
    this.epoch++
    clearTimeout(this.idle)
    this.nextPage = ''
    this.job = undefined
    this.view = undefined
    this.owner = undefined
    if (owner && !owner.isDestroyed()) {
      owner.off('closed',this.close)
      owner.webContents.off('render-process-gone',this.close)
      owner.webContents.off('did-start-loading',this.close)
      if (view) owner.contentView.removeChildView(view)
    }
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.setAudioMuted(true)
      view.webContents.close({waitForBeforeUnload:false})
    }
  }
}
