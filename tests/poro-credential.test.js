'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { parseTencentCredential } = require('../core/poro')

test('parses WeChat cookie relay payload', () => {
  const cred = parseTencentCredential({
    'https://lol.qq.com': { access_token: 'wx-token', acctype: 'wx', appid: 'wx-app', openid: 'wx-openid' },
  })
  assert.deepEqual(cred, {
    cookie: 'acctype=wx; openid=wx-openid; access_token=wx-token; appid=wx-app',
    kind: 'wx',
    roleid: 'wx-openid',
  })
})

test('parses QQ MSDK cookie relay payload with acctype qq', () => {
  const cred = parseTencentCredential({
    'https://lol.qq.com': { acctype: 'qq', openid: 'qq-openid', access_token: 'qq-token', appid: '1100000000' },
  })
  assert.equal(cred.kind, 'qq')
  assert.equal(cred.roleid, 'qq-openid')
  assert.equal(cred.cookie, 'acctype=qq; openid=qq-openid; access_token=qq-token; appid=1100000000')
})

test('parses QQ uin/skey cookie relay payload', () => {
  const cred = parseTencentCredential({
    'https://lol.qq.com': { uin: 'o0012345678', skey: '@skey' },
  })
  assert.deepEqual(cred, {
    cookie: 'uin=o0012345678; skey=@skey',
    kind: 'qq',
    roleid: '12345678',
  })
})

test('accepts relay key with trailing slash or http scheme', () => {
  for (const key of ['https://lol.qq.com/', 'http://lol.qq.com']) {
    const cred = parseTencentCredential({
      [key]: { acctype: 'qq', openid: 'oid', access_token: 'tok', appid: 'app' },
    })
    assert.equal(cred && cred.kind, 'qq')
  }
})

test('returns null when relay payload has no usable credential', () => {
  assert.equal(parseTencentCredential(null), null)
  assert.equal(parseTencentCredential({}), null)
  assert.equal(parseTencentCredential({ 'https://lol.qq.com': { uin: 'o123', appid: '110' } }), null)
})
