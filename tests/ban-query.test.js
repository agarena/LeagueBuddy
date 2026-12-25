'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const banQuery = require('../core/ban-query')
const { normalizeSettings } = require('../core/app-settings')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-ban-query-'))
}

test('QQ 校验与批量列表解析', () => {
  assert.equal(banQuery.normalizeQq(' 123456 '), '123456')
  assert.equal(banQuery.normalizeQq('123'), '')
  assert.equal(banQuery.normalizeQq('abcdef'), '')
  const parsed = banQuery.parseQqList('123456, 654321\n123456; bad 22222')
  assert.deepEqual(parsed.valid, ['123456', '654321', '22222'])
  assert.deepEqual(parsed.invalid, ['bad'])
})

test('4png 响应归一化：正常、封禁、冻结与时间提取', () => {
  const normal = banQuery.normalize4png({ code: 200, msg: '账号正常', data: { return: '正常' } }, '123456')
  assert.equal(normal.status, 'normal')
  assert.equal(normal.statusText, '正常')

  const banned = banQuery.normalize4png({
    code: 200,
    msg: '此账号已被封禁',
    data: {
      return: '封禁',
      banmsg: '账号123456封禁至 2031-1-2 14:03:37，距离解封还有 1987天2小时32分41秒',
      rammsg: '距离解封还有 1987天2小时32分41秒',
    },
  }, '123456')
  assert.equal(banned.status, 'banned')
  assert.equal(banned.endTime, '2031-01-02 14:03:37')
  assert.match(banned.remaining, /1987天/)
  assert.match(banned.reason, /封禁至/)

  const frozen = banQuery.normalize4png({ code: 200, msg: '账号冻结中', data: { return: '冻结' } }, '123456')
  assert.equal(frozen.status, 'frozen')
})

test('cseu 响应归一化与错误码', () => {
  const ok = banQuery.normalizeCseu({
    code: 0,
    msg: '查询QQ:123456\n账号状态:正常',
    data: { qq: '123456', status: 'normal', status_text: '正常' },
  }, '123456')
  assert.equal(ok.status, 'normal')
  assert.equal(ok.statusText, '正常')

  assert.throws(() => banQuery.normalizeCseu({ code: 1002, msg: 'bad key' }, '123456'), /API Key 无效/)
})

test('queryBan：按服务商调用接口并校验输入', async () => {
  const calls = []
  const result = await banQuery.queryBan({ qq: '123456', provider: '4png', token: 'tok' }, {
    now: () => 123456789,
    requestJson: async (req) => {
      calls.push(req)
      return { status: 200, json: { code: 200, msg: '此账号正常', data: { return: '正常' } } }
    },
  })
  assert.equal(calls[0].method, 'GET')
  assert.match(calls[0].url, /qq=123456/)
  assert.match(calls[0].url, /token=tok/)
  assert.equal(result.status, 'normal')
  assert.equal(result.checkedAt, 123456789)

  const cseuCalls = []
  const cseuResult = await banQuery.queryBan({ qq: '654321', provider: 'cseu', token: 'key' }, {
    requestJson: async (req) => {
      cseuCalls.push(req)
      return { status: 200, json: { code: 0, msg: '账号冻结中', data: { status: 'banned', status_text: '账号冻结中' } } }
    },
  })
  assert.equal(cseuCalls[0].method, 'POST')
  assert.deepEqual(cseuCalls[0].body, { qq: '654321', key: 'key' })
  assert.equal(cseuResult.status, 'frozen')

  await assert.rejects(() => banQuery.queryBan({ qq: '123', provider: '4png', token: 'tok' }), /5 到 12 位/)
  await assert.rejects(() => banQuery.queryBan({ qq: '123456', provider: '4png', token: '' }), /配置接口 Token/)
})

test('收藏存储：增删改、记录查询结果并持久化', () => {
  const dir = tempDir()
  banQuery.configure({ dataDir: dir })
  const added = banQuery.addFavorite({ qq: '123456', alias: '主号', note: '测试' })
  assert.equal(added.qq, '123456')
  assert.equal(banQuery.listFavorites().length, 1)
  const updated = banQuery.updateFavorite('123456', { note: '好友号' })
  assert.equal(updated.note, '好友号')
  const recorded = banQuery.recordResult({ qq: '123456', status: 'banned', statusText: '封禁', checkedAt: 999 })
  assert.equal(recorded.lastStatus, 'banned')
  assert.equal(recorded.lastCheckedAt, 999)
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'ban-query.json'), 'utf8'))
  assert.equal(raw.favorites[0].lastStatus, 'banned')
  assert.equal(banQuery.removeFavorite('123456'), true)
  assert.equal(banQuery.removeFavorite('123456'), false)
  assert.equal(banQuery.listFavorites().length, 0)
})

test('设置与界面接入：封号查询页签、IPC 和 preload 已注册', () => {
  const cfg = normalizeSettings({ banQuery: { provider: 'cseu', token: ' abc ' } })
  assert.deepEqual(cfg.banQuery, { provider: 'cseu', token: 'abc' })
  assert.equal(normalizeSettings({ banQuery: { provider: 'bad' } }).banQuery.provider, '4png')
  const root = path.join(__dirname, '..')
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  assert.match(read('src/App.jsx'), /BanQueryPage|TABS/)
  assert.ok(!read('src/App.jsx').includes("key: 'ban', label: '封号查询'"), '封号查询页签已搁置，不再出现在顶栏')
  assert.match(read('src/App.jsx'), /handleRefreshAll/)
  assert.match(read('electron/main.js'), /registerBanQueryIpc/)
  for (const text of ['banQuery:', 'banQueryBatch:', 'banFavoritesList:', 'banFavoriteAdd:', 'onBanBatchProgress:']) {
    assert.ok(read('electron/preload.js').includes(text), `preload missing ${text}`)
  }
  const page = read('src/pages/BanQueryPage.jsx')
  for (const text of ['单个查询', '批量查询 / 管理', '收藏', '接口配置']) {
    assert.ok(page.includes(text), `BanQueryPage missing ${text}`)
  }
})
