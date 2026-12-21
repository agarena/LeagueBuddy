'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

test('augment dictionary is ARAM Mayhem scoped and collision-free', () => {
  const augments = readJson('data/augments.json')
  assert.equal(augments.mode, 'aram-mayhem')
  assert.deepEqual(augments.queues, [2400, 2410, 2450])
  assert.ok(Object.keys(augments.augments).length >= 300)
  const names = new Set()
  for (const [id, entry] of Object.entries(augments.augments)) {
    assert.ok(Number(id) >= 1000, `augment id ${id} should be in ARAM Mayhem range`)
    assert.ok(entry.name && !names.has(entry.name), `duplicate augment name ${entry.name}`)
    names.add(entry.name)
  }
  assert.equal(augments.augments['3039']?.name, '拯救')
  assert.equal(augments.augments['1002']?.name, '尖端发明家')
  assert.equal(augments.augments['2'], undefined)
})

test('knowledge snapshot resolves rules to Riot IDs', () => {
  const snapshot = readJson('data/knowledge.json')
  const champions = readJson('data/champion-names.json')
  const items = readJson('data/item-stats.json')
  const augments = readJson('data/augments.json')

  assert.equal(snapshot.schema_version, 1)
  assert.equal(snapshot.scope.mode, 'aram-mayhem')
  assert.deepEqual(snapshot.scope.queues, [2400, 2410, 2450])
  assert.ok(Array.isArray(snapshot.facts) && snapshot.facts.length >= 1300)
  assert.equal(snapshot.stats.facts, snapshot.facts.length)

  const uids = new Set()
  for (const fact of snapshot.facts) {
    assert.ok(fact.uid && !uids.has(fact.uid), `duplicate fact uid ${fact.uid}`)
    uids.add(fact.uid)
    assert.ok(fact.claim && fact.bvid && Number.isFinite(fact.t_start) && Number.isFinite(fact.t_end))
    assert.ok(Array.isArray(fact.entities) && fact.entities.length > 0)
    for (const entity of fact.entities) {
      if (entity.id_status === 'matched') {
        assert.ok(Number.isFinite(entity.riot_id), `${fact.uid} matched entity missing riot_id`)
        assert.equal(entity.id_key, `${entity.type}:${entity.riot_id}`)
        if (entity.type === 'champion') assert.ok(champions.names[String(entity.riot_id)])
        if (entity.type === 'item') assert.ok(items.items[String(entity.riot_id)])
        if (entity.type === 'hextech') assert.ok(augments.augments[String(entity.riot_id)])
      } else {
        assert.equal(entity.riot_id, null)
        assert.equal(entity.id_key, null)
      }
    }
  }

  const sample = snapshot.facts.find((f) => f.bvid === 'BV1ANyAzkEK5' && f.claim.includes('拯救'))
  assert.ok(sample, 'expected the Olaf / Salvation sample rule')
  const byKey = new Map(sample.entities.map((e) => [`${e.type}:${e.name}`, e]))
  assert.equal(byKey.get('champion:奥拉夫')?.riot_id, 2)
  assert.equal(byKey.get('hextech:拯救')?.riot_id, 3039)
  assert.equal(byKey.get('champion:派克')?.riot_id, 555)
  assert.equal(byKey.get('champion:派克')?.role, 'context')

  const report = readJson('knowledge/data/resolution-report.json')
  assert.equal(report.summary.facts, snapshot.stats.facts)
  assert.equal(report.unresolved.length, Object.values(snapshot.stats.unresolved_unique).reduce((a, b) => a + b, 0))
})

test('knowledge artifacts are wired into packaging and retain aliases', () => {
  const pkg = readJson('package.json')
  assert.ok(pkg.build.files.includes('data/**/*'))
  const aliases = readJson('knowledge/data/aliases.json')
  assert.equal(aliases['诺手'], '德莱厄斯')
  assert.equal(aliases['法爆'], '珠光护手')
})
