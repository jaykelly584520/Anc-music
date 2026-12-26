// node --experimental-strip-types --test tests/platform-web.test.mjs
import { registerHooks } from 'node:module'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import assert from 'node:assert/strict'

let win, cookies, saved, failLoad
class Window extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { setUserAgent() {}, setWindowOpenHandler() {} })
  destroyed = false
  constructor() { super(); win = this }
  async loadURL() { if (failLoad) throw new Error('offline') }
  isDestroyed() { return this.destroyed }
  destroy() { this.destroyed = true; this.emit('closed') }
}
const session = {
  cookies: { get: async () => cookies, set: async cookie => saved.push(cookie) },
  fetch: async () => { throw new Error('Unexpected network request') }
}
globalThis.webLoginTest = { BrowserWindow: Window, session: { fromPartition: () => session } }
const hooks = registerHooks({
  resolve(name, context, resolve) {
    if (name === 'electron') return resolve('data:text/javascript,export const {BrowserWindow,session}=globalThis.webLoginTest', context)
    return resolve(name.startsWith('.') && !name.endsWith('.ts') ? name + '.ts' : name, context)
  }
})
const web = await import('../src/main/platforms/web.ts')
const { DEF_BY_ID } = await import('../src/main/platforms/defs.ts')
hooks.deregister()
delete globalThis.webLoginTest

const base = DEF_BY_ID.get('qq')
const auth = { name: 'qm_keyst', domain: '.qq.com', value: 'demo' }
const flush = () => new Promise(resolve => setImmediate(resolve))
test.beforeEach(() => { cookies = [auth]; saved = []; failLoad = false })
test.afterEach(() => web.cancelAll())

test('第三方、伪域、过期、空凭据及孤立用户标识都不触发验证', async () => {
  let probes = 0
  for (const c of [{ domain: '.fakeqq.com' }, { domain: '.qq.com.invalid' }, { domain: 'auth.qq.com' },
    { hostOnly: true }, { expirationDate: 1 }, { value: ' ' }, { name: 'uin' }]) {
    cookies = [{ ...auth, ...c }]
    assert.equal(await web.probeLinked({ ...base, probe: async () => { probes++; return { account: 'guest' } } }), null)
  }
  assert.equal(probes, 0)
  for (const [id, name] of [['kugou', 'kg_mid'], ['kugou', 'kugou_mid'], ['qishui', 'passport_assist_user']]) {
    assert.ok(!DEF_BY_ID.get(id).cookieNames.includes(name))
  }
})

test('汽水使用抖音扫码授权，保留听众官网，拒绝网页登录和 Cookie 探测', async () => {
  const def = DEF_BY_ID.get('qishui')
  assert.equal(def.homeUrl, 'https://qishui.douyin.com/')
  assert.equal(def.loginUrl, '')
  assert.deepEqual(def.cookieNames, [])
  assert.deepEqual(def.cookieHosts, [])
  assert.equal(await def.probe(session), null)
})

test('公共作者昵称、未登录和无响应不能充当在线账号', async () => {
  const html = body => ({ fetch: async () => Response.json(body) })
  for (const id of ['kugou', 'qq']) {
    const { probe } = DEF_BY_ID.get(id)
    const currentUser = { prefs: { theme: 'dark' }, nick: 'A } B' }
    assert.equal(await probe(html({ artist: { nickname: 'artist' } })), null)
    assert.equal(await probe(html({ isLogin: false, currentUser })), null)
    assert.equal(await probe(session), null)
    assert.equal((await probe(html({ currentUser }))).account, 'A } B')
  }
})

test('关窗后验证失败不保存占位账号，加载失败收回窗口', async () => {
  const p = web.webLogin({ ...base, probe: async () => null }, null, true)
  win.destroy()
  assert.deepEqual(await p, { linked: false, reason: 'unverified' })
  failLoad = true
  assert.deepEqual(await web.webLogin(base, null, false), { linked: false, reason: 'load-failed' })
  assert.ok(win.isDestroyed())
})

test('轮询和关窗复用一次验证，确认后正常返回账号', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let done, count = 0
  const p = web.webLogin({ ...base, probe: () => new Promise(resolve => { count++; done = resolve }) }, null, false)
  t.mock.timers.tick(800)
  await flush()
  win.destroy()
  await flush()
  assert.equal(count, 1)
  done({ account: '测试' })
  assert.deepEqual(await p, { linked: true, account: '测试' })
})

test('旧窗口取消和账号变更时丢弃迟到的验证响应', async () => {
  let done
  const def = { ...base, probe: () => new Promise(resolve => { done = resolve }) }
  const old = web.webLogin(def, null, false)
  win.destroy()
  await flush()
  const next = web.webLogin(base, null, false)
  done({ account: '旧账号' })
  assert.deepEqual(await old, { linked: false, reason: 'cancelled' })
  await flush()
  assert.equal(web.cancelLogin(base.id), true)
  assert.deepEqual(await next, { linked: false, reason: 'cancelled' })
  const sync = web.probeLinked(def)
  await flush()
  cookies = [{ ...auth, value: 'different' }]
  done({ account: '旧账号' })
  assert.equal(await sync, null)
})

test('QQ 音乐验证期间同账号可刷新票据，昵称暂不可用时显示账号', async () => {
  const uin = { ...auth, name: 'uin', value: 'o1234567' }
  cookies = [auth, uin]
  const profile = await web.probeLinked({ ...base, probe: async () => {
    cookies = [uin, { ...auth, value: 'refreshed' }]
    return { account: '昵称' }
  } })
  assert.equal(profile.account, '昵称')
  const fallback = await web.probeLinked({ ...base, probe: async () => { throw Error('offline') } })
  assert.deepEqual(fallback, { account: 'QQ 1234567', detail: 'QQ音乐 · 网页会话' })
  for (const invalid of [{ value: 'o0' }, { value: 'guest' }, { expirationDate: 1 }, { domain: '.fakeqq.com' }]) {
    cookies = [auth, { ...uin, ...invalid }]
    assert.equal(await web.probeLinked({ ...base, probe: async () => null }), null)
  }
})

test('QQ 音乐换号、退出、标识冲突或丢失时不使用旧账号', async () => {
  const uin = { ...auth, name: 'uin', value: '1234567' }
  const next = { ...uin, value: '7654321' }
  for (const replacement of [[auth, next], [uin], [], [auth], [auth, uin, next]]) {
    cookies = [auth, uin]
    const profile = await web.probeLinked({ ...base, probe: async () => {
      cookies = replacement
      return { account: '旧昵称' }
    } })
    assert.equal(profile, null)
  }
})

test('手动导入不会将其他域凭据写到当前站点，也不借旧会话误报成功', async () => {
  assert.equal(await web.importCookies(base, JSON.stringify([{ ...auth, domain: 'other.invalid' }])), 0)
  assert.equal(await web.importCookies(base, 'uin=1234'), 0)
  assert.equal(saved.length, 0)
  assert.equal(await web.importCookies(base, JSON.stringify([{ ...auth, domain: 'y.qq.com' }])), 1)
  assert.equal(saved[0].domain, 'y.qq.com')
})
