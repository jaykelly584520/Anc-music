// Run after electron-builder. Compares the finished app with this checkout.
const asar = require('@electron/asar')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { unzipSync } = require('fflate')
const { version } = require('../package.json')
const build = fs.readFileSync('electron-builder.yml','utf8')
const folder = build.match(/^ +output: (dist-exe\d+)\s*$/m)?.[1]
const name = build.match(/^productName: ([a-zA-Z0-9-]+)\s*$/m)?.[1]
assert(folder && name)
const root = path.join(folder,'win-unpacked')
const resources = path.join(root, 'resources')
assert(!fs.existsSync(path.join(root, 'debug.log')))
assert(!fs.existsSync(path.join(resources, 'default_app.asar')))
const app = path.join(resources,'app.asar')
const read = file => asar.extractFile(app,path.normalize(file))
const pkg = JSON.parse(read('package.json'))
assert.equal(pkg.version, version)
const files = fs.readdirSync('out',{recursive:true,withFileTypes:true}).filter(d=>d.isFile()).map(d=>path.join(d.parentPath,d.name))
assert(files.length>20)
for(const file of files) assert(fs.readFileSync(file).equals(read(file)),file)
const main = read('out/main/index.js').toString()
const bridge = read('out/preload/index.js').toString()
for (const term of ['nas:audio-spec','update:changed','platforms:apple-open','platforms:apple-stop',
    'platforms:apple-state','platforms:apple-bounds','platforms:apple-command']) {
  assert(main.includes(term) && bridge.includes(term),term)
}
assert(main.includes('folium-qishui-1.0.2'))
const channel = JSON.parse(fs.readFileSync('src/main/update-channel.json','utf8'))
assert(main.includes(channel.repository))
assert(!main.includes('/debug/list'))
for(const entry of asar.listPackage(app)){
  assert(!/(?:^|[\\/])(?:\.tools|\.tmp|signing|\.env|userData)(?:[.\\/]|$)|\.(?:pfx|dpapi|key|sqlite|log|bak)$/i.test(entry),entry)
}
for (const file of ['LICENSE','NOTICE.md','stage-sources.json','stage-source.zip','licenses/tune/fusion-pixel-OFL.txt',
                    'licenses/nebbia-strokes/NOTICE.txt','qishui/LICENSE','qishui/LICENSE-api.txt','qishui/NOTICE.md']){
  assert(fs.readFileSync(path.join(resources,'lyrics',file)).equals(fs.readFileSync('build/stage-notices/'+file)),file)
}
const archive = unzipSync(fs.readFileSync(path.join(resources,'lyrics/stage-source.zip')))
for (const [filename,bytes] of Object.entries(archive)){
  assert(/^(?:src|vendor|tests\/visual|scripts|build)\/|^(?:package(-lock)?\.json|tsconfig(\.web|\.node)?\.json|electron-builder\.yml|electron\.vite\.config\.ts)$/.test(filename),filename)
  assert(!/(?:^|\/)\.|\.bak$|\.orig$|\/node_modules|\.(?:pfx|dpapi|key|sqlite|log)$/.test(filename),filename)
  assert(fs.readFileSync(filename).equals(bytes),filename)
}
for(const file of ['src/main/index.ts','src/main/platforms/appleNative/ApplePlayer.cs','scripts/build-apple.mjs','scripts/clean-out.mjs','src/preload/index.ts','vendor/folium-qishui-1.0.2/qishui/index.cjs',
                  'vendor/folium-qishui-1.0.2/sources-0.8.2.zip','src/renderer/src/App.tsx']) assert(archive[file], file)
const installer = path.join(folder,name+'-'+version+'-安装包.exe')
const digest = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const installed = process.argv[2]
for(const file of [name+'.exe','resources/app.asar','resources/ffmpeg.exe',
  ...['AncApple.exe','Microsoft.Web.WebView2.Core.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt'].map(f=>'resources/apple-player/'+f),
  'resources/icon.ico','resources/lyrics/stage-source.zip','resources/lyrics/qishui/NOTICE.md']){
  const packed = path.join(root,file)
  assert(fs.statSync(packed).size>0,file)
  if (file.startsWith('resources/apple-player/')) assert.equal(digest(packed),digest(path.join('build/apple-player',path.basename(file))),file)
  if(installed) assert.equal(digest(path.join(installed,file)),digest(packed),file)
}
assert(fs.statSync(installer).size > 100000000)
assert(fs.statSync(installer+'.blockmap').size > 10000)
assert(fs.statSync(installer).mtimeMs >= fs.statSync('out/main/index.js').mtimeMs)
console.log(JSON.stringify({name,version,output:files.length,sources:Object.keys(archive).length,installed:!!installed,
  size:fs.statSync(installer).size,sha256:digest(installer)}))
