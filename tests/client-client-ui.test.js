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
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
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

test('客户端页面：界面包含选模式、房间、匹配、接受对局、选人、战绩查询、OP.GG 与结算', () => {
  const page = read('src/pages/ClientPage.jsx')
  for (const text of [
    '连接英雄联盟客户端后开始',
    '以管理员权限重启',
    '启动客户端',
    '选择 WeGame 位置',
    '还差两步，完成后自动进入房间',
    '正在自动检测客户端',
    '程序会在后台自动检测客户端，启动并登录完成后这里会自动就绪',
    'queue:start',
    'queue:cancel',
    'ready:accept',
    'ready:decline',
    'lobby:invite',
    'playAgain',
    'clientNotify',
    'ModeMenu',
    'RoomScreen',
    'DraftScreen',
    'IngameScreen',
    'ResultScreen',
  ]) {
    assert.ok(page.includes(text), `ClientPage missing ${text}`)
  }
  for (const forbidden of ['重新检测连接', '重新连接', '刷新连接', '重新检测', '重新连接按钮']) {
    assert.equal(page.includes(forbidden), false, `ClientPage 不能出现手动重连入口：${forbidden}`)
  }
  assert.match(page, /className="is-admin lb-step"/, '管理员权限步骤带独立样式钩子')
  assert.match(page, /className="is-launch lb-step"/, '启动客户端步骤带独立样式钩子')
  assert.equal(/选择 WeGame 位置[\s\S]{0,160}启动客户端/.test(page), false, '已识别 WeGame 时不再显示选择 WeGame 位置')

  // 选模式：按钮下方简洁下拉，分类 + 二级分组 + 队列行；人数规则前置
  const picker = read('src/client/modes/ModeMenu.jsx')
  for (const text of ['QUEUE_CATEGORIES', 'lb-mode-compact', 'lb-mode-groups', 'lb-mode-queue-list', 'premadeBlockReason', 'premadeText', '暂未开放', '创建自定义对局', '加入自定义对局', 'CUSTOM_PRESETS', 'onCreateCustom', 'onListCustomGames', 'onJoinCustom']) {
    assert.ok(picker.includes(text), `ModeMenu missing ${text}`)
  }
  for (const forbidden of ['estimate', '预计等待', '预计 ']) {
    assert.equal(picker.includes(forbidden), false, `选模式不再显示写死的等待时间：${forbidden}`)
  }

  // 房间：英雄卡墙 + 好友列 + 队伍合体；匹配与接受对局都在房间内完成
  const room = read('src/client/room/RoomScreen.jsx')
  for (const text of ['lb-room-head', 'lb-wall', 'lb-seat-empty', 'startBlockReason', 'AutomationSwitches', 'FriendList', 'PlayerCard', 'ReadyCheckDialog', 'useRoomStats', '切换模式', '离开房间', '开始匹配', '开始游戏', '取消准备', '正在匹配', '取消匹配']) {
    assert.ok(room.includes(text), `RoomScreen missing ${text}`)
  }
  assert.equal(room.includes('TeamBar'), false, '房间底部个人整体战绩条已下线')
  assert.equal(room.includes('useTeamSynergy'), false, '房间页不再请求队伍合体战绩')
  const stats = read('src/client/room/roomStats.js')
  assert.match(stats, /ROOM_STATS_COUNT = 1000/, '房间角色固定按 1000 场分析')
  assert.match(stats, /ROOM_HISTORY_COUNT = 50/, '历史列表最多展示最近 50 场')
  assert.match(stats, /loadLocalStats\(api, \{ mode, count: ROOM_STATS_COUNT \}\)/, '自己的卡片走本地归档（当前模式 1000 场，免等待）')
  assert.match(stats, /loadPlayerStats\(api, \{ puuid, mode, count: ROOM_STATS_COUNT, refresh/, '队友按当前模式 1000 场拉取并支持增量刷新')
  assert.match(stats, /loadPlayerGames/, '队友历史战绩有兜底读取')
  assert.match(room, /statsModeForQueue\(activeQueue\)/, '总览按大厅当前模式取数据')
  assert.match(room, /cardFromStats\(/, '成员卡由统计数据生成')
  const hook = read('src/client/room/useRoomStats.js')
  assert.match(hook, /refreshNonce/, '每局结束后触发增量刷新')
  assert.match(page, /api\.onMatchAuto/, '每局结束后自动刷新房间卡片')
  assert.match(page, /refreshNonce=\{roomRefreshNonce\}/)
  const friends = read('src/client/room/FriendList.jsx')
  for (const text of ['lb-fr-search', '已在房间', '已邀请', '离线', '在线', '离开', '游戏中', '观战中', '房间已满', '邀请', 'lb-fr-status', 'presence-']) assert.ok(friends.includes(text), `FriendList missing ${text}`)
  const switches = read('src/client/room/AutomationSwitches.jsx')
  for (const text of ['autoAccept', 'autoStartMatchmaking', 'role="switch"', 'autoStartPause', '手动拒绝', '临时停止', 'is-paused']) assert.ok(switches.includes(text), `AutomationSwitches missing ${text}`)
  assert.equal(switches.includes('queueMusic'), false, '匹配音乐开关已移除')
  assert.equal(switches.includes('匹配音乐'), false, '匹配音乐开关已移除')
  assert.match(read('src/client/room/RoomScreen.jsx'), /autoStartPause=\{autoStartPause\}/)
  assert.match(page, /autoStartPause=\{state\.autoStartPause \|\| null\}/, '房间页拿到自动匹配临时暂停状态')

  // 匹配 / 接受对局：只显示真实状态，不做假的进度点
  const ready = read('src/client/room/ReadyCheckDialog.jsx')
  for (const text of ['lb-ready-ring', '接受对局', '拒绝（取消接受）', '自动接受已开启', '自动接受未开启', 'EveryoneReady']) {
    assert.ok(ready.includes(text), `ReadyCheckDialog missing ${text}`)
  }
  assert.equal(ready.includes('pips'), false, '接受对局不再显示假的进度点')
  assert.equal(ready.includes('estimate'), false, '接受对局不显示预计等待')

  // 选人：顺序条 + 舞台 + 队员卡 + 队伍聊天，三个页签
  const draft = read('src/client/draft/DraftScreen.jsx')
  for (const text of ['d-bans', 'd-order', 'd-body', 'd-stage', 'd-tabs', '英雄池', '战绩查询', 'OP.GG', '退出', 'TeamChat', 'PlayerCard', 'OpggMini', 'ChampionPool', 'StatsTab', 'OpggTab', 'chat:send', 'champSelect.actions', 'champSelect:hover', 'champSelect:commit', 'champSelect:exit', 'isPlanningPhase', 'pickIntentAction', 'playableActions', '准备阶段']) {
    assert.ok(draft.includes(text), `DraftScreen missing ${text}`)
  }
  assert.equal(draft.includes('IconArrowLeft'), false, '退出按钮不再带箭头')
  assert.match(draft, /busy === 'champSelect:exit' \? '退出中…' : '退出'\}/, '退出按钮只显示「退出」两个字')
  assert.equal(draft.includes('退出选人</button>'), false)
  assert.equal(draft.includes('退出当前选人'), false, '退出选人不再弹二次确认')
  assert.equal(draft.includes('confirmExit'), false, '退出选人直接执行')
  assert.equal(draft.includes('d-mask'), false, '选人页不再有退出确认遮罩')
  for (const forbidden of ['任务', '私聊', '语音', '占位', '即将接入']) {
    assert.equal(draft.includes(forbidden), false, `选人页不再放占位按钮或占位说明：${forbidden}`)
  }
  const parts = read('src/client/draft/DraftParts.jsx')
  assert.match(parts, /d-pc/, '队员卡')
  assert.match(parts, /d-chat-input/, '队伍聊天可以输入')
  assert.match(parts, /Enter/, '回车发送')
  const statsTab = read('src/client/draft/StatsTab.jsx')
  for (const text of ['PlayerOngoingCard', 'useOngoingCards', 'teamSummaryFromEntries', 'onOpenStats', 'd-board']) {
    assert.ok(statsTab.includes(text), `StatsTab missing ${text}`)
  }
  assert.equal(statsTab.includes('cl-record-modal'), false, '战绩查询不再使用旧弹窗，点卡片跳到已有战绩详情页')
  const statsCard = read('src/client/PlayerStatsCard.jsx')
  for (const text of ['d-tc-recent-wrap', 'MatchDetailModal', 'HiddenPlayerCard', '暂无记录', 'd-tc-id']) {
    assert.ok(statsCard.includes(text), `PlayerStatsCard missing ${text}`)
  }
  const opgg = read('src/client/draft/OpggTab.jsx')
  for (const text of ['og-wrap', 'og-row', 'aram_mayhem', 'opggGet', 'selectedChampionId', 'listOf', 'og-retry', '数据格式异常']) assert.ok(opgg.includes(text), `OpggTab missing ${text}`)
  for (const text of ['平衡性调整', '强化符文', '召唤师技能', '符文配法', '技能点法', '方案应用', '初始装备', '鞋子', '棱彩阶装备', '核心装备', '劣势对位', '所有对位', '显示进阶数据', '展示全部', 'og-ch-sum', 'og-aug-grid', 'og-tabs-nav', 'og-card']) {
    assert.ok(opgg.includes(text), `OpggTab missing ${text}`)
  }
  const opggData = read('src/client/draft/opggData.js')
  for (const text of ['白银阶', '黄金阶', '棱彩阶', 'champSelect:applyRunePage']) {
    assert.ok(opggData.includes(text), `opggData missing ${text}`)
  }
  for (const text of ['detailCache', 'loadOpggList', 'loadOpggDetail', 'cachedOpggDetail', 'prefetchOpgg', 'warmRow']) {
    assert.ok(opgg.includes(text), `OpggTab missing ${text}`)
  }
  assert.ok(draft.includes('prefetchOpgg'), '选人页进入/换英雄时预热 OP.GG')
  const opggIpc = read('electron/opgg-ipc.js')
  for (const text of ['CACHE_TTL_MS', 'inflight', 'force']) assert.ok(opggIpc.includes(text), `opgg-ipc missing ${text}`)
  assert.ok(read('core/in-game/opgg-kr.js').includes('Promise.all'), '海克斯榜单与平均数据并行请求')
  assert.match(read('src/styles/deck/draft.css'), /\.lb-bp \.d-exit-btn \{[^}]*border: 1px solid rgba\(255, 111, 107, 0\.55\)[^}]*background: transparent[^}]*color: #ff8f8c/)
  assert.match(read('src/client/draft/DraftParts.jsx'), /port-btn[\s\S]{0,300}onOpenOpgg\(shown\)/, '点玩家卡英雄头像打开该英雄 OP.GG')
  assert.match(draft, /onOpenOpgg=\{openChampionOpgg\}/, '选人页把玩家卡英雄头像接到 OP.GG 页签')
  assert.match(opgg, /focusChampionId/, 'OP.GG 页签支持外部指定英雄')
  assert.match(draft, /useOpgg\(/, 'OP.GG 数据由选人页统一读取，速览与页签共用')

  // 对局中 / 结算
  const ingame = read('src/client/game/IngameScreen.jsx')
  for (const text of ['lb-clock', 'lb-lineups', 'loadLiveGame', '对局进行中']) assert.ok(ingame.includes(text), `IngameScreen missing ${text}`)
  const result = read('src/client/game/ResultScreen.jsx')
  for (const text of ['胜利', '失败', 'lb-board', 'lb-brow', 'loadGameList', 'loadGameDetail', 'loadSelfRecentGame', '返回房间 / 再来一局', '查看详细战绩', 'LOOK_BACK_MS', '服务器战绩里暂时没有这一局', '数据来源']) {
    assert.ok(result.includes(text), `ResultScreen missing ${text}`)
  }

  // 设置页仍负责延迟配置
  const settingsSrc = read('src/pages/SettingsPage.jsx')
  for (const text of ['赛前自动化延迟', '自动接受对局', '自动开始匹配', 'autoAcceptDelaySec', 'autoStartDelaySec']) {
    assert.ok(settingsSrc.includes(text), `SettingsPage missing ${text}`)
  }
  assert.match(read('core/app-settings.js'), /autoAcceptDelaySec/)
  assert.match(read('core/app-settings.js'), /autoStartDelaySec/)

  // 顶栏：默认进客户端页；其它页显示会话状态
  const app = read('src/App.jsx')
  assert.match(app, /import ClientPage from '\.\/pages\/ClientPage\.jsx'/)
  assert.match(app, /\{ key: 'client', label: '客户端' \}/)
  assert.match(app, /get\('tab'\)\) \|\| 'client'/, '默认首页为客户端页')
  assert.match(app, /focusRequest=\{statsFocus\}/, '战绩页接收房间跳转请求')
  assert.match(read('src/pages/MatchStatsPage.jsx'), /focusRequest = null/)
  assert.match(read('src/pages/MatchStatsPage.jsx'), /setPendingGame/, '跳到战绩详情后自动展开对应对局')
  assert.match(app, /onSession=\{setClientSession\}/, '顶栏接收客户端会话状态')
  assert.match(app, /const onAutoSwitch = useCallback\(\(\) => setTab\('client'\), \[\]\)/, '匹配成功 / 轮到自己时自动切回客户端页')
  assert.match(app, /onAutoSwitch=\{onAutoSwitch\}/)

  // 主进程：通知与聊天
  const mainSrc = read('electron/main.js')
  assert.ok(mainSrc.includes("handle('client:notify'"), '主进程提供客户端流程通知')
  assert.match(mainSrc, /win\.flashFrame\(true\)/, '窗口不在前台时闪任务栏')
  assert.ok(read('electron/preload.js').includes('clientNotify'), 'preload.js missing clientNotify')
  const service = read('electron/client-service.js')
  for (const text of ['/lol-chat/v1/conversations/', 'normalizeChampChat']) assert.ok(service.includes(text), `client-service.js missing ${text}`)

  // 样式：四个新样式文件接入，字号不小于 12px
  const indexCss = read('src/styles/deck/index.css')
  for (const name of ['flow.css', 'modes.css', 'room.css', 'draft.css']) assert.ok(indexCss.includes(`@import './${name}'`), `index.css missing ${name}`)
  assert.equal(fs.existsSync(path.join(ROOT, 'src/styles/deck/client.css')), false, '旧的客户端样式文件已移除')
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/client/ClientLobby.jsx')), false, '旧的房间组件已移除')
  for (const name of ['flow.css', 'modes.css', 'room.css', 'draft.css']) {
    const css = read(`src/styles/deck/${name}`)
    const small = /(?:font-size|^font|[^-]font):\s*(?:700 |600 |400 |800 )?\s*(?:[1-9]|1[01])(?:\.\d+)?px/m.exec(css)
    assert.equal(small, null, `${name} 存在小于 12px 的字号：${small && small[0]}`)
  }
  const tokens = read('src/styles/deck/tokens.css')
  for (const text of ['--cd-fs-min: 12px', '--cd-fs-8: 64px', '--cd-hx-gold-rgb', 'Barlow Condensed']) assert.ok(tokens.includes(text), `tokens.css missing ${text}`)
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
  assert.equal(lib.turnText({ turn: { active: true, isLocal: true, type: 'ban' }, timer: { phase: 'PLANNING' } }), '准备阶段 · 可预选英雄')
  assert.equal(lib.turnText({ turn: { active: false }, isPlanningPhase: true }), '准备阶段 · 可预选英雄')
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

test('buildChampionPool：过滤经典/Jade 变体并按名称去重（collection 优先）', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const pool = lib.buildChampionPool(
    {
      champions: [
        { id: 67, name: '暗夜猎手', alias: 'Vayne', roles: ['bottom'], owned: true },
        { id: 105, name: '法外狂徒', alias: 'Graves', roles: ['bottom'], owned: false },
        { id: 60105, name: '法外狂徒', alias: 'Jade_Graves', roles: [], owned: true },
        { id: 103, name: '九尾妖狐', alias: 'Jade_Ahri', roles: [], owned: true }
      ]
    },
    {
      champions: {
        67: { name: '暗夜猎手', alias: 'Vayne' },
        60067: { name: '暗夜猎手', alias: 'Jade_Vayne' },
        105: { name: '法外狂徒', alias: 'Graves' },
        60105: { name: '法外狂徒', alias: 'Jade_Graves' },
        103: { name: '九尾妖狐', alias: 'Jade_Ahri' },
        266: { name: '暗裔剑魔', alias: 'Aatrox' },
        60266: { name: '暗裔剑魔', alias: 'Jade_Aatrox' },
        9999: { name: '暗裔剑魔', alias: 'AatroxAlt' },
        34: { name: '冰晶凤凰', alias: 'Anivia' }
      }
    }
  )
  const names = pool.map((c) => c.name)
  assert.equal(new Set(names).size, names.length, '英雄池不应有重复名称')
  assert.equal(pool.some((c) => c.id >= 60000 && c.id < 62000), false, '不应包含 60000+ 经典变体')
  assert.equal(pool.some((c) => /^Jade_/i.test(c.alias || '')), false, '不应包含 Jade_ 别名')
  assert.deepEqual(pool.map((c) => c.id).sort((a, b) => a - b), [34, 67, 105, 266])
  assert.equal(pool.find((c) => c.name === '法外狂徒').id, 105)
  assert.equal(pool.find((c) => c.name === '法外狂徒').owned, false, '同名优先保留 collection 数据')
  assert.deepEqual(pool.map((c) => c.name), ['暗夜猎手', '暗裔剑魔', '冰晶凤凰', '法外狂徒'].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')))
  for (const champ of pool) {
    assert.deepEqual(Object.keys(champ).sort(), ['alias', 'id', 'name', 'owned', 'roles'])
  }
})

test('顶栏移除对局页，客户端页面补齐四类模式与创建/加入自定义对局', () => {
  const app = read('src/App.jsx')
  assert.equal(app.includes('BattlePage'), false, 'App 不再挂载对局页')
  assert.equal(app.includes("{ key: 'battle'"), false, '顶栏不再有对局页签')
  const picker = read('src/client/modes/ModeMenu.jsx')
  for (const text of ['QUEUE_CATEGORIES', 'lb-mode-custom', '创建自定义对局', '加入自定义对局', 'lb-mode-custom-row', 'CUSTOM_PRESETS']) {
    assert.ok(picker.includes(text), `ModeMenu missing ${text}`)
  }
  assert.match(picker, /onCreateCustom/)
  assert.match(picker, /onListCustomGames/)
  assert.match(picker, /onJoinCustom/)
  const page = read('src/pages/ClientPage.jsx')
  for (const text of ['CUSTOM_PRESETS', 'lobby:createCustom', 'customGames:list', 'customGames:join', 'replace: !!actualLobby']) {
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

test('选人队伍聊天：消息整理与发送请求', () => {
  const { normalizeChampChat, planAction } = require('../core/client/room')
  const messages = normalizeChampChat(
    [
      { id: 1, body: '我打下', fromSummonerId: 11, type: 'chat', timestamp: 1 },
      { id: 2, body: '中单别抢', fromSummonerId: 22, type: 'chat', timestamp: 2 },
      { id: 3, body: '系统提示', type: 'system', timestamp: 3 },
    ],
    [{ summonerId: 11, summonerName: '甲', icon: 5 }, { summonerId: 22, summonerName: '乙' }],
    22
  )
  assert.equal(messages.length, 3)
  assert.equal(messages[0].fromName, '甲')
  assert.equal(messages[0].isSelf, false)
  assert.equal(messages[1].fromName, '乙')
  assert.equal(messages[1].isSelf, true)
  assert.equal(messages[1].isSystem, false)
  assert.equal(messages[2].isSystem, true)
  assert.equal(messages[2].fromName, '系统')
  const unknown = normalizeChampChat([{ body: 'hi', fromId: 99 }], [], 1)
  assert.equal(unknown[0].fromName, '玩家 99')
  assert.equal(normalizeChampChat(null, null, 0).length, 0)

  assert.equal(planAction({ type: 'chat:send', text: '   ' }).error, '消息不能为空')
  assert.equal(planAction({ type: 'chat:send', text: 'hi' }).error, '当前没有可发言的聊天房间')
  // 成员表里拿不到名字时，退回消息自带的发言人字段，再退回编号
  const tolerant = normalizeChampChat(
    [{ body: 'hi', summonerId: 33, summonerName: '丙' }, { body: 'yo', fromId: 44, name: '丁' }],
    [{ summonerId: 44, name: '丁' }],
    1
  )
  assert.equal(tolerant[0].fromName, '丙')
  assert.equal(tolerant[0].fromSummonerId, 33)
  assert.equal(tolerant[1].fromName, '丁')
  assert.equal(normalizeChampChat([{ body: 'x', fromId: 5 }], [{ id: 'champ-select|room-1' }], 1)[0].fromName, '玩家 5', '会话 id 不是玩家编号')
  // 部分客户端版本把「加入/离开」标成 chat：按文本兜底识别成系统消息，不能当成玩家发言
  const joinMsg = normalizeChampChat([{ id: 9, body: '队友甲 加入了队伍聊天', fromSummonerId: 33, type: 'chat' }], [{ summonerId: 33, summonerName: '队友甲' }], 1)[0]
  assert.equal(joinMsg.isSystem, true)
  assert.equal(joinMsg.fromName, '系统')
  assert.equal(joinMsg.type, 'system')
  assert.equal(joinMsg.isSelf, false)
  // 选人会话里没带聊天房间时，从会话列表里找选人聊天会话
  assert.match(read('electron/client-service.js'), /\/lol-chat\/v1\/conversations'\)/)
  assert.match(read('electron/client-service.js'), /item\.type === 'championSelect'/)
  const plan = planAction({ type: 'chat:send', text: ' 稳住 ', chatRoom: 'champ-select-1', summonerId: 22 })
  assert.equal(plan.requests.length, 1)
  assert.equal(plan.requests[0].method, 'POST')
  assert.equal(plan.requests[0].path, '/lol-chat/v1/conversations/champ-select-1/messages')
  assert.equal(plan.requests[0].body.body, '稳住')
  assert.equal(plan.requests[0].body.type, 'chat')
  assert.equal(plan.requests[0].body.fromSummonerId, 22)
  assert.equal(plan.requests[0].body.fromId, '22', 'fromId 必须是字符串，否则客户端返回 400')
})

test('房间开始按钮：人数规则与准备状态前置判断', () => {
  const { startBlockReason } = loadBundled('src/client/room/RoomScreen.jsx')
  const flex = { queueId: 440, premadeSizes: [1, 2, 3, 5] }
  const solo = { queueId: 420, premadeSizes: [1, 2] }
  const ready = [{ name: '甲', ready: true }, { name: '乙', ready: true }, { name: '丙', ready: true }]
  const notReady = [{ name: '甲', ready: true }, { name: '乙', ready: false }]
  assert.equal(startBlockReason({ lobby: { exists: false }, activeQueue: flex, members: ready, readyInfo: { allReady: true } }), '')
  assert.equal(startBlockReason({ lobby: { exists: true, canStartActivity: true }, activeQueue: flex, members: ready, readyInfo: { allReady: true } }), '')
  assert.equal(startBlockReason({ lobby: { exists: true, canStartActivity: true }, activeQueue: solo, members: ready, readyInfo: { allReady: true } }), '当前队伍 3 人，该模式支持 1–2 人', '人数规则优先于准备状态')
  assert.equal(startBlockReason({ lobby: { exists: true, canStartActivity: true }, activeQueue: flex, members: notReady, readyInfo: { allReady: false } }), '等待 乙 准备')
  assert.equal(startBlockReason({ lobby: { exists: true, canStartActivity: false }, activeQueue: flex, members: ready, readyInfo: { allReady: true } }), '客户端暂不允许开始，请稍候')
  assert.equal(startBlockReason({ lobby: { exists: true, isCustom: true, canStartActivity: true }, activeQueue: null, members: [{ name: '甲', ready: true }], readyInfo: { allReady: true } }), '', '自定义对局人数不够也能开始')
  assert.equal(startBlockReason({ lobby: { exists: true, isCustom: true, canStartActivity: false }, activeQueue: null, members: [{ name: '甲', ready: false }], readyInfo: { allReady: false } }), '客户端暂不允许开始，请稍候')
})

test('结算明细：读服务器战绩、不限模式；按队伍分我方与对方', () => {
  const screen = read('src/client/game/ResultScreen.jsx')
  assert.doesNotMatch(screen, /ARCHIVED_QUEUES|isArchivedQueue|status === 'unsupported'/, '不再按「本机归档收录的模式」限制结算')
  assert.match(screen, /loadSelfRecentGame\(api, \{ puuid: selfPuuid, minCreationMs \}\)/, '先读服务器战绩里自己最近的一局')
  assert.match(screen, /findGameInLocalArchive/, '服务器战绩通道不可用时退回本机归档')
  assert.match(screen, /res\.offline/, '服务器没响应、拿到缓存时不当成「还没有战绩」')
  assert.match(screen, /数据来源：服务器战绩/, '页面写明数据来源')
  assert.match(screen, /数据来源：本机战绩归档/, '退回本机归档时写明')
  const lib = read('src/lib/matchStats.js')
  assert.match(lib, /api\.matchSelfRecentGame\(\{ puuid, minCreationMs, count \}\)/)
  assert.match(read('electron/preload.js'), /matchSelfRecentGame: \(opts\) => ipcRenderer\.invoke\('matches:self:recent', opts\)/)
  assert.match(read('electron/match-stats-ipc.js'), /handle\('matches:self:recent', \(options\) => core\.matchesSelfRecentGame\(options \|\| \{\}\)\)/)
  const player = read('core/matches/player.js')
  assert.match(player, /async function getSelfRecentGame/, '核心层提供「自己最近一局」查询')
  const fn = /async function getSelfRecentGame[\s\S]*?\n}\n/.exec(player)
  assert.ok(fn, '找不到 getSelfRecentGame 的函数体')
  assert.doesNotMatch(fn[0], /kind === 'matched'|MODE_QUEUES|ARCHIVED_QUEUES/, '查询不按模式过滤')
  assert.match(fn[0], /refresh: true/, '每次都向服务器重新读取，刚打完的一局不会卡在缓存里')
  assert.match(fn[0], /Number\(item\.creation\) >= minCreationMs/, '只认开局时间不早于指定时刻的对局')

  const { resultRows, groupResultTeams } = loadBundled('src/client/game/ResultScreen.jsx')
  const raw = [
    { puuid: 'me', side: 'red', teamId: 200, position: 'MIDDLE', championId: 84, kills: 9, deaths: 1, assists: 4, killParticipation: 0.6, gameName: '晚风不渡', tagLine: '0520', items: [3006] },
    { puuid: 'mate', side: 'red', teamId: 200, position: 'TOP', championId: 1, kills: 2, deaths: 5, assists: 9 },
    { puuid: 'foe-a', side: 'blue', teamId: 100, position: 'JUNGLE', championId: 2, kills: 3, deaths: 6, assists: 2 },
    { puuid: 'foe-b', side: 'blue', teamId: 100, position: 'BOTTOM', championId: 3, kills: 4, deaths: 6, assists: 2 },
  ]
  const rows = resultRows(raw, true)
  assert.equal(rows[0].name, '晚风不渡#0520')
  assert.equal(rows[0].side, 'r')
  assert.equal(rows[0].kp, 60)
  assert.equal(rows[0].teamId, 200)
  assert.match(resultRows(raw, false)[0].name, /^玩家[A-Z2-9]{4}$/, '关闭显示名字时用随机代码打码')
  assert.notEqual(resultRows(raw, false)[0].name, '晚风不渡#0520')
  const two = groupResultTeams(rows, 'me')
  assert.deepEqual(two.ally.map((p) => p.puuid), ['mate', 'me'], '自己在红方时红方是我方，按分路排序')
  assert.equal(two.allyLabel, '我方 · 红色方')
  assert.equal(two.enemyLabel, '敌方 · 蓝色方')
  assert.deepEqual(two.enemy.map((p) => p.puuid), ['foe-a', 'foe-b'])
  assert.equal(two.allyKills, 11)
  assert.equal(two.enemyKills, 7)
  assert.equal(two.me.puuid, 'me')
  assert.ok(two.ally.every((p) => p.side === 'b') && two.enemy.every((p) => p.side === 'r'), '表格行按我方 / 对方着色')

  // 多队伍模式（斗魂竞技场等）没有蓝红方：按队伍分组，自己的队伍在前
  const arena = resultRows([
    { puuid: 'me', teamId: 100, position: 'INVALID', kills: 5, deaths: 2, assists: 1 },
    { puuid: 'p2', teamId: 100, position: 'INVALID', kills: 4, deaths: 3, assists: 1 },
    { puuid: 'p3', teamId: 200, position: 'INVALID', kills: 2, deaths: 4, assists: 2 },
    { puuid: 'p4', teamId: 300, position: 'INVALID', kills: 1, deaths: 5, assists: 0 },
  ], true)
  const many = groupResultTeams(arena, 'me')
  assert.equal(many.allyLabel, '我方')
  assert.equal(many.enemyLabel, '其他队伍')
  assert.deepEqual(many.ally.map((p) => p.puuid), ['me', 'p2'])
  assert.deepEqual(many.enemy.map((p) => p.puuid), ['p3', 'p4'], '其余玩家按队伍排列')
  assert.deepEqual(groupResultTeams(arena, '').ally.map((p) => p.puuid), ['me', 'p2'], '名单里找不到自己时把第一队当作我方')
  const empty = groupResultTeams([], 'me')
  assert.equal(empty.ally.length + empty.enemy.length, 0)
})

test('结算明细：演示数据提供「自己最近一局」，任意模式都有结算', () => {
  const mock = read('src/mock.js')
  assert.match(mock, /matchSelfRecentGame: async/, '演示模式实现同一接口')
  assert.doesNotMatch(mock.slice(mock.indexOf('matchSelfRecentGame: async'), mock.indexOf('matchSelfRecentGame: async') + 700), /queueId === 420|ARCHIVED/, '演示数据同样不按模式限制')
})

test('模式目录读取提示：读不到客户端列表时明示原因、标出内置模式并提供重新读取', () => {
  const { catalogNoticeOf } = loadBundled('src/client/modes/ModeMenu.jsx')
  assert.equal(catalogNoticeOf(null), null, '旧版状态没有目录信息时不提示')
  assert.equal(catalogNoticeOf({ source: 'client', loading: false, error: '' }), null, '读到客户端列表后不提示')
  assert.equal(catalogNoticeOf({ source: 'client', loading: true, error: '' }), null, '后台刷新已有列表时不打扰')
  const loading = catalogNoticeOf({ source: 'fallback', loading: true, error: '' })
  assert.equal(loading.tone, 'loading')
  assert.match(loading.text, /正在读取客户端的模式列表/)
  const failed = catalogNoticeOf({ source: 'fallback', loading: false, error: '客户端 15 秒内没有响应', status: 0 })
  assert.equal(failed.tone, 'warn')
  assert.ok(failed.text.includes('客户端 15 秒内没有响应'), '写出失败原因')
  assert.ok(failed.text.includes('内置的常用模式'), '说明当前显示的不是客户端列表')
  const stale = catalogNoticeOf({ source: 'client', loading: false, error: '客户端返回 HTTP 404', stale: true, at: 1767000000000 })
  assert.equal(stale.tone, 'warn')
  assert.ok(stale.text.includes('客户端返回 HTTP 404'))
  assert.ok(stale.text.includes('读取的列表'), '沿用旧列表时标出这是之前读到的')
  const picker = read('src/client/modes/ModeMenu.jsx')
  for (const text of ['lb-mode-catalog', 'lb-mode-catalog-retry', '重新读取', '<QueueNotice']) assert.ok(picker.includes(text), `ModeMenu missing ${text}`)
  const page = read('src/pages/ClientPage.jsx')
  assert.ok(page.includes('queueCatalog={queueCatalog}'), '页面把目录读取状态传给选模式页')
  assert.ok(page.includes("act({ type: 'queues:refresh' })"), '重新读取经客户端动作执行')
})

test('各屏原画按固定英雄编号取，不依赖素材表里的英文代号；结算显示对局开始时间', () => {
  const { artChampionFor } = loadBundled('src/client/ui.jsx')
  assert.equal(artChampionFor('sr', null), 7, '素材表为空时照样能取到原画编号（召唤师峡谷原画与建议页一致：乐芙兰）')
  assert.equal(artChampionFor('aram', null), 22, '极地大乱斗原画：艾希')
  assert.equal(artChampionFor('arena', null), 875, '斗魂竞技场原画：瑟提')
  assert.equal(artChampionFor('tft', null), 163, '云顶之弈原画：塔莉垭')
  assert.equal(artChampionFor('training', {}), 157)
  assert.equal(artChampionFor('ai-classic', null), 54)
  assert.equal(artChampionFor('unknown', null), 103, '未知玩法退回默认原画：阿狸')
  const { whenText } = loadBundled('src/client/game/ResultScreen.jsx')
  const today = new Date()
  today.setHours(9, 5, 0, 0)
  assert.equal(whenText(today.getTime()), '今天 09:05')
  const yesterday = new Date(today.getTime() - 86400000)
  assert.equal(whenText(yesterday.getTime()), '昨天 09:05')
  assert.equal(whenText(0), '', '没有开始时间时不显示')
  assert.match(read('src/client/game/IngameScreen.jsx'), /计时从检测到对局开始算起/, '拿不到局内时长时写明计时是估算的')
  assert.match(read('src/client/game/IngameScreen.jsx'), /className=\{'ig-lineup ' \+ side\}/, '实时阵容有面板底')
  assert.match(read('src/client/game/IngameScreen.jsx'), /ig-live-grid lb-lineups/, '对局页签为双方阵容 + 底部三块布局')
  assert.match(read('src/client/draft/DraftParts.jsx'), /className="d-pool-wrap"/, '英雄池外层占满面板，窗口小时在池内滚动')
  const roomCss = read('src/styles/deck/room.css')
  assert.match(roomCss, /\.lb-ready-ring \{[^}]*conic-gradient\(var\(--lb-amber\)/, '倒计时环按剩余时间比例着色')
  const modes = read('src/styles/deck/modes.css')
  assert.match(modes, /\.lb-mode-popover \{[^}]*position: fixed;/, '模式选择是锚定按钮的下拉')
  assert.match(modes, /\.lb-mode-body \{[^}]*grid-template-columns: 156px minmax\(0, 1fr\);/, '下拉内使用二级分组布局')
})

test('大乱斗 BP：发牌直接锁定、备选池直接换；特殊模式标注暂未支持', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const base = {
    benchEnabled: true,
    allowSubsetChampionPicks: true,
    subsetChampionList: [103, 14],
    benchChampions: [{ championId: 103 }, { championId: 266 }, { championId: 14 }],
    pickableChampionIds: [103, 14, 266],
    currentChampion: 0,
    timer: { phase: 'BAN_PICK' },
    actions: [[{ id: 7, isLocal: true, type: 'pick', completed: false, isInProgress: true }]],
    localAction: { id: 7, isLocal: true, type: 'pick', completed: false, isInProgress: true },
  }
  const deal = lib.aramBenchView(base)
  assert.equal(deal.mode, 'pick')
  assert.deepEqual(deal.ids, [103, 14])
  assert.equal(deal.actionId, 7)
  assert.equal(lib.benchAvailability(base, 103), 'available')
  assert.equal(lib.benchAvailability(base, 266), 'waiting', 'BAN_PICK 阶段只能换自己发牌里的英雄')

  const locked = { ...base, currentChampion: 103, localAction: null, actions: [[{ id: 7, isLocal: true, type: 'pick', completed: true }]], timer: { phase: 'FINALIZATION' } }
  const swap = lib.aramBenchView(locked)
  assert.equal(swap.mode, 'swap')
  assert.deepEqual(swap.ids, [266, 14], '备选池显示除当前英雄外的全部英雄')
  assert.equal(lib.benchAvailability(locked, 266), 'available')
  assert.equal(lib.benchAvailability({ ...locked, pickableChampionIds: [103] }, 266), 'locked')
  assert.equal(lib.benchAvailability({ ...locked, timer: { phase: 'BAN_PICK' } }, 266), 'waiting')
  assert.equal(lib.aramBenchView({ ...base, subsetChampionList: [] }).mode, 'pick-any', '没读到发牌列表时退回完整英雄池')

  const picker = read('src/client/modes/ModeMenu.jsx')
  assert.ok(picker.includes('暂未支持'))
  assert.ok(picker.includes('buildable'))
  const room = read('core/client/room.js')
  assert.ok(room.includes('BUILDABLE_GROUPS'))
})
