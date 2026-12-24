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
