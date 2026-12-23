'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  DEFAULT_CONFIG,
  DAILY_FILE,
  localDateKey,
  normalizeConfig,
  actionsForConfig,
  createAutoClaimStore,
} = require('../core/auto-claim')
const { buildClaimNotification } = require('../core/claim-notify')
const { FRAGMENTS, normalizeItemName, findFragmentForGoods } = require('../core/poro')

const ROOT = path.resolve(__dirname, '..')

test('auto claim config defaults to off with free actions ready and shop spending off', () => {
  assert.equal(DEFAULT_CONFIG.enabled, false)
  assert.deepEqual(DEFAULT_CONFIG.actions, { signin: true, chest: true, missions: true, grants: true, events: true, shop: false })
  assert.deepEqual(actionsForConfig(DEFAULT_CONFIG), [])
  assert.deepEqual(actionsForConfig({ ...DEFAULT_CONFIG, enabled: true }), ['signin', 'tiers', 'chest', 'missions', 'grants', 'events'])
  const cfg = normalizeConfig({ enabled: true, actions: { signin: false, shop: true, unknown: true } })
  assert.equal(cfg.actions.signin, false)
  assert.equal(cfg.actions.shop, true)
  assert.equal('unknown' in cfg.actions, false)
  assert.deepEqual(actionsForConfig(cfg), ['chest', 'missions', 'grants', 'events', 'shop'])
})

test('auto claim store round-trips config and last result', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loot-claim-store-'))
  try {
    const store = createAutoClaimStore({ dataDir: dir })
    assert.equal(store.getConfig().enabled, false)
    assert.equal(store.getLast(), null)
    const saved = store.saveConfig({ enabled: true, actions: { signin: true, chest: false, missions: true, grants: false, events: true, shop: true } })
    assert.equal(saved.enabled, true)
    assert.equal(saved.actions.chest, false)
    assert.equal(saved.actions.shop, true)
    assert.ok(saved.updatedAt)
    const loaded = store.getConfig()
    assert.deepEqual(loaded.actions, saved.actions)

    store.saveLast({
      ok: false,
      counts: { total: 2, succeeded: 1, failed: 1 },
      tasks: [
        { key: 'signin', label: '喜庆魄罗签到', ok: true, skipped: false, summary: '签到成功' },
        { key: 'chest', label: '商城每日宝箱', ok: false, skipped: false, summary: '超时' },
      ],
    })
    const last = store.getLast()
    assert.equal(last.ok, false)
    assert.equal(last.tasks[1].summary, '超时')
    assert.equal(last.counts.failed, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('auto claim daily record: first claim per local day, legacy last-result fallback', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loot-claim-daily-'))
  try {
    const store = createAutoClaimStore({ dataDir: dir })
    assert.equal(store.getDaily(), null)
    assert.equal(localDateKey(new Date(2026, 0, 5, 23, 59, 0)), '2026-01-05')
    assert.equal(localDateKey(new Date(2026, 11, 23, 0, 0, 1)), '2026-12-23')

    // 兼容旧版本：没有每日记录文件时，用最近一次自动领取结果的时间兜底
    const stamp = new Date(2026, 11, 23, 9, 30, 0)
    fs.writeFileSync(path.join(dir, 'auto-claim-last.json'), JSON.stringify({ at: stamp.toISOString(), ok: true, tasks: [] }), 'utf8')
    const inferred = store.getDaily()
    assert.equal(inferred.date, '2026-12-23')
    assert.equal(inferred.inferred, true)

    // 新记录写入后优先读每日记录
    const marked = store.markDaily('2026-12-23', stamp.toISOString())
    assert.equal(marked.date, '2026-12-23')
    assert.ok(fs.existsSync(path.join(dir, DAILY_FILE)))
    const saved = store.getDaily()
    assert.equal(saved.date, '2026-12-23')
    assert.equal(saved.inferred, undefined)

    // 第二天记录覆盖前一天
    store.markDaily('2026-12-24', new Date(2026, 11, 24, 8, 0, 0).toISOString())
    assert.equal(store.getDaily().date, '2026-12-24')

    // 非法日期键回退为今天
    store.markDaily('bogus')
    assert.equal(store.getDaily().date, localDateKey(new Date()))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('notification summarizes all success and lists failures with the rest succeeded', () => {
  const allOk = buildClaimNotification({
    tasks: [
      { label: '喜庆魄罗签到', ok: true },
      { label: '商城每日宝箱', ok: true },
    ],
  })
  assert.equal(allOk.title, 'LeagueBuddy 自动领取完成')
  assert.match(allOk.body, /全部 2 项已完成/)
  assert.match(allOk.body, /喜庆魄罗签到、商城每日宝箱/)

  const partial = buildClaimNotification({
    tasks: [
      { label: '喜庆魄罗签到', ok: true },
      { label: '商城每日宝箱', ok: false, summary: '请求超时' },
      { label: '任务奖励·每日首胜', ok: true },
      { label: '待选奖励', ok: true },
    ],
  })
  assert.equal(partial.title, '自动领取完成：3 项成功，1 项失败')
  assert.match(partial.body, /商城每日宝箱：请求超时/)
  assert.match(partial.body, /其余 3 项已完成/)
  assert.equal(partial.ok, false)

  const allFailed = buildClaimNotification({ tasks: [{ label: '商城每日宝箱', ok: false, summary: '未执行：登录态失效' }] })
  assert.equal(allFailed.title, '自动领取未完成：1 项失败')
  assert.match(allFailed.body, /未执行：登录态失效/)

  const many = buildClaimNotification({
    tasks: [
      { label: 'A', ok: false, summary: '失败1' },
      { label: 'B', ok: false, summary: '失败2' },
      { label: 'C', ok: false, summary: '失败3' },
      { label: 'D', ok: false, summary: '失败4' },
    ],
  })
  assert.match(many.body, /另有 1 项失败/)
  assert.match(many.body, /点击查看详情/)
  assert.equal(buildClaimNotification({ tasks: [] }).body, '本次没有需要领取的项目')
})

test('notification drops duplicated item names and keeps each failure on its own line', () => {
  const result = buildClaimNotification({
    tasks: [
      { label: '喜庆魄罗签到', ok: true, summary: '签到成功（本月第 13 天）' },
      { label: '赏金魄罗商店·皮肤碎片-圣诞开心鬼 提莫', ok: false, summary: '皮肤碎片-圣诞开心鬼 提莫：已达兑换上限，无法兑换' },
      { label: '赏金魄罗商店·皮肤碎片-雪装 奈德丽', ok: false, summary: '皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换' },
      { label: '赏金魄罗商店·皮肤碎片-圣诞驯鹿 赫卡里姆', ok: false, summary: '皮肤碎片-圣诞驯鹿 赫卡里姆：已达兑换上限，无法兑换' },
    ],
  })
  assert.equal(result.title, '自动领取完成：1 项成功，3 项失败')
  const lines = result.body.split('\n')
  assert.equal(lines[0], '赏金魄罗商店：')
  assert.equal(lines[1], '· 皮肤碎片-圣诞开心鬼 提莫：已达兑换上限，无法兑换')
  assert.equal(lines[2], '· 皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换')
  assert.equal(lines[3], '· 皮肤碎片-圣诞驯鹿 赫卡里姆：已达兑换上限，无法兑换')
  assert.equal(lines[4], '其余 1 项已完成')
  assert.equal(/提莫：皮肤碎片|奈德丽：皮肤碎片|赫卡里姆：皮肤碎片/.test(result.body), false)

  const single = buildClaimNotification({
    tasks: [{ label: '赏金魄罗商店·皮肤碎片-雪装 奈德丽', ok: false, summary: '皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换' }],
  })
  assert.equal(single.body, '赏金魄罗商店·皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换')

  const mixed = buildClaimNotification({
    tasks: [
      { label: '商城每日宝箱', ok: false, summary: '请求超时' },
      { label: '赏金魄罗商店·皮肤碎片-雪装 奈德丽', ok: false, summary: '皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换' },
    ],
  })
  assert.equal(mixed.body.split('\n')[0], '商城每日宝箱：请求超时')
  assert.equal(mixed.body.split('\n')[1], '赏金魄罗商店·皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换')
})

test('fragment list maps official names to shop goods and every fragment image is bundled', () => {
  assert.equal(FRAGMENTS.items.length, 12)
  assert.equal(FRAGMENTS.items.filter((item) => item.type === 'champion').length, 4)
  assert.equal(FRAGMENTS.items.filter((item) => item.type === 'skin').length, 8)
  assert.equal(normalizeItemName('皮肤碎片-圣诞开心鬼 提莫'), '皮肤圣诞开心鬼提莫')
  assert.equal(findFragmentForGoods('皮肤碎片-圣诞开心鬼 提莫').code, '295')
  assert.equal(findFragmentForGoods('天启者卡尔玛碎片').code, '306')
  assert.equal(findFragmentForGoods('蓝色精粹x100'), null)
  for (const item of FRAGMENTS.items) {
    const file = path.join(ROOT, 'public', item.image.replace(/^\.\//, ''))
    assert.equal(fs.existsSync(file), true, `missing fragment image ${item.image}`)
    const buffer = fs.readFileSync(file)
    assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `not PNG ${file}`)
  }
})
