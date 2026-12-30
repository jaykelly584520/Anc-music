import { test } from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import http from 'node:http'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { deleteNasFile } from '../src/main/nasfs.ts'

let identity = 0
const account = (extra = {}) => ({ baseUrl: 'http://nas.example:5666', username: `test-${++identity}`, password: 'test-password', ...extra })
const path = '/vol1/1000/Music/a b.flac'
const shares = '<D:multistatus><D:displayname>Music</D:displayname></D:multistatus>'

function transport(t, responses) {
  const calls = []
  t.mock.method(http, 'request', () => { assert.fail('NAS credentials must never use HTTP') })
  t.mock.method(https, 'request', (url, options) => {
    calls.push({ url: String(url), ...options })
    assert.equal(url.protocol, 'https:')
    assert.equal(options.rejectUnauthorized, true)
    const req = new EventEmitter()
    req.write = () => {}
    req.destroy = error => { if (error) queueMicrotask(() => req.emit('error', error)); return req }
    req.end = () => queueMicrotask(() => {
      const next = responses.shift()
      assert.ok(next, 'unexpected network request')
      if (next.error) return req.emit('error', next.error)
      const res = new PassThrough()
      res.statusCode = next.status
      res.headers = next.headers ?? {}
      req.emit('response', res)
      if (next.aborted) res.emit('aborted')
      else res.end(next.body ?? '')
    })
    return req
  })
  return calls
}

test('NAS deletion uses verified HTTPS even when music login uses HTTP, then verifies absence', async t => {
  const calls = transport(t, [{ status: 200 }, { status: 207, body: shares }, { status: 204 }, { status: 404 }])
  assert.deepEqual(await deleteNasFile(account(), path), { path, via: 'https://nas.example:5006' })
  assert.deepEqual(calls.map(c => c.method), ['OPTIONS', 'PROPFIND', 'DELETE', 'PROPFIND'])
  assert.equal(calls[2].url, 'https://nas.example:5006/Music/a%20b.flac')
  assert.equal(calls[3].headers.Depth, '0')
})

test('untrusted certificate stops deletion without HTTP downgrade or retries', async t => {
  const calls = transport(t, [{ error: Object.assign(new Error('untrusted'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }) }])
  await assert.rejects(deleteNasFile(account(), path), { code: 4712 })
  assert.equal(calls.length, 1)
})

test('unreachable HTTPS and redirects never trigger an HTTP fallback', async t => {
  for (const failure of [{ error: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) }, { status: 302, headers: { location: 'http://nas.example:5005/' } }]) {
    const calls = transport(t, [failure])
    await assert.rejects(deleteNasFile(account(), path), { code: 4701 })
    assert.equal(calls.length, 1)
    t.mock.restoreAll()
  }
})

test('share roots and traversal paths are rejected before any authenticated request', async t => {
  const calls = transport(t, [])
  for (const invalid of ['/vol1/1000/Music', '/vol1/1000/Music/', '/vol1/1000/Music/../other.flac', '/vol1/1000/Music/./a.flac', '/vol1/1000/Music//a.flac', '/vol1/1000/Music/a\\b.flac', 'vol1/1000/Music/a.flac']) {
    await assert.rejects(deleteNasFile(account(), invalid), { code: 4703 })
  }
  assert.equal(calls.length, 0)
})

test('non-web or embedded-credential NAS URLs are rejected before network access', async t => {
  const calls = transport(t, [])
  for (const baseUrl of ['ftp://nas.example', 'https://user:password@nas.example', 'not a URL']) {
    await assert.rejects(deleteNasFile(account({ baseUrl }), path), { code: 4705 })
  }
  assert.equal(calls.length, 0)
})

test('IPv6 NAS addresses retain valid brackets and use HTTPS WebDAV', async t => {
  const calls = transport(t, [{ status: 200 }, { status: 207, body: shares }, { status: 204 }, { status: 404 }])
  await deleteNasFile(account({ baseUrl: 'http://[::1]:5666' }), path)
  assert.equal(calls[2].url, 'https://[::1]:5006/Music/a%20b.flac')
})

test('credential changes do not reuse another login sharing the same password suffix', async t => {
  const c = account({ password: 'first-password' })
  const calls = transport(t, [{ status: 200 }, { status: 207, body: shares }, { status: 204 }, { status: 404 }, { status: 401 }])
  await deleteNasFile(c, path)
  await assert.rejects(deleteNasFile({ ...c, password: 'second-password' }, path), { code: 4706 })
  assert.equal(calls.at(-1).method, 'OPTIONS')
})

test('an interrupted or oversized response rejects rather than hanging', async t => {
  for (const response of [{ status: 207, aborted: true }, { status: 207, body: 'x'.repeat(400001) }]) {
    transport(t, [{ status: 200 }, response])
    await assert.rejects(deleteNasFile(account(), path), { code: 4713 })
    t.mock.restoreAll()
  }
})

test('accepted DELETE is not reported complete while the file still exists', async t => {
  transport(t, [{ status: 200 }, { status: 207, body: shares }, { status: 202 }, { status: 207 }])
  await assert.rejects(deleteNasFile(account(), path), { code: 4711 })
})
