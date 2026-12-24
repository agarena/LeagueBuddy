'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  RISK_LEVELS,
  RULE_LEVELS,
  FIELD_TYPES,
  CAPABILITIES,
  EVENTS,
  TERMS,
  capabilityByName,
  eventByType,
} = require('../core/ai/contracts')

const CAPABILITY_KEYS = ['input', 'name', 'output', 'risk', 'summary', 'title']
const EVENT_KEYS = ['facts', 'title', 'type']

const REQUIRED_CAPABILITIES = [
  'status.get',
  'collection.get',
  'matches.list',
  'mastery.get',
  'lobby.startMatchmaking',
  'lobby.cancelMatchmaking',
  'lobby.leave',
  'ready.accept',
  'ready.decline',
  'champSelect.hover',
  'champSelect.lockIn',
  'champSelect.setSummonerSpells',
  'champSelect.setRunes',
  'champSelect.setItemSet',
  'notify.send',
  'chat.sendInGame',
]

const REQUIRED_EVENTS = [
  'connection.lcu_established',
  'connection.lcu_lost',
  'room.member_joined',
  'room.member_left',
  'lobby.matchmaking_started',
  'lobby.matchmaking_cancelled',
  'lobby.ready_check_shown',
  'lobby.ready_check_accepted',
  'lobby.ready_check_declined',
  'lobby.returned_to_lobby',
  'champSelect.started',
  'champSelect.my_turn',
  'champSelect.champion_locked',
  'live.game_started',
  'live.enemy_jungler_identified',
  'live.equipment_lead_changed',
  'live.game_ended',
  'app.launch_failed',
]

const REQUIRED_TERMS = [
  '能力',
  '风险等级',
  '事件',
  '事实',
  '触发规则',
  '动作等级',
  '状态快照',
  '事件流',
  '能力清单',
  '事件清单',
  '护栏',
  '总开关',
  '执行日志',
  '一键停止',
  '预演',
]

const READ_CAPABILITIES = [
  'status.get',
  'collection.get',
  'matches.list',
  'mastery.get',
  'lobby.getState',
  'champSelect.getState',
  'live.getState',
  'coach.getAdvice',
  'notify.send',
]

const WRITE_CAPABILITIES = [
  'lobby.startMatchmaking',
  'lobby.cancelMatchmaking',
  'lobby.leave',
  'ready.accept',
  'ready.decline',
  'champSelect.hover',
  'champSelect.lockIn',
  'champSelect.setSummonerSpells',
  'champSelect.setRunes',
  'champSelect.setItemSet',
]

const PRIVILEGED_CAPABILITIES = ['chat.sendInGame']

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function assertFieldSpecs(map, label, { withRequired }) {
  assert.ok(isPlainObject(map), `${label} 必须是对象`)
  for (const [key, spec] of Object.entries(map)) {
    assert.match(key, /^[a-z][A-Za-z0-9]*$/, `${label}.${key} 字段名应为小写驼峰`)
    assert.ok(isPlainObject(spec), `${label}.${key} 字段说明必须是对象`)
    assert.ok(FIELD_TYPES.includes(spec.type), `${label}.${key} 的 type 不在 FIELD_TYPES 中：${spec.type}`)
    assert.equal(typeof spec.desc, 'string', `${label}.${key} 缺少 desc`)
    assert.ok(spec.desc.trim().length > 0, `${label}.${key} 的 desc 不能为空`)
    if (withRequired) {
      assert.equal(typeof spec.required, 'boolean', `${label}.${key} 的 required 必须是布尔值`)
    } else {
      assert.deepEqual(Object.keys(spec).sort(), ['desc', 'type'], `${label}.${key} 的事实说明只含 type 与 desc`)
    }
  }
}

test('契约常量：风险等级与动作等级取值固定且无交集', () => {
  assert.deepEqual([...RISK_LEVELS], ['read', 'write', 'privileged'])
  assert.deepEqual([...RULE_LEVELS], ['remind', 'confirm', 'pre-authorized'])
  const overlap = RISK_LEVELS.filter((value) => RULE_LEVELS.includes(value))
  assert.deepEqual(overlap, [], '风险等级与动作等级不得有相同取值')
  assert.ok(Array.isArray(FIELD_TYPES) && FIELD_TYPES.length > 0)
  assert.ok(Object.isFrozen(RISK_LEVELS) && Object.isFrozen(RULE_LEVELS))
})

test('能力清单：字段齐全、名称唯一、格式为 domain.verb 小写驼峰', () => {
  assert.ok(Array.isArray(CAPABILITIES) && CAPABILITIES.length >= REQUIRED_CAPABILITIES.length)
  assert.ok(Object.isFrozen(CAPABILITIES))
  const seen = new Set()
  for (const cap of CAPABILITIES) {
    assert.ok(isPlainObject(cap))
    assert.deepEqual(Object.keys(cap).sort(), CAPABILITY_KEYS, `能力 ${cap.name} 字段不齐全`)
    assert.equal(typeof cap.name, 'string')
    assert.match(cap.name, /^[a-z][A-Za-z]*\.[a-z][A-Za-z0-9]*$/, `能力名格式不对：${cap.name}`)
    assert.ok(!cap.name.includes('_'), `能力名不应含下划线：${cap.name}`)
    assert.ok(!seen.has(cap.name), `能力名重复：${cap.name}`)
    seen.add(cap.name)
    assert.equal(typeof cap.title, 'string')
    assert.ok(cap.title.trim().length > 0, `能力 ${cap.name} 缺少 title`)
    assert.equal(typeof cap.summary, 'string')
    assert.ok(cap.summary.trim().length > 0, `能力 ${cap.name} 缺少 summary`)
    assert.ok(RISK_LEVELS.includes(cap.risk), `能力 ${cap.name} 的 risk 不在 RISK_LEVELS 中：${cap.risk}`)
    assert.ok(!Object.prototype.hasOwnProperty.call(cap, 'level'), `能力 ${cap.name} 不应带 level 字段`)
    assertFieldSpecs(cap.input, `${cap.name}.input`, { withRequired: true })
    assertFieldSpecs(cap.output, `${cap.name}.output`, { withRequired: true })
    assert.ok(Object.isFrozen(cap) && Object.isFrozen(cap.input) && Object.isFrozen(cap.output))
  }
})

test('能力清单：按实际风险分档，privileged 在 summary 写明理由', () => {
  const byName = new Map(CAPABILITIES.map((cap) => [cap.name, cap]))
  for (const name of READ_CAPABILITIES) {
    assert.ok(byName.has(name), `缺少能力：${name}`)
    assert.equal(byName.get(name).risk, 'read', `${name} 应为 read`)
  }
  for (const name of WRITE_CAPABILITIES) {
    assert.ok(byName.has(name), `缺少能力：${name}`)
    assert.equal(byName.get(name).risk, 'write', `${name} 应为 write`)
  }
  for (const name of PRIVILEGED_CAPABILITIES) {
    assert.ok(byName.has(name), `缺少能力：${name}`)
    const cap = byName.get(name)
    assert.equal(cap.risk, 'privileged', `${name} 应为 privileged`)
    assert.ok(cap.summary.includes('privileged'), `${name} 的 summary 应写明 privileged 理由`)
  }
  const risks = new Set(CAPABILITIES.map((cap) => cap.risk))
  assert.ok(risks.has('read') && risks.has('write') && risks.has('privileged'), '三档风险都应至少有一条能力')
})

test('能力清单：第一批覆盖要求的能力', () => {
  const names = new Set(CAPABILITIES.map((cap) => cap.name))
  for (const name of REQUIRED_CAPABILITIES) assert.ok(names.has(name), `第一批能力缺少：${name}`)
})

test('事件清单：字段齐全、type 唯一且小写点分、facts 不为空', () => {
  assert.ok(Array.isArray(EVENTS) && EVENTS.length >= REQUIRED_EVENTS.length)
  assert.ok(Object.isFrozen(EVENTS))
  const seen = new Set()
  for (const ev of EVENTS) {
    assert.ok(isPlainObject(ev))
    assert.deepEqual(Object.keys(ev).sort(), EVENT_KEYS, `事件 ${ev.type} 字段不齐全`)
    assert.equal(typeof ev.type, 'string')
    assert.ok(ev.type.includes('.'), `事件 type 应为点分：${ev.type}`)
    assert.ok(!/\s/.test(ev.type), `事件 type 不能含空白：${ev.type}`)
    const segments = ev.type.split('.')
    assert.match(segments[0], /^[a-z][A-Za-z]*$/, `事件 domain 段应为小写开头驼峰：${ev.type}`)
    for (const seg of segments.slice(1)) {
      assert.match(seg, /^[a-z][a-z0-9_]*$/, `事件 type 除 domain 外必须全小写蛇形：${ev.type}`)
    }
    assert.ok(!seen.has(ev.type), `事件 type 重复：${ev.type}`)
    seen.add(ev.type)
    assert.equal(typeof ev.title, 'string')
    assert.ok(ev.title.trim().length > 0, `事件 ${ev.type} 缺少 title`)
    assert.ok(isPlainObject(ev.facts), `事件 ${ev.type} 的 facts 必须是对象`)
    assert.ok(Object.keys(ev.facts).length > 0, `事件 ${ev.type} 的 facts 不能为空`)
    assert.ok(!Object.prototype.hasOwnProperty.call(ev, 'risk'), `事件 ${ev.type} 不应带 risk 字段`)
    assertFieldSpecs(ev.facts, `${ev.type}.facts`, { withRequired: false })
    assert.ok(Object.isFrozen(ev) && Object.isFrozen(ev.facts))
  }
})

test('事件清单：facts 只写确定性事实，不含建议或策略字段', () => {
  for (const ev of EVENTS) {
    for (const [key, spec] of Object.entries(ev.facts)) {
      assert.doesNotMatch(key, /suggest|advice|recommend|should|plan|action$/i, `${ev.type} 的 facts.${key} 疑似建议/策略字段`)
      assert.doesNotMatch(spec.desc, /建议|推荐|应当|应该/, `${ev.type} 的 facts.${key} 说明疑似建议/策略`)
    }
  }
})

test('事件清单：第一批覆盖要求的事件', () => {
  const types = new Set(EVENTS.map((ev) => ev.type))
  for (const type of REQUIRED_EVENTS) assert.ok(types.has(type), `第一批事件缺少：${type}`)
  const declined = eventByType('lobby.ready_check_declined')
  assert.ok(declined && declined.facts.bySelf, '被拒绝事件必须带 bySelf 事实')
})

test('术语表：覆盖要求词条且每条都有解释', () => {
  assert.ok(isPlainObject(TERMS) && Object.isFrozen(TERMS))
  for (const term of REQUIRED_TERMS) {
    assert.ok(Object.prototype.hasOwnProperty.call(TERMS, term), `术语表缺少：${term}`)
    assert.equal(typeof TERMS[term], 'string', `术语 ${term} 的解释应为字符串`)
    assert.ok(TERMS[term].trim().length > 0, `术语 ${term} 的解释不能为空`)
  }
})

test('辅助函数：按名称/类型查找，未知返回 null 且无副作用', () => {
  const lobbyLeave = capabilityByName('lobby.leave')
  assert.ok(lobbyLeave && lobbyLeave.name === 'lobby.leave')
  assert.equal(capabilityByName('lobby.leave'), lobbyLeave, '重复查询应返回同一对象')
  assert.equal(capabilityByName('no.suchCapability'), null)
  assert.equal(capabilityByName(null), null)
  assert.equal(capabilityByName(undefined), null)

  const joined = eventByType('room.member_joined')
  assert.ok(joined && joined.type === 'room.member_joined')
  assert.equal(eventByType('room.member_joined'), joined, '重复查询应返回同一对象')
  assert.equal(eventByType('room.no_such_event'), null)
  assert.equal(eventByType(null), null)
})
