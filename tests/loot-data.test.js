'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/loot-ui.json'), 'utf8'))

test('loot UI data file has the required page, rule and copy fields', () => {
  assert.equal(config.version, 1)
  assert.equal(typeof config.page.code, 'string')
  assert.equal(typeof config.page.en, 'string')
  assert.equal(typeof config.page.title, 'string')
  assert.ok(config.page.title.length >= 2)
  assert.equal(config.rules.rerollSize, 3)
  assert.ok(Number.isInteger(config.rules.rerollSize))
  assert.ok(config.rules.rerollSize >= 2 && config.rules.rerollSize <= 10)
})

test('loot UI tones and sort options are valid and default sort exists', () => {
  assert.deepEqual(config.valueTones, ['muted', 'blue', 'teal', 'amber', 'violet'])
  assert.equal(new Set(config.valueTones).size, config.valueTones.length)
  assert.ok(Array.isArray(config.sortOptions) && config.sortOptions.length >= 2)
  for (const option of config.sortOptions) {
    assert.equal(typeof option.value, 'string')
    assert.equal(typeof option.label, 'string')
    assert.ok(option.value && option.label)
  }
  assert.ok(config.sortOptions.some((option) => option.value === config.defaultSort))
})

test('loot UI long copy is present and mentions the important safety rules', () => {
  const copy = config.copy
  for (const key of ['intro', 'rerollRule', 'leftoverTitle', 'leftoverHint', 'disenchantWarning', 'rerollWarning', 'outcomeNote', 'emptyTitle', 'emptyHint', 'unavailableTitle', 'unavailableHint']) {
    assert.equal(typeof copy[key], 'string', `missing copy.${key}`)
    assert.ok(copy[key].trim().length > 0, `empty copy.${key}`)
  }
  assert.match(copy.rerollRule, /3/)
  assert.match(copy.disenchantWarning, /无法撤回/)
  assert.match(copy.rerollWarning, /随机/)
})
