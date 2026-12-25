'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('共用战绩卡：固定骨架 + 近期战绩区内部滚动 + 单局详情浮窗', () => {
  const source = read('src/client/PlayerStatsCard.jsx')
  for (const text of ['d-tc-main', 'd-tc-stats', 'd-tc-inline', 'd-tc-lanes', 'd-tc-champs', 'd-tc-recent-head', 'd-tc-recent', 'MatchDetailModal', 'd-tc-id']) {
    assert.ok(source.includes(text), `PlayerStatsCard missing ${text}`)
  }
  assert.equal(source.includes('recentRowLimitFor'), false, '不再按高度截断近期战绩行数，改为固定高度内部滚动')
  const css = read('src/styles/deck/draft.css')
  assert.match(css, /\.d-tc-recent \{[^}]*overflow-y: auto/, '近期战绩区上下滚动')
  assert.match(css, /\.d-tr \{[^}]*flex: none; height: \d+px/, '近期战绩行固定高度')
  const modal = read('src/client/MatchDetailModal.jsx')
  for (const text of ['MatchGameDetail', 'loadPlayerGameDetail', 'loadGameDetail', 'Escape', 'aria-modal']) {
    assert.ok(modal.includes(text), `MatchDetailModal missing ${text}`)
  }
})

test('共用战绩卡：无记录显示占位，有记录显示胜率 / KDA / 小队色条与近期对局', () => {
  const mod = loadBundled('src/client/PlayerStatsCard.jsx')
  const Card = mod.default
  const empty = renderToStaticMarkup(React.createElement(Card, { card: null, name: '测试#1', showName: true, roleLabel: '中单' }))
  assert.ok(empty.includes('d-tcard'))
  assert.ok(empty.includes('暂无记录'), '没有战绩时如实显示暂无记录')
  assert.ok(empty.includes('中单'))

  const hidden = renderToStaticMarkup(React.createElement(mod.HiddenPlayerCard, { index: 0 }))
  assert.ok(hidden.includes('未公开') && hidden.includes('进入游戏后可见'))

  const card = {
    hasData: true,
    kda: 3.25,
    recent: { games: 20, winRate: 55 },
    total: { games: 100, winRate: 60 },
    timeSlot: { games: 8, winRate: 50, label: '12:00–18:00' },
    lanes: [],
    champs: [],
    streak: { win: true, n: 3 },
    avgSoloKills: 1.2,
    avgVisionScore: 28,
    recentGames: [
      { gameId: 1, creation: Date.now(), queueId: 420, championId: 86, kills: 5, deaths: 2, assists: 9, win: true },
    ],
  }
  const html = renderToStaticMarkup(React.createElement(Card, {
    card,
    name: '午夜狐狸#5211',
    showName: true,
    roleLabel: '上单',
    isSelf: true,
    squad: { letter: 'A', cls: 'sq-a', inferred: false, label: '小队 A' },
    modeLabel: '全部模式',
  }))
  assert.ok(html.includes('sq-a'), '小队分组带颜色类')
  assert.ok(html.includes('小队 A'))
  assert.ok(html.includes('55%') && html.includes('3.25'), '显示近期胜率与 KDA')
  assert.ok(html.includes('3连胜'), '连胜标签')
  assert.ok(html.includes('暂无记录'), '没有分路 / 英雄数据时显示暂无记录')
})

test('BP 战绩查询：只显示我方战绩板（敌方整排隐藏），点卡片走 onOpenStats 且不再使用旧弹窗', () => {
  const StatsTab = loadBundled('src/client/draft/StatsTab.jsx').default
  const source = read('src/client/draft/StatsTab.jsx')
  assert.equal(source.includes('cl-record-modal'), false)
  assert.ok(source.includes('onOpenStats'))
  const champSelect = {
    myTeam: [
      { cellId: 1, puuid: 'p1', roleKey: 'top', isSelf: true, championId: 86 },
      { cellId: 2, puuid: 'p2', roleKey: 'jungle' },
    ],
    theirTeam: Array.from({ length: 5 }, (_, i) => ({ cellId: 6 + i, puuid: '' })),
    localMember: { puuid: 'p1', isSelf: true },
  }
  const players = {
    summaries: {},
    names: {},
    nameOf: (member, index) => (member.puuid === 'p1' ? '测试召唤师#0823' : `队友 ${index + 1}`),
    iconOf: () => 0,
    loading: () => false,
  }
  const html = renderToStaticMarkup(React.createElement(StatsTab, {
    champSelect,
    assets: null,
    players,
    showName: true,
    squads: { p1: { letter: 'A', cls: 'sq-a', inferred: false, label: '小队 A' } },
    onOpenStats: () => {},
    now: Date.now(),
  }))
  assert.ok(html.includes('我方战绩'))
  assert.ok(html.includes('蓝队'))
  assert.equal(html.includes('红队'), false, '选人阶段看不到敌方，红队整排隐藏')
  assert.equal(html.includes('未公开'), false, '不再渲染敌方未公开占位卡')
  assert.equal(html.includes('HiddenPlayerCard'), false)
  assert.equal(source.includes('HiddenPlayerCard'), false)
  assert.ok(html.includes('测试召唤师#0823'))
  assert.ok(html.includes('无此队列对局记录'))
  assert.ok(html.includes('小队 A'), '预组队玩家显示小队色块标签')
})

test('OP.GG：解开主进程 { ok, data } 包装，异常结构返回可读错误', async () => {
  const mod = loadBundled('src/client/draft/OpggTab.jsx')
  const prevWindow = global.window
  try {
    global.window = { lol: { opggRequest: async () => ({ ok: true, data: { status: 200, data: { data: [{ champion_id: 4, id: 4, tier: 1, rank: 1 }] } } }) } }
    const body = await mod.opggGet('/api/contents/tiers', { type: 'aram_mayhem' })
    assert.deepEqual(body.data, [{ champion_id: 4, id: 4, tier: 1, rank: 1 }])
    global.window = { lol: { opggRequest: async () => ({ ok: true, data: { status: 200, error: 'boom' } }) } }
    await assert.rejects(() => mod.opggGet('/api/contents/tiers'), /boom/)
    global.window = { lol: { opggRequest: async () => ({ ok: false, error: 'ipc fail' }) } }
    await assert.rejects(() => mod.opggGet('/api/contents/tiers'), /ipc fail/)
  } finally {
    if (prevWindow === undefined) delete global.window
    else global.window = prevWindow
  }
  assert.deepEqual(mod.listOf([1, 2]), [1, 2])
  assert.deepEqual(mod.listOf({ champions: [{ id: 1 }] }), [{ id: 1 }])
  assert.deepEqual(mod.listOf({ a: { id: 1 }, b: { champion_id: 2 } }), [{ id: 1 }, { champion_id: 2 }])
  assert.equal(mod.listOf({ message: 'error' }), null)
  assert.equal(mod.listOf('oops'), null)
})

test('进入游戏页：渲染不报错，包含历史 / 对局页签、经济估值差、事件提醒与谁没投降', () => {
  const IngameScreen = loadBundled('src/client/game/IngameScreen.jsx').default
  const html = renderToStaticMarkup(React.createElement(IngameScreen, {
    api: null,
    visible: false,
    queue: { name: '排位赛 灵活排位', group: 'sr' },
    snapshot: {
      myTeam: [{ puuid: 'p1', name: '测试召唤师#0823', championId: 86, roleKey: 'top', isSelf: true }],
      theirTeam: [{ puuid: 'p2', name: '敌方玩家#0001', championId: 64, roleKey: 'jungle' }],
    },
    startedAt: 0,
    showName: true,
    assets: null,
    onOpenStats: () => {},
  }))
  for (const text of ['对局进行中', '历史', '对局', '经济估值差', '局内事件提醒', '谁没投降', '同意投降人数', '暂无历史', '测试召唤师#0823']) {
    assert.ok(html.includes(text), `IngameScreen 渲染缺少：${text}`)
  }
  const source = read('src/client/game/IngameScreen.jsx')
  for (const text of ['ig-live-grid', 'ig-team-cards', 'PlayerOngoingCard', 'surrenderVotesSave', 'computeSurrenderMarks', 'ingameRulesState', 'onOpenStats']) {
    assert.ok(source.includes(text), `IngameScreen 缺少：${text}`)
  }
  const sharedCard = read('src/client/PlayerOngoingCard.jsx')
  for (const text of ['akpc-card', 'akpc-history', 'akpc-match', 'buildCardTags', 'championUsageOf']) {
    assert.ok(sharedCard.includes(text), `PlayerOngoingCard 缺少：${text}`)
  }
})

test('战绩卡左上角显示当前英雄头像，外观结构对齐阿卡丽且不包含三点按钮', () => {
  const Card = loadBundled('src/client/PlayerOngoingCard.jsx').default
  const base = { puuid: 'p-1', name: '玩家甲', tagLine: '87166', showName: true, level: 655, profileIconId: 588 }

  const inGame = renderToStaticMarkup(React.createElement(Card, { row: { ...base, championId: 236 } }))
  assert.ok(inGame.includes('champion-icons/236.png'), '有本局英雄 ID 时显示英雄头像')
  assert.ok(!inGame.includes('profile-icons/588.jpg'), '不再用召唤师资料头像')
  assert.ok(inGame.includes('akpc-level'), '保留右下角等级角标')
  assert.ok(!inGame.includes('akpc-more') && !inGame.includes('⋮'), '不包含三点按钮')

  const bot = renderToStaticMarkup(React.createElement(Card, { row: { ...base, puuid: '', name: '电脑', isBot: true, championId: 64 } }))
  assert.ok(bot.includes('champion-icons/64.png'), '电脑玩家的卡片同样显示其英雄头像')
  assert.ok(!bot.includes('akpc-avatar-bot'), '有英雄时不显示「电脑」占位字')

  const champSelect = renderToStaticMarkup(React.createElement(Card, {
    row: { ...base, championId: 0, member: { pickIntentId: 103 } },
  }))
  assert.ok(champSelect.includes('champion-icons/103.png'), '选人未锁定时可用预选英雄兜底')

  const fallback = renderToStaticMarkup(React.createElement(Card, { row: { ...base, championId: 0 } }))
  assert.ok(fallback.includes('profile-icons/588.jpg'), '尚未拿到英雄 ID 时回退资料头像')

  const botFallback = renderToStaticMarkup(React.createElement(Card, { row: { ...base, puuid: '', isBot: true, championId: 0 } }))
  assert.ok(botFallback.includes('akpc-avatar-bot'), '无英雄 ID 的电脑玩家回退「电脑」占位')

  // 完整阿卡丽内容渲染：徽章段位、57% (47)、3.72、自己/0.7 单杀/视野分 0、常用英雄、蓝红中性战绩行
  const champsMap = {}
  for (let i = 1; i <= 12; i += 1) {
    champsMap[i] = { championId: i, winLoss: { all: { count: 13 - i, winRate: i % 2 ? 0.6 : 0.4 } } }
  }
  const ongoing = {
    ok: true,
    error: '',
    summoner: { level: 655, privacy: 'PUBLIC' },
    ranked: {
      solo: { tier: 'EMERALD', division: 'III', lp: 86, text: '翡翠 III 86' },
      flex: { tier: 'GOLD', division: 'I', lp: 94, text: '黄金 I 94' },
    },
    analysis: {
      count: 47,
      winLoss: { all: { count: 47, winRate: 27 / 47, wins: 27, losses: 20, winningStreak: 4, losingStreak: 0 } },
      summary: { avgKda: 3.72, avgSoloKills: 0.7, avgVisionScore: 0, avgKillDamageEfficiency: 1.0, kills: 400, deaths: 108, assists: 600 },
      champions: champsMap,
      positions: null,
    },
    games: [
      { gameId: 1, creation: Date.UTC(2026, 11, 24, 9, 9), queueId: 2400, gameMode: 'KIWI', championId: 103, kills: 0, deaths: 0, assists: 0, winResult: 'remake', remake: true },
      { gameId: 2, creation: Date.UTC(2026, 11, 24, 8, 0), queueId: 2400, gameMode: 'KIWI', championId: 22, kills: 9, deaths: 9, assists: 7, winResult: 'loss' },
      { gameId: 3, creation: Date.UTC(2026, 11, 23, 8, 0), queueId: 2400, gameMode: 'KIWI', championId: 33, kills: 11, deaths: 12, assists: 9, winResult: 'win' },
    ],
  }
  const html = renderToStaticMarkup(React.createElement(Card, {
    row: { ...base, name: '123 #87166', championId: 804, isSelf: true },
    ongoing,
    queueInfo: { 2400: { name: '海克斯大乱斗', gameMode: 'KIWI' } },
    queueId: 2400,
    gameMode: 'KIWI',
  }))
  for (const text of ['ranked-icons/emerald.png', 'ranked-icons/gold.png', '翡翠 III 86', '黄金 I 94', '655', '57%', '(47)', '3.72', '自己', '0.7 单杀', '视野分 0', '4 连胜', '海克斯大乱斗', '>重</span>', '>负</span>', '>胜</span>', '9 / 9 / 7', 'akpc-match neutral', 'akpc-match loss', 'akpc-match win']) {
    assert.ok(html.includes(text), `完整卡片渲染缺少：${text}`)
  }
  assert.equal(html.split('class="akpc-champ"').length - 1, 9, '常用英雄最多显示 9 个')
  assert.ok(!html.includes('队列 2400'), '模式名使用队列官方名称而不是队列 ID')
  assert.ok(!html.includes('重开'), '结果文案使用原版单字「重」')

  const statsTabSource = read('src/client/draft/StatsTab.jsx')
  assert.ok(statsTabSource.includes('championId,'), '选人战绩查询页把 championId 传给共用卡片')
})

test('最新皮肤：背景原画优先取最新皮肤，房间卡显示最新皮肤名而不是原皮', () => {
  const ui = loadBundled('src/client/ui.jsx')
  const assets = {
    champions: {
      236: {
        name: '卢锡安',
        alias: 'Lucian',
        splash: 'lcu://base.jpg',
        latestSkin: { id: 236072, name: '沉溺暗影 卢锡安', splash: 'lcu://latest.jpg' },
      },
    },
  }
  assert.equal(ui.splashCandidatesFor(236, assets)[0], 'lcu://latest.jpg', '背景优先取最新皮肤原画')
  assert.equal(ui.latestSkinOf(assets, 236).id, 236072)

  const PlayerCard = loadBundled('src/client/room/PlayerCard.jsx').default
  const card = {
    hasData: true,
    lastChampionId: 236,
    kda: 2,
    recent: { games: 20, winRate: 50, wins: 10 },
    total: { games: 20, winRate: 50 },
    timeSlot: { games: 2, winRate: 50, label: '12:00–18:00' },
    lanes: [],
    champs: [],
    recentGames: [],
  }
  const html = renderToStaticMarkup(React.createElement(PlayerCard, {
    member: { isSelf: true, isLeader: true },
    index: 0,
    card,
    loading: false,
    allSummary: null,
    scopeLabel: '全部模式',
    slotLabel: '12:00–18:00',
    displayName: '测试召唤师#0001',
    showName: true,
    assets,
    now: Date.now(),
    canViewAll: false,
    onOpen: () => {},
    onViewAll: () => {},
  }))
  assert.ok(html.includes('lcu://latest.jpg'), '卡背使用最新皮肤')
  assert.ok(html.includes('沉溺暗影'), '皮肤标签显示最新皮肤名')
  assert.equal(html.includes('原皮'), false, '不再显示原皮')
})

test('隐藏昵称：房间卡、选人聊天与结算不再显示圆点，改用随机代码', () => {
  const PlayerCard = loadBundled('src/client/room/PlayerCard.jsx').default
  const cardHtml = renderToStaticMarkup(React.createElement(PlayerCard, {
    member: { isSelf: false, isLeader: false, puuid: 'p-hidden', name: '真实昵称#1234', iconId: 1 },
    index: 1,
    card: null,
    loading: false,
    allSummary: null,
    scopeLabel: '全部模式',
    slotLabel: '12:00–18:00',
    displayName: '真实昵称#1234',
    showName: false,
    assets: null,
    now: Date.now(),
    canViewAll: false,
    onOpen: () => {},
    onViewAll: () => {},
  }))
  assert.match(cardHtml, /玩家[A-Z2-9]{4}/)
  assert.equal(cardHtml.includes('真实昵称'), false)
  assert.equal(cardHtml.includes('●●●●●●'), false)

  const DraftParts = loadBundled('src/client/draft/DraftParts.jsx')
  const chatHtml = renderToStaticMarkup(React.createElement(DraftParts.TeamChat, {
    messages: [
      { id: '1', fromName: '甲', body: '我打野', type: 'chat', isSelf: false, isSystem: false },
      { id: '2', fromName: '乙', body: '我来中', type: 'chat', isSelf: true, isSystem: false },
      { id: '3', fromName: '系统', body: '甲 加入了队伍聊天', type: 'system', isSelf: false, isSystem: true },
    ],
    available: true,
    sending: false,
    error: '',
    onSend: () => {},
  }))
  assert.match(chatHtml, /class="msg player type-chat"/)
  assert.match(chatHtml, /class="msg player me type-chat"/)
  assert.match(chatHtml, /class="msg sys type-system" data-type="system"/)
  assert.ok(chatHtml.includes('我打野') && chatHtml.includes('甲 加入了队伍聊天'))
  const draftCss = read('src/styles/deck/draft.css')
  for (const color of ['#f0e6d2', '#cdbe91', '#c8aa6e', '#0ac8b9']) assert.ok(draftCss.includes(color), `聊天配色缺少 ${color}`)
})

test('大乱斗与局内演示数据：mock 支持 aram 备选池换英雄与局内实时数据', () => {
  const mock = read('src/mock.js')
  for (const text of ["key === 'aram'", 'mockClientChampSelectAram', "type === 'champSelect:benchSwap'", "type === 'champSelect:benchPick'", 'mockIngameRulesStateData', 'ingamePartyState', 'matchTeamSynergy']) {
    assert.ok(mock.includes(text), `mock.js 缺少：${text}`)
  }
  const app = read('src/App.jsx')
  assert.match(app, /tab === 'client' \? null :/, '客户端页占满可用高度，不显示应用底栏')
})
