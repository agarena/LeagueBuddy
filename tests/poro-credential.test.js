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

test('parses observed QQ MSDK cookie relay payload with acctype qc', () => {
  const cred = parseTencentCredential({
    'https://lol.qq.com': {
      acctype: 'qc',
      appid: '1110657564',
      openid: '0123456789abcdef0123456789abcdef',
      access_token: 'fedcba9876543210fedcba9876543210',
    },
  })
  assert.equal(cred.kind, 'qq')
  assert.equal(cred.roleid, '0123456789abcdef0123456789abcdef')
  assert.equal(cred.cookie, 'acctype=qc; openid=0123456789abcdef0123456789abcdef; access_token=fedcba9876543210fedcba9876543210; appid=1110657564')
})

test('QQ DAOJU queries carry trans gopenid param, WeChat queries stay unchanged', () => {
  const { daojuQuery } = require('../core/poro')
  const parts = ['_service=goods.lol.judou.limit', '_zone_id=9']
  const qq = daojuQuery({ kind: 'qq' }, parts)
  assert.match(qq, /_need_trans_gopenid=1/)
  assert.equal(qq.match(/_need_trans_gopenid=1/g).length, 1)
  assert.equal(daojuQuery({ kind: 'qq' }, [...parts, '_need_trans_gopenid=1']).match(/_need_trans_gopenid=1/g).length, 1)
  assert.equal(daojuQuery({ kind: 'wx' }, parts), parts.join('&'))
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
