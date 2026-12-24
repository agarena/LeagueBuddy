'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  DEFAULT_CONFIG,
  MAX_BACKUPS,
  validateConfig,
  createConfigStore,
} = require('../core/ai/config-store')
const { createRuleEngine, matchWhen, resolveFact, BLOCKED_ERROR } = require('../core/ai/rules')
const { createGate } = require('../core/ai/gate')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'leaguebuddy-ai-rules-'))
}

function withDir(fn) {
  const dir = tempDir()
  try {
    return fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function withDirAsync(fn) {
  const dir = tempDir()
  try {
    return await fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function spyFs() {
  const calls = { write: [], rename: [] }
  const wrapped = Object.assign({}, fs, {
    writeFileSync(file, data, enc) {
      calls.write.push(String(file))
      return fs.writeFileSync(file, data, enc)
    },
    renameSync(from, to) {
      calls.rename.push([String(from), String(to)])
      return fs.renameSync(from, to)
    },
  })
  return { fs: wrapped, calls }
}

function makeClock(start = 1766500000000, step = 1000) {
  let value = start
  return () => {
    const current = value
    value += step
    return current
  }
}

function makeRule(overrides = {}) {
  return {
    id: 'r1',
    on: 'lobby.matchmaking_started',
    when: {},
    level: 'remind',
    enabled: true,
    cooldownSec: 0,
    plan: [],
    ...overrides,
  }
}

function fakeStore(rules) {
  return {
    get() {
      return { ...JSON.parse(JSON.stringify(DEFAULT_CONFIG)), rules: JSON.parse(JSON.stringify(rules)) }
    },
  }
}

// ---------- 默认配置与校验 ----------

test('DEFAULT_CONFIG 结构与约定一致且不可改', () => {
  assert.equal(DEFAULT_CONFIG.version, 1)
  assert.deepEqual(DEFAULT_CONFIG.habits, { flashSlot: 'F', runePageId: 0, itemSetId: 0, preferredChampions: { all: [] } })
  assert.deepEqual(DEFAULT_CONFIG.autoStart, { enabled: false, friendIds: [], restartOnDecline: true })
  assert.deepEqual(DEFAULT_CONFIG.champSelect, {
    enabled: false,
    autoPick: true,
    autoSummonerSpells: true,
    autoRunes: true,
    autoItemSet: true,
    coachAdvice: true,
  })
  assert.deepEqual(DEFAULT_CONFIG.live, {
    jungleGankReminder: true,
    equipmentLeadThreshold: 1500,
    equipmentLeadRepeatStep: 1500,
    cooldownSec: 60,
  })
  assert.deepEqual(DEFAULT_CONFIG.rules, [])
  assert.equal(Object.isFrozen(DEFAULT_CONFIG), true)
  assert.equal(Object.isFrozen(DEFAULT_CONFIG.live), true)

  const result = validateConfig(DEFAULT_CONFIG)
  assert.equal(result.ok, true)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.config, DEFAULT_CONFIG)
})

test('validateConfig 非对象回退默认并给出 errors，不抛错', () => {
  for (const raw of [null, undefined, 'x', 42, [], true]) {
    const result = validateConfig(raw)
    assert.equal(result.ok, false)
    assert.ok(result.errors.length >= 1)
    assert.deepEqual(result.config, DEFAULT_CONFIG)
  }
})

test('validateConfig 非法值逐项回退默认并记录 errors', () => {
  const raw = {
    version: 0,
    habits: {
      flashSlot: 'G',
      runePageId: -1,
      itemSetId: 1.5,
      preferredChampions: { all: [1, 'x', 2], top: 'bad' },
    },
    autoStart: { enabled: 'yes', friendIds: [' 小A ', 123, ''], restartOnDecline: 0 },
    champSelect: { enabled: 1, autoPick: null, coachAdvice: 'no' },
    live: {
      jungleGankReminder: 'on',
      equipmentLeadThreshold: -100,
      equipmentLeadRepeatStep: 0,
      cooldownSec: '60',
    },
    rules: 'nope',
  }
  const result = validateConfig(raw)
  assert.equal(result.ok, false)
  const joined = result.errors.join('\n')
  for (const field of [
    'version',
    'habits.flashSlot',
    'habits.runePageId',
    'habits.itemSetId',
    'habits.preferredChampions',
    'autoStart.enabled',
    'autoStart.friendIds',
    'autoStart.restartOnDecline',
    'champSelect.enabled',
    'champSelect.autoPick',
    'champSelect.coachAdvice',
    'live.jungleGankReminder',
    'live.equipmentLeadThreshold',
    'live.equipmentLeadRepeatStep',
    'live.cooldownSec',
    'rules',
  ]) {
    assert.ok(joined.includes(field), `errors 应包含 ${field}：\n${joined}`)
  }
  assert.equal(result.config.version, 1)
  assert.equal(result.config.habits.flashSlot, 'F')
  assert.equal(result.config.habits.runePageId, 0)
  assert.equal(result.config.habits.itemSetId, 0)
  assert.deepEqual(result.config.habits.preferredChampions, { all: [1, 2] })
  assert.equal(result.config.autoStart.enabled, false)
  assert.deepEqual(result.config.autoStart.friendIds, ['小A'])
  assert.equal(result.config.autoStart.restartOnDecline, true)
  assert.equal(result.config.champSelect.enabled, false)
  assert.equal(result.config.champSelect.autoPick, true)
  assert.equal(result.config.champSelect.coachAdvice, true)
  assert.equal(result.config.live.jungleGankReminder, true)
  assert.equal(result.config.live.equipmentLeadThreshold, 1500)
  assert.equal(result.config.live.equipmentLeadRepeatStep, 1500)
  assert.equal(result.config.live.cooldownSec, 60)
  assert.deepEqual(result.config.rules, [])
})

test('validateConfig 合法非默认值原样保留', () => {
  const raw = {
    version: 1,
    habits: { flashSlot: 'D', runePageId: 12, itemSetId: 3, preferredChampions: { all: [103], jungle: [64] } },
    autoStart: { enabled: true, friendIds: ['小A#1234'], restartOnDecline: false },
    champSelect: { enabled: true, autoPick: false, autoSummonerSpells: false, autoRunes: false, autoItemSet: false, coachAdvice: false },
    live: { jungleGankReminder: false, equipmentLeadThreshold: 0, equipmentLeadRepeatStep: 500, cooldownSec: 0 },
    rules: [],
  }
  const result = validateConfig(raw)
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.deepEqual(result.config, raw)
})

test('validateConfig 校验 rules：事件类型、等级、能力、写能力不能用 remind、字段缺失逐条丢弃', () => {
  const rules = [
    makeRule({ id: 'ok-remind', on: 'champSelect.my_turn', when: { remainingMs: { lt: 10000 } }, level: 'remind', text: '快选英雄' }),
    makeRule({ id: 'ok-write', on: 'lobby.ready_check_shown', level: 'confirm', plan: [{ capability: 'ready.accept', params: {} }] }),
    makeRule({ id: 'bad-event', on: 'not.an_event', level: 'remind' }),
    makeRule({ id: 'bad-level', level: 'auto' }),
    makeRule({ id: 'bad-cap', level: 'confirm', plan: [{ capability: 'nope.doThing', params: {} }] }),
    makeRule({ id: 'remind-write', level: 'remind', plan: [{ capability: 'lobby.startMatchmaking', params: {} }] }),
    makeRule({ id: 'empty-plan', level: 'confirm', plan: [] }),
    makeRule({ id: 'ok-remind', level: 'remind' }),
    makeRule({ id: '', level: 'remind' }),
    { id: 'missing-when', on: 'live.game_started', level: 'remind', plan: [] },
    makeRule({ id: 'bad-when-op', when: { gold: { between: [1, 2] } } }),
    makeRule({ id: 'bad-enabled', enabled: 'false' }),
    makeRule({ id: 'bad-cooldown', cooldownSec: -1 }),
    makeRule({ id: 'bad-params', level: 'pre-authorized', plan: [{ capability: 'ready.accept', params: 'x' }] }),
    'not-an-object',
  ]
  const result = validateConfig({ rules })
  assert.equal(result.ok, false)
  assert.deepEqual(
    result.config.rules.map((rule) => rule.id),
    ['ok-remind', 'ok-write']
  )
  assert.deepEqual(result.config.rules[0], {
    id: 'ok-remind',
    on: 'champSelect.my_turn',
    when: { remainingMs: { lt: 10000 } },
    level: 'remind',
    enabled: true,
    cooldownSec: 0,
    plan: [],
    text: '快选英雄',
  })
  assert.deepEqual(result.config.rules[1].plan, [{ capability: 'ready.accept', params: {} }])
  const joined = result.errors.join('\n')
  for (const id of [
    'bad-event',
    'bad-level',
    'bad-cap',
    'remind-write',
    'empty-plan',
    'missing-when',
    'bad-when-op',
    'bad-enabled',
    'bad-cooldown',
    'bad-params',
  ]) {
    assert.ok(joined.includes(id), `errors 应提到 ${id}：\n${joined}`)
  }
  assert.ok(joined.includes('重复'))
  assert.ok(joined.includes('remind 时 plan 只能包含只读能力'))
  assert.ok(joined.includes('rules[14]'))
})

test('validateConfig 允许读能力配任意 level，写/特权能力允许 confirm 与 pre-authorized', () => {
  const rules = [
    makeRule({ id: 'read-remind', on: 'live.game_started', level: 'remind', plan: [] }),
    makeRule({ id: 'read-confirm', on: 'live.game_started', level: 'confirm', plan: [{ capability: 'live.getState', params: {} }] }),
    makeRule({ id: 'read-pre', on: 'live.game_started', level: 'pre-authorized', plan: [{ capability: 'status.get', params: { force: true } }] }),
    makeRule({ id: 'write-pre', on: 'lobby.ready_check_shown', level: 'pre-authorized', plan: [{ capability: 'ready.accept', params: {} }] }),
    makeRule({ id: 'priv-confirm', on: 'champSelect.started', level: 'confirm', plan: [{ capability: 'chat.sendInGame', params: { text: 'hi' } }] }),
    makeRule({ id: 'remind-read-plan', on: 'live.game_started', level: 'remind', plan: [{ capability: 'notify.send', params: { title: '提示' } }] }),
  ]
  const result = validateConfig({ rules })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.equal(result.config.rules.length, rules.length)
})

// ---------- 配置存储 ----------

test('createConfigStore 需要 dir；get 无文件时返回默认配置的深拷贝', () => {
  assert.throws(() => createConfigStore({}), /dir/)
  withDir((dir) => {
    const store = createConfigStore({ dir })
    const config = store.get()
    assert.deepEqual(config, DEFAULT_CONFIG)
    config.live.cooldownSec = 999
    config.rules.push(makeRule())
    assert.equal(store.get().live.cooldownSec, 60)
    assert.deepEqual(store.get().rules, [])
    assert.equal(fs.existsSync(store.configFile), false)
    assert.equal(store.configFile, path.join(dir, 'ai', 'coach-rules.json'))
    assert.equal(store.backupsDir, path.join(dir, 'ai', 'backups'))
  })
})

test('save 深合并、写前自动备份、tmp+rename 原子写且无残留', () => {
  withDir((dir) => {
    const { fs: spy, calls } = spyFs()
    const store = createConfigStore({ dir, fs: spy, now: makeClock() })
    const first = store.save({ habits: { flashSlot: 'D', preferredChampions: { all: [103] } }, live: { cooldownSec: 30 } })
    assert.equal(first.ok, true)
    assert.deepEqual(first.errors, [])
    assert.equal(first.config.habits.flashSlot, 'D')
    assert.equal(first.config.habits.runePageId, 0)
    assert.deepEqual(first.config.habits.preferredChampions, { all: [103] })
    assert.equal(first.config.live.cooldownSec, 30)
    assert.equal(first.config.live.equipmentLeadThreshold, 1500)
    assert.equal(first.backup, '')
    assert.equal(fs.existsSync(store.configFile), true)
    assert.equal(calls.rename.length, 1)
    assert.ok(calls.rename[0][0].endsWith('.tmp'))
    assert.equal(calls.rename[0][1], store.configFile)
    const tmpLeft = fs.readdirSync(path.dirname(store.configFile)).filter((name) => name.endsWith('.tmp'))
    assert.deepEqual(tmpLeft, [])
    const onDisk = JSON.parse(fs.readFileSync(store.configFile, 'utf8'))
    assert.deepEqual(onDisk, first.config)

    const second = store.save({ live: { equipmentLeadThreshold: 2000 } })
    assert.equal(second.ok, true)
    assert.equal(second.config.live.equipmentLeadThreshold, 2000)
    assert.equal(second.config.live.cooldownSec, 30)
    assert.equal(second.config.habits.flashSlot, 'D')
    assert.ok(second.backup.startsWith('coach-rules-'))
    const backups = store.listBackups()
    assert.equal(backups.length, 1)
    const savedBackup = JSON.parse(fs.readFileSync(backups[0].path, 'utf8'))
    assert.equal(savedBackup.live.equipmentLeadThreshold, 1500)
    assert.equal(savedBackup.habits.flashSlot, 'D')

    const third = store.save({ rules: [makeRule({ id: 'a', text: '提醒' })] })
    assert.equal(third.config.rules.length, 1)
    const fourth = store.save({ rules: [] })
    assert.deepEqual(fourth.config.rules, [])

    // 新实例重新读取落盘配置
    const reloaded = createConfigStore({ dir })
    assert.equal(reloaded.get().live.equipmentLeadThreshold, 2000)
    assert.deepEqual(reloaded.get().rules, [])
  })
})

test('save 非法 patch 回退默认值并返回 errors；非对象 patch 拒绝写入', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    store.save({ habits: { flashSlot: 'D' } })
    const result = store.save({ habits: { flashSlot: 'Z' }, live: { cooldownSec: -5 }, rules: [{ id: 'x', on: 'bad.event', when: {}, level: 'remind', plan: [] }] })
    assert.equal(result.ok, true)
    assert.equal(result.errors.length, 3, result.errors.join('\n'))
    assert.equal(result.config.habits.flashSlot, 'F')
    assert.equal(result.config.live.cooldownSec, 60)
    assert.deepEqual(result.config.rules, [])

    const rejected = store.save('oops')
    assert.equal(rejected.ok, false)
    assert.ok(rejected.errors[0].includes('patch'))
    assert.equal(store.get().habits.flashSlot, 'F')
  })
})

test('backup(label) 命名、listBackups 排序，最多保留最近 10 份', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    store.save({ habits: { flashSlot: 'D' } })
    const labeled = store.backup('before-edit')
    assert.equal(labeled.ok, true)
    assert.match(labeled.name, /^coach-rules-\d{8}-\d{6}-\d{3}-before-edit\.json$/)
    const unsafe = store.backup('a b/c..d')
    assert.equal(unsafe.ok, true)
    assert.equal(unsafe.path.startsWith(store.backupsDir + path.sep), true)
    assert.equal(/[\\/]/.test(unsafe.name), false)
    const plain = store.backup()
    assert.equal(plain.ok, true)
    assert.equal(plain.name.endsWith('.json'), true)

    for (let i = 0; i < MAX_BACKUPS + 3; i += 1) store.backup(`b${i}`)
    const backups = store.listBackups()
    assert.equal(backups.length, MAX_BACKUPS)
    assert.equal(backups[0].label, `b${MAX_BACKUPS + 2}`)
    assert.equal(backups[backups.length - 1].label, 'b3')
    for (let i = 1; i < backups.length; i += 1) {
      assert.ok(backups[i - 1].at >= backups[i].at)
    }
    assert.equal(fs.readdirSync(store.backupsDir).length, MAX_BACKUPS)
  })
})

test('restore 支持 latest / 指定备份名，还原前备份当前配置，非法名与损坏备份不覆盖', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    const empty = store.restore()
    assert.equal(empty.ok, false)
    assert.ok(empty.errors[0].includes('没有可还原的备份'))

    store.save({ habits: { flashSlot: 'D' }, live: { cooldownSec: 10 } })
    const backupA = store.backup('a')
    store.save({ habits: { flashSlot: 'F' }, live: { cooldownSec: 20 } })
    const backupB = store.backup('b')
    store.save({ live: { cooldownSec: 30 } })
    assert.equal(store.get().live.cooldownSec, 30)

    const latest = store.restore()
    assert.equal(latest.ok, true)
    assert.ok(latest.name.startsWith('coach-rules-'))
    assert.notEqual(latest.name, backupA.name)
    assert.equal(store.get().live.cooldownSec, 20)
    assert.ok(backupB.name.startsWith('coach-rules-'))

    const named = store.restore(backupA.name)
    assert.equal(named.ok, true)
    assert.equal(named.name, backupA.name)
    assert.equal(store.get().habits.flashSlot, 'D')
    assert.equal(store.get().live.cooldownSec, 10)
    assert.ok(store.listBackups().some((entry) => entry.label === 'pre-restore'))

    const traversal = store.restore('../coach-rules.json')
    assert.equal(traversal.ok, false)
    assert.equal(store.get().live.cooldownSec, 10)

    const missing = store.restore('coach-rules-00000000-000000-000.json')
    assert.equal(missing.ok, false)
    assert.equal(store.get().live.cooldownSec, 10)

    fs.writeFileSync(path.join(store.backupsDir, 'coach-rules-20200101-000000-000-broken.json'), '{ broken', 'utf8')
    const broken = store.restore('coach-rules-20200101-000000-000-broken.json')
    assert.equal(broken.ok, false)
    assert.equal(store.get().live.cooldownSec, 10)
  })
})

test('reset 恢复默认配置并备份原配置', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    store.save({ habits: { flashSlot: 'D' }, rules: [makeRule({ id: 'keep-me', text: 'hi' })] })
    const result = store.reset()
    assert.equal(result.ok, true)
    assert.deepEqual(result.config, DEFAULT_CONFIG)
    assert.ok(result.backup.startsWith('coach-rules-'))
    assert.deepEqual(store.get(), DEFAULT_CONFIG)
    const backups = store.listBackups()
    assert.equal(backups.length, 1)
    const previous = JSON.parse(fs.readFileSync(backups[0].path, 'utf8'))
    assert.equal(previous.habits.flashSlot, 'D')
    assert.equal(previous.rules[0].id, 'keep-me')
  })
})

test('配置损坏时回退默认、自动备份坏文件并修复，不抛到主流程', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    fs.mkdirSync(path.dirname(store.configFile), { recursive: true })
    fs.writeFileSync(store.configFile, '{ broken json', 'utf8')
    const config = store.get()
    assert.deepEqual(config, DEFAULT_CONFIG)
    const backups = store.listBackups()
    assert.equal(backups.length, 1)
    assert.equal(backups[0].label, 'corrupt')
    assert.equal(fs.readFileSync(backups[0].path, 'utf8'), '{ broken json')
    const repaired = JSON.parse(fs.readFileSync(store.configFile, 'utf8'))
    assert.deepEqual(repaired, DEFAULT_CONFIG)
    assert.ok(store.getLastRecovery())
    assert.equal(store.getLastRecovery().backup, backups[0].name)
    assert.equal(store.getLastError(), null)

    // 非对象 JSON 也按损坏处理
    fs.writeFileSync(store.configFile, '[1,2,3]', 'utf8')
    assert.deepEqual(store.get(), DEFAULT_CONFIG)
    assert.equal(store.listBackups().length, 2)

    // 修复后仍可正常保存
    const saved = store.save({ live: { cooldownSec: 15 } })
    assert.equal(saved.ok, true)
    assert.equal(store.get().live.cooldownSec, 15)
  })
})

test('文件内容部分非法时 get 返回回退后的配置但不破坏文件', () => {
  withDir((dir) => {
    const store = createConfigStore({ dir })
    fs.mkdirSync(path.dirname(store.configFile), { recursive: true })
    fs.writeFileSync(store.configFile, JSON.stringify({ habits: { flashSlot: 'X' }, live: { cooldownSec: 45 } }), 'utf8')
    const config = store.get()
    assert.equal(config.habits.flashSlot, 'F')
    assert.equal(config.live.cooldownSec, 45)
    assert.equal(store.listBackups().length, 0)
    assert.equal(store.validate({ habits: { flashSlot: 'Q' } }).ok, false)
  })
})

// ---------- when 匹配 ----------

test('matchWhen 支持相等、facts. 前缀、嵌套路径、includes / gt / lt / in 与组合', () => {
  const facts = {
    at: 1000,
    name: '小A#1234',
    queueId: 420,
    gold: 1800,
    side: 'ally',
    tags: ['jungle', 'fighter'],
    nested: { diff: 900, ok: true },
    zero: 0,
  }
  assert.equal(matchWhen(undefined, facts), true)
  assert.equal(matchWhen(null, facts), true)
  assert.equal(matchWhen({}, facts), true)
  assert.equal(matchWhen({ queueId: 420 }, facts), true)
  assert.equal(matchWhen({ queueId: 450 }, facts), false)
  assert.equal(matchWhen({ queueId: '420' }, facts), false)
  assert.equal(matchWhen({ zero: 0 }, facts), true)
  assert.equal(matchWhen({ missing: 1 }, facts), false)
  assert.equal(matchWhen({ 'facts.queueId': 420 }, facts), true)
  assert.equal(matchWhen({ 'facts.nested.diff': { gt: 500 } }, facts), true)
  assert.equal(matchWhen({ 'nested.ok': true }, facts), true)
  assert.equal(matchWhen({ 'nested.diff': { lt: 500 } }, facts), false)
  assert.equal(matchWhen({ name: { includes: '小A' } }, facts), true)
  assert.equal(matchWhen({ name: { includes: '小B' } }, facts), false)
  assert.equal(matchWhen({ tags: { includes: 'jungle' } }, facts), true)
  assert.equal(matchWhen({ tags: { includes: 'support' } }, facts), false)
  assert.equal(matchWhen({ name: { includes: 'A' } }, facts), true)
  assert.equal(matchWhen({ queueId: { includes: '4' } }, facts), false)
  assert.equal(matchWhen({ gold: { gt: 1500 } }, facts), true)
  assert.equal(matchWhen({ gold: { gt: 1800 } }, facts), false)
  assert.equal(matchWhen({ gold: { lt: 2000 } }, facts), true)
  assert.equal(matchWhen({ gold: { lt: 1000 } }, facts), false)
  assert.equal(matchWhen({ gold: { gt: '1500' } }, facts), false)
  assert.equal(matchWhen({ side: { in: ['ally', 'even'] } }, facts), true)
  assert.equal(matchWhen({ side: { in: ['enemy'] } }, facts), false)
  assert.equal(matchWhen({ side: ['ally', 'enemy'] }, facts), true)
  assert.equal(matchWhen({ side: ['enemy'] }, facts), false)
  assert.equal(matchWhen({ side: { in: ['ally'], ne: 'x' } }, facts), false)
  assert.equal(matchWhen({ gold: { gt: 1000, lt: 2000 } }, facts), true)
  assert.equal(matchWhen({ gold: { gt: 1000, lt: 1500 } }, facts), false)
  assert.equal(matchWhen({ queueId: 420, gold: { gt: 1000 } }, facts), true)
  assert.equal(matchWhen({ queueId: 420, gold: { gt: 5000 } }, facts), false)
  assert.equal(matchWhen({ queueId: { gt: 400 } }, facts), true)
  assert.equal(matchWhen({ side: { gt: 1 } }, facts), false)
  assert.equal(matchWhen({ gold: { eq: 1800 } }, facts), false)
  assert.equal(matchWhen('bad', facts), false)
  assert.equal(matchWhen({}, null), true)
  assert.equal(matchWhen({ queueId: 420 }, null), false)
  assert.equal(resolveFact(facts, 'facts.nested.diff'), 900)
  assert.equal(resolveFact(facts, 'nested.missing'), undefined)
  assert.equal(resolveFact(facts, 'facts.'), undefined)
})

// ---------- 规则引擎 ----------

test('handleEvent：禁用、事件不匹配、条件不匹配都会跳过；命中规则按配置执行', async () => {
  const rules = [
    makeRule({ id: 'disabled', enabled: false, text: '不应提醒' }),
    makeRule({ id: 'other-event', on: 'room.member_joined', text: '不应提醒' }),
    makeRule({ id: 'when-false', when: { memberCount: { gt: 5 } }, text: '不应提醒' }),
    makeRule({ id: 'hit', when: { memberCount: 2 }, text: '人齐了' }),
  ]
  const notified = []
  const engine = createRuleEngine({
    store: fakeStore(rules),
    notify: (payload) => notified.push(payload),
    now: makeClock(),
  })
  const event = { type: 'lobby.matchmaking_started', facts: { memberCount: 2, queueId: 420 } }
  const result = await engine.handleEvent(event)
  assert.equal(result.ok, true)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['hit'])
  assert.deepEqual(result.skipped, [
    { ruleId: 'disabled', reason: 'disabled' },
    { ruleId: 'when-false', reason: 'when' },
  ])
  assert.equal(notified.length, 1)
  assert.deepEqual(notified[0], { ruleId: 'hit', text: '人齐了', level: 'remind', event })
})

test('remind 只调用 notify，不执行能力，也不写执行日志', async () => {
  const rules = [
    makeRule({
      id: 'remind-read',
      on: 'champSelect.my_turn',
      when: { remainingMs: { lt: 10000 } },
      level: 'remind',
      plan: [{ capability: 'notify.send', params: { title: '快选英雄' } }],
    }),
  ]
  const notified = []
  const executed = []
  const logged = []
  const engine = createRuleEngine({
    store: fakeStore(rules),
    gate: { isWriteAllowed: () => true, logAction: (entry) => logged.push(entry) },
    execute: async (...args) => {
      executed.push(args)
      return { ok: true }
    },
    notify: (payload) => notified.push(payload),
    now: makeClock(),
  })
  const event = { type: 'champSelect.my_turn', facts: { remainingMs: 5000 } }
  const result = await engine.handleEvent(event)
  assert.equal(result.triggered.length, 1)
  assert.equal(result.triggered[0].notified, true)
  assert.deepEqual(result.triggered[0].actions, [])
  assert.equal(notified.length, 1)
  assert.equal(notified[0].level, 'remind')
  assert.equal(notified[0].ruleId, 'remind-read')
  assert.equal(notified[0].text, '快选英雄')
  assert.deepEqual(executed, [])
  assert.deepEqual(logged, [])
})

test('remind 文案优先取 text，其次 plan 参数，最后规则 id', async () => {
  const texts = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({ id: 'r-text', text: '自定义文案', plan: [{ capability: 'notify.send', params: { title: '别的' } }] }),
      makeRule({ id: 'r-params', plan: [{ capability: 'notify.send', params: { title: '标题', body: '正文' } }] }),
      makeRule({ id: 'r-default' }),
    ]),
    notify: (payload) => texts.push(payload.text),
    now: makeClock(),
  })
  await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(texts, ['自定义文案', '标题：正文', '规则 r-default 触发'])
})

test('confirm 先通知将执行，再按 plan 顺序执行并逐条写执行日志', async () => {
  const order = []
  const rules = [
    makeRule({
      id: 'accept-confirm',
      on: 'lobby.ready_check_shown',
      level: 'confirm',
      text: '帮你接受对局',
      plan: [
        { capability: 'status.get', params: { force: true } },
        { capability: 'ready.accept', params: {} },
      ],
    }),
  ]
  const notifications = []
  const executed = []
  const logged = []
  const gate = { isWriteAllowed: (risk) => (risk === 'read' ? true : true), logAction: (entry) => logged.push(entry) }
  const engine = createRuleEngine({
    store: fakeStore(rules),
    gate,
    notify: (payload) => {
      order.push('notify')
      notifications.push(payload)
    },
    execute: async (capability, params, ctx) => {
      order.push(`execute:${capability}`)
      executed.push({ capability, params, ctx })
      return { ok: true }
    },
    now: makeClock(),
  })
  const event = { type: 'lobby.ready_check_shown', facts: { readyCheckId: 'rc1' } }
  const result = await engine.handleEvent(event)
  assert.deepEqual(order, ['notify', 'execute:status.get', 'execute:ready.accept'])
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].level, 'confirm')
  assert.equal(notifications[0].text, '帮你接受对局')
  assert.deepEqual(notifications[0].willExecute, ['status.get', 'ready.accept'])
  assert.equal(notifications[0].event, event)
  assert.equal(executed.length, 2)
  assert.deepEqual(executed[0].params, { force: true })
  assert.equal(executed[0].ctx.ruleId, 'accept-confirm')
  assert.equal(executed[0].ctx.level, 'confirm')
  assert.equal(executed[0].ctx.event, event)
  assert.deepEqual(logged, [
    { capability: 'status.get', params: { force: true }, ok: true, error: '', ruleId: 'accept-confirm' },
    { capability: 'ready.accept', params: {}, ok: true, error: '', ruleId: 'accept-confirm' },
  ])
  assert.deepEqual(result.triggered[0].actions, [
    { capability: 'status.get', ok: true, error: '', skipped: '' },
    { capability: 'ready.accept', ok: true, error: '', skipped: '' },
  ])
})

test('confirm 无 text 时通知文案列出将执行的能力', async () => {
  const notifications = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({ id: 'c1', level: 'confirm', plan: [{ capability: 'ready.accept', params: {} }] }),
    ]),
    gate: { isWriteAllowed: () => true, logAction() {} },
    execute: async () => ({ ok: true }),
    notify: (payload) => notifications.push(payload),
    now: makeClock(),
  })
  await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].text, '规则 c1 即将执行：ready.accept')
})

test('pre-authorized 直接执行，不预先通知；读能力无需门禁', async () => {
  const notifications = []
  const executed = []
  const logged = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({
        id: 'pre1',
        on: 'live.game_started',
        level: 'pre-authorized',
        plan: [{ capability: 'live.getState', params: {} }],
      }),
    ]),
    gate: { isWriteAllowed: () => false, logAction: (entry) => logged.push(entry) },
    notify: (payload) => notifications.push(payload),
    execute: async (capability) => {
      executed.push(capability)
      return { ok: true }
    },
    now: makeClock(),
  })
  const result = await engine.handleEvent({ type: 'live.game_started', facts: {} })
  assert.deepEqual(notifications, [])
  assert.deepEqual(executed, ['live.getState'])
  assert.equal(logged.length, 1)
  assert.equal(logged[0].ok, true)
  assert.equal(result.triggered[0].actions[0].ok, true)
})

test('写能力被总开关关闭拦住：提醒并跳过，不调用 execute，日志记失败', async () => {
  const notifications = []
  const executed = []
  const logged = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({
        id: 'write1',
        on: 'lobby.matchmaking_started',
        level: 'confirm',
        plan: [
          { capability: 'status.get', params: {} },
          { capability: 'lobby.startMatchmaking', params: {} },
        ],
      }),
    ]),
    gate: {
      isWriteAllowed: (risk) => risk === 'read',
      getState: () => ({ writeEnabled: false, stopped: false, stopReason: '' }),
      logAction: (entry) => logged.push(entry),
    },
    execute: async (capability) => {
      executed.push(capability)
      return { ok: true }
    },
    notify: (payload) => notifications.push(payload),
    now: makeClock(),
  })
  const result = await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(executed, ['status.get'])
  assert.equal(notifications.length, 2)
  assert.equal(notifications[0].level, 'confirm')
  assert.equal(notifications[1].blocked, true)
  assert.equal(notifications[1].capability, 'lobby.startMatchmaking')
  assert.ok(notifications[1].text.includes('写操作总开关未开启'))
  assert.deepEqual(result.triggered[0].actions, [
    { capability: 'status.get', ok: true, error: '', skipped: '' },
    { capability: 'lobby.startMatchmaking', ok: false, error: `${BLOCKED_ERROR}：写操作总开关未开启`, skipped: 'gate' },
  ])
  assert.equal(logged.length, 2)
  assert.equal(logged[1].ok, false)
  assert.ok(logged[1].error.startsWith('blocked:'))
  assert.equal(logged[1].ruleId, 'write1')
})

test('一键停止时拦截写能力并带上停止原因；特权能力同样受门禁；未接入护栏默认拦截写能力', async () => {
  const stoppedNotices = []
  const stoppedExecuted = []
  const stoppedEngine = createRuleEngine({
    store: fakeStore([
      makeRule({
        id: 'priv1',
        on: 'champSelect.started',
        level: 'pre-authorized',
        plan: [{ capability: 'chat.sendInGame', params: { text: 'gg' } }],
      }),
    ]),
    gate: {
      isWriteAllowed: (risk) => risk === 'read',
      getState: () => ({ writeEnabled: true, stopped: true, stopReason: '顶栏一键停止' }),
      logAction() {},
    },
    execute: async (capability) => {
      stoppedExecuted.push(capability)
      return { ok: true }
    },
    notify: (payload) => stoppedNotices.push(payload),
    now: makeClock(),
  })
  const stopped = await stoppedEngine.handleEvent({ type: 'champSelect.started', facts: {} })
  assert.deepEqual(stoppedExecuted, [])
  assert.equal(stoppedNotices.length, 1)
  assert.equal(stoppedNotices[0].blocked, true)
  assert.equal(stoppedNotices[0].risk, 'privileged')
  assert.ok(stoppedNotices[0].text.includes('已一键停止'))
  assert.ok(stoppedNotices[0].text.includes('顶栏一键停止'))
  assert.equal(stopped.triggered[0].actions[0].skipped, 'gate')

  const noGateExecuted = []
  const noGateNotices = []
  const noGateEngine = createRuleEngine({
    store: fakeStore([
      makeRule({
        id: 'write-nogate',
        level: 'pre-authorized',
        plan: [{ capability: 'ready.accept', params: {} }],
      }),
    ]),
    execute: async (capability) => {
      noGateExecuted.push(capability)
      return { ok: true }
    },
    notify: (payload) => noGateNotices.push(payload),
    now: makeClock(),
  })
  await noGateEngine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(noGateExecuted, [])
  assert.equal(noGateNotices.length, 1)
  assert.equal(noGateNotices[0].blocked, true)
})

test('同规则冷却：cooldownSec 内不重复触发，过了冷却再次触发；不同规则互不影响', async () => {
  const notified = []
  let clock = 1000000
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({ id: 'cool', cooldownSec: 60, text: '冷却提醒' }),
      makeRule({ id: 'nocool', cooldownSec: 0, text: '不冷却' }),
    ]),
    notify: (payload) => notified.push(payload),
    now: () => clock,
  })
  const event = { type: 'lobby.matchmaking_started', facts: {} }

  let result = await engine.handleEvent(event)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['cool', 'nocool'])

  clock += 30 * 1000
  result = await engine.handleEvent(event)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['nocool'])
  assert.deepEqual(result.skipped, [{ ruleId: 'cool', reason: 'cooldown' }])

  clock += 29 * 1000
  result = await engine.handleEvent(event)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['nocool'])

  clock += 1 * 1000
  result = await engine.handleEvent(event)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['cool', 'nocool'])
  assert.equal(notified.filter((item) => item.ruleId === 'cool').length, 2)
  assert.equal(notified.filter((item) => item.ruleId === 'nocool').length, 4)

  engine.resetCooldowns()
  result = await engine.handleEvent(event)
  assert.deepEqual(result.triggered.map((item) => item.ruleId), ['cool', 'nocool'])
})

test('execute 抛错或返回失败时记录 ok:false 并继续执行后续能力；notify 抛错不影响执行', async () => {
  const logged = []
  const executed = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({
        id: 'multi',
        level: 'pre-authorized',
        plan: [
          { capability: 'status.get', params: {} },
          { capability: 'live.getState', params: {} },
          { capability: 'champSelect.getState', params: {} },
        ],
      }),
    ]),
    gate: { isWriteAllowed: () => true, logAction: (entry) => logged.push(entry) },
    notify: () => {
      throw new Error('通知炸了')
    },
    execute: async (capability) => {
      executed.push(capability)
      if (capability === 'status.get') throw new Error('客户端未连接')
      if (capability === 'live.getState') return { ok: false, error: '未在对局中' }
      return true
    },
    now: makeClock(),
  })
  const result = await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(executed, ['status.get', 'live.getState', 'champSelect.getState'])
  assert.deepEqual(logged, [
    { capability: 'status.get', params: {}, ok: false, error: '客户端未连接', ruleId: 'multi' },
    { capability: 'live.getState', params: {}, ok: false, error: '未在对局中', ruleId: 'multi' },
    { capability: 'champSelect.getState', params: {}, ok: true, error: '', ruleId: 'multi' },
  ])
  assert.equal(result.triggered[0].actions[2].ok, true)

  // confirm 时 notify 抛错也不影响执行
  const confirmExecuted = []
  const confirmEngine = createRuleEngine({
    store: fakeStore([
      makeRule({ id: 'c', level: 'confirm', plan: [{ capability: 'ready.accept', params: {} }] }),
    ]),
    gate: { isWriteAllowed: () => true, logAction() {} },
    notify: () => {
      throw new Error('通知炸了')
    },
    execute: async (capability) => {
      confirmExecuted.push(capability)
      return { ok: true }
    },
    now: makeClock(),
  })
  const confirmResult = await confirmEngine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(confirmExecuted, ['ready.accept'])
  assert.equal(confirmResult.triggered[0].notified, false)
})

test('execute 返回 undefined / 无 execute 时记失败，不抛错', async () => {
  const logged = []
  const engine = createRuleEngine({
    store: fakeStore([makeRule({ id: 'undef', level: 'pre-authorized', plan: [{ capability: 'status.get', params: {} }] })]),
    gate: { isWriteAllowed: () => true, logAction: (entry) => logged.push(entry) },
    execute: async () => undefined,
    now: makeClock(),
  })
  const result = await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.equal(result.triggered[0].actions[0].ok, false)
  assert.ok(result.triggered[0].actions[0].error.includes('未返回结果'))
  assert.equal(logged[0].ok, false)

  const noExecLog = []
  const noExecEngine = createRuleEngine({
    store: fakeStore([makeRule({ id: 'noexec', level: 'pre-authorized', plan: [{ capability: 'status.get', params: {} }] })]),
    gate: { isWriteAllowed: () => true, logAction: (entry) => noExecLog.push(entry) },
    now: makeClock(),
  })
  const noExecResult = await noExecEngine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.equal(noExecResult.triggered[0].actions[0].skipped, 'no-execute')
  assert.equal(noExecLog[0].ok, false)
})

test('store.get 抛错、事件缺少 type、缺少 store 时返回 ok:false 且不抛错', async () => {
  const brokenStore = {
    get() {
      throw new Error('磁盘炸了')
    },
  }
  const engine = createRuleEngine({ store: brokenStore, now: makeClock() })
  const result = await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.equal(result.ok, false)
  assert.ok(result.error.includes('磁盘炸了'))

  const okEngine = createRuleEngine({ store: fakeStore([]), now: makeClock() })
  const noType = await okEngine.handleEvent({ facts: {} })
  assert.equal(noType.ok, false)
  assert.ok(noType.error.includes('type'))
  const nullEvent = await okEngine.handleEvent(null)
  assert.equal(nullEvent.ok, false)

  const noStore = createRuleEngine({ now: makeClock() })
  const noStoreResult = await noStore.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.equal(noStoreResult.ok, false)
  assert.ok(noStoreResult.error.includes('store'))
})

test('与真实 gate 集成：总开关关闭时拦截并记 ai-actions.log，开启后放行，一键停止后再次拦截', async () => {
  await withDirAsync(async (dir) => {
    let clock = 1766500000000
    const gate = createGate({ dir, now: () => clock })
    const store = createConfigStore({ dir, now: () => clock })
    store.save({
      rules: [
        makeRule({
          id: 'auto-accept',
          on: 'lobby.ready_check_shown',
          level: 'pre-authorized',
          plan: [{ capability: 'ready.accept', params: {} }],
        }),
      ],
    })
    const executed = []
    const engine = createRuleEngine({
      store,
      gate,
      execute: async (capability) => {
        executed.push(capability)
        return { ok: true }
      },
      notify: () => {},
      now: () => clock,
    })
    const event = { type: 'lobby.ready_check_shown', facts: { readyCheckId: 'rc-1' } }

    await engine.handleEvent(event)
    assert.deepEqual(executed, [])
    let actions = gate.recentActions(10)
    assert.equal(actions.length, 1)
    assert.equal(actions[0].capability, 'ready.accept')
    assert.equal(actions[0].ok, false)
    assert.equal(actions[0].ruleId, 'auto-accept')

    gate.setWriteEnabled(true)
    clock += 1000
    await engine.handleEvent(event)
    assert.deepEqual(executed, ['ready.accept'])
    actions = gate.recentActions(10)
    assert.equal(actions.length, 2)
    assert.equal(actions[0].ok, true)
    assert.equal(actions[0].ruleId, 'auto-accept')

    gate.stopAll({ reason: '手动停止' })
    clock += 1000
    await engine.handleEvent(event)
    assert.deepEqual(executed, ['ready.accept'])
    actions = gate.recentActions(10)
    assert.equal(actions.length, 3)
    assert.equal(actions[0].ok, false)
    assert.ok(actions[0].error.includes('blocked'))
  })
})

test('配置里的规则端到端：读能力 remind 与写能力 confirm，非法规则被丢弃后不触发', async () => {
  await withDirAsync(async (dir) => {
    const store = createConfigStore({ dir, now: makeClock() })
    store.save({
      rules: [
        {
          id: 'lead-remind',
          on: 'live.equipment_lead_changed',
          when: { side: 'ally', 'facts.gold': { gt: 1500 } },
          level: 'remind',
          enabled: true,
          cooldownSec: 60,
          text: '我方装备领先，可以找机会开团',
          plan: [],
        },
        {
          id: 'bad-rule',
          on: 'live.equipment_lead_changed',
          when: {},
          level: 'remind',
          enabled: true,
          cooldownSec: 0,
          plan: [{ capability: 'lobby.startMatchmaking', params: {} }],
        },
        {
          id: 'member-join-accept',
          on: 'room.member_joined',
          when: { name: { includes: '小A' } },
          level: 'confirm',
          enabled: true,
          cooldownSec: 30,
          plan: [{ capability: 'lobby.startMatchmaking', params: {} }],
        },
      ],
    })
    const notified = []
    const executed = []
    const engine = createRuleEngine({
      store,
      gate: { isWriteAllowed: (risk) => risk === 'read', getState: () => ({ writeEnabled: false, stopped: false }), logAction() {} },
      notify: (payload) => notified.push(payload),
      execute: async (capability) => {
        executed.push(capability)
        return { ok: true }
      },
      now: makeClock(),
    })
    assert.equal(store.get().rules.length, 2)

    await engine.handleEvent({ type: 'live.equipment_lead_changed', facts: { side: 'ally', gold: 1600 } })
    assert.equal(notified.length, 1)
    assert.equal(notified[0].ruleId, 'lead-remind')
    assert.equal(notified[0].text, '我方装备领先，可以找机会开团')
    assert.deepEqual(executed, [])

    await engine.handleEvent({ type: 'room.member_joined', facts: { name: '小A#1234' } })
    assert.equal(notified.length, 3)
    assert.equal(notified[1].ruleId, 'member-join-accept')
    assert.equal(notified[1].level, 'confirm')
    assert.equal(notified[2].blocked, true)
    assert.deepEqual(executed, [])
  })
})

test('未知能力与未知 level 的规则不会被执行（防御性）', async () => {
  const executed = []
  const logged = []
  const engine = createRuleEngine({
    store: fakeStore([
      makeRule({ id: 'unknown-cap', level: 'pre-authorized', plan: [{ capability: 'ghost.cap', params: {} }] }),
      makeRule({ id: 'weird-level', level: 'whatever', plan: [{ capability: 'status.get', params: {} }] }),
    ]),
    gate: { isWriteAllowed: () => true, logAction: (entry) => logged.push(entry) },
    execute: async (capability) => {
      executed.push(capability)
      return { ok: true }
    },
    now: makeClock(),
  })
  const result = await engine.handleEvent({ type: 'lobby.matchmaking_started', facts: {} })
  assert.deepEqual(executed, [])
  assert.deepEqual(result.skipped, [{ ruleId: 'weird-level', reason: 'level' }])
  assert.equal(result.triggered.length, 1)
  assert.equal(result.triggered[0].actions[0].ok, false)
  assert.ok(result.triggered[0].actions[0].error.includes('未知能力'))
  assert.equal(logged.length, 1)
  assert.equal(logged[0].ok, false)
})
