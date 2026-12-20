// node tests/visual/verifyQuick.cjs [21414]
// Test only the captured window. Ignore the dock and the controls themselves when
// measuring changes: a moving thumb is not evidence that the lyrics changed.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const { PNG }=require('pngjs')
const run=process.argv[2] ?? require('../../package.json').version.replaceAll('.','')
assert.match(run,/^\d+$/)
const styles=Array.from(fs.readFileSync('src/renderer/src/components/immersive/registry.ts','utf8')
  .matchAll(/\{ key: '([a-z]+)', label: '/g),([,key])=>key)
assert.equal(new Set(styles).size,22)

let total=0
function captures(kind,n) {
  const id='quick-'+kind+'-'+run
  const dir=path.join('.tmp','lyric-screens',id)
  const map=new Map()
  for(const row of fs.readFileSync('.tmp/render-'+id+'.log','utf8').split(/\r?\n/)){
    const match=row.match(/^([a-z]+-[a-z]+) (\{.*\})$/)
    if(!match)continue
    const [,name,raw]=match
    const report=JSON.parse(raw)
    assert.deepEqual(report.issues,[],id+' '+name)
    assert(!map.has(name),'duplicate '+name)
    const open=name.startsWith('dismiss-') ? ['dismiss-drag','dismiss-instrumental'].includes(name) : name!=='quick-closed'
    assert.equal(report.panel,open,name)
    const file=path.join(dir,name+'.png')
    assert(fs.statSync(file).size>1500,file)
    map.set(name,{report,file})
  }
  assert.equal(map.size,n,id)
  total+=n
  const shot=key=>map.get(key) || assert.fail(id+' missing '+key)
  return {info:key=>shot(key).report, image:key=>PNG.sync.read(fs.readFileSync(shot(key).file))}
}

function changed(a,b) {
  assert(a.width===b.width && a.height===b.height)
  let changed=0
  for(let y=Math.floor(.14*a.height);y<.81*a.height;y++){
    for(let x=Math.floor(.03*a.width);x<.56*a.width;x++){
      const i=4*(y*a.width+x)
      const delta=Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])
      if(delta>45)changed++
    }
  }
  return changed
}
const defaults={intensity:1,fontScale:1,presentation:'motion',layout:'center'}
const compare={}
for(const kind of ['short','tiny','hidpi']){
  const {info,image}=captures(kind,14)
  for(const label of ['default','reset','closed'])assert.deepEqual(info('quick-'+label).state,defaults)
  assert.equal(info('quick-stagger').state.layout,'stagger')
  assert.equal(info('quick-center').state.presentation,'sweep')
  assert.equal(info('quick-reading').state.presentation,'line')
  const high=image('quick-high')
  const strength=changed(high,image('quick-low'))
  const size=changed(high,image('quick-large'))
  assert(strength>350 && size>350,kind+' no effect on foreground')
  compare[kind]={strength,size}
}
const matrix=captures('matrix',44)
for(const style of styles) {
  const reading=style+'-stagger',motion=style+'-motion'
  assert.deepEqual(matrix.info(motion).state,defaults,style)
  assert.equal(matrix.info(reading).state.presentation,'line')
  assert.equal(matrix.info(reading).state.layout,'stagger')
  assert(changed(matrix.image(reading),matrix.image(motion))>350,style+' did not change')
}
for(const kind of ['edges','edges-hidpi']){
  const {info}=captures(kind,12)
  for(const suffix of ['common','monet','nomand','latent','sora','url','wallpaper',
    'drag','queue','awake','instrumental','restored'])assert.equal(info('dismiss-'+suffix).style,'sonnet')
}
console.log({total,styles:styles.length,compare})
