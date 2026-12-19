'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const friendsMod = require('../core/matches/friends')

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-friends-test-'))
}

test('normalizeFriends 兼容 LCU 好友字段并去重', () => {
  const list = friendsMod.normalizeFriends([
    { puuid: 'p1', summonerId: 101, gameName: '午夜狐狸', gameTag: '5211', availability: 'online', groupName: '我的好友', icon: 7 },
    { puuid: 'p2', id: '202', name: '峡谷钓鱼佬#6616', availability: 'offline' },
    { puuid: 'p3', gameName: 'OnlyName', tagLine: '0001' },
    { puuid: 'p1', summonerId: 101, gameName: '重复好友', gameTag: '9999' },
    { summonerId: 303, displayName: '仅召唤师ID好友' },
    { gameName: '', name: '' },
    null
  ])
  assert.equal(list.length, 4)
  assert.deepEqual(
    list.map((f) => [f.puuid, f.summonerId, f.name, f.availability, f.groupName]),
    [
      ['p1', 101, '午夜狐狸#5211', 'online', '我的好友'],
      ['p2', 202, '峡谷钓鱼佬#6616', 'offline', ''],
      ['p3', null, 'OnlyName#0001', '', ''],
      ['', 303, '仅召唤师ID好友', '', '']
    ]
  )
  assert.equal(friendsMod.normalizeFriend(null), null)
  assert.equal(friendsMod.normalizeFriend({}), null)
})

test('getFriends 连接时读取 /lol-chat/v1/friends 并写缓存，内存 TTL 内复用', async () => {
  friendsMod.clearFriendsCache()
  const dir = tmpDir()
  let calls = 0
  const deps = {
    getConnection: async () => ({ port: 1234, summoner: { puuid: 'self-puuid' } }),
    request: async (conn, apiPath, opts) => {
      calls += 1
      assert.equal(apiPath, '/lol-chat/v1/friends')
      assert.equal(opts.timeout, 8000)
      return {
        status: 200,
        json: [
          { puuid: 'self-puuid', summonerId: 1, gameName: '自己', gameTag: '0001' },
          { puuid: 'friend-1', summonerId: 2, gameName: '午夜狐狸', gameTag: '5211' }
        ]
      }
    }
  }
  const first = await friendsMod.getFriends({ dataDir: dir }, deps)
  assert.equal(first.source, 'lcu')
  assert.equal(first.stale, false)
  assert.equal(first.puuid, 'self-puuid')
  assert.equal(first.friends.length, 2)
  assert.equal(first.friends[1].name, '午夜狐狸#5211')
  assert.ok(first.fetchedAt > 0)
  assert.ok(fs.existsSync(friendsMod.cacheFile(dir)))
  const disk = JSON.parse(fs.readFileSync(friendsMod.cacheFile(dir), 'utf8'))
  assert.equal(disk.puuid, 'self-puuid')
  assert.equal(disk.friends.length, 2)

  const second = await friendsMod.getFriends({ dataDir: dir }, deps)
  assert.equal(second, first)
  assert.equal(calls, 1, '非 force 时命中内存缓存，不重复请求客户端')

  const forced = await friendsMod.getFriends({ force: true, dataDir: dir }, deps)
  assert.equal(calls, 2)
  assert.equal(forced.source, 'lcu')
})

test('getFriends 连接失败时回退上次缓存，无缓存返回空列表', async () => {
  friendsMod.clearFriendsCache()
  const dir = tmpDir()
  await friendsMod.getFriends({ force: true, dataDir: dir }, {
    getConnection: async () => ({ port: 1234, summoner: { puuid: 'self-puuid' } }),
    request: async () => ({ status: 200, json: [{ puuid: 'friend-1', gameName: '好友甲', gameTag: '0001' }] })
  })
  friendsMod.clearFriendsCache()
  const cached = await friendsMod.getFriends({ dataDir: dir }, {
    getConnection: async () => null,
    request: async () => { throw new Error('should not request') }
  })
  assert.equal(cached.source, 'cache')
  assert.equal(cached.stale, true)
  assert.equal(cached.puuid, 'self-puuid')
  assert.equal(cached.friends.length, 1)
  assert.equal(cached.error, '客户端未连接')

  friendsMod.clearFriendsCache()
  const emptyDir = tmpDir()
  const none = await friendsMod.getFriends({ dataDir: emptyDir }, {
    getConnection: async () => ({ port: 1234, summoner: { puuid: 'self-puuid' } }),
    request: async () => ({ status: 404, json: null })
  })
  assert.equal(none.source, 'none')
  assert.deepEqual(none.friends, [])
  assert.match(none.error, /404/)

  friendsMod.clearFriendsCache()
  const fail = await friendsMod.getFriends({ dataDir: tmpDir() }, {
    getConnection: async () => ({ port: 1234 }),
    request: async () => { throw new Error('boom') }
  })
  assert.equal(fail.source, 'none')
  assert.equal(fail.error, 'boom')
})

test('getFriendSnapshot 优先内存再磁盘缓存，账号不一致或没缓存返回空集合', async () => {
  friendsMod.clearFriendsCache()
  const dir = tmpDir()
  await friendsMod.getFriends({ force: true, dataDir: dir }, {
    getConnection: async () => ({ port: 1234, summoner: { puuid: 'self-puuid' } }),
    request: async () => ({ status: 200, json: [{ puuid: 'friend-1', gameName: '午夜狐狸', gameTag: '5211' }, { puuid: 'friend-2', gameName: '路人甲' }] })
  })
  const mem = friendsMod.getFriendSnapshot({ dataDir: dir, selfPuuid: 'self-puuid' })
  assert.equal(mem.source, 'lcu')
  assert.equal(mem.stale, false)
  assert.equal(mem.friendPuuids.size, 2)
  assert.equal(mem.friendPuuids.has('friend-1'), true)
  assert.equal(mem.friends.find((f) => f.puuid === 'friend-1').name, '午夜狐狸#5211')

  friendsMod.clearFriendsCache()
  const disk = friendsMod.getFriendSnapshot({ dataDir: dir, selfPuuid: 'self-puuid' })
  assert.equal(disk.source, 'cache')
  assert.equal(disk.stale, true)
  assert.equal(disk.friendPuuids.has('friend-2'), true)

  const other = friendsMod.getFriendSnapshot({ dataDir: dir, selfPuuid: 'another-account' })
  assert.equal(other.source, 'none')
  assert.equal(other.friendPuuids.size, 0)
  assert.equal(friendsMod.toFriendPuuids(['a', { puuid: 'b' }, { puuid: 'b' }, null]).size, 2)
})

test('好友 IPC / preload / 核心导出 / 演示接口接线完整', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const ipc = read('electron/match-stats-ipc.js')
  const preload = read('electron/preload.js')
  const core = read('core/index.js')
  const mock = read('src/mock.js')
  assert.match(ipc, /handle\('matches:friends'/)
  assert.match(ipc, /core\.matchesFriends\(\{ force: !!options\?\.force \}\)/)
  assert.match(preload, /matchFriends: \(opts\) => ipcRenderer\.invoke\('matches:friends', opts\)/)
  assert.match(core, /require\('\.\/matches\/friends'\)/)
  assert.match(core, /matchesFriends: \(options = \{\}\) => matchFriends\.getFriends\(options\)/)
  assert.match(mock, /matchFriends: async \(\) => \(\{/)
  assert.match(mock, /source: 'lcu'/)
})
