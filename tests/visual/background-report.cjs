// node tests/visual/background-report.cjs 21414
// Receives only the deterministic offline fixture labels. Album collections and profile data stay out.
const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const assert = require('node:assert/strict')
const ffmpeg = require('ffmpeg-static')
const {version} = require('../../package.json')
const run = process.argv[2] || version.replaceAll('.', '')
assert.match(run,/^\d+$/)
const registry=fs.readFileSync('src/renderer/src/components/immersive/registry.ts','utf8')
const styles=Array.from(registry.matchAll(/\{ key: '([a-z]+)', label: '([^']+)', order: (\d+(?:\.\d+)?)/g),
  ([,id,name,order])=>({id,name,order:Number(order)})).sort((a,b)=>a.order-b.order)
assert.equal(styles.length,22)
const fallback=['tune','machi','metaphor','bravais','still']
const effects={pixels:'像素画',glass:'纹理玻璃',paper:'纸张纹理',dots:'半调网点',lens:'镜头畸变',glyphs:'字符画'}
const modes={common:'通用',monet:'莫奈',nomand:'漫游',latent:'隐现',url:'嵌入',sora:'空',wallpaper:'壁纸引擎'}
const data={}
let total=0
const read=(name,count)=>{
  const id=name+'-'+run
  const shots=new Map()
  const log=fs.readFileSync('.tmp/render-'+id+'.log','utf8')
  for(const [,key,raw] of log.matchAll(/^([a-z]+-[a-z]+) (\{[^\r\n]*\})\r?$/gm)){
    const info=JSON.parse(raw)
    const file=path.join('.tmp/lyric-screens',id,key+'.png')
    assert.deepEqual(info.issues,[],id+'/'+key)
    assert(!shots.has(key),key)
    assert(fs.statSync(file).size>500,key)
    if(info.rect) {
      const [x,y,w,h,a,b]=info.rect
      assert(Math.abs(a-w-2*x)<=1 && Math.abs(b-h-2*y)<=1)
      assert(x>=0 && y>=0 && w<=a && h<=b)
    }
    shots.set(key,{info,file})
  }
  assert.equal(shots.size,count,id)
  total+=count
  return shots
}
const matrix=read('backdrops-matrix',154)
const panels=read('backdrops-main',32)
const alt=read('backdrops-rings',32)
const art=read('framing-hidpi',21)
const standard=read('framing-test',21)
read('framing-rings',15)
const reference=read('reference',18)
const {PNG}=require('pngjs')
const assessSquare=require('./artworkEdges.cjs')
const extraCovers = Number(run)>=21414 ? ['dpi125','dpi175','dpi200'].map(tag=>read('framing-'+tag,21)) : []
const extraPanels = Number(run)>=21414 ? ['dpi125','hidpi'].map(tag=>read('backdrops-'+tag,32)) : []
for(const scenes of [panels,alt,...extraPanels]){
  assert.deepEqual(scenes.get('display-return').info.ref,{web:0,scene:0})
  const playback=scenes.get('display-video').info
  assert(playback.current>playback.previous)
}
const insert=(shots,key,to=key)=>{
  const entry=shots.get(key)
  assert(entry,key)
  const raw=execFileSync(ffmpeg,['-loglevel','error','-threads','1','-i',entry.file,'-frames:v','1',
    '-pix_fmt','yuvj444p','-q:v','3','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{windowsHide:true,maxBuffer:5*1024*1024})
  assert.equal(raw.readUInt16BE(),0xffd8)
  data[to]='data:image/jpeg;base64,'+raw.toString('base64')
}
for(const key in effects){
  for(const group of [standard,art,...extraCovers]){
    const file=group.get(key+'-full').file
    assessSquare(PNG.sync.read(fs.readFileSync(file)),file)
  }
  const pixels=fit=>PNG.sync.read(fs.readFileSync(reference.get(key+'-'+fit).file)).data
  const original=pixels('original')
  assert(original.equals(pixels('fill')),key+' changed the original shader output')
  assert(!original.equals(pixels('full')),key+' did not resize the cover')
  insert(reference,key+'-original','base-'+key+'-fill')
  insert(reference,key+'-full','base-'+key+'-full')
  for(const fit of ['full','fill'])insert(art,key+'-'+fit)
}
for(const [mode,k] of Object.entries(modes)){
  insert(panels,mode==='url'?'web-edited':mode==='wallpaper'?'personal-empty':'panel-'+mode,'panel-'+mode)
  for(const {id} of styles){
    const key=id+'-'+mode
    assert.equal(matrix.get(key)?.info.kind==='fixed',fallback.includes(id),key)
    insert(matrix,key)
  }
}
const html=fs.readFileSync(path.join(__dirname,'background-report.html'),'utf8')
  .replaceAll('__VERSION__',version).replace('__PACKAGE__',()=>JSON.stringify({styles,effects,modes,fallback,data}))
const out=path.resolve('docs',version+'-背景对照.html')
fs.writeFileSync(out,html)
console.log(out, {checks:total,images:Object.keys(data).length,bytes:fs.statSync(out).size})
