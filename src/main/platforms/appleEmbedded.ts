import { app, type BrowserWindow } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { libraryId, readAppleLibrary, readAppleTrack, type AppleLibrary } from './appleLibrary'
import { applePlayerTarget } from './appleAccount'
import { appleBounds, appleSignals, type AppleSignal, type ApplePanelEvent, type AppleRect } from '../../shared/applePanel'
import type { ProbeResult } from './types'

type Helper = ChildProcessWithoutNullStreams
type Profile = ProbeResult | null
const account = { account: 'Apple Music 用户', detail: 'Apple Music · Anc 内已登录' }

/** Owns a single child HWND inside the actual Anc window. The isolated WebView2
 * profile handles Apple sign-in. Only public navigation and status flags cross
 * the private stdio pipe, never an access token, media resource or password. */
export class AppleEmbedded {
  private readonly getWindow: () => BrowserWindow | null
  private readonly changed: (profile: Profile) => void
  private owner?: BrowserWindow
  private proc?: Helper
  private active = false
  private area: AppleRect | null = null
  private track = 0
  private watchdog?: ReturnType<typeof setTimeout>
  private nextListing = 0
  private listing?: { request:number; key:string; job:Promise<AppleLibrary>; finish:(result?:string)=>void }
  private listSerial = 0
  private detach?: () => void
  private verified?: { job: Promise<Profile>; finish: (v: Profile) => void }
  private clear?: (ok: boolean) => void

  constructor(getWindow: () => BrowserWindow | null, changed: (profile: Profile) => void) {
    this.getWindow = getWindow
    this.changed = changed
  }

  private notify(event: ApplePanelEvent): void {
    const win = this.owner
    if (this.active && win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send('platforms:apple-state', event)
  }

  private send(cmd: string): void {
    if (this.proc?.stdin.writable) this.proc.stdin.write(cmd + '\n')
  }

  private watch(): void {
    clearTimeout(this.watchdog)
    const proc = this.proc
    this.watchdog = setTimeout(() => {
      if (this.proc !== proc || !this.active || this.clear) return
      this.notify(this.track ? {request:this.track,state:'failed'} : 'navigation-error')
      this.release()
    }, 25000)
  }

  private ensure(): void {
    const owner = this.getWindow()
    if (!owner || owner.isDestroyed()) throw new Error('主窗口不可用')
    if (this.proc && this.owner === owner) return
    this.close()
    const root = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'build')
    const handle = owner.getNativeWindowHandle().readBigUInt64LE(0).toString()
    const proc = spawn(join(root, 'apple-player', 'AncApple.exe'), [
      handle, join(app.getPath('userData'), 'apple-webview')
    ], { windowsHide: true, stdio: 'pipe' })
    this.proc = proc
    this.owner = owner
    proc.stderr.resume()
    const fail = (message: AppleSignal = 'startup-error') => {
      if (this.proc !== proc) return
      this.notify(this.track ? {request:this.track,state:'failed'} : message)
      this.release()
    }
    const startup = setTimeout(() => fail(), 30000)
    const layout = () => this.send('layout')
    const close = () => this.close()
    owner.on('move', layout)
    owner.on('resize', layout)
    owner.once('closed', close)
    const contents = owner.webContents
    contents.once('did-start-loading', close)
    contents.once('render-process-gone', close)
    const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity })
    this.detach = () => {
      clearTimeout(startup)
      lines.close()
      owner.off('move', layout)
      owner.off('resize', layout)
      owner.off('closed', close)
      contents.off('did-start-loading', close)
      contents.off('render-process-gone', close)
    }
    proc.once('error', () => fail())
    proc.once('exit', () => fail())
    proc.stdin.on('error', () => fail())
    lines.on('line', raw => {
      if (this.proc !== proc) return
      if (raw.startsWith('library ')) {
        const end = raw.indexOf(' ', 8)
        if (this.listing && end > 8 && raw.slice(8,end) === String(this.listing.request))
          this.listing.finish(raw.slice(end+1))
        return
      }
      if (raw.startsWith('track ')) {
        const event = readAppleTrack(raw, this.track)
        if (event && !this.clear) {
          clearTimeout(this.watchdog)
          this.notify(event)
        }
        return
      }
      if (!appleSignals.includes(raw as AppleSignal)) return
      const flag = raw as AppleSignal
      if (flag === 'ready') {
        clearTimeout(startup)
        if (this.active && this.area && !this.track) this.send(appleBounds(this.area))
      }
      if (flag === 'no-runtime' || flag === 'startup-error') return fail(flag)
      if (flag === 'cleared' || flag === 'clear-error') {
        this.clear?.(flag === 'cleared')
        return
      }
      if (this.clear) return
      if (this.track && flag === 'navigation-error') {
        clearTimeout(this.watchdog)
        this.notify({request:this.track,state:'failed'})
      }
      if (!this.track) {
        if (this.active && flag === 'loading') this.watch()
        if (flag === 'loaded' || flag === 'navigation-error') clearTimeout(this.watchdog)
        this.notify(flag)
      }
      if (flag === 'signed-in' || flag === 'signed-out') {
        const profile = flag === 'signed-in' ? account : null
        // Hidden song pages can still be hydrating their guest controls.
        // Never unlink a verified account on this signal alone.
        if (profile || !this.track) this.changed(profile)
        this.verified?.finish(profile)
      } else if (flag === 'navigation-error') this.verified?.finish(null)
    })
  }

  // User-selected songs stay inside the official player. Never forward arbitrary commands.
  play(region: 'cn'|'tw', id: string, request: number, volume: number): void {
    if (!/^[1-9]\d{0,18}$/.test(id) || !Number.isSafeInteger(request) || request <= 0 ||
        !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error('歌曲参数无效')
    this.ensure()
    this.track = request
    this.active = true
    this.area = null
    this.watch()
    this.send('hide')
    this.send('song ' + request + ' ' + (region === 'tw' ? 'tw' : 'cn') + ' ' + id + ' ' + Math.round(volume*1000))
  }

  async library(region:'cn'|'tw', id:string): Promise<AppleLibrary> {
    if (id && !libraryId.test(id)) throw new Error('歌单编号无效')
    const key = region + ':' + id
    const serial = this.listSerial
    while (this.listing) {
      if (this.listing.key === key) return this.listing.job
      await this.listing.job.catch(()=>{})
      if (serial !== this.listSerial) throw new Error('歌单请求已取消')
    }
    if (this.clear) throw new Error('正在退出 Apple Music')
    this.ensure()
    let resolve!: (data:AppleLibrary)=>void, reject!: (error:Error)=>void
    const job = new Promise<AppleLibrary>((ok,fail)=>{resolve=ok;reject=fail})
    const finish = (result?:string) => {
      if (this.listing?.job !== job) return
      this.listing = undefined
      clearTimeout(timer)
      try {
        if (!result) throw new Error('个人歌单读取超时或中断')
        resolve(readAppleLibrary(result,id))
      } catch(e) { reject(e instanceof Error ? e : new Error('个人歌单读取失败')) }
      if (!this.active && !this.clear && !this.verified && this.proc && serial === this.listSerial) this.release()
    }
    // Allow the helper's 30s startup and 16s library read. A late result
    // must never be consumed by a newer request on the same player.
    const timer = setTimeout(()=>finish(),48000)
    const request = ++this.nextListing
    this.listing = {request,key,job,finish}
    this.send('library ' + request + ' ' + (region === 'tw' ? 'tw' : 'cn') + (id ? ' '+id : ''))
    return job
  }

  open(raw?: string): void {
    const target = applePlayerTarget(raw)
    this.ensure()
    this.track = 0
    this.active = true
    this.watch()
    this.notify('open')
    this.send('open ' + target)
    this.send('check')
  }

  bounds(area: AppleRect | null): void {
    this.area = area
    if (this.active && !this.clear && !this.track) this.send(appleBounds(area))
  }

  command(action: unknown): void {
    if (!this.active || this.clear) return
    if (this.track && action && typeof action === 'object') {
      if ('seek' in action && typeof action.seek === 'number' && Number.isFinite(action.seek) && action.seek >= 0 && action.seek <= 86400)
        this.send('seek ' + Math.round(action.seek*1000))
      if ('volume' in action && typeof action.volume === 'number' && Number.isFinite(action.volume) && action.volume >= 0 && action.volume <= 1)
        this.send('volume ' + Math.round(action.volume*1000))
      return
    }
    if (action === 'back' || action === 'reload' || action === 'pause' || action === 'resume') this.send(action)
  }

  verify(region: 'cn' | 'tw' = 'cn'): Promise<Profile> {
    if (this.verified) return this.verified.job
    this.ensure()
    let resolve!: (v: Profile) => void
    const job = new Promise<Profile>(r => { resolve = r })
    const finish = (v: Profile) => {
      if (this.verified?.job !== job) return
      clearTimeout(timer)
      this.verified = undefined
      resolve(v)
      if (!this.active && !this.clear && !this.listing && this.proc) this.release()
    }
    const timer = setTimeout(() => finish(null), 18000)
    this.verified = { job, finish }
    if (!this.active) this.send('open https://music.apple.com/' + (region === 'tw' ? 'tw' : 'cn') + '/library/songs')
    this.send('check')
    return job
  }

  async logout(): Promise<void> {
    this.ensure()
    ++this.listSerial
    this.listing?.finish()
    this.notify('closed')
    const cleared = await new Promise<boolean>(resolve => {
      const timeout = setTimeout(() => this.clear?.(false), 20000)
      this.clear = ok => {
        clearTimeout(timeout)
        this.clear = undefined
        resolve(ok)
      }
      this.send('clear')
    })
    this.release()
    if (!cleared) throw new Error('未能清除 Apple Music 登录，请稍后重试。')
  }

  private release(): void {
    const proc = this.proc
    this.proc = undefined
    this.track = 0
    clearTimeout(this.watchdog)
    this.listing?.finish()
    this.active = false
    this.owner = undefined
    this.detach?.()
    this.detach = undefined
    this.verified?.finish(null)
    this.clear?.(false)
    if (!proc || proc.exitCode !== null) return
    if (proc.stdin.writable) proc.stdin.end('close\n')
    const timer = setTimeout(() => {
      if (proc.exitCode === null && !proc.killed) proc.kill()
    }, 2500)
    timer.unref()
    proc.once('exit', () => clearTimeout(timer))
  }

  close(): void {
    ++this.listSerial
    this.notify('closed')
    this.release()
  }
  stopPlayback(): void {
    if (this.active && !this.clear) this.close()
  }
}
