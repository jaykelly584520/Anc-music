// The app ships the WebView2 loader, never a browser runtime or a user profile.
// Use the .NET Framework compiler included with 64-bit Windows.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'

if (process.platform !== 'win32') process.exit(0)
const version = '1.0.4314.35'
const sha = '90778deb1b77e36292828b4b5833c9255c27533f40e0ddd55891ae718944edc4'
const cache = join('.tools', 'webview2', version)
const file = join(cache, 'sdk.nupkg')
const dest = join('build', 'apple-player')
const dll = 'Microsoft.Web.WebView2.Core.dll'
const paths = ['lib/net462/' + dll, 'build/native/x64/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt']
const download = async () => {
  const res = await fetch('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
    version + '/microsoft.web.webview2.' + version + '.nupkg', { signal: AbortSignal.timeout(90000) })
  if (!res.ok) throw Error('WebView2 SDK download failed: ' + res.status)
  return Buffer.from(await res.arrayBuffer())
}
const sdk = existsSync(file) ? readFileSync(file) : await download()
if (createHash('sha256').update(sdk).digest('hex') !== sha) throw Error('WebView2 SDK checksum failed')
mkdirSync(cache, { recursive: true })
if (!existsSync(file)) writeFileSync(file, sdk)
mkdirSync(dest, { recursive: true })
const entries = unzipSync(sdk, { filter: entry => paths.includes(entry.name) })
for (const name of paths) writeFileSync(join(dest, name.split('/').pop()), entries[name])
const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
execFileSync(compiler, [
  '/nologo', '/optimize+', '/utf8output', '/platform:x64', '/codepage:65001', '/target:exe',
  '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
  '/reference:' + join(dest, dll), '/out:' + join(dest, 'AncApple.exe'),
  '/resource:' + join('src','main','platforms','appleNative','Transport.js') + ',Transport.js',
  ...['ApplePlayer.cs','TrackPlayer.cs','MyPlaylists.cs'].map(name => join('src','main','platforms','appleNative',name))
], { stdio: 'inherit', windowsHide: true })
