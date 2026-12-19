'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

const dashFixture = {
  champions: {
    all: [
      { championId: 157, name: '疾风剑豪', games: 24, winRate: 0.58 },
      { championId: 103, name: '九尾妖狐', games: 18, winRate: 0.61 },
      { championId: 99, name: '光辉女郎', games: 7, winRate: 0.5 },
    ],
  },
}

const collectionFixture = {
  stats: { catalogSource: 'store' },
  champions: [
    {
      id: 157,
      name: '疾风剑豪',
      alias: 'Yasuo',
      skins: [
        { id: 157000, name: '疾风剑豪 默认', isBase: true, owned: true, rarityRank: 1, splashPath: '' },
        { id: 157036, name: '灵魂莲华 亚索', isBase: false, owned: true, rarityRank: 4, rarityLabel: '传说', splashPath: '/lol-game-data/assets/v1/champion/splashes/Yasuo_36.jpg' },
        { id: 157009, name: '黑夜使者 亚索', isBase: false, owned: false, rarityRank: 4, splashPath: '' },
      ],
    },
    {
      id: 103,
      name: '九尾妖狐',
      alias: 'Ahri',
      skins: [
        { id: 103000, name: '九尾妖狐 默认', isBase: true, owned: true, rarityRank: 1, splashPath: '' },
        { id: 103015, name: 'K/DA 阿狸', isBase: false, owned: true, rarityRank: 3, rarityLabel: '史诗', splashPath: '' },
      ],
    },
  ],
}

test('详细战绩两侧立绘：取窗口内出场最多的两位招牌英雄，优先已拥有皮肤', () => {
  const { pickSignatureArts, splashCandidateUrls } = loadBundled('src/lib/archiveArt.js')
  const arts = pickSignatureArts(dashFixture, collectionFixture, null, 2)
  assert.equal(arts.length, 2)
  assert.equal(arts[0].championId, 157)
  assert.equal(arts[0].championName, '疾风剑豪')
  assert.equal(arts[0].skinName, '灵魂莲华 亚索')
  assert.equal(arts[0].skinRarityLabel, '传说')
  assert.equal(arts[0].urls[0], 'lcu://lol-game-data/assets/v1/champion/splashes/Yasuo_36.jpg')
  assert.equal(arts[1].championId, 103)
  assert.equal(arts[1].skinName, 'K/DA 阿狸')
  assert.equal(arts[1].urls[0], 'lcu://lol-game-data/assets/v1/champion/splashes/Ahri_15.jpg')
  assert.ok(arts[1].urls.includes('lcu://lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg'))

  const fallback = splashCandidateUrls({ alias: 'Lux', skinId: 99000 })
  assert.deepEqual(fallback, ['lcu://lol-game-data/assets/v1/champion/splashes/Lux_0.jpg'])
  const mockUrl = splashCandidateUrls({ alias: 'Yasuo', skinId: 157036, mock: true })
  assert.equal(mockUrl[0], 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Yasuo_36.jpg')
  assert.equal(mockUrl[1], 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Yasuo_0.jpg')
})

test('详细战绩两侧立绘：只有一位招牌英雄时第二张用同一英雄的另一款皮肤，无藏品时回退原画', () => {
  const { pickSignatureArts } = loadBundled('src/lib/archiveArt.js')
  const single = {
    champions: { all: [{ championId: 103, name: '九尾妖狐', games: 9, winRate: 0.6 }] },
  }
  const collection = {
    stats: { catalogSource: 'store' },
    champions: [{
      id: 103,
      name: '九尾妖狐',
      alias: 'Ahri',
      skins: [
        { id: 103000, name: '默认', isBase: true, owned: true, rarityRank: 1, splashPath: '' },
        { id: 103015, name: 'K/DA 阿狸', isBase: false, owned: true, rarityRank: 3, splashPath: '' },
        { id: 103027, name: '灵魂莲华 阿狸', isBase: false, owned: true, rarityRank: 4, splashPath: '' },
      ],
    }],
  }
  const arts = pickSignatureArts(single, collection, null, 2)
  assert.equal(arts.length, 2)
  assert.deepEqual(arts.map((art) => art.skinName), ['灵魂莲华 阿狸', 'K/DA 阿狸'])

  const assets = { champions: { 103: { name: '九尾妖狐', alias: 'Ahri' } } }
  const noCollection = pickSignatureArts(single, null, assets, 2)
  assert.equal(noCollection.length, 1)
  assert.equal(noCollection[0].skinName, '默认原画')
  assert.equal(noCollection[0].urls[0], 'lcu://lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg')
  assert.deepEqual(pickSignatureArts({ champions: { all: [] } }, collection, null, 2), [])
})

test('详细战绩页采用收窄居中三栏布局并挂载两侧立绘，原生小屏隐藏立绘栅格单列', () => {
  const log = read('src/components/match/MatchLogPanel.jsx')
  const rail = read('src/components/match/ArchiveSplashRail.jsx')
  const page = read('src/pages/MatchStatsPage.jsx')
  const app = read('src/App.jsx')
  const css = read('src/styles/deck/matches.css')
  assert.match(log, /rd-archive-shell/)
  assert.match(log, /pickSignatureArts\(dash, collection, assets, 2\)/)
  assert.match(log, /<ArchiveSplashRail art=\{signatureArts\[0\] \|\| null\} side="left" \/>/)
  assert.match(log, /<ArchiveSplashRail art=\{signatureArts\[1\] \|\| null\} side="right" \/>/)
  assert.match(rail, /rd-archive-art-img/)
  assert.match(rail, /onError=\{\(\) => setIndex/)
  assert.equal(/SIGNATURE 01|rd-archive-art-cap|rd-archive-art-frame/.test(rail), false, '两侧立绘改为纯背景，不再有卡片和标题文案')
  assert.match(page, /<MatchLogPanel dash=\{dash\} assets=\{assets\} collection=\{collection\}/)
  assert.match(app, /<MatchStatsPage api=\{api\} connected=\{connected\} collection=\{collection\}/)
  assert.match(css, /\.rd-archive-shell\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1140px\) minmax\(0, 1fr\)/)
  assert.match(css, /\.rd-archive-art\s*\{[\s\S]*?position: sticky[\s\S]*?border: 0[\s\S]*?mask-image: radial-gradient/)
  assert.match(css, /\.rd-archive-art-img\s*\{[\s\S]*?filter: saturate\(0\.86\) brightness\(0\.78\) contrast\(1\.04\) blur\(0\.35px\)/)
  assert.match(css, /@media \(max-width: 1300px\)\s*\{[\s\S]*?\.rd-archive-art \{ display: none; \}/)
})

test('已结束对局不再显示文字标签：我和我的好友各自独立绿色边框，我的名字加粗', () => {
  const page = read('src/pages/MatchStatsPage.jsx')
  const log = read('src/components/match/MatchLogPanel.jsx')
  const card = read('src/components/MatchListCard.jsx')
  const detail = read('src/components/MatchGameDetail.jsx')
  const css = read('src/styles/deck/matches.css')
  assert.match(page, /client\.matchFriends\(\{ force: !!connected \}\)/)
  assert.match(page, /const friendIndex = useMemo/)
  assert.match(page, /friendsDoc\.source === 'none'/)
  assert.match(page, /friends=\{friendIndex\}/)
  assert.match(page, /friendsSource=\{friendsDoc\?\.source \|\| 'none'\}/)
  assert.match(log, /friendsSource = 'none'/)
  assert.match(log, /绿色框 = 我（加粗）\/ 我的好友/)
  assert.match(log, /绿色边框为「我」或「我的好友」，每人单独框出，我的名字加粗/)
  assert.match(log, /好友列表暂不可用/)
  assert.match(card, /friends = null/)
  assert.match(card, /const friendOf = \(player\) =>/)
  assert.match(card, /const playerClass = 'mc-player' \+ \(isSelf \? ' is-self' : isFriend \? ' is-friend' : ''\)/)
  assert.match(card, /<span className=\{playerClass\}/)
  assert.equal(/mc-party-tag/.test(card), false, '不再显示好友文字标签')
  assert.equal(/好友<\/span>|>我<\/span>/.test(card), false, '不再显示文字标记')
  assert.match(detail, /friends = null/)
  assert.match(detail, /isSelf \? ' self is-self' : ''\) \+ \(isFriend \? ' is-friend' : ''\)/)
  assert.equal(/mg-party-tag/.test(detail), false, '10 人复盘不再显示文字标签')
  assert.equal(/常组队/.test(card + detail + log + page), false, '不再显示常组队')
  assert.match(css, /\.rd-archive-list \.mc-player\.is-friend \{[\s\S]*?border-color: rgba\(79, 227, 193, 0\.55\)/)
  assert.match(css, /\.rd-archive-list \.mc-player\.is-self \{[\s\S]*?border-color: rgba\(79, 227, 193, 0\.92\)/)
  assert.match(css, /\.rd-archive-list \.mc-player\.is-self \.mc-player-name,[\s\S]*?font-weight: 800/)
  assert.match(css, /\.rd-page \.mg-player\.is-friend \.mg-player-champ,\s*\.rd-page \.mg-player\.is-self \.mg-player-champ\s*\{[\s\S]*?border: 1px solid rgba\(79, 227, 193/)
  assert.match(css, /\.rd-page \.mg-player\.is-self \.mg-player-name\s*\{[\s\S]*?font-weight: 800/)
})

test('常驻队友面板（内鬼/混子）统一按客户端好友列表口径，不再使用同队路人口径', () => {
  const panel = read('src/components/match/TeammatesPanel.jsx')
  const deck = read('src/lib/matchDeck.js')
  const sync = read('core/matches/teammate-sync.js')
  const core = read('core/index.js')
  const mock = read('src/mock.js')
  assert.match(panel, /friendsSource = teammates\.friendsSource \|\| 'none'/)
  assert.match(panel, /常驻队友 = 客户端好友列表中，当前模式与你同队 ≥\{teammates\.minDuoGames\} 场的好友；非好友不参与统计。/)
  assert.match(panel, /好友单排胜率 − 与我同队胜率/)
  assert.match(panel, /好友列表暂不可用，无法按好友口径统计/)
  assert.equal(/不依赖好友关系/.test(panel), false, '不再使用不依赖好友关系的旧口径')
  assert.match(panel, /客户端好友 \{friendsCount\} 人/)
  assert.match(deck, /friendsSource: teammatesView\?\.friendsSource \|\| 'none'/)
  assert.match(deck, /friendCount: teammatesView\?\.friendsCount/)
  assert.match(sync, /resolveFriendSnapshot/)
  assert.match(sync, /friendsMod\.getFriendSnapshot/)
  assert.match(core, /loadFriendSnapshot/)
  assert.match(core, /await loadFriendSnapshot\(\{ dataDir: options\.dataDir, selfPuuid: options\.puuid \|\| null, force: false \}\)/)
  assert.match(core, /friendSnapshot: snapshot/)
  assert.match(core, /friendPuuids: options\.friendPuuids \|\| \[\.\.\.snapshot\.friendPuuids\]/)
  assert.match(mock, /friendsSource: 'lcu'/)
})

test('对局名单每名玩家展示 KDA 与 K 为单位伤害，每队独立标记最高伤害/最高承伤并对齐列宽', () => {
  const card = read('src/components/MatchListCard.jsx')
  const css = read('src/styles/deck/matches.css')
  const analysis = read('core/matches/analysis.js')
  const mock = read('src/mock.js')
  assert.match(card, /export function formatDamageK/)
  assert.match(card, /toFixed\(1\)\}k/)
  assert.match(card, /const maxDamage = Math\.max\(0, \.\.\.team\.map/)
  assert.match(card, /const maxTaken = Math\.max\(0, \.\.\.team\.map/)
  assert.match(card, /topDamage = maxDamage > 0 && damageDealt > 0 && damageDealt === maxDamage/)
  assert.match(card, /topTaken = maxTaken > 0 && damageTaken > 0 && damageTaken === maxTaken/)
  assert.match(card, /className="mc-player-id"/)
  assert.match(card, /className="mc-stat-badge is-damage" title=\{`全队最高伤害 \$\{formatDamageK\(damageDealt\)\}`\}/)
  assert.match(card, /className="mc-stat-badge is-taken" title=\{`全队最高承伤 \$\{formatDamageK\(damageTaken\)\}`\}/)
  assert.match(card, /className="mc-player-kda" title=\{`KDA \$\{kdaText\}`\}>\{kdaText\}<\/span>/)
  assert.match(card, /className="mc-player-dmg"[\s\S]*?title=\{player\.damageDealt != null \? `本场伤害 \$\{formatDamageK\(damageDealt\)\}` : '本场伤害'\}[\s\S]*?\{damageText\}/)
  assert.match(card, /<SwordIcon \/>/)
  assert.match(card, /<ShieldIcon \/>/)
  assert.match(analysis, /kills: Number\(p\.kills\) \|\| 0,[\s\S]*?deaths: Number\(p\.deaths\) \|\| 0,[\s\S]*?assists: Number\(p\.assists\) \|\| 0,[\s\S]*?damageDealt: Number\(p\.damageDealt\) \|\| 0,[\s\S]*?damageTaken: Number\(p\.damageTaken\) \|\| 0,/)
  assert.match(mock, /damageDealt: Number\(p\.damageDealt\) \|\| 0,[\s\S]*?damageTaken: Number\(p\.damageTaken\) \|\| 0,/)
  assert.match(css, /\.rd-archive-list \.mc-roster \{[\s\S]*?width: 480px;\s*flex: 0 0 480px;/)
  assert.match(css, /\.rd-archive-list \.mc-player-kda \{ width: 50px; min-width: 50px;/)
  assert.match(css, /\.rd-archive-list \.mc-player-dmg \{ width: 40px; min-width: 40px;/)
  assert.match(css, /\.mc-stat-badge\.is-damage \{[\s\S]*?color: #ffcf8a;/)
  assert.match(css, /\.mc-stat-badge\.is-taken \{[\s\S]*?color: #8ec6ff;/)
})

test('伤害数字热力渐变色：队内从钢蓝到亮红分档，最低最高一眼能分开，并列同色', () => {
  const { mixDamageColor, buildDamageColors, damageColor } = loadBundled('src/lib/damageColor.js')
  const rgb = (text) => text.match(/\d+/g).map(Number)
  assert.equal(mixDamageColor(0), 'rgb(124, 152, 184)')
  assert.equal(mixDamageColor(0.25), 'rgb(71, 190, 201)')
  assert.equal(mixDamageColor(0.5), 'rgb(240, 201, 92)')
  assert.equal(mixDamageColor(0.75), 'rgb(255, 139, 66)')
  assert.equal(mixDamageColor(1), 'rgb(255, 70, 70)')
  const values = [10000, 20000, 40000, 30000, 35000]
  const colors = buildDamageColors(values)
  assert.equal(colors.size, 5)
  assert.equal(new Set(colors.values()).size, 5, '5 个不同伤害对应 5 个可区分的颜色')
  assert.equal(colors.get(10000), 'rgb(124, 152, 184)', '队内最低为偏冷的钢蓝')
  assert.equal(colors.get(40000), 'rgb(255, 70, 70)', '队内最高为最亮的红')
  const low = rgb(colors.get(10000))
  const high = rgb(colors.get(40000))
  assert.ok(low[2] > low[0], '低伤害偏冷色')
  assert.ok(high[0] > high[1] && high[0] > high[2], '高伤害偏暖红')
  const tied = buildDamageColors([100, 50, 100])
  assert.equal(tied.size, 2)
  assert.equal(tied.get(100), 'rgb(255, 70, 70)')
  assert.equal(tied.get(50), 'rgb(124, 152, 184)')
  assert.deepEqual([...buildDamageColors([]).keys()], [])
  assert.equal(damageColor(0, values), null)
  assert.equal(damageColor(30000, values), colors.get(30000))
  const card = read('src/components/MatchListCard.jsx')
  assert.match(card, /import \{ buildDamageColors \} from '\.\.\/lib\/damageColor\.js'/)
  assert.match(card, /const damageColors = buildDamageColors\(team\.map\(\(p\) => p && p\.damageDealt\)\)/)
  assert.match(card, /const damageTextColor = player\.damageDealt != null \? damageColors\.get\(damageDealt\) \|\| null : null/)
  assert.match(card, /style=\{damageTextColor \? \{ color: damageTextColor \} : undefined\}/)
})
