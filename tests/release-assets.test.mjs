import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { verifyReleaseAssets } from '../scripts/verify-release-assets.mjs'

const tag = 'v2.14.18'
const filename = 'anc-win-x64-2.14.18.exe'
const bytes = Buffer.from('MZ test fixture; not executable')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const channel = { publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }

function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'anc-release-test-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const payload = JSON.stringify({
    schema: 1, target: 'anc-win-x64', version: tag.slice(1), notes: 'test',
    size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
    ...overrides
  })
  const signature = sign(null, Buffer.from(payload), privateKey).toString('base64')
  const manifest = join(dir, 'anc-stable.json')
  const installer = join(dir, filename)
  writeFileSync(manifest, JSON.stringify({ payload, signature }))
  writeFileSync(installer, bytes)
  return { dir, installer, manifest, payload, signature }
}

test('accepts a matching signed pair', async t => {
  const { dir } = fixture(t)
  assert.equal((await verifyReleaseAssets(tag, dir, channel)).version, '2.14.18')
})
test('rejects a missing manifest', async t => {
  const { dir, manifest } = fixture(t)
  unlinkSync(manifest)
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), /anc-stable.json/)
})
test('rejects a modified signed payload', async t => {
  const { dir, manifest, payload, signature } = fixture(t)
  writeFileSync(manifest, JSON.stringify({ payload: payload.replace('test', 'edit'), signature }))
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), { code: 'signature' })
})
test('rejects a signed manifest for a different version', async t => {
  const { dir } = fixture(t, { version: '2.14.17' })
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), /版本与 tag/)
})
test('rejects a missing installer', async t => {
  const { dir, installer } = fixture(t)
  unlinkSync(installer)
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), /缺少对应版本/)
})
test('rejects modified installer bytes even if size matches', async t => {
  const { dir, installer } = fixture(t)
  writeFileSync(installer, Buffer.alloc(bytes.length))
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), /SHA-256/)
})
test('rejects an installer with a different size', async t => {
  const { dir, installer } = fixture(t)
  writeFileSync(installer, Buffer.concat([bytes, Buffer.from([0])]))
  await assert.rejects(verifyReleaseAssets(tag, dir, channel), /大小/)
})
