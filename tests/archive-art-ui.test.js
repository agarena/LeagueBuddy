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
  assert.match(css, /\.rd-page \.mg-player-champ\s*\{[\s\S]*?padding: 3px 6px;[\s\S]*?border: 1px solid transparent;/)
  assert.match(css, /\.rd-page \.mg-player\.is-friend \.mg-player-champ,\s*\.rd-page \.mg-player\.is-self \.mg-player-champ\s*\{[\s\S]*?border-color: rgba\(79, 227, 193, 0\.55\)/)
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
  assert.match(css, /\.rd-archive-list \.mc-player-dmg \{[\s\S]*?width: 48px;\s*min-width: 48px;/)
  assert.match(css, /\.mc-stat-badge\.is-damage \{[\s\S]*?color: #ff8256;/)
  assert.match(css, /\.mc-stat-badge\.is-taken \{[\s\S]*?color: #5fe08e;/)
})

test('10 人复盘详情所有行共用固定列模板，KDA 固定两行不换行', () => {
  const css = read('src/styles.css')
  assert.match(css, /\.mg-player \{\s*display: grid;\s*grid-template-columns: minmax\(160px, 1fr\) 120px 48px 76px 184px 72px 148px 118px;/)
  assert.equal(/\.mg-player \{[^}]*grid-template-columns:[^}]*auto/.test(css), false, '行内列宽不再由内容 auto 决定')
  assert.match(css, /\.mg-player-kda \{[\s\S]*?display: flex; flex-direction: column; justify-content: center;[\s\S]*?white-space: nowrap;/)
  assert.match(css, /\.mg-kda-line \{[\s\S]*?font-family: var\(--cd-mono\);[\s\S]*?white-space: nowrap;/)
  assert.match(css, /\.mg-player-stats span \{ white-space: nowrap; \}/)
  assert.match(css, /\.mg-player-badges \{[\s\S]*?justify-content: flex-end;/)
  const deckCss = read('src/styles/deck/matches.css')
  assert.match(deckCss, /\.rd-page \.mg-player-champ \{\s*box-sizing: border-box;\s*padding: 3px 6px;\s*border-radius: 3px;\s*border: 1px solid transparent;/)
  assert.equal(/\.rd-page \.mg-player\.is-(friend|self) \.mg-player-champ \{[^}]*padding:/.test(deckCss), false, '我/好友只换颜色不改变占用尺寸，保证 10 行等高')
})

test('伤害数字采用热度条读数：队内红色升温、第一名金红渐变发光加粗，并列同色，细条按队内占比', () => {
  const { mixDamageColor, buildDamageScale, damageColor, DAMAGE_TOP_RAMP, DAMAGE_TOP_GLOW, DAMAGE_TOP_BAR } = loadBundled('src/lib/damageColor.js')
  assert.equal(mixDamageColor(0), 'rgb(166, 107, 104)')
  assert.equal(mixDamageColor(0.25), 'rgb(210, 115, 102)')
  assert.equal(mixDamageColor(0.5), 'rgb(245, 122, 99)')
  assert.equal(mixDamageColor(0.75), 'rgb(255, 154, 88)')
  assert.equal(mixDamageColor(1), 'rgb(255, 90, 69)')
  const values = [10000, 20000, 40000, 30000, 35000]
  const scale = buildDamageScale(values)
  assert.equal(scale.size, 5)
  const low = scale.get(10000)
  const mid = scale.get(30000)
  const high = scale.get(40000)
  assert.equal(low.top, false)
  assert.equal(low.color, 'rgb(166, 107, 104)', '队内最低为压暗的灰玫瑰红')
  assert.equal(low.weight, 500)
  assert.equal(low.ratio, 0.25, '细条比例 = 本人伤害 / 队内最高伤害')
  assert.equal(low.barFill, low.color)
  assert.equal(mid.color, mixDamageColor((30000 - 10000) / (40000 - 10000)))
  assert.equal(high.top, true)
  assert.equal(high.weight, 800, '队内最高加粗到 800')
  assert.equal(high.ratio, 1)
  assert.equal(high.ramp, DAMAGE_TOP_RAMP)
  assert.equal(high.glow, DAMAGE_TOP_GLOW)
  assert.equal(high.barFill, DAMAGE_TOP_BAR)
  assert.equal(high.barGlow, 'rgba(255, 90, 60, 0.6)')
  const tied = buildDamageScale([100, 50, 100])
  assert.equal(tied.size, 2)
  assert.equal(tied.get(100).top, true)
  assert.equal(tied.get(100).weight, 800)
  assert.equal(tied.get(50).top, false)
  assert.equal(tied.get(50).color, 'rgb(166, 107, 104)')
  assert.equal(tied.get(50).weight, 500)
  const same = buildDamageScale([500, 500])
  assert.equal(same.get(500).top, true)
  assert.equal(same.get(500).ratio, 1)
  assert.deepEqual([...buildDamageScale([]).keys()], [])
  assert.equal(damageColor(0, values), null)
  assert.deepEqual(damageColor(30000, values), scale.get(30000))
  const card = read('src/components/MatchListCard.jsx')
  const css = read('src/styles/deck/matches.css')
  assert.match(card, /import \{ buildDamageScale \} from '\.\.\/lib\/damageColor\.js'/)
  assert.match(card, /const damageScale = buildDamageScale\(team\.map\(\(p\) => p && p\.damageDealt\)\)/)
  assert.match(card, /const damageInfo = player\.damageDealt != null \? damageScale\.get\(damageDealt\) \|\| null : null/)
  assert.match(card, /const dmgNumClass = 'mc-player-dmg-num' \+ \(damageInfo && damageInfo\.top \? ' is-hot' : ''\)/)
  assert.match(card, /<span className="mc-player-dmg-bar" aria-hidden="true"/)
  assert.match(card, /width: `\$\{damageInfo \? Math\.round\(damageInfo\.ratio \* 100\) : 0\}%`/)
  assert.match(css, /\.mc-player-dmg-num\.is-hot \{[\s\S]*?filter: drop-shadow/)
  assert.match(css, /\.mc-player-dmg-bar \{[\s\S]*?width: 36px;/)
  assert.match(css, /\.rd-archive-list \.mc-player \{[\s\S]*?height: 22px;/)
})
