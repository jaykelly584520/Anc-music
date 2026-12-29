// 启动独立的离线测试渲染器。无需实际账号、音乐库和用户目录。
const {app, BrowserWindow, ipcMain, session} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const {PNG} = require('pngjs')
const base = path.resolve('.tmp/lyric-screens')
const [label='check', keys='', samples='line,long', w='1120', h='710', art='light', bg='common'] = process.argv.slice(2)
if (!/^[a-z0-9-]+$/i.test(label)) throw Error('Invalid label')
const out = path.join(base, label)
fs.mkdirSync(out, {recursive:true})
app.setPath('userData', path.join(base, 'profile-' + label))
// Electron offscreen windows use a 1x backing scale on Windows. Ask Chromium
// for a real 1.5 density canvas and allocate the matching pixel viewport.
const zoomFactor = label.includes('hidpi') ? 1.5 : label.includes('dpi125') ? 1.25 :
  label.includes('dpi175') ? 1.75 : label.includes('dpi200') ? 2 : 1
app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
const images = new Map()
const coverRecoveryAttempts = new Map()
// Optional, explicitly provided local test sleeves. The PNG fixtures remain
// the default. No library files or absolute paths are embedded in the build.
const covers = art==='library' && process.env.ANC_VISUAL_COVERS
  ? process.env.ANC_VISUAL_COVERS.split(path.delimiter) : []
if (art==='library' && (!covers.length || covers.some(name=>!fs.existsSync(name)))) {
  throw Error('Please supply existing local artwork for library mode')
}
// Optional offline visual check. Only pass the display fields to the isolated renderer.
const sample = (samples==='showcase' || samples==='libraryflow') ? JSON.parse(fs.readFileSync(process.env.ANC_SAMPLE_PATH,'utf8').replace(/^\uFEFF/,''))
  .map(({title,artistName,duration,album,audioSpec,lyrics,art},i)=>{
    if(!covers[i] || covers[i]!==art)throw Error('Track and sleeve order differ')
    return {title,artistName,duration,album:{name:album?.name},audioSpec,raw:lyrics?.raw}
  }) : samples==='stations' && covers.length && process.env.ANC_SAMPLE_PATH
    ? JSON.parse(fs.readFileSync(process.env.ANC_SAMPLE_PATH,'utf8')).map(({id,name})=>({id,name}))
    : samples==='soda' && covers.length && process.env.ANC_SAMPLE_PATH
    ? JSON.parse(fs.readFileSync(process.env.ANC_SAMPLE_PATH,'utf8')).songs.map(({title,artist})=>({title,artist})) : null
function artwork(id) {
  const k = Number(id.match(/art-(\d+)/)?.[1] || 0)
  if (images.has(k)) return images.get(k)
  if(covers.length){
    const name=covers[k%covers.length]
    if(!path.isAbsolute(name)||!/(?:\.img|\.jpe?g|\.png|\.webp)$/i.test(name)||fs.statSync(name).size>8000000)
      throw Error('Invalid test artwork')
    const bytes=fs.readFileSync(name)
    if(![0xffd8,0x8950,0x5249].includes(bytes.readUInt16BE(0)))throw Error('Unexpected artwork format')
    images.set(k,bytes)
    return bytes
  }
  if (art === 'markers') {
    // Synthetic sleeve. Distinct edge colors expose crops even after the image shaders run.
    const width = k === 1 ? 320 : k === 2 ? 800 : 512
    const height = k === 1 ? 500 : k === 2 ? 300 : 512
    const frame = new PNG({width,height})
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const u=x/width, v=y/height
      const sky = Math.max(0,1-Math.abs(v-.46)*2)
      let rgb = [22+222*sky,39+104*sky,81+38*sky]
      if(Math.hypot(u-.62,(v-.34)*height/width)<.094)rgb=[255,245,198]
      if(v>.61+.04*Math.sin(u*14)-.13*Math.cos(u*4))rgb=[79,62,113]
      if(v>.68+.06*Math.sin(u*10)+.05*Math.cos(u*4))rgb=[41,48,93]
      if(v>.81+.04*Math.cos(u*11))rgb=[18,27,57]
      const edge=Math.min(u,v,1-u,1-v)
      if(edge<.07)rgb=[22,27,56]
      if(edge>.012 && edge<.052)rgb=v===edge?[252,79,98]:1-v===edge?[71,222,242]:u===edge?[252,212,73]:[133,224,119]
      if(edge>.057 && edge<.063)rgb=[252,245,220]
      frame.data.set([...rgb,255],(y*width+x)*4)
    }
    const result=PNG.sync.write(frame)
    images.set(k,result)
    return result
  }
  const png = new PNG({width:256,height:256})
  for (let y=0;y<256;y++) for(let x=0;x<256;x++) {
    const d = (256*y+x)*4
    const v = Math.sin((x+3*y+k*31)/104)*.5+.5
    for(let j=0;j<3;j++){
      const n = Math.cos(j*2.1 + k*.67 + v*2)*.5+.5
      png.data[d+j] = k ? 42+n*171 : (art==='light'?200+55*n:12+42*n)
    }
    png.data[d+3]=255
  }
  const bytes = PNG.sync.write(png)
  images.set(k, bytes)
  return bytes
}
let view
let errors = 0
app.whenReady().then(async()=>{
  const profile = session.defaultSession
  profile.protocol.handle('http', async req => {
    const u = new URL(req.url)
    if(sample && u.host==='127.0.0.1:27890' && u.pathname==='/sample'){
      return Response.json(sample,{headers:{'access-control-allow-origin':'*'}})
    }
    if ((label.startsWith('backdrops') || label.startsWith('quick-edges')) && u.host==='127.0.0.1:27890') {
      if(u.pathname==='/motion'){
        const movie=require('node:child_process').execFileSync(require('ffmpeg-static'),[
          '-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=192x108:rate=15',
          '-t','10','-an','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-f','webm','pipe:1'
        ],{windowsHide:true,maxBuffer:4*1024*1024})
        return new Response(movie,{headers:{'content-type':'video/webm','access-control-allow-origin':'*'}})
      }
      if (u.pathname.startsWith('/i/')) return new Response(artwork('art-1'),{headers:{'content-type':'image/png'}})
      if (u.pathname.startsWith('/stage')) return new Response('<!DOCTYPE html><style>body{height:100vh;margin:0;background:radial-gradient(ellipse at 68% 58%,#fcbb87,#684879 38%,#193751 66%,#0b1d28)}</style>',{headers:{'content-type':'text/html'}})
    }
    if((label.startsWith('framing') || samples==='stations') && u.pathname==='/cover' && u.searchParams.get('coverId')==='broken-art') {
      return new Response('',{headers:{'content-type':'image/png','access-control-allow-origin':'*'}})
    }
    if (label.startsWith('covers') && u.pathname === '/cover') {
      const coverId = u.searchParams.get('coverId')
      if (coverId === 'bad') return new Response(null,{status:404})
      if (coverId === 'recover' || coverId === 'reenter') {
        const attempt = (coverRecoveryAttempts.get(coverId) ?? 0) + 1
        coverRecoveryAttempts.set(coverId, attempt)
        if (attempt <= 3) return new Response(null,{status:404})
      }
      await new Promise(r=>setTimeout(r,90))
    }
    if (label.startsWith('wall') && /art-[1-9]$/.test(u.searchParams.get('coverId'))) {
      return new Response('', { status:200, headers:{'content-type':'image/png'} })
    }
    return u.host==='127.0.0.1:27890' && u.pathname==='/cover'
      ? new Response(artwork(u.searchParams.get('coverId') || ''),{headers:{'content-type':'image/png','access-control-allow-origin':'*'}})
      : new Response(null,{status:404})
  })
  profile.protocol.handle('https', () => new Response(null,{status:404}))
  view = new BrowserWindow({
    width:Math.round(Number(w)*zoomFactor), height:Math.round(Number(h)*zoomFactor), useContentSize:true, show:false, frame:false,
    webPreferences:{zoomFactor,preload:path.join(__dirname,'preload.cjs'), contextIsolation:true, sandbox:true, backgroundThrottling:false,
      offscreen:process.env.ANC_TEST_OFFSCREEN === '1'}
  })
  if(view.webContents.isOffscreen())view.webContents.setFrameRate(60)
  // Native pointer capture inside this isolated, invisible test page only.
  ipcMain.handle('pointer', (e, type, x, y) => {
    if (e.sender !== view.webContents || !view.webContents.isOffscreen() ||
        !['mouseDown','mouseMove','mouseUp','hover'].includes(type) || ![x,y].every(Number.isFinite)) throw Error('Invalid pointer')
    if(type==='hover'){
      view.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x*zoomFactor),y:Math.round(y*zoomFactor)})
      return
    }
    view.webContents.sendInputEvent({type, x:Math.round(x*zoomFactor), y:Math.round(y*zoomFactor), button:'left',
      modifiers:type==='mouseMove'?['leftButtonDown']:[],clickCount:1})
  })
  ipcMain.handle('rate', (e, value) => {
    if (e.sender !== view.webContents || ![24,60].includes(value)) throw Error('Invalid fixture')
    if (view.webContents.isOffscreen()) view.webContents.setFrameRate(value)
  })
  ipcMain.handle('fixture-resize',(e,width,height)=>{
    if(e.sender!==view.webContents || !/^(framing|menu)-/.test(label) || !view.webContents.isOffscreen() ||
      ![width,height].every(n=>Number.isInteger(n)&&n>=480&&n<=1500) &&
        !(label.startsWith('menu-') && width===2448 && height===1240))throw Error('Invalid test dimensions')
    view.setContentSize(Math.round(width*zoomFactor),Math.round(height*zoomFactor))
  })
  view.webContents.on('render-process-gone', (_, d) => {console.error(d);app.exit(2)})
  view.webContents.on('console-message', d => {
    if (/\[Nebbia\]|^visible preview/.test(d.message)) console.log(d.message.slice(0,180))
    if (d.level==='error' || /failed|exception|uncaught/i.test(d.message)) {
      console.error(d.message?.slice(0,350))
      if (d.level==='error') errors++
    }
  })
  ipcMain.handle('frame', async(e, name, data) => {
    if(e.sender!==view.webContents || !/^[a-z]+-[a-z]+$/.test(name)) throw Error('Invalid frame')
    let region
    if ((label.startsWith('strip') || name==='soda-playing') && data.bar) {
      const [x,y,width,height] = data.bar
      const left = Math.max(0, Math.floor((x-18)*zoomFactor))
      const top = Math.max(0, Math.floor((y-15)*zoomFactor))
      const right = Math.min(Number(w)*zoomFactor,Math.ceil((x+width+18)*zoomFactor))
      const bottom = Math.min(Number(h)*zoomFactor,Math.ceil((y+height+15)*zoomFactor))
      region = {x:left,y:top,width:right-left,height:bottom-top}
    }
    const image=await e.sender.capturePage(region,{stayHidden:true})
    if(image.isEmpty()) throw Error('Empty capture')
    // Inspect pixels as well as DOM state. A live canvas can be hidden under a
    // solid background even when its draw counters and lyric clock are correct.
    if(label.startsWith('quick') || samples==='matrix' || label.startsWith('switch')) {
      const {width,height}=image.getSize()
      const pixels=image.toBitmap()
      let least=255, peak=0, lit=0
      for(let y=Math.floor(height*.13); y<height*.82; y+=3){
        for(let x=Math.floor(width*.08); x<width*(label.startsWith('quick') ? .59 : .92); x+=3){
          const pos=(y*width+x)*4
          const gray=(pixels[pos]+10*pixels[pos+1]+3*pixels[pos+2])/14
          least=Math.min(least,gray)
          peak=Math.max(peak,gray)
          if(gray>160)lit++
        }
      }
      if(peak-least<3)(data.issues??=[]).push('uniform stage')
      if (label.startsWith('quick-matrix') && name==='sonnet-motion' && lit<20)
        (data.issues??=[]).push('paused text did not return')
    }
    fs.writeFileSync(path.join(out, name+'.png'),image.toPNG())
    if (samples==='showcase' || label.startsWith('preferences') || label.startsWith('menu-')) {
      fs.writeFileSync(path.join(out, name+'-check.png'),image.resize({width:640,quality:'best'}).toPNG())
    }
    if (label.startsWith('artwork')) {
      fs.writeFileSync(path.join(out, name+'.jpg'),image.resize({width:416,height:234,quality:'best'}).toJPEG(93))
    }
    if(data.issues?.length || data.diagnostics?.length) {
      console.error(name, data.issues, data.diagnostics)
      errors++
    }
    console.log(name, JSON.stringify(data))
  })
  ipcMain.on('done',(e, error)=>{
    if(e.sender!==view.webContents)return
    if(error)console.error(error)
    app.exit(error||errors?1:0)
  })
  const query={samples,bg,budget:label.startsWith('budget')?'1':'0',art:label.startsWith('artwork')?'1':'0',sequence:label.startsWith('switch') ? '1' : '0',menu:label.startsWith('menu') ? '1' : '0',
    actions:label.startsWith('actions') ? '1' : '0', panels:label.startsWith('panels') ? '1' : '0', controls:label.startsWith('controls') ? '1' : '0'}
  if(keys && keys!=='all')query.keys=keys
  if(label.startsWith('strip'))query.strip='1'
  if(label.startsWith('polish'))query.polish='1'
  if(label.startsWith('wall'))query.wall='1'
  if(label.startsWith('covers'))query.covers='1'
  if(label.startsWith('preferences')) query.preferences='1'
  if(label.startsWith('framing')) query.framing='1'
  if(label.startsWith('backdrops')) query.backdrops='1'
  if(label.startsWith('quick'))query.quick='1'
  const page=label.startsWith('reference-')?'reference/reference.html':'build/index.html'
  await view.loadFile(path.join(base,page),{query})
}).catch(e=>{console.error(e);app.exit(2)})
setTimeout(()=>app.exit(3), 35*60*1000).unref()
