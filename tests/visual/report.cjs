// node tests/visual/report.cjs verify [updates...]
// Each later folder replaces just the samples it contains. Only local test images enter the gallery.
const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
const assert = require('node:assert/strict')
const {version} = require('../../package.json')
const sources = process.argv.slice(2)
if (!sources.length) sources.push('switch-hd','panels-e')
const registry = fs.readFileSync('src/renderer/src/components/immersive/registry.ts','utf8')
const modes = Array.from(registry.matchAll(/\{ key: '([a-z]+)', label: '([^']+)', order: (\d+(?:\.\d+)?)/g),
  ([,id,name,order])=>({id,name,order:Number(order)})).sort((a,b)=>a.order-b.order)
assert.equal(modes.length,22)
const scenes = [
  ['line','中文逐字','在风里听见星星的回声'],
  ['fast','连续短句','花开了'],
  ['long','中文长句','白色的云沿着海岸缓缓升起，一直飘到遥远的山谷深处'],
  ['english','英文长句','All the windows open slowly as the early morning sky turns blue'],
  ['mixed','中英混排','海风与白昼 · Somewhere near the horizon 等着我'],
  ['back','暂停回拖','在风里听见星星的回声'],
  ['options','独立设置','每款样式的中文设置与实时预览']
]
const data = {}
const ffmpeg = require('ffmpeg-static')
const sourcesByScene = {}
for (const source of sources) {
  assert.match(source,/^[a-z0-9-]+$/)
  const lines = fs.readFileSync('.tmp/render-'+source+'.log','utf8').split(/\r?\n/)
  for(const line of lines) {
    const match = line.match(/^([a-z]+-[a-z]+) (\{.*\})$/)
    if (!match) continue
    sourcesByScene[match[1]] = { source, info:JSON.parse(match[2]) }
  }
}
if (sourcesByScene['tune-sweep']) scenes.splice(1,0,
  ['sweep','清晰逐字','在风里听见星星的回声'],
  ['read','整句阅读','All the windows open slowly as the early morning sky turns blue'],
  ['verse','逐字长句','白色的云沿着海岸缓缓升起，一直飘到遥远的山谷深处'],
  ['again','逐字短句','花开了'])
for (const {id} of modes) for (const [key,,expected] of scenes) {
  const image = id+'-'+key
  const found = sourcesByScene[image]
  assert.ok(found,'Missing scene '+image)
  const {source,info} = found
  if (key==='options') {
    assert(info.preview && info.fields > 0, image)
    assert.deepEqual(info.latin, [], image)
  } else {
    assert.equal(info.active,expected)
    if (info.mode) assert.equal(info.mode,id)
    assert.deepEqual(info.diagnostics,[],image)
  }
  assert.deepEqual(info.issues,[],image)
  const file = path.resolve('.tmp/lyric-screens',source,image+'.png')
  const jpeg = execFileSync(ffmpeg,['-loglevel','error','-i',file,'-frames:v','1','-q:v','3',
    '-f','image2pipe','-vcodec','mjpeg','pipe:1'], {windowsHide:true,maxBuffer:2*1024*1024})
  assert.equal(jpeg.readUInt16BE(),0xffd8)
  data[image] = 'data:image/jpeg;base64,'+jpeg.toString('base64')
}
const template = fs.readFileSync(path.join(__dirname,'report.html'),'utf8')
const html = template.replaceAll('__VERSION__',version)
  .replace('__LYRIC_GALLERY__',()=>JSON.stringify({modes,scenes,data}))
const target = path.resolve('docs',version+'-特效歌词预览.html')
fs.writeFileSync(target, html)
console.log(target,Object.keys(data).length, fs.statSync(target).size)
