'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { validate, compareVersion } = require('../core/app-update')

test('validate keeps backward compatibility with schemaVersion 1 latest.json without releases', () => {
  const old = {
    schemaVersion: 1,
    version: '1.1.1',
    publishedAt: '2026-12-20T17:58:00+08:00',
    notes: 'old notes',
    downloadUrl: 'https://skin-advisor-58797.app.workbuddy.host/assets/downloads/LeagueBuddy-1.1.1-202612201758-x64.zip?sharecode=2SLFJLFSPC',
    sha256: '7bd292d0e2ebe8b1e5e785a94d91ad852617998e5a1fdd480931191bdd6c3a99',
    size: 126726271,
  }
  const out = validate(old)
  assert.ok(out)
  assert.equal(out.version, '1.1.1')
  assert.equal(out.sha256, '7BD292D0E2EBE8B1E5E785A94D91AD852617998E5A1FDD480931191BDD6C3A99')
  assert.equal(out.size, 126726271)
  assert.deepEqual(out.releases, [])
})

test('validate parses optional releases and drops invalid entries safely', () => {
  const out = validate({
    schemaVersion: 1,
    version: '1.1.20',
    notes: 'new',
    downloadUrl: 'https://skin-advisor-58797.app.workbuddy.host/assets/downloads/LeagueBuddy-1.1.20-202612211200-x64.zip?id=1',
    sha256: 'a'.repeat(64),
    size: 100,
    releases: [
      { version: '1.1.20', publishedAt: '2026-12-21', notes: 'latest', size: 100, sha256: 'b'.repeat(64) },
      { version: 'not-version', notes: 'bad' },
      { version: '1.1.19', publishedAt: 42, notes: 'x'.repeat(5000), downloadUrl: 'javascript:alert(1)', size: -3 },
      null,
    ],
  })
  assert.ok(out)
  assert.equal(out.releases.length, 2)
  assert.equal(out.releases[0].version, '1.1.20')
  assert.equal(out.releases[0].sha256, 'B'.repeat(64))
  assert.equal(out.releases[1].version, '1.1.19')
  assert.equal(out.releases[1].publishedAt, '')
  assert.equal(out.releases[1].notes.length, 1600)
  assert.equal(out.releases[1].downloadUrl, undefined)
  assert.equal(out.releases[1].size, undefined)
})

test('validate rejects malformed schema, version, URL and oversized fields', () => {
  const base = {
    schemaVersion: 1,
    version: '1.1.2',
    notes: 'ok',
    downloadUrl: 'https://skin-advisor-58797.app.workbuddy.host/x.zip',
    sha256: 'c'.repeat(64),
    size: 10,
  }
  assert.equal(validate(null), null)
  assert.equal(validate({ ...base, schemaVersion: 2 }), null)
  assert.equal(validate({ ...base, version: 'bad' }), null)
  assert.equal(validate({ ...base, downloadUrl: 'not-a-url' }), null)
  assert.equal(validate({ ...base, downloadUrl: 'javascript:alert(1)' }), null)
  const long = validate({ ...base, notes: 'n'.repeat(20000), sha256: 'bad' })
  assert.ok(long)
  assert.equal(long.notes.length, 8000)
  assert.equal(long.sha256, '')
  assert.equal(compareVersion('1.1.10', '1.1.2'), 1)
  assert.equal(compareVersion('1.1.2', '1.1.2'), 0)
})
