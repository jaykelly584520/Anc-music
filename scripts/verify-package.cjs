// Run after electron-builder. Compares the finished app with this checkout.
const asar = require('@electron/asar')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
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
for (const term of ['nas:audio-spec','update:changed','app:open-licenses','platforms:apple-open','platforms:apple-stop',
    'platforms:apple-state','platforms:apple-bounds','platforms:apple-command']) {
  assert(main.includes(term) && bridge.includes(term),term)
}
assert(main.includes('folium-qishui-1.0.2'))
const channel = JSON.parse(fs.readFileSync('src/main/update-channel.json','utf8'))
assert(main.includes(channel.repository))
assert(!main.includes('/debug/list'))
for(const entry of asar.listPackage(app)){
  assert(!/(?:^|[\\/])(?:\.tools|\.tmp|signing|\.env|userData)(?:[.\\/]|$)|\.(?:pfx|dpapi|key|sqlite|log|bak)$/i.test(entry),entry)
  assert(!/(?:^|[\\/])stage-source\.zip$/i.test(entry),entry)
}
const notices = path.join(resources, 'lyrics')
const listFiles = dir => fs.readdirSync(dir, {recursive:true, withFileTypes:true})
  .filter(d => d.isFile()).map(d => path.relative(dir, path.join(d.parentPath, d.name)).replaceAll('\\','/'))
const folia = 'vendor/folia-0.8.4'
const qishui = 'vendor/folium-qishui-1.0.2'
const noticeFiles = ['SOURCE.txt','LICENSE','NOTICE.md','stage-sources.json',
  'qishui/LICENSE','qishui/LICENSE-api.txt','qishui/NOTICE.md',
  ...listFiles(folia + '/licenses').map(file => 'licenses/' + file)]
assert.deepEqual(listFiles(notices).sort(), noticeFiles.sort(), '授权文件不完整或夹带了额外文件')
for (const file of noticeFiles) {
  const original = file === 'SOURCE.txt' ? 'build/stage-notices/SOURCE.txt'
    : file.startsWith('qishui/') ? path.join(qishui, path.basename(file)) : path.join(folia, file)
  assert(fs.readFileSync(path.join(notices,file)).equals(fs.readFileSync(original)),file)
}
const sourceInfo = fs.readFileSync(path.join(notices, 'SOURCE.txt'), 'utf8').split(/\r?\n/)
const repo = 'https://github.com/' + channel.repository
assert(sourceInfo.includes(repo + '/archive/refs/tags/v' + version + '.zip'))
assert(sourceInfo.includes(repo + '/releases/tag/v' + version))
const installer = path.join(folder,name+'-'+version+'-安装包.exe')
const digest = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const installed = process.argv[2]
for(const file of [name+'.exe','resources/app.asar','resources/ffmpeg.exe',
  ...['AncApple.exe','Microsoft.Web.WebView2.Core.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt'].map(f=>'resources/apple-player/'+f),
  'resources/icon.ico', ...noticeFiles.map(file => 'resources/lyrics/' + file)]){
  const packed = path.join(root,file)
  assert(fs.statSync(packed).size>0,file)
  if (file.startsWith('resources/apple-player/')) assert.equal(digest(packed),digest(path.join('build/apple-player',path.basename(file))),file)
  if(installed) assert.equal(digest(path.join(installed,file)),digest(packed),file)
}
assert(fs.statSync(installer).size > 100000000)
assert(fs.statSync(installer+'.blockmap').size > 10000)
assert(fs.statSync(installer).mtimeMs >= fs.statSync('out/main/index.js').mtimeMs)
console.log(JSON.stringify({name,version,output:files.length,notices:noticeFiles.length,installed:!!installed,
  size:fs.statSync(installer).size,sha256:digest(installer)}))
