'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('客户端页面：主进程与 preload 暴露房间 / 匹配 / BP / 置顶能力', () => {
  const main = read('electron/main.js')
  for (const text of ["handle('client:getState'", "handle('client:action'", "handle('client:opgg'", "handle('win:getPin'", "handle('win:togglePin'", 'clientService?.start()', 'clientService?.stop()']) {
    assert.ok(main.includes(text), `main.js missing ${text}`)
  }
  assert.match(main, /win\.setAlwaysOnTop\(next\)/, '置顶通过 BrowserWindow.setAlwaysOnTop 实现')
  const preload = read('electron/preload.js')
  for (const text of ['clientGetState', 'clientAction', 'clientOpgg', 'onClientState', 'winGetPin', 'winTogglePin']) {
    assert.ok(preload.includes(text), `preload.js missing ${text}`)
  }
  const mock = read('src/mock.js')
  for (const text of ['clientGetState:', 'clientAction:', 'clientOpgg:', 'onClientState:', 'winGetPin:', 'winTogglePin:']) {
    assert.ok(mock.includes(text), `mock.js missing ${text}`)
  }
  const service = read('electron/client-service.js')
  for (const text of ['/lol-gameflow/v1/gameflow-phase', '/lol-lobby/v2/lobby', '/lol-lobby/v2/lobby/matchmaking/search', '/lol-matchmaking/v1/ready-check', '/lol-champ-select/v1/session', '/lol-chat/v1/friends', 'scheduleHeartbeat']) {
    assert.ok(service.includes(text), `client-service.js missing ${text}`)
  }
})

test('客户端页面：界面包含房间、匹配、接受对局、BP 三栏、战绩查询、OP.GG 与结算', () => {
  const page = read('src/pages/ClientPage.jsx')
  for (const text of [
    '连接英雄联盟客户端后开始',
    '以管理员权限重启',
    '启动客户端',
    '选择 WeGame 位置',
    '还差两步，完成后自动进入房间',
    '正在自动检测客户端',
    '取消匹配',
    '接受对局',
    '拒绝',
    'cl-bans',
    'cl-bp-clock',
    '英雄选择',
    '战绩查询',
    'OP.GG',
    'cl-pool-grid',
    'cl-commit-btn',
    'cl-confirm',
    '退出并回房间',
    '返回房间 / 再来一局',
    '对局进行中',
    'ClientStatsTab',
    'ClientOpggTab',
    'champSelect:hover',
    'champSelect:commit',
    'champSelect:exit',
    'queue:start',
    'queue:cancel',
    'ready:accept',
    'lobby:invite',
    'playAgain',
  ]) {
    assert.ok(page.includes(text), `ClientPage missing ${text}`)
  }
  for (const forbidden of ['重新检测连接', '重新连接', '刷新连接', '重新检测', '重新连接按钮']) {
    assert.equal(page.includes(forbidden), false, `ClientPage 不能出现手动重连入口：${forbidden}`)
  }
  assert.match(page, /cl-page cl-bp/, 'BP 三栏布局')
  assert.match(page, /拒绝（取消接受）/, '接受对局后仍可点拒绝')
  const lobby = read('src/components/client/ClientLobby.jsx')
  for (const text of ['cl-mode-groups', 'cl-mode-group', 'cl-queue-row', 'cl-hero-row', 'cl-hero-card', 'cl-hero-empty', 'cl-friends-panel', 'cl-friend-invite', 'cl-auto-panel', '自动接受对局', '自动开始匹配', '邀请好友', '开始匹配 →', '招牌', '上把']) {
    assert.ok(lobby.includes(text), `ClientLobby missing ${text}`)
  }
  const settingsSrc = read('src/pages/SettingsPage.jsx')
  for (const text of ['赛前自动化延迟', '自动接受对局', '自动开始匹配', 'autoAcceptDelaySec', 'autoStartDelaySec']) {
    assert.ok(settingsSrc.includes(text), `SettingsPage missing ${text}`)
  }
  assert.equal(lobby.includes('cl-auto-delay'), false, '房间不再配置延迟，延迟改到设置里')
  assert.match(lobby, /loadPlayerStats/, '房间角色卡读取近 N 场总览')
  assert.match(lobby, /loadPlayerGames/, '角色卡历史战绩有兜底读取')
  assert.match(lobby, /championSplashUrl/, '角色卡背景使用英雄原画')
  assert.match(lobby, /ROOM_STATS_COUNT = 1000/, '房间角色固定按 1000 场分析')
  assert.match(lobby, /ROOM_HISTORY_COUNT = 50/, '历史列表默认展示最近 50 场')
  assert.match(lobby, /loadLocalStats\(api, \{ mode, count: ROOM_STATS_COUNT \}\)/, '自己的卡片走本地归档（当前模式 1000 场，免等待）')
  assert.match(lobby, /loadPlayerStats\(api, \{ puuid, mode, count: ROOM_STATS_COUNT, refresh/, '队友按当前模式 1000 场拉取并支持增量刷新')
  assert.match(lobby, /statsModeForQueue\(activeQueue\)/, '总览按大厅当前模式取数据')
  assert.match(lobby, /cl-history-scope/, '右上角可切换历史列表范围')
  assert.match(lobby, /最近 50 场/, '可切到最近 50 场')
  assert.match(lobby, /当前模式 50 场/, '可切到当前模式最近 50 场')
  assert.match(lobby, /MiniMatchCard/, '历史战绩使用战绩卡片样式')
  for (const text of ['cl-mc-champ', 'cl-mc-kda', 'cl-mc-items', 'cl-mc-res', 'cl-mc-info']) {
    assert.ok(lobby.includes(text), `MiniMatchCard missing ${text}`)
  }
  assert.match(lobby, /lastGame && lastGame\.championId/, '角色卡背景取上一把英雄')
  assert.match(lobby, /splashCandidatesFor/, '背景优先加载界面原画并兼容原画路径回退')
  assert.match(lobby, /onOpenGame/, '点击对局卡片可跳到战绩详情')
  assert.match(lobby, /onOpenStats\(\{/, '点击角色卡/对局卡片回传跳转信息')
  const clientPage = read('src/pages/ClientPage.jsx')
  assert.match(clientPage, /api\.onMatchAuto/, '每局结束后自动刷新房间卡片')
  assert.match(clientPage, /refreshNonce=\{roomRefreshNonce\}/)
  const appSrc = read('src/App.jsx')
  assert.match(appSrc, /focusRequest=\{statsFocus\}/, '战绩页接收房间跳转请求')
  const statsPage = read('src/pages/MatchStatsPage.jsx')
  assert.match(statsPage, /focusRequest = null/)
  assert.match(statsPage, /setPendingGame/, '跳到战绩详情后自动展开对应对局')
  assert.match(lobby, /cl-mode-drawer/, '模式选择改为抽屉')
  assert.match(lobby, /cl-mode-toggle/, '房间内可随时展开模式抽屉')
  assert.match(lobby, /cl-acc-panel/, '模式分组折叠展开')
  assert.match(lobby, /cl-hero-overview/, '角色卡包含战绩分析台口径的总览')
  const clientCss = read('src/styles/deck/client.css')
  assert.match(clientCss, /aspect-ratio: 308 \/ 560/, '角色卡比例对齐 LoL 加载界面卡片')
  assert.match(clientCss, /\.cl-mode-drawer\.is-open/, '模式抽屉有展开状态与过渡')
  assert.match(clientCss, /\.cl-hero-row\.is-multi \.cl-hero-card/, '多人与自定义房间使用紧凑双排卡片')
  assert.match(clientCss, /\.cl-mc-champ/, '迷你战绩卡样式存在')
  assert.equal(/\.cl-hero-overview[^}]*backdrop-filter/.test(clientCss), false, '角色卡总览不再用背景模糊，保证原画清晰')
  assert.equal(/\.cl-hero-history[^}]*backdrop-filter/.test(clientCss), false, '角色卡历史列表不再用背景模糊')
  const playerSrc = read('core/matches/player.js')
  assert.match(playerSrc, /recentGamesFromStore/)
  assert.match(playerSrc, /recentGamesAll/, '玩家统计接口同时返回当前模式与全部模式的最近 50 场')
  assert.match(playerSrc, /options\.refresh === true/, '支持每局结束后只增量拉最新一页')
  assert.match(read('core/matches/mode-analysis.js'), /recentGamesAll/, '本地模式统计也返回最近战绩')
  assert.match(read('core/matches/analysis.js'), /recentGamesFromStore/, '战绩卡摘要字段复用统一裁剪')
  const mainSrc = read('electron/main.js')
  assert.equal(mainSrc.includes('createFloatWindow({'), false, '桌面胶囊窗口不再创建')
  assert.match(mainSrc, /floatWindow = null/)
  const appSettings = read('core/app-settings.js')
  assert.match(appSettings, /autoAcceptDelaySec/)
  assert.match(appSettings, /autoStartDelaySec/)
  const automation = read('core/in-game/lobby-automation.js')
  assert.match(automation, /autoAcceptDelaySec/, '自动接受支持延迟')
  const inGame = read('electron/in-game-service.js')
  assert.match(inGame, /autoStartDelaySec/, '自动开始匹配支持延迟')
  const room = read('core/client/room.js')
  for (const text of ['buildQueueCatalog', 'MODE_GROUPS', 'INVALID_LOBBY', '/lol-game-queues']) {
    if (text === '/lol-game-queues') continue
    assert.ok(room.includes(text), `room.js missing ${text}`)
  }
  assert.ok(read('electron/client-service.js').includes('/lol-game-queues/v1/queues'), '从客户端读取真实队列开放情况')
  assert.ok(read('src/components/client/ClientLobby.jsx').includes('暂未开放'), '未开放模式显示为不可用')
  assert.match(page, /li className="is-admin"/, '管理员权限步骤使用独立配色')
  assert.match(page, /li className="is-launch"/, '启动客户端步骤使用独立配色')
  assert.match(page, /cl-step-btn/, '步骤按钮使用步骤配色')
  assert.equal(/cl-step-actions[\s\S]{0,400}选择 WeGame 位置[\s\S]{0,80}启动客户端/.test(page), false, '已识别 WeGame 时不再显示选择 WeGame 位置')
  assert.match(page, /role="tablist" aria-label="BP 视图"/)
  const stats = read('src/components/client/ClientStatsTab.jsx')
  for (const text of ['PlayerProfilePanel', 'MatchLogPanel', 'MatchListCard', 'buildDashboard', 'loadPlayerStats', 'loadPlayerGames', 'cl-record-modal', 'rd-archive-shell']) {
    assert.ok(stats.includes(text), `ClientStatsTab missing ${text}`)
  }
  const opgg = read('src/components/client/ClientOpggTab.jsx')
  for (const text of ['clientOpgg', 'cl-opgg-table', '按梯队', '按胜率', '按登场率', 'championIconUrl']) {
    assert.ok(opgg.includes(text), `ClientOpggTab missing ${text}`)
  }
  const app = read('src/App.jsx')
  assert.match(app, /import ClientPage from '\.\/pages\/ClientPage\.jsx'/)
  assert.match(app, /\{ key: 'client', label: '客户端' \}/)
  assert.match(app, /get\('tab'\)\) \|\| 'client'/, '默认首页为客户端页')
  assert.match(app, /winTogglePin/)
  assert.match(app, /IconPin/)
  const css = read('src/styles/deck/client.css')
  for (const selector of ['.cl-page', '.cl-lobby', '.cl-queue-card', '.cl-search', '.cl-found-panel', '.cl-page.cl-bp', '.cl-team-card', '.cl-bans', '.cl-pool-grid', '.cl-champ', '.cl-record-modal', '.cl-opgg-table', '.cl-confirm-mask', '@media (max-width: 1280px)', '@media (max-height: 760px)']) {
    assert.ok(css.includes(selector), `client.css missing ${selector}`)
  }
  assert.ok(read('src/styles/deck/index.css').includes("@import './client.css'"))
})

test('客户端页面辅助函数：阶段判断、倒计时、房间准备、英雄池与 OP.GG 分路', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  assert.equal(lib.stageOf(null), 'disconnected')
  assert.equal(lib.stageOf({ connected: false }), 'disconnected')
  assert.equal(lib.stageOf({ connected: true, phase: 'Lobby' }), 'lobby')
  assert.equal(lib.stageOf({ connected: true, phase: 'Matchmaking' }), 'searching')
  assert.equal(lib.stageOf({ connected: true, phase: 'ReadyCheck' }), 'found')
  assert.equal(lib.stageOf({ connected: true, phase: 'ChampSelect' }), 'bp')
  assert.equal(lib.stageOf({ connected: true, phase: 'InProgress' }), 'ingame')
  assert.equal(lib.stageOf({ connected: true, phase: 'PreEndOfGame' }), 'result')
  assert.equal(lib.formatClock(0), '00:00')
  assert.equal(lib.formatClock(43), '00:43')
  assert.equal(lib.formatClock(125), '02:05')
  assert.equal(lib.remainingSeconds(1000 + 8500, 1000), 9)
  assert.equal(lib.remainingSeconds(1000, 2000), 0)
  assert.deepEqual(lib.partyReadySummary({ members: [{ ready: true }, { ready: false }] }), { ready: 1, total: 2, allReady: false })
  assert.deepEqual(lib.partyReadySummary({ members: [{ ready: true }, { ready: true }] }), { ready: 2, total: 2, allReady: true })

  assert.equal(lib.turnText({ turn: { active: true, isLocal: true, type: 'ban' } }), '轮到你禁用')
  assert.equal(lib.turnText({ turn: { active: true, isLocal: true, type: 'pick' } }), '轮到你选择')
  assert.equal(lib.turnText({ turn: { active: true, isLocal: false, side: 'enemy', type: 'pick' } }), '敌方正在选择')
  assert.equal(lib.turnText({ turn: { active: false } }), '等待其他玩家操作')
  assert.equal(lib.timerRatio({ leftMs: 15000, totalMs: 30000 }), 0.5)
  assert.equal(lib.timerRatio({ leftMs: 1000, totalMs: 0 }), 0)
  assert.equal(lib.timerRatio({ leftMs: 1000, totalMs: 30000, isInfinite: true }), 0)

  const rows = lib.friendRows([{ summonerId: 1, puuid: 'a', name: 'A' }, { summonerId: 2, puuid: 'b', name: 'B' }], { members: [{ puuid: 'a' }] })
  assert.equal(rows.find((r) => r.puuid === 'a').inLobby, true)
  assert.equal(rows.find((r) => r.puuid === 'b').inLobby, false)

  const pool = lib.buildChampionPool(
    { champions: [{ id: 103, name: '九尾妖狐', roles: ['MAGE'], owned: true }, { id: 64, name: '盲僧', roles: [], owned: false }] },
    { champions: { 103: { name: '九尾妖狐', alias: 'Ahri' }, 84: { name: '离群之刺', alias: 'Akali' } } }
  )
  assert.deepEqual(pool.map((c) => c.id).sort((a, b) => a - b), [64, 84, 103])
  assert.equal(pool.find((c) => c.id === 84).name, '离群之刺')
  assert.equal(pool.find((c) => c.id === 84).alias, 'Akali')
  const roleMap = lib.buildOpggRoleMap({ list: [{ championId: 84, positions: [{ role: 'MIDDLE', roleRate: 80 }, { role: 'TOP', roleRate: 18 }] }, { championId: 64, positions: [{ role: 'JUNGLE', roleRate: 99 }] }] })
  assert.deepEqual(roleMap[84], ['mid', 'top'])
  assert.deepEqual(roleMap[64], ['jungle'])
  assert.deepEqual(lib.filterChampions(pool, { role: 'mid', roleMap }).map((c) => c.id), [84])
  assert.deepEqual(lib.filterChampions(pool, { query: 'akali', roleMap }).map((c) => c.id), [84])
  assert.equal(lib.filterChampions(pool, { role: 'all', roleMap }).length, 3)
  assert.equal(lib.championIconUrl(84), 'lcu://lol-game-data/assets/v1/champion-icons/84.png')
  assert.equal(lib.profileIconUrl(7), 'lcu://lol-game-data/assets/v1/profile-icons/7.jpg')
  assert.equal(lib.championIconUrl(0), '')
})

test('顶栏移除对局页，客户端页面补齐四类模式与创建/加入自定义对局', () => {
  const app = read('src/App.jsx')
  assert.equal(app.includes('BattlePage'), false, 'App 不再挂载对局页')
  assert.equal(app.includes("{ key: 'battle'"), false, '顶栏不再有对局页签')
  const lobby = read('src/components/client/ClientLobby.jsx')
  for (const text of ['QUEUE_CATEGORIES', 'cl-category-tab', 'cl-category-tabs', 'cl-custom-panel', '创建自定义对局', '加入自定义对局', 'cl-custom-row', 'CUSTOM_PRESETS', 'cl-custom-submit', '开始游戏 →']) {
    assert.ok(lobby.includes(text), `ClientLobby missing ${text}`)
  }
  assert.match(lobby, /onCreateCustom/)
  assert.match(lobby, /onListCustomGames/)
  assert.match(lobby, /onJoinCustom/)
  const page = read('src/pages/ClientPage.jsx')
  for (const text of ['CUSTOM_PRESETS', 'lobby:createCustom', 'customGames:list', 'customGames:join', 'replace: true']) {
    assert.ok(page.includes(text), `ClientPage missing ${text}`)
  }
  const room = read('core/client/room.js')
  for (const text of ['QUEUE_CATEGORIES', 'CUSTOM_PRESETS', 'customGameLobby', 'customGames:list', 'customGames:join', '/lol-lobby/v1/custom-games', '/lol-lobby/v2/party/', 'normalizeCustomGames']) {
    assert.ok(room.includes(text), `room.js missing ${text}`)
  }
  const service = read('electron/client-service.js')
  assert.match(service, /normalizeCustomGames/)
  assert.match(service, /customGames: normalizeCustomGames\(captured\)/)
  const lib = loadBundled('src/lib/clientRoom.js')
  assert.deepEqual(lib.QUEUE_CATEGORIES.map((c) => c.key), ['pvp', 'ai', 'training', 'custom'])
  assert.ok(lib.MODE_GROUPS.some((g) => g.key === 'classic' && g.category === 'pvp'))
  assert.ok(lib.CUSTOM_PRESETS.some((p) => p.key === 'practice' && p.gameMode === 'PRACTICETOOL'))
})
