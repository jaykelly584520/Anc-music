// node --experimental-strip-types scripts/check-qishui.mjs
// Explicit opt-in network check. Reads public material, no app profile or audio files on disk.
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

const hooks = registerHooks({resolve(name, context, next) {
  if (context.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name, context)
}})
const { connectFoliumQishui } = await import('../src/main/platforms/api/foliumQishui.ts')
const { makeSodaLibrary } = await import('../src/main/platforms/api/qishui.ts')
const { tapStreamHeader } = await import('../src/main/platforms/audioProbe.ts')
hooks.deregister()
const memory = new Map()
const disabled = () => { throw new Error('Test must not read stored credentials') }
const soda = makeSodaLibrary(connectFoliumQishui({
  get: k => memory.get(k) || '', set: (k,v) => memory.set(k,v), clear: k => memory.delete(k)
}, { available: () => false, seal: disabled, open: disabled }))
const report = (test, data) => console.log(test, JSON.stringify(data))
const run = async (name, task) => {
  try { await task() }
  catch(e) {
    console.error(name, String(e.message).replace(/https?:\/\/\S+/g,'…').slice(0,100))
    process.exitCode = 1
  }
}
if (process.argv.includes('--catalog')) {
  await run('首页', async () => {
    const [{songs, playlists}, second] = await Promise.all([soda.home(), soda.home()])
    assert.equal(songs,second.songs)
    report('首页', {songs:songs.length, covers:songs.filter(x=>x.cover).length, radio:playlists.length})
    assert.ok(songs.length)
    if (playlists[0]) {
      const station = await soda.playlistTracks(playlists[0].id)
      report('电台',{name:station.name,count:station.tracks.length})
      assert.ok(station.tracks.length)
    }
  })
  await run('歌单',async()=>{
    const p=(await soda.search('民谣')).playlists[0]
    const meta=await soda.playlistMeta(p.id)
    const {tracks}=await soda.playlistTracks(p.id)
    report('歌单',{total:meta.count,read:tracks.length})
    assert.ok(tracks.length)
    assert.equal(tracks.length,new Set(tracks.map(x=>x.id)).size)
  })
  await run('歌手',async()=>{
    const song=(await soda.search('雨虹')).tracks.find(s=>s.artistRefs[0]?.id)
    const item=await soda.artist(song.artistRefs[0].id)
    report('歌手',{name:item.name,tracks:item.tracks.length})
    assert.ok(item.tracks.length)
  })
}
if (process.argv.includes('--qr')) await run('匿名检查',async()=>{
  const {key,img}=await soda.qrStart()
  try{
    assert.ok(img.startsWith('data:image/'))
    report('二维码',{state:(await soda.qrPoll(key)).state})
  }finally{await soda.cancel(key)}
  assert.equal((await soda.qrPoll(key)).state,'expired')
})
for (const q of ['曹方 雨虹','雨虹','晴天 周杰伦']) await run(q, async()=>{
  const {tracks,playlists}=await soda.search(q)
  const s=tracks[0]
  assert.ok(s && s.id && typeof s.id==='string')
  const detail=await soda.song(s.id)
  assert.equal(detail?.id,s.id)
  report('查询',{query:q,tracks:tracks.length,lists:playlists.length,title:s.title,artist:s.artist,cover:!!s.cover,seconds:s.duration/1000})
  const [media,lyric]=await Promise.all([soda.stream(s.id),soda.lyrics(q,s.id)])
  const wordCount=lyric.lines.reduce((a,l)=>a+(l.words?.length||0),0)
  report('歌词',{type:lyric.format,lines:lyric.lines.length,words:wordCount,translated:lyric.hasTranslation})
  assert.ok(lyric.lines.length)
  const r=await fetch(media.url,{headers:{Range:'bytes=0-131071'},redirect:'error',signal:AbortSignal.timeout(12000)})
  assert.ok(r.ok && r.body)
  const spec=await new Promise((resolve,reject)=>{
    const s=Readable.fromWeb(r.body)
    const end=setTimeout(()=>{s.destroy();reject(new Error('未识别音频头'))},5500)
    s.on('error',reject)
    tapStreamHeader(r.headers,s,data=>{clearTimeout(end);s.destroy();resolve(data)},r.status)
    s.resume()
  })
  report('音频',{http:r.status,bytes:r.headers.get('content-range'),preview:media.preview,start:media.clipStartMs,...spec})
})
