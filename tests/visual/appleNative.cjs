// Windows only, after npm run build:
// node_modules/electron/dist/electron.exe tests/visual/appleNative.cjs
// Uses the real native helper and off-screen Electron parent. All requests
// inside the WebView are intercepted and both browser profiles are temporary.
const { app, BrowserWindow } = require('electron')
const { execFileSync, spawn } = require('node:child_process')
const { copyFileSync, mkdirSync, mkdtempSync, readdirSync } = require('node:fs')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '../..')
const src = join(root, 'src/main/platforms/appleNative')
const build = join(root, 'build/apple-player')
mkdirSync(join(root,'.tmp'), { recursive: true })
const dir = mkdtempSync(join(root, '.tmp/apple-native-'))
app.setPath('userData', join(dir, 'electron'))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.commandLine.appendSwitch('proxy-server', '127.0.0.1:9')

async function run() {
  const dll = 'Microsoft.Web.WebView2.Core.dll'
  const exe = join(dir, 'SmokeTest.exe')
  for (const file of [dll,'WebView2Loader.dll']) copyFileSync(join(build,file),join(dir,file))
  execFileSync(join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
    '/nologo', '/platform:x64', '/codepage:65001', '/target:exe', '/main:SmokeTest', '/out:'+exe,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:'+join(dir,dll),
    '/resource:'+join(src,'Transport.js')+',Transport.js', join(__dirname,'AppleNativeFixture.cs'),
    ...readdirSync(src).filter(x=>x.endsWith('.cs')).map(x=>join(src,x))
  ], { stdio:'inherit', windowsHide:true })

  const win = new BrowserWindow({ width:1120,height:720,frame:false,show:false,skipTaskbar:true,
    webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false} })
  await win.loadURL('data:text/html,<body style="background:red">Test host</body>')
  win.setPosition(-20000,-16000)
  win.showInactive()
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE().toString()
  await new Promise((ok,fail)=>{
    const helper = spawn(exe,[hwnd, join(dir,'edge')], {
      windowsHide:true,stdio:['pipe','inherit','inherit'],
      env:{ ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--disable-background-networking --disable-component-update --no-first-run --host-resolver-rules="MAP * ~NOTFOUND" --proxy-server=127.0.0.1:9' }
    })
    const timeout = setTimeout(()=>helper.kill(),60000)
    helper.once('error',fail)
    helper.once('exit',code=>{
      clearTimeout(timeout)
      if(code===0) ok()
      else fail(Error('Native Apple panel check failed ('+code+')'))
    })
  })
  win.destroy()
}

app.whenReady().then(run).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
