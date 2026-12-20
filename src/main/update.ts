import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { UpdateView, UpdateAction } from '../shared/updates'
import { checkBinary, compareVersion, downloadBinary, fetchRelease, parseRelease, releaseName, UpdateFailure, type Channel, type Release } from './updateFeed'
import { writeAtomic } from './writeAtomic'

export interface UpdateHost {
  channel: Channel
  current: string
  directory: string
  notify: (state: UpdateView) => void
  launch: (file: string, restart: boolean) => Promise<void>
  fetcher?: typeof fetch
}

function describe(error: unknown): string {
  if (error instanceof UpdateFailure) {
    switch (error.code) {
      case 'signature': case 'manifest': case 'redirect': case 'channel':
        return '无法验证版本来源，已停止更新。'
      case 'hash': case 'size':
        return '下载的文件不完整或校验未通过，请重新下载。'
      case 'install':
        return '暂时无法启动更新，请稍后重试。'
    }
  }
  if (['ENOSPC','EACCES','EPERM','EISDIR','EROFS'].includes((error as NodeJS.ErrnoException)?.code ?? '')) {
    return '更新文件无法保存，请检查磁盘空间和目录权限。'
  }
  return '连接更新服务失败，请检查网络后重试。'
}

function read(file: string): string {
  try {
    if (existsSync(file) && statSync(file).size <= 32768) return readFileSync(file, 'utf8')
  } catch { /* 尚无可用的更新记录 */ }
  return ''
}

/** 所有路径、签名和安装决定都留在主进程。界面只能请求预定义动作。 */
export class Updater {
  private host: UpdateHost
  private state: UpdateView
  private manifest = ''
  private controller?: AbortController
  private highWater = 0
  private latestCore = ''
  private launching = false

  constructor(host: UpdateHost) {
    this.host = host
    this.latestCore = host.current
    this.state = { current: host.current, status: 'idle', auto: read(this.file('automatic')) === 'on' }
    // 热更新只在匹配的核心版本中生效。恢复内置外观后不再自动建议相同修订。
    const skipped = read(this.file('reverted'))
    for (const name of ['reverted', 'appearance']) {
      try {
        const raw = name === 'reverted' ? skipped : read(this.file(name))
        if (!raw) continue
        const r = parseRelease(raw, host.channel)
        if (r.version === host.current && r.hot && r.hot.revision > this.highWater) {
          this.highWater = r.hot.revision
          if (name === 'appearance') {
            this.state = { ...this.state, style: r.hot.values, revision: r.hot.revision, canRestore: true }
          }
        }
      } catch { /* 保留内置样式 */ }
    }
    const ready = read(this.file('ready'))
    if (ready) {
      try {
        const r = parseRelease(ready, host.channel)
        if (compareVersion(r.version,host.current) > 0 && existsSync(this.file(releaseName(r.version)))) {
          this.manifest = ready
          this.latestCore = r.version
          this.state = { ...this.state, status: 'ready', next: r.version, notes: r.notes, size: r.size }
        } else this.remove('ready')
      } catch { this.remove('ready') }
    }
    // 只清理本更新器自己的部分下载及已完成升级的安装包。
    try {
      for (const f of readdirSync(host.directory)) {
        const m = /^anc-win-x64-(\d+\.\d+\.\d+)\.exe(\.part)?$/.exec(f)
        if (m && (m[2] || compareVersion(m[1], host.current) <= 0)) this.remove(f)
      }
    } catch { /* 首次运行没有缓存目录 */ }
  }

  private file(name: string): string { return join(this.host.directory, name) }
  private remove(name: string): void { try { unlinkSync(this.file(name)) } catch { /* 下次再清理 */ } }
  private set(changes: Partial<UpdateView>): void {
    this.state = { ...this.state, ...changes }
    this.host.notify(this.view())
  }

  view(): UpdateView { return { ...this.state } }
  setAuto(enabled: boolean): UpdateView {
    try {
      writeAtomic(this.file('automatic'), enabled ? 'on' : 'off')
      this.set({auto: enabled, error: undefined})
    } catch (error) { this.set({error: describe(error)}) }
    return this.view()
  }

  private async check(signal: AbortSignal): Promise<void> {
    const { channel, current, fetcher } = this.host
    this.manifest = ''
    this.set({status: 'checking', error: undefined, next: undefined, size: undefined, notes: undefined, progress: undefined, visualOnly: false})
    const raw = await fetchRelease(channel, signal, fetcher)
    signal.throwIfAborted()
    const r = parseRelease(raw, channel)
    const checkedAt = Date.now()
    if (compareVersion(r.version, this.latestCore) < 0) throw new UpdateFailure('manifest')
    const visualOnly = r.version === current
    if (visualOnly && (!r.hot || r.hot.revision <= this.highWater)) {
      this.set({status:'latest', checkedAt})
      return
    }
    this.manifest = raw
    this.latestCore = r.version
    this.set({status:'available', next:r.version, size:r.size, notes:r.notes, visualOnly, checkedAt})
  }

  private async download(r: Release, signal: AbortSignal): Promise<void> {
    if (compareVersion(r.version, this.host.current) <= 0) throw new UpdateFailure('manifest')
    this.set({ status: 'downloading', progress: 0, error: undefined })
    mkdirSync(this.host.directory, {recursive:true})
    await downloadBinary(this.host.channel, r, this.host.directory, signal, p => this.set({ progress:p }), this.host.fetcher)
    writeAtomic(this.file('ready'), this.manifest)
    this.set({ status:'ready', progress:100 })
  }

  private apply(r: Release): void {
    if (r.version !== this.host.current || !r.hot || r.hot.revision <= this.highWater) throw new UpdateFailure('manifest')
    writeAtomic(this.file('appearance'), this.manifest)
    this.highWater = r.hot.revision
    this.manifest = ''
    this.set({ status:'latest', visualOnly:false, next:undefined, size:undefined, notes:undefined, error:undefined,
      style:r.hot.values, revision:r.hot.revision, canRestore:true })
  }

  private restore(): void {
    const current = read(this.file('appearance'))
    if (current) writeAtomic(this.file('reverted'),current)
    this.remove('appearance')
    this.set({style:undefined,revision:undefined,canRestore:false,error:undefined})
  }

  private async install(r: Release, restart: boolean): Promise<void> {
    const path = this.file(releaseName(r.version))
    this.set({status:'installing', atQuit:false, error:undefined})
    if (compareVersion(r.version,this.host.current) <= 0 || r.version !== this.latestCore || !(await checkBinary(path,r))) {
      this.remove('ready')
      this.remove(releaseName(r.version))
      this.set({status:'available',progress:undefined,error:describe(new UpdateFailure('hash'))})
      return
    }
    try {
      await this.host.launch(path, restart)
    } catch {
      this.set({status:'ready',error:describe(new UpdateFailure('install'))})
    }
  }

  async action(action: UpdateAction): Promise<UpdateView> {
    if (action === 'cancel') {
      this.controller?.abort()
      return this.view()
    }
    if (this.controller || this.launching || this.state.status === 'installing') return this.view()
    const task = new AbortController()
    this.controller = task
    const previous = this.state.status
    try {
      if (action === 'restore' && this.state.canRestore) this.restore()
      else if (action === 'check' && previous !== 'ready') await this.check(task.signal)
      else if (action === 'download' && previous === 'available' && !this.state.visualOnly) {
        await this.download(parseRelease(this.manifest,this.host.channel),task.signal)
      } else if (action === 'apply' && previous === 'available' && this.state.visualOnly) {
        this.apply(parseRelease(this.manifest,this.host.channel))
      } else if (previous === 'ready') {
        if (action === 'restart') await this.install(parseRelease(this.manifest,this.host.channel), true)
        if (action === 'atQuit' || action === 'defer') this.set({ atQuit:action === 'atQuit', error:undefined })
      }
    } catch (error) {
      if (task.signal.aborted) this.set({status:action === 'download' ? 'available' : 'idle', progress:undefined})
      else if (error instanceof UpdateFailure && error.code === 'unpublished') this.set({ status:'unpublished',checkedAt:Date.now() })
      else this.set({status:action === 'check' ? 'error' : previous, progress:undefined, error:describe(error)})
    } finally { this.controller = undefined }
    return this.view()
  }

  async onExit(): Promise<void> {
    this.controller?.abort()
    if (!this.state.atQuit || this.state.status !== 'ready' || this.launching) return
    this.launching = true
    try { await this.install(parseRelease(this.manifest,this.host.channel),false) }
    finally { this.launching = false }
  }
}
