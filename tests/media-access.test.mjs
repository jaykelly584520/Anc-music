import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { coverName, listCovers, clearCovers } from '../src/main/coverCache.ts'

const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id === 'electron') return next('data:text/javascript,export const app={isPackaged:true},nativeImage={}',ctx)
    if (id === './fnos/sign' || id === './sign') return next('data:text/javascript,export const signHeader=()=>"test",sha256=()=>"test"',ctx)
    if (ctx.parentURL?.endsWith('.ts') && id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id,ctx)
  },
  load(url, ctx, next) {
    if (!url.endsWith('/main/proxy.ts')) return next(url,ctx)
    const source = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'), { mode:'transform' })
    return { format:'module', source, shortCircuit:true }
  }
})
const { MediaProxy } = await import('../src/main/proxy.ts')
const { FnosClient, normalizeBase } = await import('../src/main/fnos/client.ts')
hooks.deregister()

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'anc-library-test-'))
  t.after(() => rmSync(dir, { recursive:true, force:true }))
  return dir
}

test('统计、清理封面只处理本程序写入的封面文件', async t => {
  const dir = sandbox(t)
  for (const file of ['notes.txt','extra.img','abc@48.img','def@.img','lc_'+'1'.repeat(32)+'.img']) writeFileSync(join(dir,file),'abc')
  mkdirSync(join(dir,'music@96.img'))
  const entries = await listCovers(dir)
  assert.equal(entries.length,3)
  assert.equal(entries.reduce((sum, f) => sum+f.size, 0),9)
  await clearCovers(dir)
  assert.deepEqual(readdirSync(dir).sort(), ['extra.img','music@96.img','notes.txt'])
})
test('封面尺寸限定为有效像素，特殊标识分开缓存', () => {
  for (const size of ['-1', '0', '8.5', '12x12', '8193', 'NaN', 'x']) assert.equal(coverName('x',size),null)
  assert.equal(coverName('album-1','280'),'album-1@280.img')
  assert.notEqual(coverName('a:b',''),coverName('ab',''))
  assert.equal(coverName('',''),null)
})
test('飞牛登录支持粘贴音乐网页入口与子目录，拒绝夹带账号的地址', () => {
  assert.equal(normalizeBase(' nas.test:5666/music/#/home '),'http://nas.test:5666')
  assert.equal(normalizeBase('https://nas.test/hub/music?view=current'),'https://nas.test/hub')
  assert.throws(()=>normalizeBase('ftp://nas.test'))
  assert.throws(()=>normalizeBase('http://name@nas.test'))
})
test('旧的登录失效响应和登出请求不影响新会话', async t => {
  const original = globalThis.fetch
  t.after(()=>{ globalThis.fetch=original })
  let resume, invalidated = 0
  globalThis.fetch = () => new Promise(resolve => { resume = () => resolve(Response.json({code:120001})) })
  const client = new FnosClient('device')
  client.baseUrl = 'https://nas.invalid'
  client.token = 'before'
  client.onUnauthorized = () => { invalidated++ }
  const old = client.me()
  client.token = 'after'
  resume()
  await assert.rejects(old)
  assert.equal(invalidated,0)
  const valid = client.me()
  resume()
  await assert.rejects(valid)
  assert.equal(invalidated,1)
  const logout = client.logout()
  client.token = 'latest'
  resume()
  await logout
  assert.equal(invalidated,1)
  assert.equal(client.token,'latest')
})

test('本地播放限定已加入的曲目，百分号文件名、尾部片段与越界拖动', async t => {
  const dir = sandbox(t)
  const song = join(dir,'100% 银河.wav')
  const body = Buffer.from('0123456789')
  writeFileSync(song, body)
  const proxy = new MediaProxy(()=>null,0,null,undefined,undefined,'test-session',p=>p===song)
  t.after(()=>proxy.stop())
  const url = 'http://127.0.0.1:'+await proxy.start()+'/local/stream?p='+encodeURIComponent(song)
  const headers = {'x-anc-client':'test-session'}
  assert.equal((await fetch(url)).status,403)
  assert.equal((await fetch(url+'x',{headers})).status,404)
  assert.equal((await fetch(url,{headers,method:'HEAD'})).headers.get('content-length'),'10')
  for (const [range,expected] of [['-2','89'],['0-1','01'],['8-500','89'],['5-','56789']]) {
    const res = await fetch(url,{headers:{...headers,Range:'bytes='+range}})
    assert.equal(res.status,206)
    assert.equal(await res.text(),expected)
  }
  for (const range of ['-','-0','6-3','10-']) {
    const res = await fetch(url,{headers:{...headers,Range:'bytes='+range}})
    assert.equal(res.status,416)
    assert.equal(res.headers.get('content-range'),'bytes */10')
  }
})
test('异常封面不落盘，下一次可以正常重试', async t => {
  const dir = sandbox(t)
  let calls = 0
  const server = createServer((req,res) => {
    calls++
    res.writeHead(200,{'content-type':calls===1?'application/json':'image/jpeg'})
    res.end(calls===1?'{"error":1}':Buffer.from([255,216,255,217]))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const client = {baseUrl:'http://127.0.0.1:'+server.address().port,token:'test'}
  const proxy = new MediaProxy(()=>client,0,dir)
  t.after(()=>{proxy.stop();server.close();server.closeAllConnections()})
  const root = 'http://127.0.0.1:'+await proxy.start()
  assert.equal((await fetch(root+'/debug/list')).status,404)
  const cover = root+'/cover?coverId=album'
  assert.equal((await fetch(cover+'&size=abc')).status,400)
  assert.equal((await fetch(cover)).status,502)
  assert.equal((await listCovers(dir)).length,0)
  const image = await fetch(cover)
  assert.equal(image.status,200)
  assert.equal((await image.arrayBuffer()).byteLength,4)
  assert.equal(calls,2)
})
