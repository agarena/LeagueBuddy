'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { taskDisplay, stripDuplicateSummary } = require('../core/claim-text')

test('shop task display removes the item name that the summary repeats', () => {
  const visible = taskDisplay({
    label: '赏金魄罗商店·皮肤碎片-圣诞开心鬼 提莫',
    summary: '皮肤碎片-圣诞开心鬼 提莫：已达兑换上限，无法兑换',
  })
  assert.equal(visible.group, '赏金魄罗商店')
  assert.equal(visible.name, '皮肤碎片-圣诞开心鬼 提莫')
  assert.equal(visible.detail, '已达兑换上限，无法兑换')
  assert.equal(visible.line, '赏金魄罗商店·皮肤碎片-圣诞开心鬼 提莫：已达兑换上限，无法兑换')

  const missing = taskDisplay({ label: '赏金魄罗商店·商品 999', summary: '商品 999 不在当前商店目录中' })
  assert.equal(missing.detail, '不在当前商店目录中')
})

test('tier, event and generic summaries also avoid repeating the task name', () => {
  const tier = taskDisplay({ label: '喜庆魄罗礼物第 3 天档', summary: '第 3 天档已领取并核对（30 赏银）' })
  assert.equal(tier.detail, '已领取并核对（30 赏银）')
  assert.equal(tier.name, '第 3 天档')

  const event = taskDisplay({ label: '事件中心·幸运一夏', summary: '已领取活动奖励：幸运一夏' })
  assert.equal(event.detail, '已领取活动奖励')

  const mission = taskDisplay({ label: '任务·每日首胜', summary: '已领取任务奖励：每日首胜' })
  assert.equal(mission.detail, '已领取任务奖励')

  const plain = taskDisplay({ label: '商城每日宝箱', summary: '请求超时' })
  assert.equal(plain.line, '商城每日宝箱：请求超时')
  assert.equal(plain.detail, '请求超时')
})

test('dedupe keeps the original text when stripping would leave nothing', () => {
  assert.equal(stripDuplicateSummary('商城每日宝箱', '商城每日宝箱', '商城每日宝箱'), '商城每日宝箱')
  assert.equal(taskDisplay({ label: '喜庆魄罗签到', summary: '' }).detail, '')
  assert.equal(taskDisplay({}).label, '未命名任务')
})
