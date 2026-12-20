// 将同一测试场景的离线渲染结果排在一张对照表内。
const fs = require('node:fs')
const path = require('node:path')
const {PNG} = require('pngjs')
const [label='check', test='line', keys='all', columns='4', width='420'] = process.argv.slice(2)
const base = path.resolve('.tmp/lyric-screens',label)
const registry = fs.readFileSync('src/renderer/src/components/immersive/registry.ts','utf8')
const styles = keys === 'all' ? Array.from(registry.matchAll(/\{ key: '([a-z]+)', label: '[^']+', order:/g),m=>m[1]) : keys.split(',')
const cells = styles.flatMap(key=>test.split(',').map(sample=>key+'-'+sample))
const cols = Number(columns)
const rows = Math.ceil(cells.length/cols)
let grid
const cw = Number(width)
for (const [i,name] of cells.entries()) {
  const file = path.join(base, name+'.png')
  if (!fs.existsSync(file)) { console.log('missing',name);continue }
  const p = PNG.sync.read(fs.readFileSync(file))
  const ch = Math.round(p.height*cw/p.width)
  if (!grid) grid = new PNG({width:cols*(cw+4), height:rows*(ch+4)})
  const x0 = (i%cols)*(cw+4)
  const y0 = Math.floor(i/cols)*(ch+4)
  const stride = p.width/cw
  for(let y=0;y<ch;y++) for(let x=0;x<cw;x++){
    const k = 4*((y0+y)*grid.width+x0+x)
    let r=0,g=0,b=0,n=0
    for (let sy=Math.floor(y*stride);sy<Math.min(p.height,Math.ceil((y+1)*stride));sy++)
      for(let sx=Math.floor(x*stride);sx<Math.min(p.width,Math.ceil((x+1)*stride));sx++){
        const off=4*(sy*p.width+sx)
        r+=p.data[off];g+=p.data[off+1];b+=p.data[off+2];n++
      }
    grid.data[k]=r/n;grid.data[k+1]=g/n;grid.data[k+2]=b/n;grid.data[k+3]=255
  }
}
if(grid)fs.writeFileSync(path.join(base,'grid-'+test+'.png'), PNG.sync.write(grid))
console.log(styles.join(' '))
