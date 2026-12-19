'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

test('release stamp formats Beijing time regardless of host timezone', async () => {
  const { formatStamp, parseStamp } = await import('../tools/release-stamp.mjs')
  assert.equal(formatStamp(new Date('2026-12-18T13:04:00Z')), '202612182104')
  assert.equal(formatStamp(new Date('2026-12-18T16:05:00Z')), '202612190005')
  assert.equal(parseStamp('202612182104'), Date.parse('2026-12-18T21:04:00+08:00'))
  assert.equal(parseStamp('202613182104'), null)
  assert.equal(parseStamp('bad'), null)
})

test('package name embeds build stamp and parses back', async () => {
  const { buildZipName, parseZipName } = await import('../tools/release-stamp.mjs')
  const name = buildZipName('1.0.0', '202612182104')
  assert.equal(name, 'LeagueBuddy-1.0.0-202612182104-x64.zip')
  assert.deepEqual(parseZipName(name), { version: '1.0.0', stamp: '202612182104' })
  assert.equal(parseZipName('LeagueBuddy-1.0.0-x64.zip'), null)
  assert.equal(parseZipName('LeagueBuddy-1.0.0-202612182104-x64.zip.bak'), null)
})
