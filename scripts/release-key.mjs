// This module is for the release workstation only. Never include the private key in a package.
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const directory = new URL('../.tools/signing/', import.meta.url)
const privatePath = new URL('anc-update-v1.dpapi', directory)
const publicPath = new URL('../src/main/update-channel.json', import.meta.url)

function dpapi(data, mode) {
  if (process.platform !== 'win32') throw Error('签名工具仅支持 Windows。')
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $buffer = [IO.MemoryStream]::new()
    [Console]::OpenStandardInput().CopyTo($buffer)
    $data = [Security.Cryptography.ProtectedData]::${mode}($buffer.ToArray(), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::OpenStandardOutput().Write($data, 0, $data.Length)
  `], { input: data, windowsHide: true, maxBuffer: 1024 * 64, timeout: 20000 })
  if (result.status || !result.stdout?.length) throw Error('当前 Windows 用户无法使用本机发布密钥。')
  return result.stdout
}

export function signManifest(payload) {
  const config = JSON.parse(readFileSync(publicPath,'utf8'))
  const bytes = dpapi(readFileSync(privatePath), 'Unprotect')
  try {
    const privateKey = createPrivateKey({key:bytes, type:'pkcs8', format:'der'})
    const pub = createPublicKey(privateKey).export({type:'spki',format:'der'}).toString('base64')
    if (pub !== config.publicKey) throw Error('客户端公钥与本机签名密钥不匹配。')
    const signature = sign(null, Buffer.from(payload), privateKey).toString('base64')
    return JSON.stringify({ payload, signature })
  } finally { bytes.fill(0) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] !== 'init') throw Error('仅供首次在发布电脑上运行，请使用 init。')
  if (existsSync(privatePath) || existsSync(publicPath)) throw Error('已经存在密钥或公钥配置，拒绝覆盖。')
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const bytes = privateKey.export({ format:'der', type:'pkcs8' })
  try {
    const encrypted = dpapi(bytes, 'Protect')
    if (!dpapi(encrypted,'Unprotect').equals(bytes)) throw Error('发布密钥自检失败。')
    mkdirSync(directory, { recursive:true })
    writeFileSync(privatePath, encrypted, {mode:0o600, flag:'wx'})
    writeFileSync(publicPath, JSON.stringify({
      repository: 'jaykelly584520/Anc-music',
      publicKey: publicKey.export({ format:'der', type:'spki' }).toString('base64')
    },null,2) + '\n', {flag:'wx'})
    console.log('发布密钥已保存在当前工作区，Windows 用户保护已验证。')
  } finally { bytes.fill(0) }
}
