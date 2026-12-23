'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function load(filename, extra = {}) {
  const full = path.join(ROOT, filename)
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), {
    loader: filename.endsWith('.jsx') ? 'jsx' : 'js',
    format: 'cjs',
    target: 'node18',
    jsx: 'automatic',
  })
  const loaded = new Module(full, module)
  loaded.filename = full
  loaded.paths = Module._nodeModulePaths(path.dirname(full))
  loaded._compile(code, full)
  return loaded.exports
}

const selection = load('src/lib/loot/selection.js')

function item(overrides = {}) {
  return {
    lootId: 'CHAMPION_RENTAL_103',
    name: '九尾妖狐 阿狸',
    championId: 103,
    count: 1,
    disenchantValue: 90,
    upgradeEssenceValue: 270,
    owned: true,
    canDisenchant: true,
    iconPath: '',
    ...overrides,
  }
}

function items() {
  return [
    item({ lootId: 'CHAMPION_RENTAL_1', name: '黑暗之女 安妮', championId: 1, count: 2, disenchantValue: 90, upgradeEssenceValue: 270 }),
    item({ lootId: 'CHAMPION_RENTAL_86', name: '德玛西亚之力 盖伦', championId: 86, count: 1, disenchantValue: 90, upgradeEssenceValue: 270 }),
    item({ lootId: 'CHAMPION_RENTAL_22', name: '寒冰射手 艾希', championId: 22, count: 1, disenchantValue: 90, upgradeEssenceValue: 270 }),
    item({ lootId: 'CHAMPION_RENTAL_13', name: '符文法师 瑞兹', championId: 13, count: 1, disenchantValue: 90, upgradeEssenceValue: 270, owned: false }),
    item({ lootId: 'CHAMPION_RENTAL_157', name: '疾风剑豪 亚索', championId: 157, count: 2, disenchantValue: 270, upgradeEssenceValue: 810 }),
    item({ lootId: 'CHAMPION_RENTAL_99', name: '光辉女郎 拉克丝', championId: 99, count: 1, disenchantValue: 270, upgradeEssenceValue: 810 }),
    item({ lootId: 'CHAMPION_RENTAL_11', name: '无极剑圣 易', championId: 11, count: 1, disenchantValue: 270, upgradeEssenceValue: 810 }),
    item({ lootId: 'CHAMPION_RENTAL_103', name: '九尾妖狐 阿狸', championId: 103, count: 2, disenchantValue: 630, upgradeEssenceValue: 1890 }),
    item({ lootId: 'CHAMPION_RENTAL_64', name: '盲僧 李青', championId: 64, count: 2, disenchantValue: 1260, upgradeEssenceValue: 3780 }),
  ]
}

test('formatting and short names handle missing values and full champion titles', () => {
  assert.equal(selection.formatEssence(25680), '25,680')
  assert.equal(selection.formatEssence(null), '—')
  assert.equal(selection.formatSignedEssence(2790), '+2,790')
  assert.equal(selection.formatSignedEssence(undefined), '—')
  assert.equal(selection.ownedLabel(true), '已拥有')
  assert.equal(selection.ownedLabel(false), '未拥有英雄')
  assert.equal(selection.ownedLabel(null), '状态未知')
})

test('filter and sort keep selection scans predictable', () => {
  const list = items()
  assert.equal(selection.filterItems(list, { ownership: 'owned' }).length, 8)
  assert.equal(selection.filterItems(list, { ownership: 'unowned' }).length, 1)
  assert.equal(selection.filterItems(list, { search: '阿狸' }).length, 1)
  assert.equal(selection.filterItems(list, { search: '盲僧', ownership: 'owned' }).length, 1)
  assert.equal(selection.filterItems(list, { search: '不存在' }).length, 0)

  assert.equal(selection.sortItems(list, 'value-asc')[0].disenchantValue, 90)
  assert.equal(selection.sortItems(list, 'value-desc')[0].disenchantValue, 1260)
  assert.equal(selection.sortItems(list, 'count-desc')[0].count, 2)
  assert.equal(selection.sortItems(list, 'name-asc')[0].name.localeCompare('寒冰射手 艾希', 'zh-Hans-CN') <= 0, true)
})

test('value tiers cover all distinct values with stable tones and shard counts', () => {
  const list = items()
  const tones = ['muted', 'blue', 'teal', 'amber', 'violet']
  const tiers = selection.buildValueTiers(list, tones)
  assert.deepEqual(tiers.map((tier) => tier.value), [90, 270, 630, 1260])
  assert.deepEqual(tiers.map((tier) => tier.tone), ['muted', 'blue', 'amber', 'violet'])
  assert.equal(tiers[0].shardCount, 5)
  assert.equal(tiers[0].itemCount, 4)
  assert.equal(tiers[1].shardCount, 4)
  assert.equal(tiers[2].shardCount, 2)
  assert.equal(tiers[3].shardCount, 2)
  assert.equal(tiers[0].tone, 'muted')
  assert.equal(tiers[1].tone, 'blue')
  assert.equal(tiers[3].tone, 'violet')
  const map = selection.valueToneMap(tiers)
  assert.equal(map.get('blue:90'), tiers[0].tone)
  assert.equal(map.get('blue:1260'), tiers[3].tone)

  const single = selection.buildValueTiers([item()], tones)
  assert.equal(single.length, 1)
  assert.equal(single[0].tone, 'blue')
})

test('blue and orange essence tiers are split: selecting a blue tier never picks orange items', () => {
  const tones = ['muted', 'blue', 'teal', 'amber', 'violet']
  const blue900 = item({ lootId: 'CHAMPION_RENTAL_900', name: '蓝色 900 英雄碎片', disenchantValue: 900, upgradeEssenceValue: 2700 })
  const orange900 = item({
    lootId: 'SKIN_RENTAL_1', name: '梅花国王 莫德凯撒', disenchantValue: 900, upgradeEssenceValue: 3550,
    disenchantCurrency: 'orange', category: 'skinShard', canReroll: false,
  })
  const orange630 = item({
    lootId: 'SKIN_RENTAL_2', name: '皮肤碎片 B', disenchantValue: 630, upgradeEssenceValue: 1350,
    disenchantCurrency: 'orange', category: 'skinShard', canReroll: false,
  })
  const list = [...items(), blue900, orange900, orange630]
  const tiers = selection.buildValueTiers(list, tones)
  const blueTier = tiers.find((tier) => tier.currency === 'blue' && tier.value === 900)
  const orangeTier900 = tiers.find((tier) => tier.currency === 'orange' && tier.value === 900)
  const orangeTier630 = tiers.find((tier) => tier.currency === 'orange' && tier.value === 630)
  assert.ok(blueTier && orangeTier900 && orangeTier630, '同数值的蓝/橙档位分开')
  assert.equal(blueTier.key, 'blue:900')
  assert.equal(orangeTier900.key, 'orange:900')
  assert.deepEqual(blueTier.lootIds, ['CHAMPION_RENTAL_900'])
  assert.deepEqual(orangeTier900.lootIds, ['SKIN_RENTAL_1'])
  assert.deepEqual(orangeTier630.lootIds, ['SKIN_RENTAL_2'])

  // 选中蓝色 900 档只选中蓝色英雄碎片，不会把 900 橙色皮肤碎片带进来
  let selected = selection.toggleTier(new Set(), blueTier)
  assert.deepEqual([...selected], ['CHAMPION_RENTAL_900'])
  assert.equal(selected.has('SKIN_RENTAL_1'), false)
  assert.equal(selection.tierSelectionState(selected, blueTier), 'all')
  assert.equal(selection.tierSelectionState(selected, orangeTier900), 'none')

  // 橙色档位只圈选对应的橙色道具
  selected = selection.toggleTier(new Set(), orangeTier900)
  assert.deepEqual([...selected], ['SKIN_RENTAL_1'])

  // 档位顺序：蓝色在前按价值升序，橙色在后按价值升序
  assert.deepEqual(tiers.map((tier) => tier.key), [
    'blue:90', 'blue:270', 'blue:630', 'blue:900', 'blue:1260', 'orange:630', 'orange:900',
  ])
  const map = selection.valueToneMap(tiers)
  assert.equal(map.get('blue:900'), blueTier.tone)
  assert.equal(map.get('orange:900'), orangeTier900.tone)
  assert.equal(selection.tierKeyOfItem(blue900), 'blue:900')
  assert.equal(selection.tierKeyOfItem(orange900), 'orange:900')
})

test('tier toggles, select-all and pruning work on the current visible list', () => {
  const list = items()
  const tiers = selection.buildValueTiers(list, ['muted', 'blue', 'teal', 'amber', 'violet'])
  let selected = new Set()
  selected = selection.toggleTier(selected, tiers[0])
  assert.equal(selection.tierSelectionState(selected, tiers[0]), 'all')
  assert.equal(selected.size, 4)
  assert.equal(selection.tierSelectionState(selected, tiers[1]), 'none')

  selected = selection.toggleTier(selected, tiers[0])
  assert.equal(selected.size, 0)

  const nine = list.filter((row) => row.disenchantValue === 90 || row.disenchantValue === 270)
  selected = selection.toggleVisibleAll(new Set(), nine)
  assert.equal(selected.size, 7)
  assert.equal(selection.tierSelectionState(selected, tiers[1]), 'all')
  selected = new Set([...selected, 'gone-id'])
  selected = selection.pruneSelection(selected, list)
  assert.equal(selected.has('gone-id'), false)

  const partial = new Set(['CHAMPION_RENTAL_1'])
  assert.equal(selection.tierSelectionState(partial, tiers[0]), 'partial')
})

test('selected totals reach 11 shards, use 9 in reroll and leave 2 as the highest selected stack', () => {
  const list = items()
  const selected = new Set([
    'CHAMPION_RENTAL_1',
    'CHAMPION_RENTAL_86',
    'CHAMPION_RENTAL_22',
    'CHAMPION_RENTAL_13',
    'CHAMPION_RENTAL_157',
    'CHAMPION_RENTAL_99',
    'CHAMPION_RENTAL_11',
    'CHAMPION_RENTAL_103',
  ])
  const totals = selection.selectedTotals(list, selected, 3)
  assert.equal(totals.selectedCount, 11)
  assert.equal(totals.disenchantTotal, 2790)
  assert.equal(totals.rerollUseCount, 9)
  assert.equal(totals.rerollGroups, 3)
  assert.equal(totals.rerollLeftoverCount, 2)
  assert.equal(totals.picks.length, 8)
  assert.deepEqual(
    totals.picks.find((pick) => pick.lootId === 'CHAMPION_RENTAL_103'),
    { lootId: 'CHAMPION_RENTAL_103', count: 2 }
  )
})

test('loot page is wired into the app and reads its copy from the data file', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8')
  assert.match(app, /key:\s*'loot'/)
  assert.match(app, /label:\s*'战利品'/)
  assert.match(app, /import LootPage from '\.\/pages\/LootPage\.jsx'/)
  assert.match(app, /<LootPage/)
  assert.match(app, /onLootChanged=\{handleLootChanged\}/)

  const page = fs.readFileSync(path.join(ROOT, 'src/pages/LootPage.jsx'), 'utf8')
  assert.match(page, /import config from '\.\.\/\.\.\/data\/loot-ui\.json'/)
  assert.match(page, /client\.lootList/)
  assert.match(page, /client\.lootPreview/)
  assert.match(page, /client\.lootStart/)
  assert.match(page, /client\.onLootProgress/)
  assert.match(page, /expectedFingerprint/)
  assert.doesNotMatch(page, /SKIN_RENTAL/)
  assert.doesNotMatch(page, /\.mp3|http:\/\//)
})

test('confirm dialog has a single batch confirm and lists leftovers before crafting', () => {
  const dialogs = fs.readFileSync(path.join(ROOT, 'src/components/loot/LootDialogs.jsx'), 'utf8')
  assert.match(dialogs, /export function LootConfirmDialog/)
  assert.match(dialogs, /这 \{total\} 个碎片留在背包，不参与合成/)
  assert.match(dialogs, /确认三合一 \$\{plan\.useCount\} 个/)
  assert.match(dialogs, /确认分解 \$\{plan\.selectedCount\} 个/)
  const confirmBody = dialogs.slice(dialogs.indexOf('export function LootConfirmDialog'), dialogs.indexOf('export function LootProgressDialog'))
  assert.equal((confirmBody.match(/className=\{`loot-confirm-primary/g) || []).length, 1)
  assert.equal((confirmBody.match(/onClick=\{\(\) => onConfirm/g) || []).length, 1)
  assert.match(dialogs, /loot-progress-modal/)
  assert.match(dialogs, /loot-outcome-grid/)
})

test('loot styles define tone tokens, mobile rules and no horizontal overflow fallback', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/deck/loot.css'), 'utf8')
  for (const tone of ['muted', 'blue', 'teal', 'amber', 'violet']) {
    assert.match(css, new RegExp(`data-tone="${tone}"`))
  }
  assert.match(css, /@media \(max-width: 900px\)/)
  assert.match(css, /@media \(max-width: 560px\)/)
  assert.match(css, /overflow-x: hidden/)
  assert.doesNotMatch(css, /loot-portrait-art/)
  assert.doesNotMatch(css, /url\(https?:/)
  const tokens = fs.readFileSync(path.join(ROOT, 'src/styles/deck/tokens.css'), 'utf8')
  assert.match(tokens, /prefers-reduced-motion/)
  const index = fs.readFileSync(path.join(ROOT, 'src/styles/deck/index.css'), 'utf8')
  assert.match(index, /@import '\.\/loot\.css'/)
})

test('avatar sources use real images and never render text placeholders', () => {
  const avatar = load('src/lib/loot/avatar.js')
  assert.equal(avatar.resolveAvatarSrc('/lol-game-data/assets/v1/champion-icons/103.png'), 'lcu://lol-game-data/assets/v1/champion-icons/103.png')
  assert.equal(avatar.resolveAvatarSrc('./loot-avatars/103.png'), './loot-avatars/103.png')
  assert.equal(avatar.resolveAvatarSrc('https://example.test/a.png'), 'https://example.test/a.png')
  assert.equal(avatar.resolveAvatarSrc(''), '')
  assert.deepEqual(avatar.avatarCandidates({ iconPath: './loot-avatars/103.png', fallbackIconPath: './loot-avatars/103.png' }), ['./loot-avatars/103.png'])
  assert.deepEqual(avatar.avatarCandidates({ iconPath: 'a.png', fallbackIconPath: 'b.png' }), ['lcu://a.png', 'lcu://b.png'])
  assert.match(avatar.AVATAR_FALLBACK, /^data:image\/svg\+xml,/)
  assert.doesNotMatch(decodeURIComponent(avatar.AVATAR_FALLBACK), /<text/i)

  const portrait = fs.readFileSync(path.join(ROOT, 'src/components/loot/LootPortrait.jsx'), 'utf8')
  assert.match(portrait, /<img/)
  assert.match(portrait, /data-fallback=/)
  assert.doesNotMatch(portrait, /championShortName|loot-portrait-art|<span/)
})

test('sound effects are synthesized locally and can be muted', () => {
  const sound = fs.readFileSync(path.join(ROOT, 'src/audio/loot-sound.js'), 'utf8')
  assert.match(sound, /AudioContext/)
  assert.match(sound, /STORAGE_KEY/)
  assert.match(sound, /setLootSoundEnabled/)
  assert.match(sound, /playLootSound/)
  assert.doesNotMatch(sound, /\.mp3|\.wav|new Audio\(/)
})

test('mock loot data mirrors the 11-to-9 scenario for offline preview', async () => {
  const mock = load('src/mock.js')
  const listed = await mock.mockApi.lootList()
  assert.equal(listed.ok, true)
  assert.equal(listed.data.items.length, 15)
  assert.equal(listed.data.summary.shardTotal, 21)
  assert.equal(listed.data.summary.championCount, 15)
  assert.equal(listed.data.wallet.ip, 25680)
  for (const row of listed.data.items) {
    assert.match(row.iconPath, /^\.\/loot-avatars\/\d+\.png$/)
    const file = path.join(ROOT, 'public', row.iconPath.replace(/^\.\//, ''))
    assert.equal(fs.existsSync(file), true, `missing avatar for ${row.name}: ${row.iconPath}`)
    const buffer = fs.readFileSync(file)
    assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `not a PNG: ${file}`)
    assert.ok(buffer.length > 1000, `avatar too small: ${file}`)
  }
  for (const id of [103, 777, 67]) {
    const file = path.join(ROOT, 'public/loot-avatars', `${id}.png`)
    assert.equal(fs.existsSync(file), true, `missing outcome avatar ${id}`)
  }

  const picks = []
  for (const row of listed.data.items) {
    if (row.disenchantValue === 90 || row.disenchantValue === 270) picks.push({ lootId: row.lootId, count: row.count })
    if (row.name === '九尾妖狐 阿狸') picks.push({ lootId: row.lootId, count: row.count })
  }
  const preview = await mock.mockApi.lootPreview({ mode: 'reroll', picks })
  assert.equal(preview.ok, true)
  assert.equal(preview.data.ok, true)
  assert.equal(preview.data.selectedCount, 11)
  assert.equal(preview.data.useCount, 9)
  assert.equal(preview.data.leftoverCount, 2)
  assert.equal(preview.data.groups.length, 3)
  assert.equal(preview.data.leftoverItems.length, 1)
  assert.equal(preview.data.leftoverItems[0].name, '九尾妖狐 阿狸')
  assert.equal(preview.data.leftoverItems[0].count, 2)
  assert.equal(preview.data.totalBlueEssence, 2790)
  assert.match(preview.data.fingerprint, /^reroll;11;9;2;2790;/)
})


test('value rail labels blue and orange essence tiers separately', () => {
  const rail = fs.readFileSync(path.join(ROOT, 'src/components/loot/LootValueRail.jsx'), 'utf8')
  assert.ok(rail.includes("tier.currency === 'orange' ? '橙色精粹' : '蓝色精粹'"))
  assert.ok(rail.includes('data-currency={tier.currency'))
  assert.ok(rail.includes('同价值、同精粹的碎片'))
  assert.ok(rail.includes("橙"))
  const page = fs.readFileSync(path.join(ROOT, 'src/pages/LootPage.jsx'), 'utf8')
  assert.ok(page.includes('tierKeyOfItem(item)'))
  assert.ok(page.includes('tones.get(tier.key)'))
  assert.equal(page.includes('tones.get(item.disenchantValue)'), false, '卡片色调也按币种+价值取，避免蓝/橙同值串色')
})
