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

const summoner = { summonerId: 1, puuid: 'p-self', gameName: '测试召唤师', tagLine: '0001', displayName: '测试召唤师#0001', level: 100, iconId: 7 }

function virtualLobby(lib) {
  return lib.buildVirtualLobby(summoner)
}

function roomProps(lib, overrides = {}) {
  const lobby = overrides.lobby || virtualLobby(lib)
  const members = overrides.members || lobby.members
  return {
    api: {}, visible: false, lobby, summoner, showName: true, assets: null,
    members, maxMembers: overrides.maxMembers || 5,
    activeQueue: overrides.activeQueue || null,
    localMember: members.find((m) => m.isSelf) || members[0] || null,
    busy: '', friends: [], invited: [], onInvite: () => {}, automation: {}, onAutomationChange: () => {},
    refreshNonce: 0, onSwitchMode: () => {}, onLeave: () => {}, onReady: () => {}, onStart: () => {}, onOpenStats: () => {},
    ...overrides,
  }
}

test('客户端房间首页：无房间时构建虚拟单房主房间', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  assert.equal(typeof lib.buildVirtualLobby, 'function')
  const lobby = virtualLobby(lib)
  assert.equal(lobby.exists, true)
  assert.equal(lobby.virtual, true)
  assert.equal(lobby.isLeader, true)
  assert.equal(lobby.maxLobbySize, 5)
  assert.equal(lobby.queueId, 0)
  assert.equal(lobby.members.length, 1)
  assert.equal(lobby.members[0].isSelf, true)
  assert.equal(lobby.members[0].isLeader, true)
  assert.equal(lobby.members[0].ready, true)
})

test('客户端房间首页：成员名字优先用按 puuid 查到的召唤师名，避免显示英文 Riot ID', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const member = { puuid: 'p-2', name: 'RiotUser123', gameName: 'RiotUser123', isSelf: false }
  assert.equal(lib.roomMemberDisplayName(member, 0, { 'p-2': { gameName: '晚风不渡', tagLine: '0520' } }, summoner), '晚风不渡#0520')
  assert.equal(lib.roomMemberDisplayName(member, 0, { 'p-2': { displayName: '晚风不渡#0520' } }, summoner), '晚风不渡#0520')
  assert.equal(lib.roomMemberDisplayName(member, 0, {}, summoner), 'RiotUser123', '查不到时退回 lobby 自带名字')
  assert.equal(lib.roomMemberDisplayName({ puuid: 'p-self', name: '', isSelf: true }, 0, {}, summoner), '测试召唤师#0001')
  assert.equal(lib.roomMemberDisplayName({ puuid: 'p-3', name: '' }, 2, {}, summoner), '玩家 3')
})

test('客户端房间首页：未选模式只显示“选择模式”，右侧操作区保留但开始与离开禁用', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const RoomScreen = loadBundled('src/client/room/RoomScreen.jsx').default
  const html = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib)))
  assert.match(html, /选择模式/)
  assert.doesNotMatch(html, /未选择模式/)
  assert.match(html, /开始匹配/)
  assert.match(html, /离开房间/)
  assert.match(html, /自动接受/)
  assert.match(html, /自动开始匹配/)
  assert.match(html, /class="lb-b2 lb-b2-gold start" disabled="" title="请先选择模式"/)
  assert.match(html, /class="lb-b2 lb-b2-ghost" disabled=""/)
  assert.doesNotMatch(html, />邀请</, '好友列表不显示邀请按钮')
  assert.doesNotMatch(html, /当前模式/)
})

test('客户端房间首页：常规模式固定 5 个卡位，自定义 10 人横向排列', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const RoomScreen = loadBundled('src/client/room/RoomScreen.jsx').default
  const queue = { key: 'solo', queueId: 420, name: '单排/双排', category: 'pvp', group: 'sr', maxParty: 2, premadeSizes: [1, 2] }
  const lobby = { ...virtualLobby(lib), virtual: false, queueId: 420, queueKey: 'solo', canStartActivity: true, maxLobbySize: 2 }
  const html = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib, { lobby, activeQueue: queue, maxMembers: 2 })))
  assert.match(html, /style="--cols:5"/, '常规模式始终按 5 列卡墙')
  assert.equal((html.match(/class="lb-pcard(?:\s|")/g) || []).length, 1)
  assert.equal((html.match(/class="lb-seat-empty(?:\s|")/g) || []).length, 4, '单人/双人房仍显示 5 个固定卡位')
  assert.match(html, /空位 2 \/ 2/)
  assert.match(html, /等待匹配补齐/)

  const custom = { ...virtualLobby(lib), virtual: false, isCustom: true, maxLobbySize: 10 }
  const customHtml = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib, { lobby: custom, maxMembers: 10 })))
  assert.match(customHtml, /class="lb-wall many"/, '自定义 10 人房走横向滚动卡墙')
  assert.equal((customHtml.match(/class="lb-seat-empty(?:\s|")/g) || []).length, 9)
})

test('客户端房间首页：已选模式显示模式名和开始匹配', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const RoomScreen = loadBundled('src/client/room/RoomScreen.jsx').default
  const queue = { key: 'flex', queueId: 440, name: '排位赛 灵活排位', category: 'pvp', group: 'sr', maxParty: 5, premadeSizes: [1, 2, 3, 5] }
  const lobby = { ...virtualLobby(lib), virtual: false, queueId: 440, queueKey: 'flex', canStartActivity: true }
  const html = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib, { lobby, activeQueue: queue })))
  assert.match(html, /排位赛 灵活排位/)
  assert.match(html, /开始匹配/)
  assert.match(html, /离开房间/)
})

test('客户端房间首页：未选模式时好友列表不显示邀请按钮', () => {
  const FriendList = loadBundled('src/client/room/FriendList.jsx').default
  const html = renderToStaticMarkup(React.createElement(FriendList, {
    friends: [{ summonerId: 2, puuid: 'p-2', name: '好友甲', online: true, availability: 'chat', iconId: 8 }],
    lobby: { exists: true, members: [{ puuid: 'p-self' }] }, maxMembers: 5, invited: [], busy: '', showName: true,
    onInvite: () => {}, inviteEnabled: false,
  }))
  assert.match(html, /好友甲/)
  assert.doesNotMatch(html, />邀请</)
  assert.doesNotMatch(html, /点空位卡片可邀请好友/)
})

test('客户端房间首页：模式内容改为简洁下拉，不渲染皮肤卡片或整屏标题', () => {
  const ModeMenu = loadBundled('src/client/modes/ModeMenu.jsx').default
  const html = renderToStaticMarkup(React.createElement(ModeMenu, {
    queues: [{ key: 'blind', queueId: 430, name: '自选模式', category: 'pvp', group: 'sr', available: true, maxParty: 5, premadeSizes: [1, 2, 3, 4, 5] }],
    groups: [{ key: 'sr', category: 'pvp', name: '召唤师峡谷' }],
    queueCatalog: null, activeQueue: null,
    lobby: { exists: true, members: [{ puuid: 'p-self' }] }, members: [{ puuid: 'p-self' }], maxMembers: 5,
    busy: '', onPickQueue: () => {}, onCreateCustom: () => {}, onListCustomGames: () => {}, onJoinCustom: () => {}, onRefreshQueues: () => {},
  }))
  assert.match(html, /lb-mode-compact/)
  assert.match(html, /玩家对战/)
  assert.match(html, /人机对战/)
  assert.match(html, /训练/)
  assert.match(html, /自定义/)
  assert.match(html, /召唤师峡谷/)
  assert.match(html, /自选模式/)
  assert.doesNotMatch(html, /<img/)
  assert.doesNotMatch(html, /lb-tile/)
  assert.doesNotMatch(html, /lb-modes-head/)
  assert.doesNotMatch(html, /返回房间/)
})

test('客户端房间首页：多人真实房间切换模式需要确认', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  assert.equal(typeof lib.needsModeSwitchConfirm, 'function')
  assert.equal(lib.needsModeSwitchConfirm({ lobby: virtualLobby(lib), members: virtualLobby(lib).members }), false)
  assert.equal(lib.needsModeSwitchConfirm({ lobby: { exists: true, virtual: false }, members: [{ puuid: 'a' }, { puuid: 'b' }] }), true)
  assert.equal(lib.needsModeSwitchConfirm({ lobby: { exists: true, virtual: false }, members: [{ puuid: 'a' }] }), false)
})

test('客户端房间首页：模式下拉锚定按钮位置，无遮罩并支持 Esc/外部点击关闭', () => {
  const select = read('src/client/modes/ModeSelect.jsx')
  for (const text of ['getBoundingClientRect', 'createPortal', 'lb-mode-popover', 'mousedown', 'Escape', 'aria-expanded']) {
    assert.ok(select.includes(text), `ModeSelect missing ${text}`)
  }
  assert.doesNotMatch(select, /lb-mode-drawer-mask/, '不能有抽屉遮罩')
})

test('客户端房间首页：ClientPage 始终渲染房间，模式选择改为原位置下拉', () => {
  const page = read('src/pages/ClientPage.jsx')
  for (const text of ['buildVirtualLobby', 'actualLobby', 'needsModeSwitchConfirm', 'renderModeMenu']) {
    assert.ok(page.includes(text), `ClientPage missing ${text}`)
  }
  assert.doesNotMatch(page, /if \(!lobby\.exists \|\| pickerOpen\) return picker/, '不能再返回整屏模式选择')
  assert.match(page, /<RoomScreen/, '房间始终渲染')
  assert.doesNotMatch(page, /ModeDrawer/, '不能再使用侧边抽屉')
  assert.match(page, /renderModeMenu=/, '模式菜单由房间内下拉承载')
})

function renderTeamBar(props) {
  const TeamBar = loadBundled('src/client/room/TeamBar.jsx').default
  return renderToStaticMarkup(React.createElement(TeamBar, {
    synergy: null, loading: false, error: '', scopeLabel: '全部模式', memberCount: 1, assets: null, now: 0, ...props,
  }))
}

test('客户端房间首页：单人时队伍合体栏显示本人整体胜率与场次', () => {
  const html = renderTeamBar({ memberCount: 1, synergy: { selfGames: 12, selfWins: 7, selfWinRate: 7 / 12, togetherGames: 0, togetherWins: 0, togetherWinRate: null, memberCount: 1 } })
  assert.match(html, /个人整体战绩 · 全部模式/)
  assert.match(html, /58%/)
  assert.match(html, /<b>12<\/b> 场有效对局/)
  assert.match(html, /7 胜/)
  assert.doesNotMatch(html, /暂无记录/)
})

test('客户端房间首页：单人无对局时显示暂无记录，加载与出错如实提示', () => {
  const empty = renderTeamBar({ memberCount: 1, synergy: { selfGames: 0, selfWins: 0, selfWinRate: null, togetherGames: 0, togetherWins: 0, togetherWinRate: null, memberCount: 1 } })
  assert.match(empty, /个人整体战绩/)
  assert.match(empty, /暂无记录/)

  const loading = renderTeamBar({ memberCount: 1, loading: true, synergy: null })
  assert.match(loading, /正在统计个人整体战绩/)

  const failed = renderTeamBar({ memberCount: 1, error: '读取超时', synergy: null })
  assert.match(failed, /个人整体战绩读取失败：读取超时/)
})

test('客户端房间首页：多人时队伍合体栏保持原有合体战绩逻辑', () => {
  const html = renderTeamBar({
    memberCount: 2,
    synergy: { selfGames: 10, selfWins: 5, selfWinRate: 0.5, togetherGames: 3, togetherWins: 2, togetherWinRate: 2 / 3, memberCount: 2, pairs: [], recentTogether: [], fullTeam: { games: 0, wins: 0, winRate: null } },
  })
  assert.match(html, /队伍合体战绩 · 全部模式/)
  assert.match(html, /67%/)
  assert.match(html, /<b>3<\/b> 场一起组队/)
  assert.doesNotMatch(html, /个人整体战绩/)
  assert.doesNotMatch(html, /暂无记录/)

  const loading = renderTeamBar({ memberCount: 2, loading: true, synergy: null })
  assert.match(loading, /正在统计队伍合体战绩/)
})

test('客户端房间首页：模式选择旁有自动建房开关，自定义房房主有一键加满按钮', () => {
  const lib = loadBundled('src/lib/clientRoom.js')
  const RoomScreen = loadBundled('src/client/room/RoomScreen.jsx').default
  const html = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib, { automation: { autoCreateRoom: true } })))
  assert.match(html, /role="switch" aria-checked="true" aria-label="自动建房"/)
  assert.match(html, /自动建房/)
  assert.doesNotMatch(html, /一键加满/)

  const custom = { ...virtualLobby(lib), virtual: false, isCustom: true, maxLobbySize: 10, isLeader: true }
  const customHtml = renderToStaticMarkup(React.createElement(RoomScreen, roomProps(lib, { lobby: custom, maxMembers: 10, automation: { autoCreateRoom: false } })))
  assert.match(customHtml, /aria-checked="false" aria-label="自动建房"/)
  assert.match(customHtml, /一键加满/)
})
