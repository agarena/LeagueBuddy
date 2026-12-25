'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const scripts = require('../core/send-presets/scripts')
const { executeTemplateScript, toLastError, TemplateExecutionError } = require('../core/send-presets/script-executor')
const { createSendPresetsStore, normalizeShortcut } = require('../core/send-presets/store')
const {
  normalizeGameflowPhase,
  canSendForPhase,
  buildTeamsFromSources,
  effectiveSelection,
} = require('../core/send-presets/runtime-builder')
const { createPresetSendExecutor } = require('../core/send-presets/send-executor')
const { createPlayerAnalysisProvider } = require('../core/send-presets/player-analysis')
const { analyzeGames } = require('../core/vendor/akari/analysis')

const CHAMP_NAMES = { 103: '阿狸', 64: '盲僧', 157: '亚索', 145: '卡莎', 412: '锤石', 222: '金克丝' }
const runtimeHelpers = {
  championName: (id) => CHAMP_NAMES[Number(id)] || `英雄${id}`,
  positionName: (pos) => ({ TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }[pos] || pos),
}

test('vm 沙盒执行器遵循 Akari 4 阶段报错、超时中断与返回值过滤', () => {
  const ctxBuild = () => ({ runtime: { ...runtimeHelpers, teams: [{ teamIdentifier: 'TEAM-100', primaryLabel: '我方', players: [] }] }, extraOptions: {} })
  const exec = (code, timeoutMs) => executeTemplateScript({ id: 't1', code }, 'friendly', { buildContext: ctxBuild, timeoutMs })

  assert.deepEqual(exec(scripts.DEFAULT_CODE), [])
  assert.deepEqual(exec('function getMessages(ctx){ return [" 保留空格 ", "", "第二行", "   "]; }'), [' 保留空格 ', '第二行'])

  assert.throws(() => exec('function getMessages(ctx) {'), (e) => e instanceof TemplateExecutionError && e.stage === 'load' && e.message === 'Failed to load template code')
  assert.throws(() => exec('const a = 1;'), (e) => e.stage === 'contract' && e.message === 'Template must define a top-level getMessages(ctx) function')
  assert.throws(() => exec('function getMessages(ctx){ throw new Error("boom"); }'), (e) => {
    assert.equal(e.stage, 'execute')
    assert.equal(e.message, 'Template execution failed')
    const last = toLastError(e, 'friendly')
    assert.equal(last.stage, 'execute')
    assert.ok(last.causeText.includes('boom'))
    return true
  })
  assert.throws(() => exec('async function getMessages(ctx){ return []; }'), (e) => e.stage === 'result' && e.message === 'getMessages(ctx) must return string[] synchronously')
  assert.throws(() => exec('function getMessages(ctx){ return [1]; }'), (e) => e.stage === 'result' && e.message === 'getMessages(ctx) must return string[]')
  assert.throws(() => exec('function getMessages(ctx){ return null; }'), (e) => e.stage === 'result')

  const start = Date.now()
  assert.throws(() => exec('function getMessages(ctx){ while(true){} return []; }', 120), (e) => e.stage === 'execute')
  assert.ok(Date.now() - start < 1500, '死循环必须被超时中断')
})

test('vm 沙盒上下文冻结且默认选项脚本可读取 runtime.teams 与 target', () => {
  const teams = [{
    teamIdentifier: 'TEAM-100', primaryLabel: '我方',
    players: [
      { puuid: 'a', gameName: '甲', tagLine: '1', championId: 103, position: 'MIDDLE', analysis: null },
      { puuid: 'b', gameName: '乙', tagLine: '2', championId: 64, position: 'JUNGLE', analysis: null },
    ],
  }]
  const lines = executeTemplateScript({ id: 'tpl-rating', code: scripts.RATING_SCRIPT }, 'friendly', {
    buildContext: () => ({
      runtime: { ...runtimeHelpers, teams, selfPuuid: 'a', gamePhase: 'champ-select' },
      extraOptions: { settings: scripts.DEFAULT_RATING_OPTIONS, selectedPuuids: ['a'] },
    }),
  })
  assert.deepEqual(lines, ['阿狸：近期没有对局记录'])
  const frozenCheck = executeTemplateScript({
    code: 'function getMessages(ctx){ return [String(Object.isFrozen(ctx)), String(Object.isFrozen(ctx.options)), String(Object.isFrozen(ctx.runtime.teams[0].players[0]))] }',
  }, 'all', {
    buildContext: () => ({ runtime: { ...runtimeHelpers, teams }, extraOptions: {} }),
  })
  assert.deepEqual(frozenCheck, ['true', 'true', 'true'])
})

test('持久化存储首次预填脚本与固定文案，原子写入、修改持久化、删除不复活、坏文件备份', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lqb-sp-store-'))
  const filePath = path.join(dir, 'nested', 'send-presets.json')
  try {
    const store = createSendPresetsStore({ filePath })
    const initial = store.get()
    assert.equal(initial.customTemplateItems.length, 3)
    assert.deepEqual(initial.customTemplateItems.map((x) => x.title), ['表现评分', '组队状况', '打野偏好'])
    assert.equal(initial.fixedTextPresetItems.length, 2)
    assert.equal(initial.sendInterval, 65)
    assert.ok(fs.existsSync(filePath))

    store.update({
      ratingPresetOptions: { targetShortcuts: { friendly: 'ctrl+f8' } },
      cancelShortcut: 'alt+end',
      sendInterval: 50000,
    })
    // parseHotkeyCombo 不支持 end 键时归一为 null；改测合法键
    store.update({ cancelShortcut: 'Ctrl+F12', sendInterval: 50000 })
    const reloaded = createSendPresetsStore({ filePath }).get()
    assert.equal(reloaded.ratingPresetOptions.targetShortcuts.friendly, 'Ctrl+F8')
    assert.equal(reloaded.cancelShortcut, 'Ctrl+F12')
    assert.equal(reloaded.sendInterval, 3500)

    const remaining = reloaded.customTemplateItems.filter((it) => it.id !== 'tpl-rating')
    store.update({ customTemplateItems: remaining, fixedTextPresetItems: [] })
    const afterDelete = createSendPresetsStore({ filePath }).get()
    assert.equal(afterDelete.customTemplateItems.length, 2)
    assert.ok(!afterDelete.customTemplateItems.some((it) => it.id === 'tpl-rating'), '删除后的预置不得复活')
    assert.equal(afterDelete.fixedTextPresetItems.length, 0)

    // 损坏文件自动备份并恢复默认
    fs.writeFileSync(filePath, '{bad json', 'utf8')
    const recovered = createSendPresetsStore({ filePath }).get()
    assert.equal(recovered.customTemplateItems.length, 3)
    assert.ok(fs.readdirSync(path.dirname(filePath)).some((n) => n.includes('.corrupt-')))

    assert.equal(normalizeShortcut('ctrl+shift+i'), 'Ctrl+Shift+I') // Ctrl+Shift+I 在 UI 录制弹窗拦截
    assert.equal(normalizeShortcut('Alt+F4'), 'Alt+F4')
    assert.equal(normalizeShortcut('not-a-key'), null)

    // 默认预绑快捷键 + 旧配置迁移补齐 + 用户清除后不复活
    assert.deepEqual(initial.ratingPresetOptions.targetShortcuts, { friendly: 'F6', enemy: 'F7', all: 'F8' })
    assert.deepEqual(initial.junglePresetOptions.targetShortcuts, { friendly: 'Shift+F6', enemy: 'Shift+F7', all: 'Shift+F8' })
    assert.deepEqual(initial.premadePresetOptions.targetShortcuts, { friendly: 'Alt+F6', enemy: 'Alt+F7', all: 'Alt+F8' })

    // 模拟旧版 1.1.110 配置文件（无 hotkeyDefaultsSeeded，快捷键全 null，且用户自占了一个默认键）
    const legacy = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    delete legacy.hotkeyDefaultsSeeded
    legacy.ratingPresetOptions.targetShortcuts = { friendly: 'Ctrl+F9', enemy: null, all: null }
    legacy.junglePresetOptions.targetShortcuts = { friendly: 'F6', enemy: null, all: null } // 用户已占用 F6 时，rating 的 F6 不抢
    legacy.premadePresetOptions.targetShortcuts = { friendly: null, enemy: null, all: null }
    fs.writeFileSync(filePath, JSON.stringify(legacy), 'utf8')
    const migrated = createSendPresetsStore({ filePath }).get()
    assert.equal(migrated.hotkeyDefaultsSeeded, true)
    assert.equal(migrated.ratingPresetOptions.targetShortcuts.friendly, 'Ctrl+F9', '保留用户自设快捷键')
    assert.equal(migrated.ratingPresetOptions.targetShortcuts.enemy, 'F7', '补齐空位默认快捷键')
    assert.equal(migrated.ratingPresetOptions.targetShortcuts.all, 'F8')
    assert.equal(migrated.junglePresetOptions.targetShortcuts.friendly, 'F6', '用户已占的 F6 不被覆盖')
    assert.equal(migrated.premadePresetOptions.targetShortcuts.friendly, 'Alt+F6')
    assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).hotkeyDefaultsSeeded, true, '迁移结果落盘')

    // 用户手动清除某个默认快捷键后重载保持 null，不复活
    const migratedStore = createSendPresetsStore({ filePath })
    migratedStore.update({ junglePresetOptions: { targetShortcuts: { enemy: null } } })
    assert.equal(createSendPresetsStore({ filePath }).get().junglePresetOptions.targetShortcuts.enemy, null)

    // 全新旧配置（全 null）补齐时不会重复分配同一个候选键
    legacy.ratingPresetOptions.targetShortcuts = { friendly: null, enemy: null, all: null }
    legacy.junglePresetOptions.targetShortcuts = { friendly: null, enemy: null, all: null }
    delete legacy.hotkeyDefaultsSeeded
    fs.writeFileSync(filePath, JSON.stringify(legacy), 'utf8')
    const freshMigrated = createSendPresetsStore({ filePath }).get()
    assert.deepEqual(freshMigrated.ratingPresetOptions.targetShortcuts, { friendly: 'F6', enemy: 'F7', all: 'F8' })
    assert.deepEqual(freshMigrated.junglePresetOptions.targetShortcuts, { friendly: 'Shift+F6', enemy: 'Shift+F7', all: 'Shift+F8' })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('阵容与开黑分组、默认勾选与阶段判定符合 Akari 结构', () => {
  assert.equal(normalizeGameflowPhase('ChampSelect'), 'champ-select')
  assert.equal(normalizeGameflowPhase('"Lobby"'), 'lobby')
  assert.equal(normalizeGameflowPhase('InProgress'), 'in-game')
  assert.equal(normalizeGameflowPhase('Matchmaking'), 'other')
  assert.equal(canSendForPhase('lobby', false), true)
  assert.equal(canSendForPhase('champ-select', false), true)
  assert.equal(canSendForPhase('in-game', false), false)
  assert.equal(canSendForPhase('in-game', true), true)
  assert.equal(canSendForPhase('other', true), false)

  const champSelect = {
    active: true,
    side: 'red',
    myTeam: [
      { puuid: 'me', championId: 103, assignedPosition: 'MIDDLE', isSelf: true },
      { puuid: 'j1', championId: 64, assignedPosition: 'JUNGLE' },
      { puuid: 'j2', championId: 157, assignedPosition: 'TOP' },
    ],
    theirTeam: [
      { puuid: 'e1', championId: 222, assignedPosition: 'BOTTOM' },
      { puuid: 'e2', championId: 412, assignedPosition: 'UTILITY' },
    ],
  }
  const { teams, rosterKey } = buildTeamsFromSources({
    phase: 'champ-select',
    champSelect,
    selfPuuid: 'me',
    namesByPuuid: { me: { gameName: '我', tagLine: '100' } },
    spellsByPuuid: { e1: [11, 4] },
    partyState: {
      ally: { j1: { id: 1, size: 2 }, j2: { id: 1, size: 2 } },
      enemy: { e1: { id: 1, size: 2 }, e2: { id: 1, size: 2 } },
    },
  })
  assert.equal(teams.length, 2)
  assert.equal(teams[0].teamIdentifier, 'TEAM-200', '我方在红色方时 TEAM-200 排第一')
  assert.equal(teams[0].primaryLabel, '我方')
  assert.equal(teams[0].secondaryLabel, '红方')
  assert.equal(teams[1].teamIdentifier, 'TEAM-100')
  assert.equal(teams[1].primaryLabel, '敌方')
  // 我方组与敌方组各自独立编号
  assert.equal(teams[0].players[1].premadeGroup, teams[0].players[2].premadeGroup)
  assert.equal(teams[0].players[0].premadeGroup, undefined)
  assert.equal(teams[1].players[0].premadeGroup, 2)

  const sel = effectiveSelection({ ratingPuuids: null, junglePuuids: null, premadeIndices: null, rosterKey: 'old' }, teams, rosterKey)
  assert.deepEqual(sel.ratingPuuids, ['me', 'j1', 'j2', 'e1', 'e2'])
  assert.deepEqual(sel.junglePuuids.sort(), ['e1', 'j1'], '默认选打野位或带惩戒玩家')
  assert.deepEqual(sel.premadeIndices, [1, 2])

  // 阵容未变时保留手动取消的勾选；阵容变化时恢复默认
  const customSel = effectiveSelection({ ...sel, ratingPuuids: ['j1'], rosterKey }, teams, rosterKey)
  assert.deepEqual(customSel.ratingPuuids, ['j1'])
  const nextRoster = effectiveSelection({ ...sel, ratingPuuids: ['j1'], rosterKey }, teams, rosterKey + '|x')
  assert.equal(nextRoster.ratingPuuids.length, 5)
})

test('跨阶段发送：选人/房间合并一条 LCU 消息，游戏内前台检查与取消中断', async () => {
  const lcuMessages = []
  let phase = 'champ-select'
  let foreground = true
  const keyboardRuns = []
  let activeSessionSignal = null

  const sender = createPresetSendExecutor({
    getPhase: () => phase,
    chatService: { sendLcuMessage: async (text) => { lcuMessages.push(text); return { transport: 'lcu' } } },
    isGameForeground: () => foreground,
    getSendInterval: () => 65,
    createKeyboardSession: ({ signal }) => ({
      async run(lines) {
        activeSessionSignal = signal
        if (lines[0] === 'block') {
          await new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'ABORTED' })), { once: true })
          })
        }
        keyboardRuns.push(lines)
        return { ok: true, sent: lines.length, results: lines.map((line) => ({ line, ok: true })) }
      },
    }),
  })

  const r1 = await sender.sendLines(['第一行', '  ', '第二行'])
  assert.equal(r1.ok, true)
  assert.deepEqual(lcuMessages, ['第一行\n第二行'], '选人阶段多行合并为一条 LCU 消息')

  phase = 'matchmaking'
  const rOther = await sender.sendLines(['x'])
  assert.equal(rOther.ok, false)
  assert.equal(rOther.error, '仅可在英雄选择、房间或游戏内使用')

  phase = 'in-game'
  foreground = false
  const rBg = await sender.sendLines(['x'])
  assert.equal(rBg.ok, false)
  assert.equal(rBg.code, 'GAME_NOT_FOREGROUND')
  foreground = true

  const firstPromise = sender.sendLines(['block'])
  await new Promise((r) => setTimeout(r, 20))
  assert.ok(activeSessionSignal && !activeSessionSignal.aborted)
  const secondPromise = sender.sendLines(['new-task'])
  const [resFirst, resSecond] = await Promise.all([firstPromise, secondPromise])
  assert.equal(resFirst.ok, false, '新发送任务自动取消旧键盘任务')
  assert.equal(resSecond.ok, true)
  assert.deepEqual(keyboardRuns, [['new-task']])

  const longTask = sender.sendLines(['block'])
  await new Promise((r) => setTimeout(r, 10))
  sender.cancelCurrent()
  const resCancelled = await longTask
  assert.equal(resCancelled.cancelled, true)
})

test('analysis 提供器把摘要指标与打野时间线指标合并到同一玩家结构', async () => {
  // 构造两条 SGP 摘要（峡谷打野对局），一条给时间线详情
  const mkSummary = (gameId, champId) => ({
    gameId,
    source: 'sgp',
    data: {
      json: {
        gameId,
        mapId: 11,
        queueId: 420,
        gameType: 'MATCHED_GAME',
        gameMode: 'CLASSIC',
        gameCreation: Date.now() - gameId * 1000,
        gameDuration: 1800,
        teams: [],
        participants: [{
          puuid: 'jg-puuid', summonerName: '打野哥', gameName: '打野哥', tagLine: '1',
          championId: champId, teamId: 100, kills: 5, deaths: 2, assists: 8, win: true,
          individualPosition: 'JUNGLE', teamPosition: 'JUNGLE', position: 'JUNGLE',
          spell1Id: 11, spell2Id: 4, summonerSpells: { summonerSpellOne: { spellId: 11 }, summonerSpellTwo: { spellId: 4 } },
          stats: { kills: 5, deaths: 2, assists: 8, win: true, champLevel: 16, totalDamageDealtToChampions: 20000, goldEarned: 14000, visionScore: 30, totalMinionsKilled: 120, neutralMinionsKilled: 100, timeCCingOthers: 10, totalDamageTaken: 15000, totalDamageToTowers: 3000, totalHeal: 1000 },
        }],
      },
    },
  })

  // 直接用真实 analyzeGames 验证摘要可消费（若 participant 适配器需要不同字段格式，确认结果非 null）
  const wrapped = [mkSummary(1001, 64), mkSummary(1002, 64)]
  const direct = analyzeGames(wrapped.map((summary) => ({ gameId: summary.gameId, summary, details: null })), 'jg-puuid')
  assert.ok(direct, 'analyzeGames 接受 SGP 包装摘要')
  assert.equal(direct.count, 2)
  assert.equal(direct.winLoss.all.winRate, 1)
  assert.equal(direct.champions[64].winLoss.all.count, 2)

  const provider = createPlayerAnalysisProvider({
    getConnection: async () => ({ port: 1, token: 'x' }),
    createContext: async () => ({ serverId: 'TENCENT_TEST', config: {}, http: {} }),
    fetchSummaries: async () => ({ wrapped }),
    fetchDetails: async ({ gameId }) => ({ data: { json: { gameId, frames: [] } } }),
  })
  const map = await provider.getAnalysisForPlayers([{ puuid: 'jg-puuid' }], { mode: 'rating' })
  assert.ok(map['jg-puuid'] && map['jg-puuid'].count === 2)
})
