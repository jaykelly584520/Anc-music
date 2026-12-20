import { app, type BrowserWindow } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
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
      this.notify(message)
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
      if (this.proc !== proc || !appleSignals.includes(raw as AppleSignal)) return
      const flag = raw as AppleSignal
      if (flag === 'ready') clearTimeout(startup)
      if (flag === 'no-runtime' || flag === 'startup-error') return fail(flag)
      if (flag === 'cleared' || flag === 'clear-error') {
        this.clear?.(flag === 'cleared')
        return
      }
      if (this.clear) return
      this.notify(flag)
      if (flag === 'signed-in' || flag === 'signed-out') {
        const profile = flag === 'signed-in' ? account : null
        this.changed(profile)
        this.verified?.finish(profile)
      } else if (flag === 'navigation-error') this.verified?.finish(null)
    })
  }

  open(raw?: string): void {
    const target = applePlayerTarget(raw)
    this.ensure()
    this.active = true
    this.notify('open')
    this.send('open ' + target)
    this.send('check')
  }

  bounds(area: AppleRect | null): void {
    if (this.active && !this.clear) this.send(appleBounds(area))
  }

  command(action: unknown): void {
    if (!this.active || this.clear) return
    if (action === 'back' || action === 'reload' || action === 'pause' || action === 'resume') this.send(action)
  }

  verify(): Promise<Profile> {
    if (this.verified) return this.verified.job
    this.ensure()
    let resolve!: (v: Profile) => void
    const job = new Promise<Profile>(r => { resolve = r })
    const finish = (v: Profile) => {
      if (this.verified?.job !== job) return
      clearTimeout(timer)
      this.verified = undefined
      resolve(v)
      if (!this.active && !this.clear && this.proc) this.release()
    }
    const timer = setTimeout(() => finish(null), 18000)
    this.verified = { job, finish }
    if (!this.active) this.send('open ' + applePlayerTarget())
    this.send('check')
    return job
  }

  async logout(): Promise<void> {
    this.ensure()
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
    this.notify('closed')
    this.release()
  }
  stopPlayback(): void {
    if (this.active && !this.clear) this.close()
  }
}
