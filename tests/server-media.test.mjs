// Real short PCM stream over the app's loopback proxy. No account, installation or LAN access.
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { observeAudio } from '../src/main/platforms/audioProbe.ts'

const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id === 'electron') return next('data:text/javascript,export const app={},BrowserWindow={},nativeImage={}',ctx)
    if (id === './fnos/client') return next('data:text/javascript,export const API_PREFIX="",UA="anc-local-test"',ctx)
    if (id === './fnos/sign') return next('data:text/javascript,export function signHeader(){throw Error("unexpected NAS call")}',ctx)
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
const { shStream, shLyrics } = await import('../src/main/platforms/api/selfhosted.ts')
const { initServers, saveServer } = await import('../src/main/platforms/api/servers.ts')
const { activeLineIndex, qualityLabel, parseLrc } = await import('../src/renderer/src/utils.ts')
hooks.deregister()

// Second note begins at sample 22050, exactly matching the second lyric.
const wav = Buffer.alloc(44+44100*2)
wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8)
wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22)
wav.writeUInt32LE(44100,24); wav.writeUInt32LE(88200,28); wav.writeUInt16LE(2,32)
wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(wav.length-44,40)
for (let i=0;i<44100;i++) wav.writeInt16LE(Math.round(6000*Math.sin((i<22050?440:880)*2*Math.PI*i/44100)),44+i*2)

function reply(path) {
  if (path==='/Items') return {Items:[{Id:'42',Name:'tone'}]}
  if (path==='/Audio/42/Lyrics') return {Metadata:{IsSynced:true},Lyrics:[{Start:0,Text:'甲'},{Start:5000000,Text:'乙'}]}
  if (path.endsWith('/song.cgi')) return {success:true,data:{songs:[{id:'42'}]}}
  if (path.endsWith('/lyrics.cgi')) return {success:true,data:{lyrics:'[00:00.000]甲\n[00:00.500]乙'}}
  if (path==='/rest/getSong.view') return {'subsonic-response':{status:'ok',song:{id:'42'}}}
  if (path==='/rest/getLyricsBySongId.view') return {'subsonic-response':{status:'ok',lyricsList:{
    structuredLyrics:[{synced:true,line:[{start:0,value:'甲'},{start:500,value:'乙'}]}]
  }}}
}

for(const id of ['navidrome','subsonic','audiostation','emby','jellyfin']) {
  test(id+' 音频经播放器代理，支持分段、实测 WAV 规格和来回定位歌词', {timeout:30000}, async t=>{
    const server=createServer((req,res)=>{
      const {pathname}=new URL(req.url,'http://localhost')
      if(['/rest/stream.view','/Audio/42/stream','/webapi/AudioStation/stream.cgi'].includes(pathname)) {
        const start=Number(/^bytes=(\d+)-/.exec(req.headers.range)?.[1])
        if(!Number.isSafeInteger(start))return res.writeHead(400).end()
        res.writeHead(206,{'Content-Type':'audio/wav','Content-Range':'bytes '+start+'-'+(wav.length-1)+'/'+wav.length,
          'Content-Length':wav.length-start,'Accept-Ranges':'bytes'})
        return res.end(wav.subarray(start))
      }
      const body=reply(pathname)
      res.writeHead(body?200:404,{'Content-Type':'application/json'})
      res.end(JSON.stringify(body||{}))
    })
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const proxy=new MediaProxy(()=>null,0)
    t.after(()=>{proxy.stop();server.close();server.closeAllConnections()})
    const port=await proxy.start()
    const baseUrl='http://127.0.0.1:'+server.address().port
    initServers(new Map())
    saveServer(id,{username:'test',password:'local',token:'unit-test',userId:'1',baseUrl})
    const {url}=await shStream(id,'42')
    assert.equal(new URL(url).origin,baseUrl)
    const info=new Promise(resolve=>observeAudio(url,resolve))
    const local='http://127.0.0.1:'+port+'/remote/stream?u='+encodeURIComponent(url)
    for (const start of [0,44+22050*2,44]) {
      const res=await fetch(local,{headers:{Range:'bytes='+start+'-'}})
      assert.equal(res.status,206)
      assert.equal(res.headers.get('content-range'),'bytes '+start+'-'+(wav.length-1)+'/'+wav.length)
      assert.deepEqual(Buffer.from(await res.arrayBuffer()),wav.subarray(start))
    }
    const audioSpec=await info
    assert.equal(audioSpec.channels,1)
    assert.equal(qualityLabel({audioSpec}),'WAV · 16bit/44.1kHz')
    const lines=parseLrc(await shLyrics(id,'42'))
    assert.deepEqual([0,.499,.5,.98,.05].map(s=>activeLineIndex(lines,s)),[0,0,1,1,0])
  })
}
