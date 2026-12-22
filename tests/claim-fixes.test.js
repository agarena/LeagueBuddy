'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const poro = require('../core/poro')

function beijingDate(offsetDays = 0) {
  return new Date(Date.now() + 8 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10)
}

test('today local chest submission overrides stale server count only for the same account', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-chest-log-'))
  try {
    poro.configure({ dataDir: dir })
    const qq = { kind: 'qq', roleid: 'qq-openid' }
    const wx = { kind: 'wx', roleid: 'wx-openid' }
    const fresh = poro.withChestLog({ userLeft: 1, claimable: true }, qq)
    assert.equal(fresh.claimable, true)
    assert.equal(fresh.claimedLocal, undefined)

    fs.writeFileSync(path.join(dir, 'chest-log.json'), JSON.stringify({ date: beijingDate(0), source: 'submit', at: new Date().toISOString(), ret: '0' }))
    assert.equal(poro.withChestLog({ userLeft: 1, claimable: true }, qq).claimable, true, '旧版无账号记录不再生效')

    fs.writeFileSync(path.join(dir, 'chest-log.json'), JSON.stringify({
      version: 2,
      accounts: { [poro.chestAccountKey(qq)]: { date: beijingDate(-1), source: 'submit', at: new Date().toISOString(), ret: '0' } },
    }))
    assert.equal(poro.withChestLog({ userLeft: 1, claimable: true }, qq).claimable, true, '昨日记录不影响今天')

    fs.writeFileSync(path.join(dir, 'chest-log.json'), JSON.stringify({
      version: 2,
      accounts: { [poro.chestAccountKey(qq)]: { date: beijingDate(0), source: 'submit', at: new Date().toISOString(), ret: '0' } },
    }))
    const claimed = poro.withChestLog({ userLeft: 1, claimable: true }, qq)
    assert.equal(claimed.claimable, false)
    assert.equal(claimed.userLeft, 0)
    assert.equal(claimed.claimedLocal, true)
    const otherAccount = poro.withChestLog({ userLeft: 1, claimable: true }, wx)
    assert.equal(otherAccount.claimable, true, 'QQ 的本地记录不能影响微信账号')
    assert.equal(otherAccount.claimedLocal, undefined)
    const serverDone = poro.withChestLog({ userLeft: 0, claimable: false }, qq)
    assert.equal(serverDone.claimable, false)
    assert.equal(serverDone.claimedLocal, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('signin tier state follows official received semantics and reveals only the next tier', () => {
  const { buildSigninTiers } = poro
  const stages = [
    { stage: 1, rewards: [{ name: '猎人赏银', amount: 30 }] },
    { stage: 2, rewards: [{ name: '猎人赏银', amount: 10 }] },
    { stage: 3, rewards: [{ name: '猎人赏银', amount: 10 }] },
    { stage: 7, rewards: [{ name: '猎人赏银', amount: 10 }] },
  ]
  const before = {
    1: { total: 1, remain: 0, used: 1, expired: true },
    2: { total: 1, remain: 0, used: 1, expired: true },
    3: { total: 1, remain: 0, used: 1, expired: true },
    7: { total: 1, remain: 0, used: 1, expired: true },
  }
  let tiers = buildSigninTiers(stages, before, 17)
  assert.deepEqual(tiers.map((t) => t.received), [false, false, false, false])
  assert.deepEqual(tiers.map((t) => t.claimable), [true, false, false, false])

  const afterTwo = {
    ...before,
    1: { ...before[1], expired: false },
    2: { ...before[2], expired: false },
  }
  tiers = buildSigninTiers(stages, afterTwo, 17)
  assert.deepEqual(tiers.map((t) => t.received), [true, true, false, false])
  assert.deepEqual(tiers.map((t) => t.claimable), [false, false, true, false])

  const afterThree = { ...afterTwo, 3: { ...afterTwo[3], expired: false } }
  tiers = buildSigninTiers(stages, afterThree, 17)
  assert.deepEqual(tiers.map((t) => t.claimable), [false, false, false, true])

  const locked = buildSigninTiers(stages, before, 2)
  assert.deepEqual(locked.map((t) => t.unlocked), [true, true, false, false])
  assert.deepEqual(locked.map((t) => t.claimable), [true, false, false, false])
})

test('batch exchange keeps going after individual failures and still lists every item', () => {
  const source = read('core/poro.js')
  assert.match(source, /stopOnFailure = false/, '单个商品失败后继续兑换后续商品')
  assert.equal(/stopOnFailure = true/.test(source), false)
  const service = read('electron/claim-service.js')
  assert.match(service, /function shopPlaceholders/)
  assert.match(service, /stepPayload\.shopItems = \[task\.shopItem\]/, '每个勾选的商品都作为独立任务执行')
})

test('saved exchange config keeps drag order and quantities', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-exchange-config-'))
  try {
    poro.configure({ dataDir: dir })
    const saved = poro.saveConfig([
      { goodsId: 405, name: '改名卡', quantity: 1 },
      { goodsId: 402, name: '蓝色精粹x100', quantity: 2 },
    ])
    assert.deepEqual(saved.items.map((item) => [item.goodsId, item.quantity]), [[405, 1], [402, 2]])
    assert.deepEqual(poro.getConfig().items.map((item) => [item.goodsId, item.quantity]), [[405, 1], [402, 2]])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('signin parsing uses one Beijing date shift and truthy flags for string zero values', () => {
  const source = read('core/poro.js')
  assert.match(source, /const today = new Date\(Date\.now\(\) \+ 8 \* 3600e3\)\.getUTCDate\(\)/)
  assert.equal(/new Date\(Date\.now\(\) \+ 8 \* 3600e3\)\.getDate\(\)/.test(source), false)
  assert.match(source, /expired: truthyFlag\(v\.expire\)/)
  assert.match(source, /const initialFinished = truthyFlag\(statusMsg\.initial_finished\)/)
  assert.match(source, /function truthyFlag\(value\)\s*\{[^}]*String\(value\)\.toLowerCase\(\) === 'true'/s)
})

test('task list supports JSONP callback fallback and fragment query matches official area list', () => {
  const source = read('core/poro.js')
  assert.match(source, /callback=lolTaskCallback/)
  assert.match(source, /const areas = codes\.map\(\(\) => cred\.area\)\.join\(','\)/)
  assert.match(source, /`area=\$\{areas\}`/)
  assert.match(source, /任务状态读取失败（/)
  const claim = read('core/claim-center.js')
  assert.match(claim, /poro\.withChestLog \? poro\.withChestLog\(value, cred\) : value/)
})

test('accepted free chest request is reported as success even when mall count lags', () => {
  const source = read('core/poro.js')
  assert.match(source, /let confirmed = after\.userLeft < before\.userLeft/)
  assert.match(source, /for \(let attempt = 0; !confirmed && attempt < 2; attempt \+= 1\)/)
  assert.match(source, /ok: true,\s*confirmed: false,\s*pending: true,\s*summary: '免费宝箱领取成功/)
  assert.match(source, /v0\.2R02\/act\/\$\{idStr\}\/act\.desc\.js/)
  assert.match(source, /num < 125300 \? \[legacy, modern\] : \[modern, legacy\]/)
})
