import lootPlan from '../core/lcu/loot-plan.js'
import mockKnowledgeData from './mock-knowledge.json'
import defaultEventRules from '../data/event-rules-default.json'

const { meta: MOCK_KB_META, facts: MOCK_KB_FACTS, entities: MOCK_KB_ENTITIES } = mockKnowledgeData



const C = (id, name, alias) => ({ id, name, alias })

function skin(id, name, rarity, rarityLabel, rarityRank, owned, extra = {}) {
  return {
    id,
    name,
    rawName: name,
    isBase: false,
    owned,
    rarity,
    rarityLabel,
    rarityRank,
    legacy: false,
    lines: [],
    tilePath: '',
    splashPath: '',
    chromas: 0,
    ...extra,
  }
}

function ddragonSplash(alias, skinId) {
  if (!alias) return ''
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${alias}_${Number(skinId) % 1000}.jpg`
}

function champ(id, name, alias, owned, skins) {
  const withArt = skins.map((s) => ({ ...s, splashPath: s.splashPath || ddragonSplash(alias, s.id) }))
  const nb = withArt.filter((s) => !s.isBase)
  const own = nb.filter((s) => s.owned)
  const max = own.reduce((m, s) => Math.max(m, s.rarityRank), 0)
  const top = own.filter((s) => s.rarityRank === max)[0]
  return {
    ...C(id, name, alias),
    owned,
    freeToPlay: false,
    skins: [{ id: id * 1000, name: `${name} 默认`, isBase: true, owned: true, rarity: '', rarityLabel: '普通', rarityRank: 1, tilePath: '', splashPath: ddragonSplash(alias, id * 1000) }, ...withArt],
    ownedSkinCount: own.length,
    totalSkinCount: nb.length,
    maxOwnedRarityRank: max,
    maxOwnedRarityLabel: top ? top.rarityLabel : '',
  }
}

export const mockCollection = {
  summoner: { gameName: '测试召唤师', tagLine: '0823', rp: 12800, ip: 25680, orange: 960, mythic: 24, level: 214, summonerId: 1 },
  champions: [
    champ(103, '九尾妖狐', 'Ahri', true, [
      skin(103015, 'K/DA 阿狸', 'kEpic', '史诗', 3, true),
      skin(103027, '灵魂莲华 阿狸', 'kLegendary', '传说', 4, true),
      skin(103014, '星之守护者 阿狸', 'kLegendary', '传说', 4, false),
      skin(103042, '魔女 阿狸', 'kEpic', '史诗', 3, false),
    ]),
    champ(157, '疾风剑豪', 'Yasuo', true, [
      skin(157001, '西部魔影 亚索', 'kNoRarity', '普通', 1, true),
      skin(157036, '灵魂莲华 亚索', 'kEpic', '史诗', 3, true),
      skin(157009, '黑黑夜使者 亚索', 'kLegendary', '传说', 4, false),
      skin(157018, '真实伤害 亚索', 'kEpic', '史诗', 3, false),
    ]),
    champ(99, '光辉女郎', 'Lux', true, [
      skin(99015, '战斗学院 拉克丝', 'kEpic', '史诗', 3, true),
      skin(99007, '大元素使 拉克丝', 'kUltimate', '终极', 6, false),
      skin(99006, '星之守护者 拉克丝', 'kLegendary', '传说', 4, false),
    ]),
    champ(11, '无极剑圣', 'MasterYi', true, [
      skin(11009, '源计划：林 易', 'kLegendary', '传说', 4, false),
      skin(11024, '腥红之月 易', 'kEpic', '史诗', 3, false),
    ]),
    champ(79, '酒桶', 'Gragas', true, [
      skin(79029, '西部魔影 古拉加斯', 'kEpic', '史诗', 3, false),
      skin(79020, '太空律动“电音酒桶”古拉加斯', 'kEpic', '史诗', 3, false),
    ]),
    champ(86, '德玛西亚之力', 'Garen', true, [
      skin(86013, '神王 盖伦', 'kLegendary', '传说', 4, true),
      skin(86014, '德玛西亚警官 盖伦', 'kEpic', '史诗', 3, true),
    ]),
    champ(92, '放逐之刃', 'Riven', true, [
      skin(92016, '黎明使者 锐雯', 'kLegendary', '传说', 4, true),
      skin(92020, '玉剑传说 锐雯', 'kEpic', '史诗', 3, false),
    ]),
    champ(67, '暗夜猎手', 'Vayne', true, [
      skin(67025, '光明哨兵 薇恩', 'kLegendary', '传说', 4, true),
      skin(67010, '摄魂使者 薇恩', 'kMythic', '神话', 5, false),
    ]),
    champ(238, '影流之主', 'Zed', true, []),
    champ(64, '盲僧', 'LeeSin', true, [skin(64003, '龙的传人 李青', 'kEpic', '史诗', 3, true)]),
  ],
  loot: [],
  stats: {
    championOwned: 148,
    championTotal: 168,
    skinOwned: 87,
    skinTotal: 2008,
    catalogSource: 'mock',
    catalogSkins: 2008,
    fetchedAt: Date.now(),
  },
}

const P = (rp, off, end) => ({
  rp,
  originalRp: off ? Math.round(rp / (1 - off / 100)) : rp,
  discountPct: off || 0,
  onSale: !!off,
  saleEnd: end || null,
  currency: 'RP',
})

export const mockStoreItems = (() => {
  const items = []
  const lines = ['星之守护者', '源计划', '灵魂莲华', '西部魔影', '战斗学院']
  let i = 0
  for (const c of mockCollection.champions) {
    for (const s of c.skins || []) {
      if (s.isBase) continue
      const rank = s.rarityRank || 1
      const base = rank * 1000 + 450
      const off = i % 3 === 0 ? 50 : i % 5 === 0 ? 30 : 0
      const p = P(base, off, off ? '2026-11-28T20:00:00+08:00' : null)
      items.push({
        ...p,
        skinId: s.id,
        skinName: s.name,
        name: s.name,
        championId: c.id,
        championName: c.name,
        championOwned: !!c.owned,
        rarity: s.rarity,
        rarityLabel: s.rarityLabel,
        rarityRank: rank,
        legacy: i % 11 === 0,
        lines: [lines[i % lines.length]],
        tilePath: '',
        splashPath: '',
        owned: !!s.owned,
        state: s.owned ? 'owned' : 'none',
        inStore: true,
        purchasable: true,
        featured: i < 4,
        limitedTime: i % 7 === 0,
        mythicSale: rank >= 5 ? { price: 500, originalPrice: 1000, discountPct: 50 } : null,
        releaseLabel: '2024-0' + ((i % 9) + 1),
        releaseDate: Date.parse('2024-0' + ((i % 9) + 1) + '-01'),
      })
      i += 1
    }
  }
  return { items, fetchedAt: Date.now(), counts: { all: items.length } }
})()

let mockPlans = []
let mockBanFavorites = []
let mockPlanSeq = 1

const MOCK_SKIN_INDEX = (() => {
  const m = new Map()
  for (const c of mockCollection.champions) {
    for (const s of c.skins || []) {
      if (s.isBase) continue
      m.set(s.id, { c, s })
    }
  }
  return m
})()

const mkItem = (champId, champName, skinId, skinName, rarity, label, rank, tier, reason, price, owned) => ({
  skinId,
  skinName,
  championId: champId,
  championName: champName,
  championOwned: true,
  rarity,
  rarityLabel: label,
  rarityRank: rank,
  legacy: false,
  lines: [],
  tilePath: '',
  owned: !!owned,
  ownedSkinCount: 0,
  maxOwnedRarityLabel: '史诗',
  maxOwnedRarityRank: 3,
  price: price || null,
  tier,
  tierLabel: '',
  reason,
  suggestion: '',
})

export const mockAnalysis = (() => {
  const items = [
    mkItem(11, '无极剑圣', 11009, '源计划：林 易', 'kLegendary', '传说', 4, 'S', '无极剑圣 目前一件皮肤都没有，这件直接补齐空缺', P(4950, 50, '2026-11-26')),
    mkItem(79, '酒桶', 79029, '西部魔影 古拉加斯', 'kEpic', '史诗', 3, 'S', '酒桶 目前一件皮肤都没有，这件直接补齐空缺', P(3450, 50, '2026-11-26')),
    mkItem(103, '九尾妖狐', 103014, '星之守护者 阿狸', 'kLegendary', '传说', 4, 'A', '传说 > 你现有最高档 史诗，属于明显升级', P(4950, 50, '2026-11-26')),
    mkItem(99, '光辉女郎', 99007, '大元素使 拉克丝', 'kUltimate', '终极', 6, 'A', '终极 > 你现有最高档 史诗，属于明显升级', P(9950, 50, '2026-11-26')),
    mkItem(92, '放逐之刃', 92020, '玉剑传说 锐雯', 'kMythic', '神话', 5, 'A', '神话 > 你现有最高档 传说，属于明显升级', null),
    mkItem(67, '暗夜猎手', 67010, '摄魂使者 薇恩', 'kMythic', '神话', 5, 'A', '神话 > 你现有最高档 传说，属于明显升级', null),
    mkItem(157, '疾风剑豪', 157009, '黑黑夜使者 亚索', 'kLegendary', '传说', 4, 'B', '与你最高档同为 传说，但当前折扣 45%', P(5450, 45, '2026-11-24')),
    mkItem(99, '光辉女郎', 99006, '星之守护者 拉克丝', 'kLegendary', '传说', 4, 'C', '与你已有最高档（史诗）同级，属于收藏向', P(4950, 50, '2026-11-26')),
    mkItem(157, '疾风剑豪', 157018, '真实伤害 亚索', 'kEpic', '史诗', 3, 'D', '等级（史诗）低于你已有的 传说，优先级低', P(4450, 35, '2026-11-26')),
    mkItem(103, '九尾妖狐', 103015, 'K/DA 阿狸', 'kEpic', '史诗', 3, 'skip', '这件你已经有，不用重复购买', null, true),
    mkItem(157, '疾风剑豪', 157001, '西部魔影 亚索', 'kLegendary', '传说', 4, 'skip', '这件你已经有，不用重复购买', null, true),
  ]
  const groups = { S: [], A: [], B: [], C: [], D: [], skip: [] }
  for (const it of items) groups[it.tier].push(it)
  return {
    items,
    groups,
    unresolved: [{ raw: '至臻 阿狸 2024', reason: '没有匹配到任何皮肤' }],
    summary: {
      inputLines: 10,
      matched: 11,
      unresolved: 1,
      byTier: { S: 2, A: 4, B: 1, C: 1, D: 1, skip: 2 },
      totalPrice: 38650,
      hasPrice: true,
      championLevel: 7,
    },
    stats: mockCollection.stats,
    summoner: mockCollection.summoner,
  }
})()

export const mockUsage = (() => {
  const raw = [
    { id: 11, m: 9, p: 142300, g: 18, r30: 6, w: 61 },
    { id: 157, m: 12, p: 386400, g: 24, r30: 9, w: 54 },
    { id: 103, m: 8, p: 121800, g: 14, r30: 4, w: 57 },
    { id: 99, m: 7, p: 96200, g: 11, r30: 3, w: 63 },
    { id: 92, m: 6, p: 72400, g: 9, r30: 2, w: 44 },
    { id: 67, m: 11, p: 274500, g: 15, r30: 5, w: 60 },
    { id: 41, m: 4, p: 21800, g: 4, r30: 1, w: 50 },
    { id: 86, m: 5, p: 41200, g: 5, r30: 0, w: 40 },
  ]
  const champions = raw.map((x, i) => ({
    championId: x.id,
    masteryLevel: x.m,
    masteryPoints: x.p,
    games: x.g,
    recent30: x.r30,
    winRate: x.w,
    score: x.m * 18 + x.p / 2500 + x.r30 * 6 + x.g * 2,
    rank: 0,
  }))
  champions.sort((a, b) => b.score - a.score)
  champions.forEach((c, i) => (c.rank = i + 1))
  return {
    available: true,
    masteryAvailable: true,
    champions,
    byChampion: Object.fromEntries(champions.map((c) => [c.championId, c])),
    fetchedAt: Date.now(),
  }
})()

let mockPoroConfig = { items: [{ goodsId: 402, name: '蓝色精粹x100', quantity: 1 }], updatedAt: null }

const mockClaimClone = (value) => JSON.parse(JSON.stringify(value))
let mockClaimState = {
  credential: { kind: 'wx', verified: true },
  areaName: '无畏先锋',
  ambiguous: false,
  wallet: { silver: 6875, gold: 115, summonerLevel: 648 },
  signin: {
    month: 202612,
    signedToday: false,
    days: 12,
    initialReward: '猎人赏银×10',
    initialFinished: false,
    tiers: [
      { stage: 1, rewards: '猎人赏银×30', unlocked: true, remain: 0, used: 1, expired: false, received: true, claimable: false },
      { stage: 3, rewards: '猎人赏银×10', unlocked: true, remain: 0, used: 1, expired: true, received: false, claimable: true },
      { stage: 7, rewards: '猎人赏银×10', unlocked: true, remain: 0, used: 1, expired: true, received: false, claimable: false },
      { stage: 12, rewards: '猎人赏银×20', unlocked: true, remain: 0, used: 1, expired: true, received: false, claimable: false },
      { stage: 15, rewards: '猎人赏银×30', unlocked: false, remain: 0, used: 1, expired: true, received: false, claimable: false },
    ],
  },
  chest: { userLeft: 1, claimable: true },
  tasks: [
    { id: 'task-1', title: '完成 1 场匹配或排位对局', remarks: '每日 0 点刷新', progress: 1, target: 1, completed: true, rewards: ['魄罗赏银×10'], icon: '' },
    { id: 'task-2', title: '完成 2 场大乱斗或轮换模式对局', remarks: '每日 0 点刷新', progress: 1, target: 2, completed: false, rewards: ['魄罗赏银×10'], icon: '' },
    { id: 'task-3', title: '累计获得 1 场胜利', remarks: '每日 0 点刷新', progress: 0, target: 1, completed: false, rewards: ['魄罗赏银×20'], icon: '' },
    { id: 'task-4', title: '使用辅助英雄完成 1 场对局', remarks: '每日 0 点刷新', progress: 2, target: 2, completed: true, rewards: ['魄罗赏银×15'], icon: '' },
  ],
  fragments: [
    { code: '306', type: 'champion', need: 100, name: '天启者卡尔玛碎片', targetName: '天启者 卡尔玛', championId: 43, skinId: null, image: './poro-fragments/a20170527tian.png', count: 100, targetOwned: false, targetOwnedKnown: true },
    { code: '305', type: 'champion', need: 100, name: '刀锋之影泰隆碎片', targetName: '刀锋之影 泰隆', championId: 91, skinId: null, image: './poro-fragments/a20170527tailong.png', count: 40, targetOwned: true, targetOwnedKnown: true },
    { code: '304', type: 'champion', need: 100, name: '荣耀行刑官德莱文碎片', targetName: '荣耀行刑官 德莱文', championId: 119, skinId: null, image: './poro-fragments/a20170527delaiwen.png', count: 100, targetOwned: true, targetOwnedKnown: true },
    { code: '303', type: 'champion', need: 100, name: '诺克萨斯之手德莱厄斯碎片', targetName: '诺克萨斯之手 德莱厄斯', championId: 122, skinId: null, image: './poro-fragments/a20170527delaiesi.png', count: 20, targetOwned: false, targetOwnedKnown: true },
    { code: '296', type: 'skin', need: 300, name: '雪装奈德丽碎片', targetName: '雪装 奈德丽', championId: 76, skinId: 76001, image: './poro-fragments/a20170527xuzhuang.png', count: 0, targetOwned: false, targetOwnedKnown: true },
    { code: '295', type: 'skin', need: 300, name: '圣诞开心鬼提莫碎片', targetName: '圣诞开心鬼 提莫', championId: 17, skinId: 17001, image: './poro-fragments/a20170527timo1.png', count: 300, targetOwned: false, targetOwnedKnown: true },
    { code: '301', type: 'skin', need: 100, name: '地狱送葬约里克碎片', targetName: '地狱送葬 约里克', championId: 83, skinId: 83001, image: './poro-fragments/a20170527yulike.png', count: 100, targetOwned: true, targetOwnedKnown: true },
    { code: '300', type: 'skin', need: 100, name: '黄金骑士盖伦碎片', targetName: '黄金骑士 盖伦', championId: 86, skinId: 86002, image: './poro-fragments/a20170527gailun.png', count: 60, targetOwned: true, targetOwnedKnown: true },
    { code: '299', type: 'skin', need: 100, name: '急速前进库奇碎片', targetName: '急速前进 库奇', championId: 42, skinId: 42004, image: './poro-fragments/a20170527kuqi.png', count: 0, targetOwned: false, targetOwnedKnown: true },
    { code: '298', type: 'skin', need: 300, name: '阿木木主人不要我了碎片', targetName: '阿木木：“主人不要我了”', championId: 32, skinId: 32004, image: './poro-fragments/a20170527aamumu.png', count: 150, targetOwned: false, targetOwnedKnown: true },
    { code: '297', type: 'skin', need: 300, name: '圣诞老人古拉加斯碎片', targetName: '圣诞老人 古拉加斯', championId: 79, skinId: 79003, image: './poro-fragments/a20170527gulasi.png', count: 300, targetOwned: true, targetOwnedKnown: true },
    { code: '302', type: 'skin', need: 100, name: '特工狂花厄运小姐碎片', targetName: '特工狂花 厄运小姐', championId: 21, skinId: 21003, image: './poro-fragments/a20170527xiaojie.png', count: 100, targetOwned: false, targetOwnedKnown: true },
  ],
  shopItems: [
    { goodsId: 427, name: '皮肤碎片-圣诞开心鬼 提莫', desc: '收集 300 个碎片可兑换', price: 10, currency: 'silver', limitLeft: 2, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: '295', fragmentType: 'skin', fragmentName: '圣诞开心鬼提莫碎片', fragmentCount: 300, fragmentNeed: 300, image: './poro-fragments/a20170527timo1.png', targetName: '圣诞开心鬼 提莫', targetOwned: false, targetOwnedKnown: true },
    { goodsId: 431, name: '英雄碎片-天启者卡尔玛', desc: '收集 100 个碎片可兑换', price: 10, currency: 'silver', limitLeft: 2, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: '306', fragmentType: 'champion', fragmentName: '天启者卡尔玛碎片', fragmentCount: 100, fragmentNeed: 100, image: './poro-fragments/a20170527tian.png', targetName: '天启者 卡尔玛', targetOwned: false, targetOwnedKnown: true },
    { goodsId: 402, name: '蓝色精粹x100', desc: '', price: 100, currency: 'silver', limitLeft: 3, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: null, fragmentType: null, fragmentName: '', image: './poro-shop/hextech_crafting_default.png', targetName: '', targetOwned: null, targetOwnedKnown: false },
    { goodsId: 404, name: '海克斯科技钥匙x1', desc: '', price: 360, currency: 'silver', limitLeft: 2, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: null, fragmentType: null, fragmentName: '', image: './poro-shop/2025030310472.png', targetName: '', targetOwned: null, targetOwnedKnown: false },
    { goodsId: 405, name: '改名卡', desc: '每月限购', price: 115, currency: 'gold', limitLeft: 1, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: null, fragmentType: null, fragmentName: '', image: './poro-shop/summoner_name_change_medium.png', targetName: '', targetOwned: null, targetOwnedKnown: false },
    { goodsId: 428, name: '召唤师图标-魄罗国王', desc: '', price: 1350, currency: 'silver', limitLeft: 1, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换', fragmentCode: null, fragmentType: null, fragmentName: '', image: './poro-shop/profileIcon1441.jpg', targetName: '', targetOwned: null, targetOwnedKnown: false },
    { goodsId: 406, name: '紫色宝箱x1', desc: '', price: 300, currency: 'silver', limitLeft: 0, withinTime: true, plug: '9805', app: '1003', exchangeable: false, reason: '已达兑换上限', fragmentCode: null, fragmentType: null, fragmentName: '', image: './poro-shop/chest_promotion.png', targetName: '', targetOwned: null, targetOwnedKnown: false },
  ],
  gameClaims: {
    missions: {
      available: true,
      items: [
        { id: 'm1', title: '每日首胜', rewards: [{ rewardGroup: 'mg1', title: '蓝色精粹×100', icon: './poro-fragments/a20170527tian.png' }], maxSelect: 1, rewardGroups: ['mg1'] },
        { id: 'm2', title: '进行 3 场对局', rewards: [{ rewardGroup: 'mg2', title: '活动经验×200', icon: './poro-fragments/a20170527tailong.png' }], maxSelect: 1, rewardGroups: ['mg2'] },
      ],
    },
    grants: {
      available: true,
      items: [
        { id: 'r1', title: '欢迎奖励待选择', rewardGroupId: 'rg1', rewards: [{ id: 'a', title: '随机图标', icon: './poro-fragments/a20170527gailun.png' }, { id: 'b', title: '蓝色精粹×200', icon: './poro-fragments/a20170527kuqi.png' }], maxSelect: 1, selections: ['a'] },
      ],
    },
    events: {
      available: true,
      items: [
        { id: 'e1', title: '魔女之约', unclaimedCount: 3, rewards: [{ name: '随机图标', icon: './poro-fragments/a20170527yulike.png' }, { name: '蓝色精粹×100', icon: './poro-fragments/a20170527xiaojie.png' }] },
      ],
    },
  },
}

let mockClaimAuto = { version: 1, enabled: false, actions: { signin: true, chest: true, missions: true, grants: true, events: true, shop: false }, categoryIds: { grants: [], missions: [], events: [] }, updatedAt: null }
let mockClaimLast = null

function mockClaimOverview() {
  const s = mockClaimState
  return mockClaimClone({
    fetchedAt: Date.now(),
    credential: s.credential,
    areaName: s.areaName,
    ambiguous: s.ambiguous,
    wallet: { ok: true, ...s.wallet },
    signin: { ok: true, ...s.signin },
    chest: { ok: true, ...s.chest },
    tasks: { ok: true, items: s.tasks },
    fragments: { ok: true, items: s.fragments },
    shop: { ok: true, items: s.shopItems },
    gameClaims: s.gameClaims,
    exchangeConfig: mockPoroConfig.items,
  })
}

function mockClaimActionsFromConfig(config) {
  const actions = config && config.actions ? config.actions : {}
  const list = []
  if (actions.signin) list.push('signin', 'tiers')
  if (actions.chest) list.push('chest')
  if (actions.missions) list.push('missions')
  if (actions.grants) list.push('grants')
  if (actions.events) list.push('events')
  if (actions.shop) list.push('shop')
  return list
}

async function mockClaimRun(payload = {}) {
  const s = mockClaimState
  const requested = Array.isArray(payload.actions) ? payload.actions : []
  const order = ['signin', 'tiers', 'chest', 'missions', 'grants', 'events', 'shop']
  const actions = order.filter((a) => requested.includes(a))
  const dry = !!payload.dry
  const tasks = []
  const push = (task) => tasks.push({ skipped: false, ...task })
  for (const action of actions) {
    if (action === 'signin') {
      if (!dry) s.signin.signedToday = true
      push({ key: 'signin', label: '喜庆魄罗签到', category: 'signin', ok: true, summary: dry ? '[dry] 将签到' : '签到成功（本月第 13 天）' })
    } else if (action === 'tiers') {
      let claimedAny = false
      for (let i = 0; i < 10; i += 1) {
        const tier = s.signin.tiers.find((t) => t.claimable && !t.received)
        if (!tier) break
        if (!dry) {
          tier.claimable = false
          tier.received = true
          tier.remain = 0
          tier.used = 1
          tier.expired = false
          const next = s.signin.tiers.find((t) => t.unlocked && !t.received)
          if (next) next.claimable = true
        }
        claimedAny = true
        push({ key: `tier-${tier.stage}`, label: `喜庆魄罗礼物第 ${tier.stage} 天档`, category: 'tiers', ok: true, summary: dry ? '[dry] 将领取档位' : `第 ${tier.stage} 天档已领取并核对` })
        if (dry) break
      }
      if (!claimedAny) push({ key: 'tiers', label: '喜庆魄罗礼物档位', category: 'tiers', ok: true, skipped: true, summary: '没有可领取的档位' })
    } else if (action === 'chest') {
      if (!s.chest.claimable) push({ key: 'chest', label: '商城每日宝箱', category: 'chest', ok: true, skipped: true, summary: '今日已领完' })
      else {
        if (!dry) { s.chest.claimable = false; s.chest.userLeft = 0 }
        push({ key: 'chest', label: '商城每日宝箱', category: 'chest', ok: true, summary: dry ? '[dry] 将领取每日宝箱' : '免费宝箱领取成功（剩余 1→0，已核对）' })
      }
    } else if (action === 'missions' || action === 'grants' || action === 'events') {
      const labelMap = { missions: '任务', grants: '奖励', events: '事件中心' }
      const section = s.gameClaims[action]
      const picked = payload.selection && Array.isArray(payload.selection[action])
        ? payload.selection[action].map((id) => String(id))
        : null
      const targets = picked
        ? section.items.filter((item) => picked.includes(String(item.id)))
        : [...section.items]
      if (!targets.length) {
        push({ key: action, label: labelMap[action], category: action, ok: true, skipped: true, summary: picked ? '没有勾选可领取的项目' : '没有可领取的项目' })
      }
      for (const item of targets) {
        if (!dry) section.items = section.items.filter((x) => x.id !== item.id)
        push({ key: `${action}-${item.id}`, label: `${labelMap[action]}·${item.title}`, category: action, ok: true, summary: dry ? '[dry] 将领取' : '已领取并核对' })
      }
    } else if (action === 'shop') {
      const wanted = Array.isArray(payload.shopItems) && payload.shopItems.length ? payload.shopItems : mockPoroConfig.items
      if (!wanted.length) push({ key: 'shop', label: '赏金魄罗商店兑换', category: 'shop', ok: true, skipped: true, summary: '没有选择要兑换的商品' })
      for (const target of wanted) {
        const goods = s.shopItems.find((g) => Number(g.goodsId) === Number(target.goodsId))
        const qty = Math.max(1, Number(target.quantity) || 1)
        if (!goods) {
          push({ key: `shop-${target.goodsId}`, label: `赏金魄罗商店·商品 ${target.goodsId}`, category: 'shop', ok: false, summary: `商品 ${target.goodsId} 不在当前商店目录中` })
          continue
        }
        if (!goods.exchangeable) {
          push({ key: `shop-${goods.goodsId}`, label: `赏金魄罗商店·${goods.name}`, category: 'shop', ok: true, skipped: true, summary: `${goods.name}：${goods.reason}，跳过` })
          continue
        }
        const buy = Math.min(qty, goods.limitLeft)
        if (!dry) {
          goods.limitLeft -= buy
          if (goods.limitLeft <= 0) { goods.exchangeable = false; goods.reason = '已达兑换上限' }
          if (goods.currency === 'gold') s.wallet.gold -= goods.price * buy
          else s.wallet.silver -= goods.price * buy
        }
        push({ key: `shop-${goods.goodsId}`, label: `赏金魄罗商店·${goods.name}`, category: 'shop', ok: true, summary: `${goods.name}：${dry ? `[dry] 将兑换 ×${buy}` : `已兑换 ${buy} 件，逐件核对通过`}` })
      }
    }
  }
  const succeeded = tasks.filter((t) => t.ok)
  const failed = tasks.filter((t) => !t.ok)
  return { ok: failed.length === 0, dry, actions, tasks, succeeded, failed, counts: { total: tasks.length, succeeded: succeeded.length, failed: failed.length }, finishedAt: Date.now() }
}

const MOCK_CLAIM_ACTION_LABELS = {
  signin: '喜庆魄罗签到',
  tiers: '喜庆魄罗礼物档位',
  chest: '商城每日宝箱',
  shop: '赏金魄罗商店兑换',
  missions: '任务',
  grants: '奖励',
  events: '事件中心',
}
let mockClaimJobs = []
let mockClaimJobSeq = 0
let mockClaimProcessing = false
let mockClaimActiveJobId = null
const mockClaimPending = []
const mockClaimQueueListeners = new Set()
const mockClaimAutoListeners = new Set()

function mockClaimQueueState() {
  return {
    active: mockClaimProcessing || mockClaimPending.length > 0,
    activeJobId: mockClaimActiveJobId,
    jobs: mockClaimJobs.slice(0, 8).map((job) => mockClaimClone(job)),
  }
}

function mockClaimEmitQueue() {
  const state = mockClaimQueueState()
  for (const listener of mockClaimQueueListeners) {
    try { listener(state) } catch { /* ignore */ }
  }
}

function mockClaimJobCounts(job) {
  const tasks = job.tasks || []
  const succeeded = tasks.filter((task) => task.ok !== false)
  const failed = tasks.filter((task) => task.ok === false)
  return { total: tasks.length, succeeded: succeeded.length, failed: failed.length }
}

function mockClaimEnqueue({ actions, payload = {}, source = 'manual', manual = false }) {
  const order = ['signin', 'tiers', 'chest', 'missions', 'grants', 'events', 'shop']
  const requested = Array.isArray(actions) ? actions : []
  const ordered = order.filter((a) => requested.includes(a))
  if (!ordered.length) return null
  const id = `mock-job-${Date.now()}-${++mockClaimJobSeq}`
  const job = {
    id,
    source,
    manual: !!manual,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    status: 'queued',
    ok: null,
    actions: ordered,
    tasks: ordered.map((action, index) => ({
      id: `${id}-${action}-${index}`,
      action,
      key: action,
      label: MOCK_CLAIM_ACTION_LABELS[action] || action,
      category: action,
      status: 'queued',
      ok: true,
      skipped: false,
      summary: '排队中',
      startedAt: null,
      finishedAt: null,
    })),
    payload,
    dry: !!payload.dry,
    counts: { total: ordered.length, succeeded: 0, failed: 0 },
  }
  mockClaimJobs.unshift(job)
  if (mockClaimJobs.length > 16) mockClaimJobs = mockClaimJobs.slice(0, 16)
  mockClaimPending.push(job)
  mockClaimEmitQueue()
  mockClaimProcessQueue()
  return mockClaimClone(job)
}

async function mockClaimProcessQueue() {
  if (mockClaimProcessing) return
  mockClaimProcessing = true
  try {
    while (mockClaimPending.length) {
      const job = mockClaimPending.shift()
      mockClaimActiveJobId = job.id
      job.status = 'running'
      job.startedAt = Date.now()
      mockClaimEmitQueue()
      for (let index = 0; index < job.tasks.length; index += 1) {
        const task = job.tasks[index]
        if (!task || task.status !== 'queued') continue
        task.status = 'running'
        task.summary = '正在执行…'
        task.startedAt = Date.now()
        mockClaimEmitQueue()
        await mockSleep(520)
        try {
          const result = await mockClaimRun({ ...job.payload, actions: [task.action] })
          const subtasks = result.tasks || []
          if (!subtasks.length) {
            task.status = 'ok'
            task.ok = true
            task.summary = '已完成'
          } else if (subtasks.length === 1) {
            const sub = subtasks[0]
            task.key = sub.key || task.action
            task.label = sub.label || task.label
            task.category = sub.category || task.action
            task.status = sub.ok === false ? 'failed' : sub.skipped ? 'skipped' : 'ok'
            task.ok = sub.ok !== false
            task.skipped = !!sub.skipped
            task.summary = sub.summary || ''
          } else {
            const rows = subtasks.map((sub, subIndex) => ({
              id: `${job.id}-${task.action}-${index}-${subIndex}`,
              action: task.action,
              key: sub.key || task.action,
              label: sub.label || MOCK_CLAIM_ACTION_LABELS[task.action] || task.action,
              category: sub.category || task.action,
              status: sub.ok === false ? 'failed' : sub.skipped ? 'skipped' : 'ok',
              ok: sub.ok !== false,
              skipped: !!sub.skipped,
              summary: sub.summary || '',
              startedAt: task.startedAt,
              finishedAt: Date.now(),
            }))
            job.tasks.splice(index, 1, ...rows)
            index += rows.length - 1
          }
        } catch (error) {
          task.status = 'failed'
          task.ok = false
          task.summary = (error && error.message) || '领取失败'
        }
        task.finishedAt = Date.now()
        mockClaimEmitQueue()
      }
      job.counts = mockClaimJobCounts(job)
      job.ok = job.counts.failed === 0
      job.status = job.counts.failed === 0 ? 'completed' : job.counts.succeeded ? 'partial' : 'failed'
      job.finishedAt = Date.now()
      mockClaimActiveJobId = null
      if (job.source === 'auto' || job.source === 'auto-manual') {
        const last = { at: new Date().toISOString(), dry: false, ok: job.ok, counts: job.counts, tasks: job.tasks }
        mockClaimLast = last
        const final = {
          ok: job.ok,
          dry: false,
          manual: !!job.manual,
          tasks: job.tasks,
          succeeded: job.tasks.filter((t) => t.ok !== false),
          failed: job.tasks.filter((t) => t.ok === false),
          counts: job.counts,
          last,
          startedAt: job.startedAt,
          finishedAt: job.finishedAt,
        }
        for (const listener of mockClaimAutoListeners) {
          try { listener(mockClaimClone(final)) } catch { /* ignore */ }
        }
      }
      mockClaimEmitQueue()
    }
  } finally {
    mockClaimProcessing = false
    mockClaimActiveJobId = null
    mockClaimEmitQueue()
  }
}

const mockBlueEssenceItems = [
  {
    key: 'CHAMPION_SKIN::103015', inventoryType: 'CHAMPION_SKIN', itemId: 103015, subInventoryType: '', category: 'skin', categoryLabel: '皮肤',
    name: 'K/DA 阿狸', championId: 103, championName: '阿狸', skinId: 103015, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 4950, originalPrice: 4950, currency: 'IP', owned: false, active: true, limited: true, saleEnd: '2027-01-31T00:00:00.000Z', tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:2001', inventoryType: 'CHAMPION_SKIN', itemId: 2001, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: 'K/DA 阿狸 · 星晴', championId: 103, championName: '阿狸', skinId: 103015, baseSkinOwned: false,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 2000, originalPrice: 2000, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:2002', inventoryType: 'CHAMPION_SKIN', itemId: 2002, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: 'K/DA 阿狸 · 夜莺', championId: 103, championName: '阿狸', skinId: 103015, baseSkinOwned: false,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 2000, originalPrice: 2000, currency: 'IP', owned: true, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN::62016', inventoryType: 'CHAMPION_SKIN', itemId: 62016, subInventoryType: '', category: 'skin', categoryLabel: '皮肤',
    name: '永恒之森 孙悟空', championId: 62, championName: '孙悟空', skinId: 62016, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg',
    price: 4500, originalPrice: 4500, currency: 'IP', owned: true, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:2003', inventoryType: 'CHAMPION_SKIN', itemId: 2003, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: '永恒之森 孙悟空 · 秋临', championId: 62, championName: '孙悟空', skinId: 62016, baseSkinOwned: true,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg',
    price: 1800, originalPrice: 1800, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION::103', inventoryType: 'CHAMPION', itemId: 103, subInventoryType: '', category: 'champion', categoryLabel: '英雄',
    name: '阿狸', championId: 103, championName: '阿狸', skinId: null, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 4800, originalPrice: 4800, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION::62', inventoryType: 'CHAMPION', itemId: 62, subInventoryType: '', category: 'champion', categoryLabel: '英雄',
    name: '孙悟空', championId: 62, championName: '孙悟空', skinId: null, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg', tilePath: '', splashPath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg',
    price: 3150, originalPrice: 3150, currency: 'IP', owned: true, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'STATSTONE::3001', inventoryType: 'STATSTONE', itemId: 3001, subInventoryType: '', category: 'statstone', categoryLabel: '星碑',
    name: '星碑 · 万象', championId: null, championName: '', skinId: null, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/items/3001.png', tilePath: '', splashPath: '',
    price: 1200, originalPrice: 1200, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'SPELL_BOOK_PAGE::4001', inventoryType: 'SPELL_BOOK_PAGE', itemId: 4001, subInventoryType: '', category: 'rune', categoryLabel: '符文页',
    name: '符文页 · 进阶', championId: null, championName: '', skinId: null, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/items/4001.png', tilePath: '', splashPath: '',
    price: 600, originalPrice: 600, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'BUNDLES:OTHER:5001', inventoryType: 'BUNDLES', itemId: 5001, subInventoryType: 'OTHER', category: 'other', categoryLabel: '其他',
    name: '传送门万能卡', championId: null, championName: '', skinId: null, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/items/5001.png', tilePath: '', splashPath: '',
    price: 900, originalPrice: 900, currency: 'IP', owned: false, active: true, limited: true, saleEnd: '2027-02-01T00:00:00.000Z', tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:9001', inventoryType: 'CHAMPION_SKIN', itemId: 9001, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: '黑色荆棘 莫甘娜 马樱丹', championId: 25, championName: '莫甘娜', skinId: 25001, baseSkinOwned: true,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Morgana_0.jpg', splashPath: '', tilePath: '',
    price: 2000, originalPrice: 2000, currency: 'IP', owned: true, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:9002', inventoryType: 'CHAMPION_SKIN', itemId: 9002, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: '黑色荆棘 莫甘娜 曼陀罗', championId: 25, championName: '莫甘娜', skinId: 25001, baseSkinOwned: true,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Morgana_0.jpg', splashPath: '', tilePath: '',
    price: 2000, originalPrice: 2000, currency: 'IP', owned: true, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
]

const mockLootSeed = [
  [1, '黑暗之女 安妮', 2, 90, 270, true],
  [86, '德玛西亚之力 盖伦', 1, 90, 270, true],
  [22, '寒冰射手 艾希', 1, 90, 270, true],
  [13, '符文法师 瑞兹', 1, 90, 270, false],
  [157, '疾风剑豪 亚索', 2, 270, 810, true],
  [99, '光辉女郎 拉克丝', 1, 270, 810, true],
  [11, '无极剑圣 易', 1, 270, 810, true],
  [103, '九尾妖狐 阿狸', 2, 630, 1890, true],
  [67, '暗夜猎手 薇恩', 1, 630, 1890, true],
  [145, '虚空之女 卡莎', 1, 960, 2880, false],
  [92, '放逐之刃 锐雯', 2, 960, 2880, true],
  [64, '盲僧 李青', 2, 1260, 3780, true],
  [238, '影流之主 劫', 1, 1260, 3780, true],
  [412, '魂锁典狱长 锤石', 1, 1260, 3780, false],
  [777, '封魔剑魂 永恩', 2, 1260, 3780, false],
]

const mockLootItems = mockLootSeed.map(([championId, name, count, disenchantValue, upgradeEssenceValue, owned]) => ({
  lootId: `CHAMPION_RENTAL_${championId}`,
  name,
  championId,
  count,
  disenchantValue,
  disenchantRecipeName: 'CHAMPION_RENTAL_disenchant',
  upgradeEssenceValue,
  upgradeEssenceName: 'CURRENCY_champion',
  upgradeRecipeName: 'CHAMPION_RENTAL_upgrade',
  owned,
  canDisenchant: true,
  canReroll: true,
  canUpgrade: true,
  disenchantCurrency: 'blue',
  category: 'championShard',
  categoryLabel: '英雄碎片',
  categoryOrder: 0,
  iconPath: `./loot-avatars/${championId}.png`,
  fallbackIconPath: '',
  type: 'CHAMPION_RENTAL',
}))

let mockLootWallet = 25680
const mockLootProgressListeners = new Set()
const mockRerollOutcomes = [
  { lootId: 'CHAMPION_103', type: 'CHAMPION', championId: 103, name: '九尾妖狐 阿狸', owned: true, iconPath: './loot-avatars/103.png' },
  { lootId: 'CHAMPION_777', type: 'CHAMPION', championId: 777, name: '封魔剑魂 永恩', owned: false, iconPath: './loot-avatars/777.png' },
  { lootId: 'CHAMPION_67', type: 'CHAMPION', championId: 67, name: '暗夜猎手 薇恩', owned: true, iconPath: './loot-avatars/67.png' },
]

const mockSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function mockLootSnapshot() {
  const items = mockLootItems.map((item) => ({ ...item }))
  return {
    items,
    summary: lootPlan.summarizeItems(items),
    wallet: { ip: mockLootWallet },
    fetchedAt: Date.now(),
  }
}

function emitMockLootProgress(payload) {
  for (const listener of mockLootProgressListeners) {
    try {
      listener(payload)
    } catch {
      /* 单个监听器异常不影响模拟流程 */
    }
  }
}

function takeMockLoot(lootId, count) {
  const index = mockLootItems.findIndex((item) => item.lootId === lootId)
  if (index < 0) return
  mockLootItems[index].count -= count
  if (mockLootItems[index].count <= 0) mockLootItems.splice(index, 1)
}

function mockLootFailure(mode, plan, beforeWallet, stale, message, code) {
  return {
    ok: false,
    status: 'failed',
    mode,
    stale,
    failures: [{ step: 0, code, message }],
    outcomes: [],
    completedItems: [],
    completedSteps: 0,
    completedCount: 0,
    totalCount: 0,
    gainedBlueEssence: 0,
    leftoverItems: (plan && plan.leftoverItems) || [],
    leftoverCount: (plan && plan.leftoverCount) || 0,
    totalBlueEssence: (plan && plan.totalBlueEssence) || 0,
    walletBefore: { ip: beforeWallet },
    walletAfter: { ip: mockLootWallet },
    snapshot: mockLootSnapshot(),
  }
}

let mockAppSettings = {
  version: 1,
  theme: 'dark',
  defaultLoadCount: 50,
  champSelect: { overlayEnabled: true, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true, sendSideHint: false, xOffset: 0, yOffset: 0, scale: 1, benchHoldEnabled: true, benchDisguise: false },
  autoPickBan: { enabled: false, mode: 'just-show', pickDelayMs: 0, banDelayMs: 0, picks: { top: [], jungle: [], mid: [], bottom: [], utility: [] }, bans: [] },
  automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false, autoHonor: false, autoReconnect: false, autoCreateRoom: true, autoAcceptDelaySec: 0, autoStartDelaySec: 0 },
  inGameSend: { openChatKey: 'Enter', sendKey: 'Enter', preOpenDelayMs: 20, prePasteDelayMs: 20, preSendDelayMs: 100, preferClipboardPaste: false, blockKeyProtection: true, channel: 'team', lineIntervalMs: 65, tauntEnabled: false },
  voiceInput: { mode: 'hold', channel: 'current', hotkey: 'CapsLock', autoSend: true, hotkeyEnabled: true, hotwords: '', processEnabled: true, filter: true, polish: false, translate: false, recordsMode: 'capped', recordsMax: 1000, recordsAudio: false },
  game: { weGamePath: '' },
  eventRules: defaultEventRules,
  clipRecorder: { enabled: false, onPentakill: true, onDeath: true, durationSec: 20 },
}

let mockAiGate = { writeEnabled: false, stopped: false, stoppedAt: null, stopReason: '' }
let mockAiActions = [
  {
    at: Date.now() - 60000,
    capability: 'lobby.startMatchmaking',
    params: '模式=排位单排 队列=420',
    ok: true,
    error: '',
    ruleId: 'rule-auto-start',
  },
  {
    at: Date.now() - 150000,
    capability: 'champSelect.lockIn',
    params: '英雄=九尾妖狐(103)',
    ok: false,
    error: '客户端拒绝锁定（模拟）',
    ruleId: '',
  },
]

let mockAiConfig = {
  version: 1,
  habits: { flashSlot: 'F', runePageId: 0, itemSetId: 0, preferredChampions: { all: [] } },
  autoStart: { enabled: false, friendIds: [], restartOnDecline: true },
  champSelect: { enabled: false, autoPick: true, autoSummonerSpells: true, autoRunes: true, autoItemSet: true, coachAdvice: true },
  live: { jungleGankReminder: true, equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 },
  rules: [],
}
let mockAiConfigBackups = []

function cloneMockAiConfig(config) {
  return JSON.parse(JSON.stringify(config))
}

function mockAiConfigData(errors) {
  const data = { config: cloneMockAiConfig(mockAiConfig) }
  if (errors && errors.length) data.errors = errors
  return data
}

function mockAiConfigClone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function mergeMockAiConfig(patch) {
  const next = cloneMockAiConfig(mockAiConfig)
  for (const [key, value] of Object.entries(patch || {})) {
    if (key === 'version' || key === 'rules') {
      if (value !== undefined) next[key] = mockAiConfigClone(value)
      continue
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      next[key] = { ...(next[key] || {}), ...mockAiConfigClone(value) }
    } else if (value !== undefined) {
      next[key] = mockAiConfigClone(value)
    }
  }
  mockAiConfig = next
  return next
}

function mockAiGateData() {
  return {
    ...mockAiGate,
    lastError: '',
    recentActions: mockAiActions.slice(0, 20),
    version: '1.1.106',
    userDataDir: 'C:\\mock',
    at: Date.now(),
  }
}

export const mockApi = {
  aiGateGet: async () => ({ ok: true, data: mockAiGateData() }),
  aiGateSetWrite: async (enabled) => {
    mockAiGate.writeEnabled = !!enabled
    return { ok: true, data: mockAiGateData() }
  },
  aiStopAll: async (reason) => {
    mockAiGate.stopped = true
    mockAiGate.stoppedAt = Date.now()
    mockAiGate.stopReason = typeof reason === 'string' ? reason : (reason && reason.reason) || ''
    return { ok: true, data: mockAiGateData() }
  },
  aiResume: async () => {
    mockAiGate.stopped = false
    mockAiGate.stoppedAt = null
    mockAiGate.stopReason = ''
    return { ok: true, data: mockAiGateData() }
  },
  aiRecentActions: async (limit = 20) => {
    const n = Number(limit)
    const max = Number.isFinite(n) && n > 0 ? Math.floor(n) : 20
    return { ok: true, data: mockAiActions.slice(0, max).map((item) => ({ ...item })) }
  },
  aiClearActions: async () => {
    mockAiActions = []
    return { ok: true, data: { recentActions: [] } }
  },
  aiConfigGet: async () => ({ ok: true, data: mockAiConfigData() }),
  aiConfigSave: async (patch) => {
    mergeMockAiConfig(patch || {})
    return { ok: true, data: mockAiConfigData() }
  },
  aiConfigReset: async () => {
    mockAiConfig = {
      version: 1,
      habits: { flashSlot: 'F', runePageId: 0, itemSetId: 0, preferredChampions: { all: [] } },
      autoStart: { enabled: false, friendIds: [], restartOnDecline: true },
      champSelect: { enabled: false, autoPick: true, autoSummonerSpells: true, autoRunes: true, autoItemSet: true, coachAdvice: true },
      live: { jungleGankReminder: true, equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 },
      rules: [],
    }
    return { ok: true, data: mockAiConfigData() }
  },
  aiConfigBackup: async () => {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const name = `coach-rules-${stamp}.json`
    mockAiConfigBackups.unshift({ name, config: cloneMockAiConfig(mockAiConfig) })
    if (mockAiConfigBackups.length > 10) mockAiConfigBackups.length = 10
    return { ok: true, data: { name } }
  },
  aiConfigRestore: async (nameOrLatest) => {
    const wanted = typeof nameOrLatest === 'string' ? nameOrLatest : 'latest'
    const backup = wanted === 'latest' || !wanted
      ? mockAiConfigBackups[0]
      : mockAiConfigBackups.find((item) => item.name === wanted) || null
    if (!backup) return { ok: false, error: '没有可用的配置备份' }
    mockAiConfig = cloneMockAiConfig(backup.config)
    return { ok: true, data: { config: cloneMockAiConfig(mockAiConfig), name: backup.name } }
  },
  settingsGet: async () => ({ ok: true, data: { ...mockAppSettings } }),
  settingsSave: async (patch) => {
    for (const [key, value] of Object.entries(patch || {})) {
      mockAppSettings[key] = value && typeof value === 'object' && !Array.isArray(value)
        ? { ...(mockAppSettings[key] || {}), ...value }
        : value
    }
    return { ok: true, data: { ...mockAppSettings } }
  },
  onSettingsChanged: () => () => {},
  ingameGetState: async () => ({ ok: true, data: { active: false, myTeam: [], theirTeam: [], settings: { overlayEnabled: true } } }),
  ingameSuggest: async () => ({ ok: false, error: 'mock 模式不发送' }),
  onIngameState: () => () => {},
  onIngameNotice: () => () => {},
  ingameRulesState: async () => ({ ok: true, data: mockIngameRulesStateData() }),
  onIngameRulesState: () => () => {},
  ingamePartyState: async () => ({ ok: true, data: mockIngamePartyData() }),
  onIngameParty: (listener) => {
    mockIngamePartyListeners.add(listener)
    return () => mockIngamePartyListeners.delete(listener)
  },
  onClipRecordStart: () => () => {},
  onClipRecordStop: () => () => {},
  onClipSaved: () => () => {},
  clipSave: async () => ({ ok: false, error: 'mock 模式不保存片段' }),
  clipFailed: async () => ({ ok: true }),
  clipState: async () => ({ ok: true, data: { clipsDir: '', recording: null, lastSaved: null } }),
  clipList: async () => ({ ok: true, data: { clipsDir: '', items: [] } }),
  clipOpenFolder: async () => ({ ok: true, data: { ok: true } }),
  onIngameSuggestResult: () => () => {},
  clientGetState: async () => ({ ok: true, data: ensureMockClientState() }),
  clientAction: async (payload) => ({ ok: true, data: mockClientApplyAction(payload || {}) }),
  clientOpgg: async ({ mode = 'ranked' } = {}) => ({ ok: true, data: mockClientOpggData(mode) }),
  clientOpggDetail: async (payload) => ({ ok: true, data: mockClientOpggDetail(payload || {}) }),
  clientNotify: async () => ({ ok: true, data: { ok: true, skipped: 'mock' } }),
  onClientState: (listener) => {
    mockClientListeners.add(listener)
    return () => mockClientListeners.delete(listener)
  },
  winGetPin: async () => ({ ok: true, data: !!mockPinned }),
  winTogglePin: async () => {
    mockPinned = !mockPinned
    return { ok: true, data: { ok: true, pinned: mockPinned } }
  },
  info: async () => ({ ok: true, data: { version: '1.1.106', electron: '33.x', chrome: '130', userData: 'C:\\mock', dev: true } }),
  status: async () => {
    let stage = ''
    let offline = ''
    try {
      const params = new URLSearchParams(location.search)
      stage = params.get('clientStage') || ''
      offline = params.get('clientOffline') || ''
    } catch { /* ignore */ }
    if (stage === 'disconnected') {
      const mode = offline || 'both'
      if (mode === 'multiple') {
        return {
          ok: true,
          data: {
            connected: false,
            state: 'disconnected',
            port: 0,
            source: '',
            code: 'MULTIPLE_CLIENTS',
            reason: '同时检测到多个英雄联盟客户端，请选择要连接的一个。',
            known: {
              code: 'MULTIPLE_CLIENTS',
              title: '检测到多个英雄联盟客户端',
              reason: '同时检测到多个英雄联盟客户端，请选择要连接的一个。',
              solutions: ["在客户端列表里点击要连接的一个，会立即连接并进入对应账号。"],
              actions: ['copyError'],
            },
            clients: [
              { pid: 4001, port: 50001, source: 'process', region: 'HN1', summoner: { gameName: '测试召唤师', tagLine: '0823', level: 214 } },
              { pid: 4002, port: 50002, source: 'lockfile', region: 'HN1', summoner: { gameName: '小号', tagLine: '0002', level: 32 } },
            ],
            needsElevation: false,
            elevated: true,
            clientRunning: true,
            summoner: null,
          },
        }
      }
      const elevation = mode === 'elevation'
      const both = mode === 'both'
      return {
        ok: true,
        data: {
          connected: false,
          state: 'disconnected',
          port: 0,
          source: '',
          code: elevation ? 'NEEDS_ELEVATION' : 'CLIENT_NOT_RUNNING',
          reason: elevation ? '客户端在运行，但读取连接凭据需要管理员权限。' : (both ? '未检测到英雄联盟客户端。' : '未检测到客户端，请先启动游戏并登录到大厅'),
          known: null,
          clients: [],
          needsElevation: elevation,
          elevated: !both && !elevation,
          clientRunning: elevation,
          summoner: null,
        },
      }
    }
    return {
      ok: true,
      data: {
        connected: true,
        state: 'connected',
        port: 51234,
        source: 'lockfile',
        code: '',
        reason: '',
        known: null,
        clients: [],
        needsElevation: false,
        elevated: false,
        clientRunning: true,
        summoner: { summonerId: 1, gameName: '测试召唤师', tagLine: '0823', level: 214 },
      },
    }
  },
  onLcuStatus: () => () => {},
  lcuConnect: async () => ({ ok: true, data: { connected: true } }),
  lcuRetry: async () => ({ ok: true, data: { connected: true } }),
  lcuListClients: async () => ({ ok: true, data: [] }),
  gameInfo: async () => ({
    ok: true,
    data: {
      ok: true,
      executablePath: 'C:\\Program Files (x86)\\Tencent\\WeGame\\wegame.exe',
      weGamePath: 'C:\\Program Files (x86)\\Tencent\\WeGame\\wegame.exe',
      weGameLauncherPath: '',
      leagueInstallPath: 'D:\\WeGameApps\\英雄联盟',
      source: 'mock',
      errorCode: '',
      reason: '',
      checkedAt: Date.now(),
    },
  }),
  launchWeGame: async () => ({ ok: true, data: { ok: true, executablePath: 'C:\\Program Files (x86)\\Tencent\\WeGame\\wegame.exe' } }),
  chooseWeGamePath: async () => ({ ok: true, data: { canceled: false } }),
  openLogFolder: async () => ({ ok: true, data: true }),
  diagnosticInfo: async () => ({ ok: true, data: { env: { version: '1.1.106' }, logFile: 'C:\\mock\\startup.log' } }),
  diagnosticExport: async () => ({
    ok: true,
    path: 'C:\\mock\\LeagueBuddy-诊断包.zip',
    fileName: 'LeagueBuddy-诊断包.zip',
    size: 2048,
    entries: ['环境信息.txt', 'startup.log', '错误归类.txt', '状态摘要.json'],
  }),
  retryMainUI: async () => ({ ok: true, data: true }),
  collection: async () => ({ ok: true, data: mockCollection }),
  catalogLoad: async () => ({ ok: true, data: { source: 'lcu-game-data', skinCount: 2008, championCount: 168, fetchedAt: Date.now() } }),
  catalogClear: async () => ({ ok: true, data: true }),
  storeProbe: async () => ({
    ok: true,
    data: {
      available: true,
      salesCount: 23,
      catalogCount: 1840,
      probedAt: Date.now(),
      note: '商城接口可用，价格与折扣自动填入',
      endpoints: [
        { key: 'sales', label: '限时折扣清单', path: '/lol-store/v1/catalog/sales', status: 200, count: 23, ok: true },
        { key: 'catalog', label: '皮肤商城目录', path: '/lol-store/v1/catalog?inventoryType=CHAMPION_SKIN', status: 200, count: 1840, ok: true },
        { key: 'storeUrl', label: '商城地址', path: '/lol-store/v1/getStoreUrl', status: 200, count: 1, ok: true },
      ],
    },
  }),
  storePrices: async () => ({ ok: true, data: { prices: {}, sales: [], fetchedAt: Date.now() } }),
  storeItems: async () => ({ ok: true, data: mockStoreItems }),
  beCatalog: async () => ({ ok: true, data: { balance: 25680, totalAvailable: mockBlueEssenceItems.length, items: mockBlueEssenceItems, generatedAt: new Date().toISOString() } }),
  onBePurchaseProgress: () => () => {},
  lootList: async () => ({ ok: true, data: mockLootSnapshot() }),
  lootPreview: async ({ mode = 'reroll', picks = [] } = {}) => {
    const plan = lootPlan.buildPlan(mockLootItems, picks, mode)
    plan.fingerprint = lootPlan.planFingerprint(plan)
    plan.wallet = { ip: mockLootWallet }
    return { ok: true, data: plan }
  },
  lootStart: async ({ mode = 'reroll', picks = [], expectedFingerprint = '' } = {}) => {
    const beforeWallet = mockLootWallet
    const plan = lootPlan.buildPlan(mockLootItems, picks, mode)
    plan.fingerprint = lootPlan.planFingerprint(plan)
    if (!plan.ok) {
      const first = plan.errors[0] || { message: '没有可执行的操作', code: 'INVALID_PLAN' }
      return { ok: true, data: mockLootFailure(mode, plan, beforeWallet, false, first.message, first.code) }
    }
    if (expectedFingerprint && plan.fingerprint !== expectedFingerprint) {
      return { ok: true, data: mockLootFailure(mode, plan, beforeWallet, true, '背包数据刚刚发生了变化，已刷新列表，请重新确认本次操作', 'LOOT_CHANGED') }
    }
    const outcomes = []
    const completedItems = []
    let gained = 0
    let done = 0
    let total = 0
    if (mode === 'reroll') {
      total = plan.groups.length
      for (let i = 0; i < plan.groups.length; i += 1) {
        const group = plan.groups[i]
        emitMockLootProgress({ mode, done, total, unit: 'group', current: { index: group.index || i + 1, items: group.items } })
        await mockSleep(520)
        for (const lootId of group.lootIds) takeMockLoot(lootId, 1)
        const template = mockRerollOutcomes[i % mockRerollOutcomes.length]
        outcomes.push({ ...template, lootId: `${template.lootId}_${i + 1}` })
        done = i + 1
      }
      emitMockLootProgress({ mode, done: total, total, unit: 'group', current: null })
    } else {
      total = plan.selectedCount
      for (const group of plan.groups) {
        const item = group.items[0]
        emitMockLootProgress({ mode, done, total, unit: 'shard', current: { lootId: item.lootId, name: item.name, count: group.count } })
        await mockSleep(420)
        takeMockLoot(item.lootId, group.count)
        const amount = Number(item.disenchantValue || 0) * group.count
        gained += amount
        mockLootWallet += amount
        done += group.count
        completedItems.push({
          lootId: item.lootId,
          name: item.name,
          count: group.count,
          gainedBlueEssence: amount,
          disenchantValue: item.disenchantValue,
          value: item.disenchantValue,
          iconPath: item.iconPath,
          fallbackIconPath: item.fallbackIconPath || '',
          championId: item.championId,
        })
      }
      emitMockLootProgress({ mode, done: total, total, unit: 'shard', current: null })
    }
    const result = {
      ok: true,
      status: 'completed',
      mode,
      stale: false,
      fingerprint: plan.fingerprint,
      selectedCount: plan.selectedCount,
      useCount: plan.useCount,
      leftoverCount: plan.leftoverCount,
      leftoverItems: plan.leftoverItems,
      leftoverBlueEssence: plan.leftoverBlueEssence,
      totalBlueEssence: plan.totalBlueEssence,
      groups: mode === 'reroll' ? plan.groups : [],
      completedSteps: mode === 'reroll' ? outcomes.length : completedItems.length,
      completedCount: done,
      totalCount: total,
      gainedBlueEssence: gained,
      outcomes,
      completedItems,
      failures: [],
      recipeName: 'CHAMPION_RENTAL_reroll',
      walletBefore: { ip: beforeWallet },
      walletAfter: { ip: mockLootWallet },
      refreshed: true,
      snapshot: mockLootSnapshot(),
    }
    return { ok: true, data: result }
  },
  onLootProgress: (listener) => {
    mockLootProgressListeners.add(listener)
    return () => mockLootProgressListeners.delete(listener)
  },
  bePurchasePreview: async (items = []) => {
    const total = items.reduce((sum, item) => sum + Number(item.price || 0), 0)
    return { ok: true, data: { total, balance: 25680, afterBalance: 25680 - total, affordable: total <= 25680, currency: 'IP' } }
  },
  bePurchaseStart: async (items = []) => ({ ok: true, data: { ok: true, sent: items.length, results: items.map((item, index) => ({ item, index, status: 'sent' })) } }),
  bePurchaseStop: async () => ({ ok: true, data: true }),
  bePurchaseStatus: async () => ({ ok: true, data: { running: false } }),
  voiceStatus: async () => ({ ok: true, data: { running: false, provider: 'local', online: {}, localOnly: true, transcript: '' } }),
  voiceStart: async () => ({ ok: true, data: false }),
  voiceStop: async () => ({ ok: true, data: true }),
  voiceSend: async () => ({ ok: true, data: { ok: false, error: 'mock 模式不支持语音发送', text: '' } }),
  voiceConfig: async (config = {}) => ({ ok: true, data: { provider: 'local', online: {}, ...config } }),
  voiceAudio: async () => ({ ok: true, data: false }),
  voiceStartRecording: async () => ({ ok: true, data: false }),
  voiceEndRecording: async () => ({ ok: true, data: null }),
  voiceRecords: async () => ({ ok: true, data: [] }),
  onVoicePtt: () => () => {},
  onVoiceStatus: () => () => {},
  storeMythic: async () => ({
    ok: true,
    data: {
      available: true,
      shopDate: '2026-11-20',
      updatedAt: Date.now(),
      expiresAt: Date.now() + 7 * 864e5,
      itemCount: 4,
      attribution: { url: 'https://itemshop.gg', label: '数据来自 itemshop.gg' },
      mythic: {
        total: 4,
        unowned: 3,
        matched: 4,
        sections: [
          {
            title: '神话商店 · 本周轮换',
            rawTitle: 'Mythic Shop: weekly',
            elapsedMs: 1200,
            isMythic: true,
            endsAt: '2026-11-27',
            items: [
              { name: '至臻 阿狸', englishName: 'Prestige K/DA Ahri', type: '皮肤', championLabel: '阿狸', amount: 100, currency: 'Mythic Essence', owned: false, matched: true, skinId: 103014, rarityLabel: '神话' },
              { name: '摄魂使者 薇恩', englishName: 'Soulstealer Vayne', type: '皮肤', championLabel: '阿狸', amount: 100, currency: 'Mythic Essence', owned: false, matched: true, skinId: 67010, rarityLabel: '神话' },
              { name: '玉剑传说 锐雯', englishName: 'Mythmaker Riven', type: '皮肤', championLabel: '阿狸', amount: 125, currency: 'Mythic Essence', owned: false, matched: true, skinId: 92020, rarityLabel: '神话' },
              { name: 'K/DA 阿狸', englishName: 'K/DA Ahri', type: '皮肤', championLabel: '阿狸', amount: 100, currency: 'Mythic Essence', owned: true, matched: true, skinId: 103015, rarityLabel: '史诗' },
            ],
          },
        ],
      },
    },
  }),
  skinParse: async (payload) => {
    const text = (payload && payload.text) || ''
    const lines = String(text)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    const seen = new Set()
    const items = []
    for (const line of lines) {
      for (const [id, { c, s }] of MOCK_SKIN_INDEX) {
        if (seen.has(id)) continue
        if (line.includes(s.name) || line.includes(c.name)) {
          seen.add(id)
          items.push({
            skinId: id,
            skinName: s.name,
            championId: c.id,
            championName: c.name,
            rarity: s.rarity,
            rarityLabel: s.rarityLabel,
            rarityRank: s.rarityRank,
            tilePath: s.tilePath,
            splashPath: s.splashPath,
            releaseLabel: '2024-06',
            owned: !!s.owned,
          })
        }
      }
    }
    return { ok: true, data: { items, summary: { matched: items.length }, expiresAt: null } }
  },
  analyze: async () => ({ ok: true, data: mockAnalysis }),
  usage: async () => ({ ok: true, data: mockUsage }),
  championStats: async () => ({ ok: true, data: { modes: ['ranked', 'aram'], byChampion: {} } }),
  listPlans: async () => ({ ok: true, data: { plans: mockPlans } }),
  savePlan: async (payload) => {
    const id = (payload && payload.id) || 'mock-' + mockPlanSeq++
    const exist = mockPlans.find((p) => p.id === id)
    if (exist) {
      Object.assign(exist, payload, { id, updatedAt: Date.now() })
      return { ok: true, data: exist }
    }
    const plan = {
      id,
      name: (payload && payload.name) || '2026-11-20 方案' + mockPlanSeq,
      skinIds: (payload && payload.skinIds) || [],
      expiresAt: (payload && payload.expiresAt) || null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    mockPlans = [plan, ...mockPlans]
    return { ok: true, data: plan }
  },
  deletePlan: async (id) => {
    mockPlans = mockPlans.filter((p) => p.id !== id)
    return { ok: true, data: true }
  },
  sharePlan: async (id) => {
    const plan = mockPlans.find((p) => p.id === id)
    if (!plan) return { ok: false, error: '方案不存在' }
    return { ok: true, data: { code: '咕咕MOCK' + id + '嘎嘎', expiresAt: plan.expiresAt || null } }
  },
  importPlan: async (payload) => {
    const code = (payload && payload.code) || ''
    const m = code.match(/MOCK([A-Za-z0-9-]+)/)
    const plan = m && mockPlans.find((p) => p.id === m[1])
    if (!plan) return { ok: false, error: '口令无效' }
    return { ok: true, data: { plan } }
  },
  copyText: async () => ({ ok: true, data: true }),
  openExternal: async () => ({ ok: true, data: true }),
  relaunchElevated: async () => ({ ok: true, data: true }),

  claimOverview: async () => ({ ok: true, data: mockClaimOverview() }),
  claimRun: async (payload = {}) => {
    const job = mockClaimEnqueue({ actions: payload.actions, payload, source: 'manual' })
    return job ? { ok: true, queued: true, job } : { ok: false, error: '没有选择可领取的项目' }
  },
  claimQueueGet: async () => ({ ok: true, data: mockClaimQueueState() }),
  onClaimQueueUpdate: (listener) => {
    mockClaimQueueListeners.add(listener)
    return () => mockClaimQueueListeners.delete(listener)
  },
  claimGameList: async () => ({ ok: true, data: mockClaimClone(mockClaimState.gameClaims) }),
  claimAutoGet: async () => ({ ok: true, data: { config: mockClaimClone(mockClaimAuto), last: mockClaimLast ? mockClaimClone(mockClaimLast) : null } }),
  claimAutoSave: async (config = {}) => {
    const prev = mockClaimAuto.actions || {}
    const nextActions = {}
    for (const key of ['signin', 'chest', 'missions', 'grants', 'events', 'shop']) {
      nextActions[key] = config.actions && config.actions[key] != null ? !!config.actions[key] : !!prev[key]
    }
    const prevIds = mockClaimAuto.categoryIds || {}
    const nextIds = {}
    for (const key of ['grants', 'missions', 'events']) {
      const raw = config.categoryIds && Array.isArray(config.categoryIds[key]) ? config.categoryIds[key].map(String) : (prevIds[key] || [])
      nextIds[key] = nextActions[key] ? [...new Set(raw)] : []
    }
    mockClaimAuto = { version: 1, enabled: !!config.enabled, actions: nextActions, categoryIds: nextIds, updatedAt: new Date().toISOString() }
    return { ok: true, data: { config: mockClaimClone(mockClaimAuto), last: mockClaimLast ? mockClaimClone(mockClaimLast) : null } }
  },
  claimAutoRun: async () => {
    const actions = mockClaimActionsFromConfig({ enabled: true, actions: mockClaimAuto.actions })
    if (!actions.length) {
      return { ok: true, data: { ok: true, empty: true, manual: true, tasks: [], succeeded: [], failed: [], counts: { total: 0, succeeded: 0, failed: 0 }, startedAt: Date.now(), finishedAt: Date.now() } }
    }
    const selection = {}
    for (const key of ['grants', 'missions', 'events']) {
      if (mockClaimAuto.actions[key] && mockClaimAuto.categoryIds && Array.isArray(mockClaimAuto.categoryIds[key]) && mockClaimAuto.categoryIds[key].length) {
        selection[key] = mockClaimAuto.categoryIds[key].slice()
      }
    }
    const job = mockClaimEnqueue({ actions, payload: Object.keys(selection).length ? { selection } : {}, source: 'auto-manual', manual: true })
    return { ok: true, data: { ok: true, queued: true, manual: true, job } }
  },
  onClaimAutoResult: (listener) => {
    mockClaimAutoListeners.add(listener)
    return () => mockClaimAutoListeners.delete(listener)
  },
  onNavigate: () => () => {},
  poroStatus: async () => ({    ok: true,
    data: {
      fetchedAt: new Date().toISOString(),
      area: 12,
      areaName: '无畏先锋',
      areaFrom: 'legacy:WT4+fingerprint',
      ambiguous: false,
      credential: { kind: 'wx', verified: true },
      signin: {
        month: 202611,
        signedDates: [1, 2, 3, 7, 9, 10, 11, 12, 13, 14, 15, 23],
        signedToday: true,
        days: 12,
        tiers: [
          { stage: 1, rewards: '猎人赏银×30', unlocked: true, remain: 0, used: 1, expired: false, claimable: false },
          { stage: 3, rewards: '猎人赏银×10', unlocked: true, remain: 0, used: 1, expired: false, claimable: false },
          { stage: 7, rewards: '猎人赏银×10', unlocked: true, remain: 0, used: 1, expired: false, claimable: false },
          { stage: 12, rewards: '猎人赏银×10', unlocked: true, remain: 0, used: 1, expired: false, claimable: false },
          { stage: 15, rewards: '猎人赏银×30', unlocked: false, remain: 1, used: 0, expired: false, claimable: false },
        ],
        initialReward: '猎人赏银×10',
        initialFinished: false,
      },
      chest: { userLeft: 1, claimable: true },
      wallet: { silver: 6875, gold: 115, summonerLevel: 648 },
      shop: {
        items: [
          { goodsId: 427, name: '皮肤碎片-圣诞开心鬼 提莫', desc: '', price: 10, currency: 'silver', limitLeft: 2, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换' },
          { goodsId: 402, name: '蓝色精粹x100', desc: '', price: 100, currency: 'silver', limitLeft: 3, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换' },
          { goodsId: 404, name: '海克斯科技钥匙x1', desc: '', price: 360, currency: 'silver', limitLeft: 2, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换' },
          { goodsId: 428, name: '召唤师图标-魄罗国王', desc: '', price: 1350, currency: 'silver', limitLeft: 1, withinTime: true, plug: '9805', app: '1003', exchangeable: true, reason: '可兑换' },
          { goodsId: 406, name: '紫色宝箱x1', desc: '', price: 300, currency: 'silver', limitLeft: 0, withinTime: true, plug: '9805', app: '1003', exchangeable: false, reason: '已达兑换上限' },
        ],
      },
      exchangeConfig: [{ goodsId: 402, name: '蓝色精粹x100' }],
      warnings: [],
    },
  }),
  poroAction: async (payload) => {
    const type = (payload && payload.type) || 'runAll'
    const dry = !!(payload && payload.dry)
    const mk = (summary, extra = {}) => ({ ok: true, summary, ...extra })
    const byType = {
      signin: [mk('今日已签，跳过（签到是幂等的）')],
      claimTiers: [mk('没有可领取的档位（已领完或未解锁）')],
      chest: dry
        ? [mk('免费宝箱（dry 演练）将要执行：先取 sfileMD5 再提交领取')]
        : [mk('免费宝箱领取请求已被服务端接受；读接口数据延迟暂未反映变化，请在客户端或稍后刷新状态核对', { confirmed: false })],
      exchange: dry
        ? [mk('[dry] 将兑换 蓝色精粹x100 ×3（单价 100赏银）')]
        : [
            mk('蓝色精粹x100：已兑换 1 件（余额逐件核对通过）'),
            mk('蓝色精粹x100：已兑换 1 件后到达上限（服务端：每天限购1次~）', { skip: true }),
          ],
    }
    if (type === 'runAll') {
      return {
        ok: true,
        steps: [...byType.signin, ...byType.claimTiers, ...byType.chest, ...byType.exchange],
        stoppedAt: null,
      }
    }
    return { action: type, ok: true, steps: byType[type] || [mk('完成')] }
  },
  poroConfig: async (payload) => {
    const op = (payload && payload.op) || 'get'
    if (op === 'save') mockPoroConfig = { items: (payload.items || []).map((item) => ({ ...item, quantity: Math.max(1, Number(item.quantity) || 1) })), updatedAt: new Date().toISOString() }
    else if (op === 'clear') mockPoroConfig = { items: [], updatedAt: new Date().toISOString() }
    return { ok: true, data: mockPoroConfig }
  },
  checkUpdate: async () => ({ ok: true, data: { hasUpdate: false, currentVersion: '1.1.106', latest: null, releases: [], skipped: true } }),
  updateState: async () => ({ ok: true, data: { status: 'idle', progress: 0, lastResult: null } }),
  updateDownload: async (version) => ({ ok: true, data: { status: 'ready', version: version || '1.1.106', progress: 100, received: 0, total: 0, stagedPath: 'C:\\mock\\updates\\mock.zip' } }),
  updateCancel: async () => ({ ok: true, data: true }),
  updateApply: async () => ({ ok: true, data: { started: true } }),
  updateOpenLog: async () => ({ ok: true, data: { opened: 'file', path: 'C:\\mock\\update.log' } }),
  updateAckResult: async () => ({ ok: true, data: true }),
  onUpdateState: () => () => {},
  activities: async () => ({
    ok: true,
    data: {
      fetchedAt: Date.now(),
      freeCount: 2,
      lowCount: 1,
      items: [
        { id: 'mock-act-1', name: '示例活动 · 周末免费皮肤体验', desc: 'mock 展示数据：免费活动卡片布局、截止日期与跳转按钮。', category: 'free', begin: '12-01', end: '12-31', daysLeft: 12, url: 'https://example.com' },
        { id: 'mock-act-2', name: '示例活动 · 掌盟签到领皮肤', desc: 'mock 展示数据：每日签到累计领取奖励。', category: 'free', begin: '12-05', end: '01-05', daysLeft: 24, url: 'https://example.com' },
        { id: 'mock-act-3', name: '示例活动 · 低价抽奖宝箱', desc: 'mock 展示数据：低价抽奖活动卡片。', category: 'low', begin: '12-10', end: '12-20', daysLeft: 1, url: 'https://example.com' }
      ]
    }
  }),
  chatPresetsLoad: async () => ({ ok: true, data: mockChatPresets }),
  chatPresetsSave: async (presets) => { mockChatPresets = presets; return { ok: true, data: presets } },
  chatSend: async (lines) => ({ ok: true, data: { sent: lines.length, results: lines.map((line, index) => ({ index, line, status: 'sent', ok: true })) } }),
  chatStop: async () => ({ ok: true, data: true }),
  chatStatusGet: async () => ({ ok: true, data: { connected: true, availability: 'chat', desired: 'chat', options: [
    { key: 'chat', label: '在线' }, { key: 'away', label: '离开' },
    { key: 'offline', label: '离线' }, { key: 'dnd', label: '游戏中' }, { key: 'spectating', label: '观战中' },
  ] } }),
  chatStatusSet: async (availability) => ({ ok: true, data: { connected: true, availability, desired: availability, options: [
    { key: 'chat', label: '在线' }, { key: 'away', label: '离开' },
    { key: 'offline', label: '离线' }, { key: 'dnd', label: '游戏中' }, { key: 'spectating', label: '观战中' },
  ] } }),
  onChatStatus: () => () => {},

  // ---------- M2 战绩（本地对局库） ----------
  matchStatsLoad: async () => ({ ok: true, data: mockLocalStats('normal', 1000) }),
  matchLocal: async ({ mode, count } = {}) => ({ ok: true, data: mockLocalStats(mode || 'normal', count || 1000) }),
  matchTeamSynergy: async ({ puuids = [], mode = 'all', count = 1000 } = {}) => ({
    ok: true,
    data: mockTeamSynergyData(puuids, mode, count),
  }),
  matchGames: async ({ mode, count } = {}) => ({ ok: true, data: mockGameList(mode || 'normal', count || 1000) }),
  matchGameDetail: async ({ gameId } = {}) => {
    const item = MOCK_MATCH_GAMES.find((g) => g.game.gameId === Number(gameId))
    if (!item) return { ok: false, error: '本地库中没有对局 ' + gameId }
    return {
      ok: true,
      data: { source: 'store', generatedAt: new Date().toISOString(), puuid: MOCK_SELF_PUUID, gameId: Number(gameId), game: item.game, participants: item.participants, mock: true },
    }
  },
  // 结算页：自己最近的一局（服务器战绩，不限模式）
  matchSelfRecentGame: async ({ minCreationMs } = {}) => {
    const item = MOCK_MATCH_GAMES.find((g) => Array.isArray(g.participants) && g.participants.some((p) => p.puuid === MOCK_SELF_PUUID)) || MOCK_MATCH_GAMES[0]
    if (!item) return { ok: false, error: '演示数据里没有对局' }
    const self = item.participants.find((p) => p.puuid === MOCK_SELF_PUUID) || null
    return {
      ok: true,
      data: {
        found: true,
        offline: false,
        source: 'sgp-player',
        mock: true,
        requestedAfter: Number(minCreationMs) || 0,
        puuid: MOCK_SELF_PUUID,
        gameId: item.game.gameId,
        game: { ...item.game, win: !!(self && self.win), isSurrender: !!(self && self.isSurrender), selfFound: !!self },
        participants: item.participants,
      },
    }
  },
  matchPlayerStats: async ({ puuid, mode, count } = {}) => ({
    ok: true,
    data: mockLocalStats(mode || 'all', count || 1000, puuid || MOCK_SELF_PUUID),
  }),
  matchPlayerGames: async ({ puuid, mode, count, viewerPuuid } = {}) => ({
    ok: true,
    data: mockGameList(mode || 'all', count || 1000, puuid || MOCK_SELF_PUUID, viewerPuuid || MOCK_SELF_PUUID),
  }),
  matchPlayerGameDetail: async ({ puuid, gameId } = {}) => {
    const item = MOCK_MATCH_GAMES.find((g) => g.game.gameId === Number(gameId))
    if (!item) return { ok: false, error: '没有找到对局 ' + gameId }
    const target = puuid || MOCK_SELF_PUUID
    if (!item.participants.some((p) => p.puuid === target)) {
      return { ok: false, error: '该玩家的公开战绩中没有这局对局' }
    }
    return {
      ok: true,
      data: { source: 'sgp-player', generatedAt: new Date().toISOString(), puuid: target, gameId: Number(gameId), game: item.game, participants: item.participants, mock: true },
    }
  },
  matchPlayerProfile: async ({ puuid } = {}) => ({
    ok: true,
    data: mockPlayerProfile(puuid || MOCK_SELF_PUUID),
  }),
  matchPlayerSummoners: async ({ puuids = [] } = {}) => ({
    ok: true,
    data: { available: true, players: mockPlayerSummoners(puuids) },
  }),
  surrenderVotesLoad: async () => ({ ok: true, data: null }),
  surrenderVotesSave: async ({ record } = {}) => ({ ok: true, data: record || null }),
  banQuery: async ({ qq } = {}) => {
    const text = String(qq || '').trim()
    if (!/^\d{5,12}$/.test(text)) return { ok: false, error: '请输入 5 到 12 位数字的 QQ 号' }
    const status = /[0-9]/.test(text.slice(-1)) ? 'normal' : 'banned'
    return { ok: true, data: { qq: text, provider: '4png', status, statusText: status === 'normal' ? '正常' : '封禁', reason: status === 'normal' ? '' : '模拟封禁数据，仅供参考', banMessage: '', remaining: status === 'normal' ? '' : '10 天', startTime: '', endTime: '', checkedAt: Date.now(), raw: { mock: true } } }
  },
  banQueryBatch: async ({ qqs = [] } = {}) => ({ ok: true, data: { results: qqs.map((qq) => ({ qq: String(qq), provider: '4png', status: 'normal', statusText: '正常', checkedAt: Date.now() })), canceled: false } }),
  banBatchCancel: async () => ({ ok: true, data: true }),
  banFavoritesList: async () => ({ ok: true, data: mockBanFavorites.slice() }),
  banFavoriteAdd: async ({ qq, alias = '', note = '' } = {}) => {
    const text = String(qq || '').trim()
    const existing = mockBanFavorites.find((item) => item.qq === text)
    if (existing) { if (alias) existing.alias = alias; if (note) existing.note = note; return { ok: true, data: existing } }
    const item = { qq: text, alias, note, createdAt: Date.now(), lastStatus: '', lastStatusText: '', lastResult: null, lastCheckedAt: 0 }
    mockBanFavorites = [item, ...mockBanFavorites]
    return { ok: true, data: item }
  },
  banFavoriteRemove: async ({ qq } = {}) => { mockBanFavorites = mockBanFavorites.filter((item) => item.qq !== String(qq || '')); return { ok: true, data: true } },
  banFavoriteUpdate: async ({ qq, patch = {} } = {}) => {
    const item = mockBanFavorites.find((row) => row.qq === String(qq || ''))
    if (!item) return { ok: false, error: '收藏中不存在该 QQ' }
    if (patch.alias != null) item.alias = patch.alias
    if (patch.note != null) item.note = patch.note
    return { ok: true, data: item }
  },
  onBanBatchProgress: () => () => {},
  matchPlayerSearch: async ({ query = '', limit = 30 } = {}) => {
    const q = String(query || '').trim().toLowerCase()
    if (!q) return { ok: true, data: { query, type: 'invalid', results: [] } }
    const seen = new Set()
    const results = []
    for (const game of (typeof MOCK_MATCH_GAMES !== 'undefined' ? MOCK_MATCH_GAMES : [])) {
      for (const p of (game && Array.isArray(game.participants) ? game.participants : [])) {
        if (!p || !p.puuid || seen.has(p.puuid)) continue
        const name = String(p.gameName || '')
        const tag = String(p.tagLine || '')
        const full = `${name}#${tag}`.toLowerCase()
        if (!name.toLowerCase().includes(q) && !full.includes(q) && String(p.puuid).toLowerCase() !== q) continue
        seen.add(p.puuid)
        results.push({ puuid: p.puuid, gameName: name, tagLine: tag, profileIconId: Number(p.profileIconId) || 0, level: Number(p.summonerLevel) || null, privacy: '' })
        if (results.length >= limit) break
      }
      if (results.length >= limit) break
    }
    return { ok: true, data: { query, type: q.includes('#') ? 'exact' : 'fuzzy', results } }
  },
  matchPlayerHistory: async ({ puuid } = {}) => ({
    ok: true,
    data: mockPlayerHistory(puuid),
  }),
  matchAssets: async () => ({ ok: true, data: MOCK_MATCH_ASSETS }),
  matchFriends: async () => ({
    ok: true,
    data: {
      puuid: MOCK_SELF_PUUID,
      fetchedAt: Date.now(),
      source: 'lcu',
      stale: false,
      friends: MOCK_FRIENDS.map((friend, index) => ({
        ...friend,
        summonerId: 90001 + index,
        name: `${friend.gameName}#${friend.tagLine}`,
        availability: index === 0 ? 'online' : 'offline',
        groupName: '我的好友',
        icon: 0
      }))
    }
  }),
  matchLive: async () => ({ ok: true, data: mockLiveGame() }),
  onMatchLiveEvent: () => () => {},
  onMatchAuto: () => () => {},
  matchDuo: async ({ mode, count } = {}) => ({ ok: true, data: mockDuoStats(mode || 'all', count || 50) }),
  matchTeammates: async ({ mode } = {}) => ({ ok: true, data: mockTeammateData(mode || 'normal') }),
  matchTeammatesSync: async ({ mode } = {}) => {
    const data = mockTeammateData(mode || 'normal')
    const progress = mockTeammatesProgressHandler
    if (progress) {
      setTimeout(() => progress({ stage: 'teammates-start', mode: data.mode, total: data.qualifiedCount, skipped: data.qualifiedCount, qualified: data.qualifiedCount }), 80)
      setTimeout(() => progress({ stage: 'teammates-done', mode: data.mode, qualified: data.qualifiedCount, total: 0, skipped: data.qualifiedCount, fetched: 0, failed: 0, mock: true }), 260)
    }
    return { ok: true, data: { mode: data.mode, qualified: data.qualifiedCount, total: 0, skipped: data.qualifiedCount, fetched: 0, failed: 0, results: [], mock: true } }
  },
  onMatchTeammatesProgress: (listener) => {
    mockTeammatesProgressHandler = listener
    return () => { if (mockTeammatesProgressHandler === listener) mockTeammatesProgressHandler = null }
  },
  matchExport: async () => ({ ok: true, data: { outPath: 'C:\\Users\\mock\\Desktop\\LeagueBuddy-战绩导出-mock.json', gameCount: MOCK_MATCH_GAMES.length } }),
  matchReportExport: async () => ({ ok: true, data: { outPath: 'C:\\Users\\mock\\AppData\\LeagueBuddy\\reports\\生涯报告-mock.png', width: 1500, height: 7200 } }),
  matchSync: async ({ count } = {}) => {
    // 模拟四模式增量同步并推送阶段进度
    const added = mockAppendFreshGames(3)
    const perMode = {}
    for (const key of ['normal', 'solo', 'flex', 'aram']) {
      const data = mockLocalStats(key, 1000)
      perMode[key] = { mode: key, file: `mock-${key}.json`, fetched: data.summary.games, added: key === 'solo' ? added.length : 0, updated: 0, stored: data.summary.games, capped: false, exhausted: true, source: 'mock', tagSupported: true, syncedAt: new Date().toISOString() }
    }
    const result = {
      puuid: MOCK_SELF_PUUID,
      serverId: 'MOCK',
      file: '~/.leaguebuddy/mock.json',
      fetched: Object.values(perMode).reduce((sum, item) => sum + item.fetched, 0),
      added: added.length,
      updated: 0,
      stored: Object.values(perMode).reduce((sum, item) => sum + item.stored, 0),
      legacyStored: MOCK_MATCH_GAMES.length,
      modes: perMode,
      errors: [],
      lpSamplesAdded: 2,
      lpAssigned: 2,
      requests: 2,
      raw: 200,
      scanExhausted: true,
      partial: false,
      syncedAt: new Date().toISOString(),
      mock: true
    }
    const progress = mockSyncProgressHandler
    if (progress) {
      setTimeout(() => progress({ stage: 'connect' }), 60)
      setTimeout(() => progress({
        stage: 'scan',
        phase: 'head',
        scanned: 200,
        requests: 1,
        modeCounts: Object.fromEntries(Object.entries(perMode).map(([key, item]) => [key, item.stored])),
      }), 140)
      let delay = 220
      for (const item of Object.values(perMode)) {
        setTimeout(() => progress({ stage: 'mode-start', mode: item.mode }), delay)
        delay += 70
        setTimeout(() => progress({ stage: 'mode-done', ...item }), delay)
        delay += 50
      }
      setTimeout(() => progress({ stage: 'done', ...result }), delay + 40)
      await new Promise((resolve) => setTimeout(resolve, delay + 80))
    }
    return { ok: true, data: result }
  },
  onMatchSyncProgress: (listener) => {
    mockSyncProgressHandler = listener
    return () => { if (mockSyncProgressHandler === listener) mockSyncProgressHandler = null }
  },
  knowledgeMeta: async () => ({ ok: true, data: MOCK_KB_META }),
  knowledgeQuery: async (payload = {}) => ({ ok: true, data: mockKnowledgeQuery(payload) }),
  knowledgeSearch: async (payload = {}) => ({ ok: true, data: mockKnowledgeSearch(payload) }),
  knowledgeSearchEntities: async (payload = {}) => ({ ok: true, data: mockKnowledgeSearchEntities(payload) }),
  knowledgeRoster: async () => ({ ok: true, data: mockKnowledgeRoster() }),
  knowledgeLiveState: async () => ({ ok: true, data: mockKnowledgeState() }),
  knowledgeSetAugments: async (input) => {
    const ids = []
    const list = Array.isArray(input) ? input : [input]
    for (const raw of list) {
      const id = mockKnowledgeResolveId('hextech', raw)
      if (id != null && !ids.includes(id)) ids.push(id)
    }
    mockKnowledgeLive.self.augmentIds = ids
    mockKnowledgeLive.fetchedAt = Date.now()
    mockKnowledgeLive = mockKnowledgeRefreshRules(mockKnowledgeLive)
    const state = JSON.parse(JSON.stringify(mockKnowledgeLive))
    for (const listener of [...mockKnowledgeListeners]) {
      try { listener(state) } catch {}
    }
    return { ok: true, data: { augmentIds: ids, state } }
  },
  onKnowledgeLive: (listener) => {
    if (typeof listener !== 'function') return () => {}
    mockKnowledgeListeners.add(listener)
    return () => { mockKnowledgeListeners.delete(listener) }
  },
}

// ---------- 海克斯大乱斗知识库 mock（结构对齐 electron/live-game-service.js） ----------

const mockKnowledgeListeners = new Set()
const MOCK_KB_CHAMPION_BY_ID = new Map(MOCK_KB_ENTITIES.champions.map((c) => [c.id, c]))
const MOCK_KB_ITEM_BY_ID = new Map(MOCK_KB_ENTITIES.items.map((i) => [i.id, i]))
const MOCK_KB_HEXTECH_BY_ID = new Map(MOCK_KB_ENTITIES.hextech.map((h) => [h.id, h]))

function mockKnowledgeResolveId(kind, raw) {
  if (raw == null || raw === '') return null
  const list = kind === 'champion' ? MOCK_KB_ENTITIES.champions : kind === 'item' ? MOCK_KB_ENTITIES.items : MOCK_KB_ENTITIES.hextech
  if (typeof raw === 'number' || /^\d+$/.test(String(raw).trim())) {
    const id = Number(raw)
    return list.some((e) => e.id === id) ? id : null
  }
  const text = String(raw).trim().toLowerCase()
  const hit = list.find((e) => String(e.name).toLowerCase() === text || (e.aliases || []).some((a) => String(a).toLowerCase() === text))
  return hit ? hit.id : null
}

function mockKnowledgeRoles(payload = {}) {
  if (payload.includeContext) return ['subject', 'object', 'context']
  if (Array.isArray(payload.roles) && payload.roles.length) return payload.roles
  return ['subject', 'object']
}

function mockKnowledgeTypeOf(entity) {
  if (entity.type === 'hextech' || entity.type === 'augment') return 'hextech'
  return entity.type
}

function mockKnowledgeSortFacts(list) {
  return list.slice().sort((a, b) => {
    const countDiff = (b.matched_count || 0) - (a.matched_count || 0)
    if (countDiff) return countDiff
    if (a.upload_date !== b.upload_date) return a.upload_date < b.upload_date ? 1 : -1
    return (a.t_start || 0) - (b.t_start || 0)
  })
}

function mockKnowledgeQuery(payload = {}) {
  const roles = mockKnowledgeRoles(payload)
  const championIds = new Set()
  const itemIds = new Set()
  const augmentIds = new Set()
  const pushIds = (target, raw) => {
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (value == null || value === '') continue
      const id = Number(value)
      if (Number.isFinite(id)) target.add(id)
    }
  }
  pushIds(championIds, payload.championId)
  pushIds(championIds, payload.championIds)
  pushIds(itemIds, payload.itemId)
  pushIds(itemIds, payload.itemIds)
  pushIds(augmentIds, payload.augmentId)
  pushIds(augmentIds, payload.augmentIds)
  for (const item of Array.isArray(payload.entities) ? payload.entities : []) {
    if (!item) continue
    if (item.type === 'champion') pushIds(championIds, item.id)
    else if (item.type === 'item') pushIds(itemIds, item.id)
    else if (item.type === 'hextech' || item.type === 'augment') pushIds(augmentIds, item.id)
  }
  const keySet = new Set([
    ...[...championIds].map((id) => `champion:${id}`),
    ...[...itemIds].map((id) => `item:${id}`),
    ...[...augmentIds].map((id) => `hextech:${id}`),
  ])
  const context = { championIds: [...championIds], augmentIds: [...augmentIds], itemIds: [...itemIds], roles }
  if (!keySet.size) return { context, total: 0, facts: [] }
  const facts = []
  for (const fact of MOCK_KB_FACTS) {
    const matched = (fact.entities || []).filter((e) => roles.includes(e.role) && e.id_key && keySet.has(e.id_key))
    if (!matched.length) continue
    facts.push({
      ...fact,
      matched_count: matched.length,
      matched_entities: matched.map((e) => ({
        type: mockKnowledgeTypeOf(e), riot_id: e.riot_id, id_key: e.id_key, role: e.role,
        name: e.name, canonical_name: e.canonical_name,
      })),
    })
  }
  return { context, total: facts.length, facts: mockKnowledgeSortFacts(facts) }
}

function mockKnowledgeSearchEntities(payload = {}) {
  const query = String(payload.query == null ? '' : payload.query).trim().toLowerCase()
  const type = payload.type === 'augment' ? 'hextech' : (payload.type || 'all')
  const groups = { champion: MOCK_KB_ENTITIES.champions, item: MOCK_KB_ENTITIES.items, hextech: MOCK_KB_ENTITIES.hextech }
  const matches = (entity) => {
    if (!query) return true
    const fields = [entity.name, entity.title, ...(entity.aliases || [])].filter(Boolean)
    return fields.some((text) => String(text).toLowerCase().includes(query))
  }
  const pick = (kind) => groups[kind].filter(matches).map((entity) => ({ ...entity }))
  const champions = (type === 'all' || type === 'champion') ? pick('champion') : []
  const items = (type === 'all' || type === 'item') ? pick('item') : []
  const hextech = (type === 'all' || type === 'hextech') ? pick('hextech') : []
  return {
    query: String(payload.query == null ? '' : payload.query),
    type,
    total: champions.length + items.length + hextech.length,
    counts: { champion: MOCK_KB_ENTITIES.champions.length, item: MOCK_KB_ENTITIES.items.length, hextech: MOCK_KB_ENTITIES.hextech.length },
    roster: [],
    entities: { champions, items, hextech },
  }
}

function mockKnowledgeSearch(payload = {}) {
  const roles = mockKnowledgeRoles(payload)
  const resolveSet = (kind, names, ids) => {
    const set = new Set()
    let used = false
    const pushName = (raw) => {
      if (raw == null || raw === '') return
      used = true
      const id = mockKnowledgeResolveId(kind, raw)
      if (id != null) set.add(id)
    }
    for (const value of Array.isArray(names) ? names : [names]) pushName(value)
    for (const value of Array.isArray(ids) ? ids : [ids]) {
      if (value == null || value === '') continue
      used = true
      const id = Number(value)
      if (Number.isFinite(id)) set.add(id)
    }
    return { used, set }
  }
  const champ = resolveSet('champion', [payload.championName, ...(payload.championNames || [])], [payload.championId, ...(payload.championIds || [])])
  const item = resolveSet('item', [payload.itemName, ...(payload.itemNames || [])], [payload.itemId, ...(payload.itemIds || [])])
  const hex = resolveSet('hextech', [payload.augmentName, payload.hextechName, ...(payload.augmentNames || []), ...(payload.hextechNames || [])], [payload.augmentId, payload.hextechId, ...(payload.augmentIds || []), ...(payload.hextechIds || [])])
  const verdict = payload.verdict ? String(payload.verdict) : ''
  const tokens = String(payload.query == null ? '' : payload.query).trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hasCategoryFilter = champ.used || item.used || hex.used
  const filterKeys = new Set([
    ...[...champ.set].map((id) => `champion:${id}`),
    ...[...item.set].map((id) => `item:${id}`),
    ...[...hex.set].map((id) => `hextech:${id}`),
  ])
  const facts = []
  for (const fact of MOCK_KB_FACTS) {
    if (verdict && fact.verdict !== verdict) continue
    const inRole = (fact.entities || []).filter((e) => roles.includes(e.role))
    const matched = hasCategoryFilter ? inRole.filter((e) => e.id_key && filterKeys.has(e.id_key)) : []
    if (champ.used && !matched.some((e) => e.type === 'champion')) continue
    if (item.used && !matched.some((e) => e.type === 'item')) continue
    if (hex.used && !matched.some((e) => e.type === 'hextech' || e.type === 'augment')) continue
    if (tokens.length) {
      const haystack = [
        fact.claim, fact.detail, fact.numbers, fact.verdict, fact.upload_date,
        ...(fact.entities || []).flatMap((e) => [e.name, e.name_raw, e.canonical_name]),
      ].filter(Boolean).join(' ').toLowerCase()
      if (!tokens.every((token) => haystack.includes(token))) continue
    }
    facts.push({
      ...fact,
      matched_count: matched.length,
      matched_entities: matched.map((e) => ({
        type: mockKnowledgeTypeOf(e), riot_id: e.riot_id, id_key: e.id_key, role: e.role,
        name: e.name, canonical_name: e.canonical_name,
      })),
    })
  }
  const sorted = mockKnowledgeSortFacts(facts)
  const offset = Math.max(0, Number(payload.offset) || 0)
  const limit = Number(payload.limit) > 0 ? Number(payload.limit) : sorted.length
  return {
    query: String(payload.query == null ? '' : payload.query),
    filters: {
      championIds: [...champ.set], itemIds: [...item.set], augmentIds: [...hex.set],
      roles, verdict: verdict || null,
    },
    total: sorted.length,
    offset,
    limit: Number(payload.limit) > 0 ? limit : null,
    facts: sorted.slice(offset, offset + limit),
  }
}

function mockKnowledgeRoster() {
  return { active: false, at: 0, phase: '', queueId: 0, entries: [] }
}

let mockKnowledgeLive = {
  connected: true,
  inGame: true,
  inScope: true,
  fetchedAt: Date.now(),
  game: { mode: 'KIWI', time: 433, mapName: 'Map12', mapNumber: 12 },
  self: {
    summonerName: '测试召唤师#0823',
    championId: 105,
    championName: '菲兹',
    championNameRaw: 'Fizz',
    rawChampionKey: 'game_character_displayname_Fizz',
    level: 9,
    currentGold: 900,
    items: [
      { itemId: 223084, canonical_item_id: 3084, name: '心之钢', count: 1, slot: 0, id_key: 'item:3084' },
    ],
    augmentIds: [1019],
  },
  rules: [],
  ruleCount: 0,
  changes: null,
}

function mockKnowledgeRefreshRules(state) {
  const self = state && state.self
  if (!state || !state.connected || !state.inGame || !state.inScope || !self) {
    return { ...state, rules: [], ruleCount: 0, changes: null }
  }
  const itemIds = (self.items || []).map((item) => Number(item.canonical_item_id || item.itemId)).filter(Number.isFinite)
  const result = mockKnowledgeQuery({
    championId: self.championId || undefined,
    augmentIds: Array.isArray(self.augmentIds) ? self.augmentIds : [],
    itemIds,
  })
  return { ...state, rules: result.facts, ruleCount: result.facts.length }
}

mockKnowledgeLive = mockKnowledgeRefreshRules(mockKnowledgeLive)

function mockKnowledgeState() {
  return JSON.parse(JSON.stringify({ ...mockKnowledgeLive, fetchedAt: Date.now() }))
}

// ---------- M2 战绩 mock 数据集 ----------

const MOCK_SELF_PUUID = 'mock-self-puuid-0001'
let mockSyncProgressHandler = null
let mockTeammatesProgressHandler = null
let mockChatPresets = [
  { id: 'mock-preset-1', text: '稳住，我们能赢！', enabled: true },
  { id: 'mock-preset-2', text: '集合打大龙', enabled: true }
]

let mockSeed = 20261215
function mockRnd() {
  mockSeed = (mockSeed * 1103515245 + 12345) % 2147483648
  return mockSeed / 2147483648
}
function mockInt(min, max) { return min + Math.floor(mockRnd() * (max - min + 1)) }
function mockPick(list) { return list[Math.floor(mockRnd() * list.length)] }
function mockHash(str) {
  let h = 2166136261
  for (let i = 0; i < String(str).length; i += 1) {
    h ^= String(str).charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
const MOCK_PROFILE_ICON_IDS = [
  ...Array.from({ length: 25 }, (_, index) => index + 1),
  ...Array.from({ length: 10 }, (_, index) => index + 501),
  588, 3546, 4568,
]
function mockIconIdFor(puuid) {
  if (puuid === MOCK_SELF_PUUID) return 4568
  return MOCK_PROFILE_ICON_IDS[mockHash(puuid) % MOCK_PROFILE_ICON_IDS.length]
}
function mockLevelFor(puuid) {
  if (puuid === MOCK_SELF_PUUID) return 214
  return 40 + (mockHash(puuid) % 380)
}

const MOCK_PUBLIC_CHAMPION_IDS = new Set([1, 11, 15, 17, 22, 38, 40, 51, 53, 61, 62, 64, 69, 81, 85, 86, 89, 92, 103, 105, 115, 119, 120, 145, 150, 157, 161, 164, 202, 222, 234, 236, 238, 350, 360, 412, 429, 497, 517, 518, 711, 777, 875])
const MOCK_CHAMPION_NAMES = {
  103: '阿狸', 157: '亚索', 99: '拉克丝', 64: '李青', 51: '凯特琳',
  86: '盖伦', 67: '薇恩', 92: '锐雯', 53: '布里茨', 17: '提莫',
  22: '艾希', 412: '锤石', 238: '劫', 145: '卡莎', 498: '霞',
  350: '悠米', 110: '韦鲁斯', 236: '卢锡安',
}
const MOCK_CHAMPION_ALIASES = {
  103: 'Ahri', 157: 'Yasuo', 99: 'Lux', 64: 'LeeSin', 51: 'Caitlyn',
  86: 'Garen', 67: 'Vayne', 92: 'Riven', 53: 'Blitzcrank', 17: 'Teemo',
  22: 'Ashe', 412: 'Thresh', 238: 'Zed', 145: 'KaiSa', 498: 'Xayah',
  350: 'Yuumi', 110: 'Varus', 236: 'Lucian',
  887: 'Gwen', 164: 'Camille', 136: 'AurelionSol', 7: 'Leblanc', 222: 'Jinx',
  54: 'Malphite', 115: 'Ziggs', 84: 'Akali', 875: 'Sett', 163: 'Taliyah',
}
const MOCK_MAIN_CHAMPS = [103, 157, 99, 64, 51]
const MOCK_OFF_CHAMPS = [86, 67, 92, 53, 17, 22, 412, 238, 145, 498, 350, 110, 236]
const MOCK_POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const MOCK_ITEMS = [3006, 3031, 3072, 3153, 6672, 3142, 3157, 3089, 3065, 3020, 3135]
const MOCK_TRINKETS = [3340, 3363, 3364]
const MOCK_AUGMENTS = [
  { id: 7001, name: '伤害强化 · 一级' }, { id: 7002, name: '攻速强化 · 一级' }, { id: 7003, name: '回血强化 · 二级' },
]
const MOCK_FRIENDS = [
  { puuid: 'mock-friend-fox', gameName: '午夜狐狸', tagLine: '5211' },
  { puuid: 'mock-friend-fish', gameName: '峡谷钓鱼佬', tagLine: '6616' },
  { puuid: 'mock-friend-mid', gameName: '中路法王', tagLine: '0817' },
]
const MOCK_STRANGERS = ['暗影猎手', '峡谷冲分怪', '打野不背锅', '辅助只跟ADC', '蓝区小霸王', '补刀鬼才', '一局就下线', '凌晨五点上分', '防御塔爱好者', '泉水指挥官']
const MOCK_WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const MOCK_TIME_BUCKETS = ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00']
const MOCK_MODE_ROWS = [
  { mode: 'CLASSIC', label: '经典' },
  { mode: 'ARAM', label: '大乱斗' },
  { mode: 'CHERRY', label: '斗魂竞技场' },
  { mode: 'URF', label: '无限火力' },
  { mode: 'ONEFORALL', label: '克隆' },
]
// 玩法卡与各屏背景原画用的英雄（编号与真实英雄一致），演示模式下按编号取公开原画
const MOCK_ART_CHAMPIONS = {
  887: '格温', 164: '卡蜜尔', 136: '奥瑞利安·索尔', 7: '乐芙兰', 222: '金克丝',
  54: '墨菲特', 115: '吉格斯', 84: '阿卡丽', 875: '瑟提', 163: '塔莉垭',
}
const MOCK_CHAMPION_TITLES = {
  103: '九尾妖狐', 157: '疾风剑豪', 99: '光辉女郎', 64: '盲僧', 51: '皮城女警', 86: '德玛西亚之力',
  67: '暗夜猎手', 92: '放逐之刃', 53: '蒸汽机器人', 17: '迅捷斥候', 22: '寒冰射手', 412: '魂锁典狱长',
  238: '影流之主', 145: '虚空之女', 498: '逆羽', 350: '魔法猫咪', 110: '惩戒之箭', 236: '圣枪游侠',
  887: '灵罗娃娃', 164: '青钢影', 136: '铸星龙王', 7: '诡术妖姬', 222: '暴走萝莉', 54: '熔岩巨兽',
  115: '爆破鬼才', 84: '离群之刺', 875: '腕豪', 163: '岩雀',
}
// 每个英雄最新发布的皮肤（与 data/skin-release.json 对齐），演示模式背景/卡背固定展示最新皮肤
const MOCK_LATEST_SKINS = {
  7: { id: 7059, name: '至臻 恶魔假日 乐芙兰' },
  17: { id: 17054, name: 'Spirit Blossom Springs' },
  22: { id: 22084, name: '龙马烈焰 艾希' },
  51: { id: 51054, name: '龙马烈焰 凯特琳' },
  53: { id: 53076, name: '铁锈浓浓 布里茨' },
  54: { id: 54048, name: 'Pool Party' },
  64: { id: 64072, name: 'Inkshadow' },
  67: { id: 67067, name: '恶魔诅咒 薇恩' },
  84: { id: 84102, name: 'K/DA 生来惹火 焰火杀缭乱 阿卡丽' },
  86: { id: 86046, name: '暗裔英雄 盖伦' },
  92: { id: 92063, name: 'Primal Ambush' },
  99: { id: 99072, name: '熊猫娃娃 拉克丝' },
  103: { id: 103097, name: 'K/DA 生来惹火 阿狸' },
  110: { id: 110069, name: 'T1 韦鲁斯' },
  115: { id: 115043, name: '龙马烈焰 吉格斯' },
  136: { id: 136038, name: '开天龙神 青花瓷 奥瑞利安 · 索尔' },
  145: { id: 145083, name: 'K/DA 生来惹火 卡莎' },
  157: { id: 157097, name: '2026 全球总决赛 真实伤害 亚索' },
  163: { id: 163024, name: '杜朗传人 塔莉垭' },
  164: { id: 164044, name: '踏雪寻梅 卡蜜尔' },
  222: { id: 222065, name: '海之歌 金克丝' },
  236: { id: 236072, name: '沉溺暗影 卢锡安' },
  238: { id: 238069, name: 'Prestige Spirit Blossom' },
  350: { id: 350070, name: '龙马烈焰 悠米' },
  412: { id: 412059, name: 'Janitor' },
  498: { id: 498057, name: 'Battle Academia' },
  875: { id: 875076, name: '至臻 心之钢 我行我路 瑟提' },
  887: { id: 887048, name: '花仙子 格温' },
}
const D2 = 'https://ddragon.leagueoflegends.com/cdn/15.1.1/img'
const PERK = 'https://ddragon.leagueoflegends.com/cdn/img/perk-images/Styles'

const MOCK_MATCH_ASSETS = {
  fetchedAt: new Date().toISOString(),
  profileIcons: Object.fromEntries(MOCK_PROFILE_ICON_IDS.map((id) => [id, `${D2}/profileicon/${id}.png`])),
  // 多带几个只用于原画的英雄：选模式等页面按固定英雄编号取原画
  champions: Object.fromEntries([...Object.entries(MOCK_CHAMPION_NAMES), ...Object.entries(MOCK_ART_CHAMPIONS)].map(([id, name]) => {
    const num = Number(id)
    const alias = MOCK_CHAMPION_ALIASES[num] || ''
    const latest = MOCK_LATEST_SKINS[num]
    return [num, {
      name,
      title: MOCK_CHAMPION_TITLES[num] || '',
      alias,
      icon: MOCK_PUBLIC_CHAMPION_IDS.has(num) ? `champion-icons/${id}.png` : `https://cdn.communitydragon.org/latest/champion/${id}/square`,
      splash: `https://cdn.communitydragon.org/latest/champion/${id}/splash-art/centered`,
      latestSkin: latest ? { ...latest, splash: ddragonSplash(alias, latest.id) } : null,
    }]
  })),
  perks: {
    8005: { name: '强攻', icon: `${PERK}/7204_Precision/PressTheAttack/PressTheAttack.png` },
    8008: { name: '致命节奏', icon: `${PERK}/7204_Precision/LethalTempo/LethalTempo.png` },
    8010: { name: '征服者', icon: `${PERK}/7204_Precision/Conqueror/Conqueror.png` },
    8021: { name: '相位猛冲', icon: `${PERK}/7202_Sorcery/PhaseRush/PhaseRush.png` },
    8210: { name: '风暴聚集', icon: `${PERK}/7202_Sorcery/GatheringStorm/GatheringStorm.png` },
    8214: { name: '绝对专注', icon: `${PERK}/7202_Sorcery/Transcendence/Transcendence.png` },
  },
  perkStyles: {
    8000: { name: '精密', icon: `${PERK}/7204_Precision/PrecisionIcon.png` },
    8100: { name: '主宰', icon: `${PERK}/7201_Domination/DominationIcon.png` },
    8200: { name: '巫术', icon: `${PERK}/7202_Sorcery/SorceryIcon.png` },
    8400: { name: '坚决', icon: `${PERK}/7208_Resolve/ResolveIcon.png` },
  },
  spells: {
    4: { name: '闪现', icon: `${D2}/spell/SummonerFlash.png` },
    14: { name: '点燃', icon: `${D2}/spell/SummonerDot.png` },
    7: { name: '治疗', icon: `${D2}/spell/SummonerHeal.png` },
    21: { name: '屏障', icon: `${D2}/spell/SummonerBarrier.png` },
    3: { name: '虚弱', icon: `${D2}/spell/SummonerExhaust.png` },
    11: { name: '惩戒', icon: `${D2}/spell/SummonerSmite.png` },
    12: { name: '传送', icon: `${D2}/spell/SummonerTeleport.png` },
    6: { name: '幽灵疾步', icon: `${D2}/spell/SummonerHaste.png` },
    13: { name: '净化', icon: `${D2}/spell/SummonerBoost.png` },
    32: { name: '标记', icon: `${D2}/spell/SummonerSnowball.png` },
  },
  augments: Object.fromEntries(MOCK_AUGMENTS.map((a) => [a.id, { name: a.name, icon: null }])),
  items: Object.fromEntries([3006, 3031, 3072, 3153, 6672, 3142, 3157, 3089, 3065, 3020, 3135, 3340, 3363, 3364].map((id) => [id, {
    name: `装备 ${id}`,
    icon: `https://ddragon.leagueoflegends.com/cdn/15.1.1/img/item/${id}.png`,
  }])),
}

function mockSpellPair(position, gameMode) {
  if (position === 'JUNGLE') return [11, 4]
  if (gameMode === 'ARAM') return [mockPick([7, 21, 3, 32]), 4]
  if (position === 'UTILITY') return [mockPick([14, 3, 7]), 4]
  return [mockPick([14, 7, 21, 12, 6, 13]), 4]
}

function mockItems() {
  const pool = [...MOCK_ITEMS]
  const items = []
  for (let i = 0; i < 6; i++) {
    if (mockRnd() < 0.16) { items.push(null); continue }
    const index = Math.floor(mockRnd() * pool.length)
    items.push(pool.splice(index, 1)[0])
  }
  items.push(mockPick(MOCK_TRINKETS))
  return items
}

function mockParticipant({ puuid, gameName, tagLine, teamId, championId, position, win, cherry, strong }) {
  const kills = strong ? mockInt(6, 16) : mockInt(1, 9)
  const deaths = strong ? mockInt(1, 6) : mockInt(3, 11)
  const assists = mockInt(2, 16)
  const perks = cherry
    ? { statPerks: null, styles: [] }
    : {
      statPerks: { offense: 5008, flex: 5008, defense: 5002 },
      styles: [
        { description: 'primaryStyle', style: mockPick([8000, 8100, 8400]), selections: [mockPick([8005, 8008, 8010]), mockPick([8005, 8008, 8010]), mockPick([8005, 8008, 8010])] },
        { description: 'subStyle', style: 8200, selections: [mockPick([8021, 8210]), mockPick([8214, 8210])] },
      ],
    }
  return {
    puuid,
    participantId: 0,
    gameName,
    tagLine,
    profileIconId: mockIconIdFor(puuid),
    summonerLevel: mockLevelFor(puuid),
    teamId,
    side: teamId === 100 ? 'blue' : teamId === 200 ? 'red' : null,
    playerSubteamId: 0,
    championId,
    position,
    level: mockInt(13, 18),
    kills,
    deaths,
    assists,
    kda: deaths > 0 ? Number(((kills + assists) / deaths).toFixed(2)) : kills + assists,
    killParticipation: Number((0.45 + mockRnd() * 0.4).toFixed(2)),
    cs: mockInt(120, 320),
    goldEarned: mockInt(9000, 20000),
    goldSpent: mockInt(8500, 19000),
    damageDealt: mockInt(12000, 42000),
    damageDealtPhysical: mockInt(4000, 20000),
    damageDealtMagic: mockInt(3000, 20000),
    damageDealtTrue: mockInt(100, 1500),
    damageTaken: mockInt(12000, 32000),
    damageTakenPhysical: mockInt(6000, 18000),
    damageTakenMagic: mockInt(4000, 14000),
    damageTakenTrue: mockInt(200, 2000),
    damageToTowers: mockInt(500, 9000),
    totalHeal: mockInt(200, 4200),
    healAndShield: mockInt(0, 2600),
    ccSeconds: mockInt(10, 90),
    visionScore: mockInt(12, 55),
    items: mockItems(),
    spells: mockSpellPair(position, cherry ? 'CHERRY' : 'CLASSIC'),
    perks,
    augments: cherry ? [MOCK_AUGMENTS[0].id, MOCK_AUGMENTS[1].id, MOCK_AUGMENTS[2].id].slice(0, mockInt(2, 3)) : [],
    doubleKills: mockRnd() < 0.18 ? 1 : 0,
    tripleKills: mockRnd() < 0.06 ? 1 : 0,
    quadraKills: 0,
    pentaKills: 0,
    soloKills: mockInt(0, 4),
    isSurrender: false,
    remake: false,
    abort: false,
    result: win ? 'win' : 'loss',
    win: win === true,
  }
}

function mockBuildGame(index, options = {}) {
  const cherry = options.cherry === true
  const ranked = options.ranked === true
  const creation = options.creation ?? (Date.now() - (index + 1) * 36e5 * mockInt(6, 14))
  const gameMode = cherry ? 'CHERRY' : options.aram ? 'ARAM' : options.urf ? 'URF' : options.oneforall ? 'ONEFORALL' : 'CLASSIC'
  const queueId = cherry ? 1700 : options.aram ? 450 : options.urf ? 900 : options.oneforall ? 1020 : options.flex ? 440 : ranked ? 420 : 430
  const win = mockRnd() < (options.forceWin ?? 0.52)
  const myChampion = mockRnd() < 0.62 ? mockPick(MOCK_MAIN_CHAMPS) : mockPick(MOCK_OFF_CHAMPS)
  const myPosition = gameMode === 'ARAM' ? null : mockPick(MOCK_POSITIONS)
  const self = mockParticipant({
    puuid: MOCK_SELF_PUUID,
    gameName: '测试召唤师',
    tagLine: '0823',
    teamId: 100,
    championId: myChampion,
    position: myPosition,
    win,
    cherry,
    strong: win,
  })
  const friend = options.friend || (mockRnd() < 0.42 ? mockPick(MOCK_FRIENDS) : null)
  const participants = [self]
  let seq = 1
  for (const p of participants) p.participantId = seq++
  // 我方队友：朋友（若有）+ 路人
  const allyCount = cherry ? 1 : 4
  for (let i = 0; i < allyCount; i++) {
    const isFriend = !cherry && i === 0 && friend
    participants.push(mockParticipant({
      puuid: isFriend ? friend.puuid : `mock-stranger-${index}-a${i}`,
      gameName: isFriend ? friend.gameName : mockPick(MOCK_STRANGERS),
      tagLine: isFriend ? friend.tagLine : String(mockInt(1000, 9999)),
      teamId: 100,
      championId: mockPick(MOCK_OFF_CHAMPS),
      position: gameMode === 'ARAM' ? null : MOCK_POSITIONS[(MOCK_POSITIONS.indexOf(myPosition) + i + 1) % 5],
      win,
      cherry,
      strong: win,
    }))
    participants[participants.length - 1].participantId = seq++
  }
  // 敌方
  const enemyCount = cherry ? 1 : 5
  for (let i = 0; i < enemyCount; i++) {
    participants.push(mockParticipant({
      puuid: `mock-stranger-${index}-e${i}`,
      gameName: mockPick(MOCK_STRANGERS),
      tagLine: String(mockInt(1000, 9999)),
      teamId: 200,
      championId: mockPick(MOCK_OFF_CHAMPS),
      position: gameMode === 'ARAM' ? null : MOCK_POSITIONS[i % 5],
      win: !win,
      cherry,
      strong: !win,
    }))
    participants[participants.length - 1].participantId = seq++
  }
  const durationSec = cherry ? mockInt(420, 900) : mockInt(1080, 2400)
  let lpBefore = null
  let lpAfter = null
  if (ranked) {
    lpBefore = mockInt(20, 120)
    lpAfter = win ? lpBefore + mockInt(11, 19) : Math.max(0, lpBefore - mockInt(11, 19))
  }
  const game = {
    gameId: 8_800_000_000 + index,
    queueId,
    gameMode,
    gameType: 'MATCHED_GAME',
    mapId: cherry ? 30 : 11,
    gameVersion: '16.1.1',
    creation,
    durationSec,
    endOfGameResult: 'GameComplete',
    mutators: null,
    isCherrySubteam: cherry,
    isRanked: ranked,
    kind: options.pve ? 'pve' : 'matched',
    selfLp: ranked ? { lpBefore, lpAfter, lpDelta: lpAfter - lpBefore, estimated: true } : null,
  }
  return { game, participants }
}

const MOCK_MATCH_GAMES = (() => {
  const games = []
  let index = 0
  const plan = [
    ...Array.from({ length: 14 }, () => ({ ranked: true })),
    ...Array.from({ length: 10 }, () => ({})),
    ...Array.from({ length: 8 }, () => ({ aram: true })),
    ...Array.from({ length: 4 }, () => ({ urf: true })),
    ...Array.from({ length: 6 }, () => ({ cherry: true })),
    ...Array.from({ length: 2 }, () => ({ oneforall: true })),
    ...Array.from({ length: 3 }, () => ({ pve: true })),
    ...Array.from({ length: 2 }, () => ({ pve: true, custom: true })),
  ]
  for (const spec of plan) {
    if (spec.custom) spec.pve = false
    const item = mockBuildGame(index, spec)
    if (spec.custom) {
      item.game.gameType = 'CUSTOM_GAME'
      item.game.kind = 'other'
    }
    games.push(item)
    index += 1
  }
  // 四个常玩模式补齐确定性的同队样本（仅 mock 展示用）：每个模式约 10 场，三位示例队友轮流出现
  const modeSpecs = [
    { ranked: true, tag: 'solo' },
    { tag: 'normal' },
    { aram: true, tag: 'aram' },
    { flex: true, tag: 'flex' }
  ]
  for (const spec of modeSpecs) {
    for (let i = 0; i < 18; i += 1) {
      const friend = MOCK_FRIENDS[i % MOCK_FRIENDS.length]
      const item = mockBuildGame(index, { ...spec, friend, forceWin: i % 3 !== 0 })
      games.push(item)
      index += 1
    }
  }
  // 朋友自己的对局（我不在场）——供 M3 内鬼口径的单排统计
  for (const friend of MOCK_FRIENDS) {
    for (let i = 0; i < 4; i++) {
      const item = mockBuildGame(index, { ranked: mockRnd() < 0.5 })
      item.participants = item.participants.filter((p) => p.puuid !== MOCK_SELF_PUUID)
      // 朋友替换进队伍
      const first = item.participants[0]
      Object.assign(first, { puuid: friend.puuid, gameName: friend.gameName, tagLine: friend.tagLine })
      games.push(item)
      index += 1
    }
  }
  return games
})()

function mockAppendFreshGames(n) {
  const added = []
  for (let i = 0; i < n; i++) {
    const item = mockBuildGame(Date.now() + i, { ranked: true, creation: Date.now() - i * 6e4, forceWin: true })
    MOCK_MATCH_GAMES.unshift(item)
    added.push(item.game.gameId)
  }
  return added
}

function mockModeOf(mode) {
  return String(mode || 'all').toLowerCase()
}

function mockModeMatches(mode, game) {
  const value = mockModeOf(mode)
  if (value === 'all') return game.kind === 'matched' && ['solo', 'flex', 'normal', 'aram'].some((key) => mockModeMatches(key, game))
  if (value === 'classic') return game.gameMode === 'CLASSIC' && game.kind === 'matched'
  if (value === 'ranked') return game.gameMode === 'CLASSIC' && game.isRanked
  if (value === 'solo') return game.queueId === 420
  if (value === 'flex') return game.queueId === 440
  if (value === 'normal') return game.queueId === 430 || game.queueId === 480
  if (value === 'aram') return ['ARAM', 'KIWI', 'KIWI_JADE'].includes(game.gameMode) || game.queueId === 450
  const byMode = { cherry: 'CHERRY', urf: 'URF', oneforall: 'ONEFORALL', ultbook: 'ULTBOOK' }
  return game.gameMode === byMode[value]
}

function mockValidGames(mode, count, subjectPuuid = MOCK_SELF_PUUID) {
  const sorted = [...MOCK_MATCH_GAMES].sort((a, b) => b.game.creation - a.game.creation)
  const excluded = { pve: 0, nonMatched: 0, remake: 0, abort: 0, queue: 0, mode: 0, missingSelf: 0 }
  const rows = []
  for (const item of sorted) {
    const self = item.participants.find((p) => p.puuid === subjectPuuid)
    if (!self) { excluded.missingSelf += 1; continue }
    if (item.game.kind === 'pve') { excluded.pve += 1; continue }
    if (item.game.kind !== 'matched') { excluded.nonMatched += 1; continue }
    if (self.remake || self.abort) { excluded.remake += 1; continue }
    if (!mockModeMatches(mode, item.game)) { excluded.mode += 1; continue }
    rows.push({ item, self })
    if (rows.length >= (count || 300)) break
  }
  return { rows, excluded, total: sorted.length }
}

function mockDamageShare(item, self) {
  const sameTeam = (p) => p.teamId === self.teamId
  const teamDamage = item.participants.filter(sameTeam).reduce((sum, p) => sum + (Number(p.damageDealt) || 0), 0)
  return teamDamage > 0 ? Number(((Number(self.damageDealt) || 0) / teamDamage).toFixed(4)) : 0
}

function mockTagsFor(item, self) {
  const tags = []
  if (self.kills >= 10) tags.push({ label: '★ 击杀高光', content: `${self.kills} 次击杀`, color: '#8a6d3b' })
  if (self.deaths === 0) tags.push({ label: '零阵亡', content: '本局 0 次阵亡', color: '#2f6f66' })
  if ((self.kda || 0) >= 4) tags.push({ label: 'KDA 4+', content: `KDA ${self.kda}`, color: '#4b5d8a' })
  if (self.pentaKills > 0) tags.push({ label: '五杀', content: '本局拿到五杀', color: '#8a4b6d' })
  if (!tags.length && self.win) tags.push({ label: '胜利', content: '本局获胜', color: '#2f6f66' })
  return tags
}

function mockWindow(rows, mode, limit = 1000, source = 'mock') {
  const creations = rows.map(({ item }) => item.game.creation).filter(Number.isFinite)
  return {
    mode,
    count: rows.length,
    limit,
    requested: limit,
    start: creations.length ? Math.min(...creations) : null,
    end: creations.length ? Math.max(...creations) : null,
    syncedAt: Date.now(),
    source,
    capped: rows.length >= limit,
    exhausted: true,
    partial: false,
    tagSupported: true
  }
}

function mockModeOverview(subjectPuuid = MOCK_SELF_PUUID) {
  const overview = {}
  for (const key of ['normal', 'solo', 'flex', 'aram']) {
    const { rows } = mockValidGames(key, 1000, subjectPuuid)
    const wins = rows.filter(({ self }) => self.win).length
    overview[key] = {
      mode: key,
      games: rows.length,
      wins,
      losses: rows.length - wins,
      winRate: rows.length ? wins / rows.length : 0,
      window: mockWindow(rows, key, 1000, subjectPuuid === MOCK_SELF_PUUID ? 'mock' : 'sgp-player')
    }
  }
  return overview
}

const MOCK_POSITION_LABELS = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }

function mockOverview(rows, limit = 50) {
  const list = rows.slice(0, Math.max(1, Number(limit) || 20))
  const games = list.length
  const wins = list.filter(({ self }) => self.win).length
  let kills = 0
  let deaths = 0
  let assists = 0
  let kp = 0
  let dmgShare = 0
  let takenShare = 0
  let goldShare = 0
  let csPerMin = 0
  const positions = new Map()
  for (const { item, self } of list) {
    kills += Number(self.kills) || 0
    deaths += Number(self.deaths) || 0
    assists += Number(self.assists) || 0
    kp += Number(self.killParticipation) || 0
    const team = item.participants.filter((p) => p.teamId === self.teamId)
    const sum = (key) => team.reduce((total, p) => total + (Number(p[key]) || 0), 0)
    const teamDamage = sum('damageDealt')
    const teamTaken = sum('damageTaken')
    const teamGold = sum('goldEarned')
    dmgShare += teamDamage > 0 ? (Number(self.damageDealt) || 0) / teamDamage : 0
    takenShare += teamTaken > 0 ? (Number(self.damageTaken) || 0) / teamTaken : 0
    goldShare += teamGold > 0 ? (Number(self.goldEarned) || 0) / teamGold : 0
    csPerMin += (Number(self.cs) || 0) / Math.max(1, (Number(item.game.durationSec) || 0) / 60)
    if (self.position) positions.set(self.position, (positions.get(self.position) || 0) + 1)
  }
  const winRate = games ? wins / games : 0
  const avgKda = (kills + assists) / Math.max(1, deaths)
  const avgKp = games ? kp / games : 0
  const avgDamageShare = games ? dmgShare / games : 0
  const avgTakenShare = games ? takenShare / games : 0
  const avgGoldShare = games ? goldShare / games : 0
  const avgCsPerMin = games ? csPerMin / games : 0
  const mainPosition = [...positions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
  const akariScore = games
    ? Math.min(9.5, 1.2 + winRate * 3 + Math.min(1.6, avgKda / 4) + avgKp * 1.4 + avgDamageShare * 5 + avgCsPerMin * 0.12)
    : 0
  return {
    games,
    wins,
    losses: games - wins,
    winRate,
    avgKda,
    avgKp,
    avgDamageShare,
    avgTakenShare,
    avgGoldShare,
    avgCsPerMin,
    mainPosition,
    mainPositionLabel: MOCK_POSITION_LABELS[mainPosition] || '',
    akariScore,
    limit: Math.max(1, Number(limit) || 20),
  }
}

function mockCompactRecentGame(item, self) {
  return {
    gameId: item.game.gameId,
    creation: item.game.creation,
    durationSec: item.game.durationSec,
    queueId: item.game.queueId,
    gameMode: item.game.gameMode,
    mapId: item.game.mapId,
    championId: self.championId,
    position: self.position || '',
    side: self.side || '',
    kills: self.kills,
    deaths: self.deaths,
    assists: self.assists,
    kda: self.kda,
    killParticipation: self.killParticipation,
    damageShare: Math.round(mockDamageShare(item, self) * 100),
    cs: self.cs,
    goldEarned: self.goldEarned,
    damageDealt: self.damageDealt,
    items: self.items || [],
    spells: self.spells || [],
    perks: self.perks || null,
    augments: self.augments || [],
    result: self.result,
    isSurrender: self.isSurrender === true,
    win: self.win === true,
    isCherrySubteam: item.game.isCherrySubteam === true,
    selfLp: item.game.selfLp || null,
    visionScore: self.visionScore ?? null,
    soloKills: self.soloKills ?? null,
  }
}

function mockLocalStats(mode, count, subjectPuuid = MOCK_SELF_PUUID) {
  const requested = count || 1000
  const key = mode === 'all' || ['normal', 'solo', 'flex', 'aram'].includes(mode) ? mode : 'normal'
  const { rows, excluded, total } = mockValidGames(key, requested, subjectPuuid)
  const isOther = subjectPuuid !== MOCK_SELF_PUUID
  const wins = rows.filter(({ self }) => self.win).length
  const games = rows.length
  const byMode = new Map()
  const byChampion = new Map()
  const teammates = new Map()
  let lpSum = 0
  let lpKnown = 0
  let kills = 0
  let deaths = 0
  let assists = 0
  let kpSum = 0
  let kpKnown = 0
  let damageShareSum = 0
  let damageShareKnown = 0
  const lanes = new Map()
  for (const { item, self } of rows) {
    const row = byMode.get(item.game.gameMode) || { mode: item.game.gameMode, label: (MOCK_MODE_ROWS.find((m) => m.mode === item.game.gameMode) || {}).label || item.game.gameMode, games: 0, wins: 0, losses: 0, winRate: 0 }
    row.games += 1
    if (self.win) row.wins += 1
    row.losses = row.games - row.wins
    row.winRate = row.wins / row.games
    byMode.set(item.game.gameMode, row)
    const champ = byChampion.get(self.championId) || { championId: self.championId, games: 0, wins: 0, losses: 0, kills: 0, deaths: 0, assists: 0 }
    champ.games += 1
    if (self.win) champ.wins += 1
    champ.kills += self.kills
    champ.deaths += self.deaths
    champ.assists += self.assists
    byChampion.set(self.championId, champ)
    if (item.game.selfLp && Number.isFinite(item.game.selfLp.lpDelta)) {
      lpSum += item.game.selfLp.lpDelta
      lpKnown += 1
    }
    kills += Number(self.kills) || 0
    deaths += Number(self.deaths) || 0
    assists += Number(self.assists) || 0
    if (self.killParticipation != null) { kpSum += Number(self.killParticipation) || 0; kpKnown += 1 }
    damageShareSum += mockDamageShare(item, self)
    damageShareKnown += 1
    if (self.position) {
      const lane = lanes.get(self.position) || { position: self.position, games: 0, wins: 0, losses: 0, winRate: 0 }
      lane.games += 1
      if (self.win) lane.wins += 1
      lane.losses = lane.games - lane.wins
      lane.winRate = lane.wins / lane.games
      lanes.set(self.position, lane)
    }
    for (const p of item.participants) {
      if (p.puuid === subjectPuuid || p.teamId !== self.teamId || item.game.isCherrySubteam) continue
      const t = teammates.get(p.puuid) || { puuid: p.puuid, gameName: p.gameName, tagLine: p.tagLine, games: 0, wins: 0, losses: 0 }
      t.games += 1
      if (self.win) t.wins += 1
      t.losses = t.games - t.wins
      teammates.set(p.puuid, t)
    }
  }
  const timeGrid = mockTimeGrid(rows.map(({ item, self }) => ({ creation: item.game.creation, win: self.win })))
  const eligibleCell = timeGrid.cells.filter((cell) => cell.games >= 5).sort((a, b) => b.winRate - a.winRate)[0]
  const modeOverview = mockModeOverview(subjectPuuid)
  const modeOrder = ['normal', 'solo', 'flex', 'aram'].sort((a, b) => (modeOverview[b].games - modeOverview[a].games) || (['normal', 'solo', 'flex', 'aram'].indexOf(a) - ['normal', 'solo', 'flex', 'aram'].indexOf(b)))
  return {
    source: isOther ? 'mock-sgp-player' : 'mock-mode-store',
    generatedAt: new Date().toISOString(),
    puuid: subjectPuuid,
    serverId: 'MOCK',
    mode: key,
    modeLabel: { all: '全部', normal: '匹配', solo: '单排/双排', flex: '灵活组排', aram: '大乱斗' }[key] || key,
    queue: null,
    minimumSample: 5,
    mock: true,
    isOther,
    cached: false,
    modeOrder,
    modeOverview,
    overview: mockOverview(rows, requested),
    window: mockWindow(rows, key, requested, isOther ? 'sgp-player' : 'mock'),
    summary: {
      requestedCount: requested,
      storedCount: total,
      filteredCount: games,
      games,
      wins,
      losses: games - wins,
      winRate: games ? wins / games : 0,
      lpDeltaSum: lpKnown ? lpSum : null,
      lpKnown,
      kills,
      deaths,
      assists,
      kda: deaths > 0 ? (kills + assists) / deaths : kills + assists,
      killParticipation: kpKnown ? kpSum / kpKnown : null,
      damageShare: damageShareKnown ? damageShareSum / damageShareKnown : null
    },
    modes: [...byMode.values()].sort((a, b) => b.games - a.games),
    champions: [...byChampion.values()].map((row) => ({
      ...row,
      winRate: row.games ? row.wins / row.games : 0,
      kda: row.deaths > 0 ? Number(((row.kills + row.assists) / row.deaths).toFixed(2)) : row.kills + row.assists,
    })).sort((a, b) => b.games - a.games),
    timeGrid,
    recommendation: eligibleCell
      ? { eligible: true, weekdayLabel: eligibleCell.weekdayLabel, timeLabel: eligibleCell.timeLabel, winRate: eligibleCell.winRate, games: eligibleCell.games, wins: eligibleCell.wins, losses: eligibleCell.losses }
      : { eligible: false },
    teammates: [...teammates.values()].map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : 0, minimumSample: 5, sampleSufficient: row.games >= 5 })),
    recentGames: rows.slice(0, 50).map(({ item, self }) => mockCompactRecentGame(item, self)),
    recentGamesAll: key === 'all'
      ? rows.slice(0, 50).map(({ item, self }) => mockCompactRecentGame(item, self))
      : mockValidGames('all', 50, subjectPuuid).rows.slice(0, 50).map(({ item, self }) => mockCompactRecentGame(item, self)),
    lanes: [...lanes.values()].sort((a, b) => b.games - a.games),
    excluded,
  }
}

function mockTeamSynergyData(puuids, mode = 'all', count = 1000) {
  const selfPuuid = MOCK_SELF_PUUID
  const members = []
  const seen = new Set()
  for (const value of [selfPuuid, ...(Array.isArray(puuids) ? puuids : [])]) {
    const puuid = String(value || '')
    if (!puuid || seen.has(puuid)) continue
    seen.add(puuid)
    members.push(puuid)
  }
  const emptyBucket = () => ({ games: 0, wins: 0, losses: 0, winRate: null })
  const result = {
    selfPuuid,
    memberPuuids: members,
    memberCount: members.length,
    selfGames: 0,
    selfWins: 0,
    selfWinRate: null,
    togetherGames: 0,
    togetherWins: 0,
    togetherWinRate: null,
    fullTeam: emptyBucket(),
    bySize: {},
    pairs: [],
    recentTogether: [],
    names: {},
  }
  if (!members.length) return result
  const memberSet = new Set(members)
  const pairMap = new Map()
  const addPair = (a, b, win) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    const row = pairMap.get(key) || { key, a: a < b ? a : b, b: a < b ? b : a, games: 0, wins: 0 }
    row.games += 1
    if (win) row.wins += 1
    pairMap.set(key, row)
  }
  const { rows } = mockValidGames(mode || 'all', count || 1000, selfPuuid)
  for (const { item, self } of rows) {
    result.selfGames += 1
    if (self.win === true) result.selfWins += 1
    for (const p of item.participants) {
      if (p && memberSet.has(p.puuid) && p.gameName) result.names[p.puuid] = p.tagLine ? `${p.gameName}#${p.tagLine}` : p.gameName
    }
    const mates = item.participants.filter((p) => p && p.puuid !== selfPuuid && memberSet.has(p.puuid) && p.teamId === self.teamId)
    if (!mates.length) continue
    const win = self.win === true
    const lineup = [self, ...mates]
    result.togetherGames += 1
    if (win) result.togetherWins += 1
    const size = lineup.length
    const bucket = result.bySize[size] || emptyBucket()
    bucket.games += 1
    result.bySize[size] = bucket
    if (win) bucket.wins += 1
    if (size === 5) {
      result.fullTeam.games += 1
      if (win) result.fullTeam.wins += 1
    }
    for (let i = 0; i < lineup.length; i += 1) {
      for (let j = i + 1; j < lineup.length; j += 1) addPair(lineup[i].puuid, lineup[j].puuid, win)
    }
    if (result.recentTogether.length < 8) {
      result.recentTogether.push({
        gameId: item.game.gameId,
        creation: item.game.creation,
        queueId: item.game.queueId,
        gameMode: item.game.gameMode,
        durationSec: item.game.durationSec,
        win,
        members: lineup.map((p) => ({
          puuid: p.puuid,
          name: result.names[p.puuid] || p.puuid,
          championId: Number(p.championId) || 0,
          position: p.position || '',
          kills: Number(p.kills) || 0,
          deaths: Number(p.deaths) || 0,
          assists: Number(p.assists) || 0,
        })),
      })
    }
  }
  result.selfWinRate = result.selfGames ? result.selfWins / result.selfGames : null
  result.togetherWinRate = result.togetherGames ? result.togetherWins / result.togetherGames : null
  const finish = (bucket) => {
    bucket.losses = bucket.games - bucket.wins
    bucket.winRate = bucket.games ? bucket.wins / bucket.games : null
    return bucket
  }
  finish(result.fullTeam)
  for (const key of Object.keys(result.bySize)) finish(result.bySize[key])
  result.pairs = [...pairMap.values()]
    .map((row) => ({
      a: row.a,
      b: row.b,
      aName: result.names[row.a] || row.a,
      bName: result.names[row.b] || row.b,
      games: row.games,
      wins: row.wins,
      winRate: row.games ? row.wins / row.games : null,
    }))
    .sort((a, b) => b.games - a.games || (b.winRate || 0) - (a.winRate || 0) || String(a.a).localeCompare(String(b.a)))
    .slice(0, 10)
  return result
}

const mockIngamePartyListeners = new Set()

function mockIngamePartyData() {
  const state = mockClientCache || null
  const ally = {}
  const enemy = {}
  let queueId = 0
  if (state) {
    queueId = Number(state.champSelect && state.champSelect.queueId) || Number(state.lobby && state.lobby.queueId) || 0
    const team = state.champSelect && Array.isArray(state.champSelect.myTeam) ? state.champSelect.myTeam : null
    if (team) {
      const allyPuuids = [...new Set(team.map((m) => m && m.puuid).filter(Boolean))]
      const roomMembers = new Set((state.lobby && Array.isArray(state.lobby.members) ? state.lobby.members : []).map((m) => m && m.puuid).filter(Boolean))
      const partyMembers = allyPuuids.filter((puuid) => roomMembers.has(puuid))
      if (partyMembers.length >= 2) {
        for (const puuid of partyMembers) ally[puuid] = { id: 1, kind: 'party', size: partyMembers.length }
      }
      const rest = allyPuuids.filter((puuid) => !partyMembers.includes(puuid))
      if (rest.length >= 2) {
        for (const puuid of rest.slice(0, 2)) ally[puuid] = { id: 2, kind: 'inferred', size: 2 }
      }
    }
  }
  if (!Object.keys(ally).length && state && (state.phase === 'InProgress' || state.stage === 'ingame')) {
    const allyPuuids = [MOCK_SELF_PUUID, 'mock-live-player-1', 'mock-live-player-2', 'mock-live-player-3', 'mock-live-player-4']
    for (const puuid of allyPuuids.slice(0, 3)) ally[puuid] = { id: 1, kind: 'party', size: 3 }
    for (const puuid of allyPuuids.slice(3, 5)) ally[puuid] = { id: 2, kind: 'inferred', size: 2 }
    const enemyPuuids = ['mock-live-player-5', 'mock-live-player-6', 'mock-live-player-7', 'mock-live-player-8', 'mock-live-player-9']
    for (const puuid of enemyPuuids.slice(0, 3)) enemy[puuid] = { id: 3, kind: 'inferred', size: 3 }
    for (const puuid of enemyPuuids.slice(3, 5)) enemy[puuid] = { id: 4, kind: 'inferred', size: 2 }
  }
  return { queueId, ally, enemy }
}

function mockTimeGrid(records) {
  const cells = []
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let bucket = 0; bucket < 4; bucket++) {
      cells.push({ weekday, bucket, timeBucket: bucket, weekdayLabel: MOCK_WEEKDAYS[weekday], timeLabel: MOCK_TIME_BUCKETS[bucket], games: 0, wins: 0, losses: 0, winRate: 0 })
    }
  }
  for (const record of records) {
    const date = new Date(record.creation)
    const weekday = (date.getDay() + 6) % 7
    const hour = date.getHours()
    const bucket = hour < 6 ? 0 : hour < 12 ? 1 : hour < 18 ? 2 : 3
    const cell = cells.find((c) => c.weekday === weekday && c.timeBucket === bucket)
    if (!cell) continue
    cell.games += 1
    if (record.win) cell.wins += 1
    cell.losses = cell.games - cell.wins
    cell.winRate = cell.games ? cell.wins / cell.games : 0
  }
  return {
    timeZone: 'Asia/Shanghai',
    weekdays: MOCK_WEEKDAYS.map((label, index) => ({ index, label })),
    timeBuckets: MOCK_TIME_BUCKETS.map((label, index) => ({ index, label })),
    cells,
  }
}

function mockGameList(mode, count, subjectPuuid = MOCK_SELF_PUUID, viewerPuuid = MOCK_SELF_PUUID) {
  const requested = count || 1000
  const key = mode === 'all' || ['normal', 'solo', 'flex', 'aram'].includes(mode) ? mode : 'normal'
  const { rows, excluded, total } = mockValidGames(key, requested, subjectPuuid)
  const isOther = subjectPuuid !== MOCK_SELF_PUUID
  const windowInfo = mockWindow(rows, key, requested, isOther ? 'sgp-player' : 'mock')
  return {
    source: isOther ? 'mock-sgp-player' : 'mock-mode-store',
    generatedAt: new Date().toISOString(),
    puuid: subjectPuuid,
    serverId: 'MOCK',
    mode: key,
    queue: null,
    mock: true,
    requestedCount: requested,
    storedCount: total,
    filteredTotal: rows.length,
    window: windowInfo,
    excluded,
    games: rows.map(({ item, self }) => ({
      gameId: item.game.gameId,
      creation: item.game.creation,
      durationSec: item.game.durationSec,
      queueId: item.game.queueId,
      gameMode: item.game.gameMode,
      mapId: item.game.mapId,
      kind: item.game.kind,
      isRanked: item.game.isRanked,
      isCherrySubteam: item.game.isCherrySubteam,
      selfLp: item.game.selfLp,
      championId: self.championId,
      position: self.position,
      side: self.side,
      kills: self.kills,
      deaths: self.deaths,
      assists: self.assists,
      kda: self.kda,
      killParticipation: self.killParticipation,
      damageShare: Math.round(mockDamageShare(item, self) * 100),
      visionScore: self.visionScore ?? null,
      soloKills: self.soloKills ?? null,
      tags: mockTagsFor(item, self),
      cs: self.cs,
      goldEarned: self.goldEarned,
      damageDealt: self.damageDealt,
      items: self.items || [],
      spells: self.spells || [],
      perks: self.perks || null,
      augments: self.augments || [],
      result: self.result,
      isSurrender: self.isSurrender === true,
      win: self.win === true,
      players: item.participants.map((p) => ({
        puuid: p.puuid,
        gameName: p.gameName || '',
        tagLine: p.tagLine || '',
        profileIconId: p.profileIconId || mockIconIdFor(p.puuid),
        championId: p.championId,
        teamId: p.teamId,
        playerSubteamId: p.playerSubteamId ?? 0,
        kills: Number(p.kills) || 0,
        deaths: Number(p.deaths) || 0,
        assists: Number(p.assists) || 0,
        damageDealt: Number(p.damageDealt) || 0,
        damageTaken: Number(p.damageTaken) || 0,
        isSelf: p.puuid === viewerPuuid,
        isSubject: p.puuid === subjectPuuid
      }))
    })),
  }
}

function mockSummonerInfo(puuid) {
  if (puuid === MOCK_SELF_PUUID) {
    return { puuid, gameName: '测试召唤师', tagLine: '0823', level: 214, profileIconId: 4568 }
  }
  for (const item of MOCK_MATCH_GAMES) {
    const hit = item.participants.find((p) => p.puuid === puuid)
    if (hit) {
      return {
        puuid,
        gameName: hit.gameName || '未知玩家',
        tagLine: hit.tagLine || '0001',
        level: mockLevelFor(puuid),
        profileIconId: hit.profileIconId || mockIconIdFor(puuid),
      }
    }
  }
  return null
}

function mockPlayerSummoners(puuids) {
  const players = {}
  for (const puuid of puuids || []) {
    const info = mockSummonerInfo(puuid)
    if (!info) continue
    players[puuid] = {
      puuid,
      gameName: info.gameName,
      tagLine: info.tagLine,
      level: info.level,
      profileIconId: info.profileIconId,
    }
  }
  return players
}

const MOCK_TIER_LABELS = {
  IRON: '黑铁', BRONZE: '青铜', SILVER: '白银', GOLD: '黄金',
  PLATINUM: '铂金', EMERALD: '翡翠', DIAMOND: '钻石', MASTER: '大师', GRANDMASTER: '宗师', CHALLENGER: '王者',
}

function mockRankedEntry(tier, division, lp, wins, losses, peakTier, peakDivision) {
  return {
    tier,
    division,
    lp,
    label: `${MOCK_TIER_LABELS[tier] || tier}${division ? ` ${division}` : ''}`,
    text: `${MOCK_TIER_LABELS[tier] || tier}${division ? ` ${division}` : ''} ${lp}`,
    wins,
    losses,
    highestTier: peakTier,
    highestDivision: peakDivision,
    peakLabel: `${MOCK_TIER_LABELS[peakTier] || peakTier}${peakDivision ? ` ${peakDivision}` : ''}`,
  }
}

function mockPlayerProfile(puuid) {
  const info = mockSummonerInfo(puuid) || {
    puuid,
    gameName: '未知玩家',
    tagLine: '0001',
    level: 100,
    profileIconId: mockIconIdFor(puuid),
  }
  const isSelf = puuid === MOCK_SELF_PUUID
  const h = mockHash(puuid)
  const ranked = isSelf
    ? {
        solo: mockRankedEntry('EMERALD', 'IV', 85, 59, 40, 'DIAMOND', 'IV'),
        flex: mockRankedEntry('PLATINUM', 'II', 40, 31, 28, 'PLATINUM', 'II'),
      }
    : {
        solo: mockRankedEntry(h % 2 === 0 ? 'DIAMOND' : 'PLATINUM', h % 2 === 0 ? 'IV' : 'II', 20 + (h % 80), 30 + (h % 90), 25 + (h % 80), 'DIAMOND', 'III'),
        flex: null,
      }
  let entries
  if (isSelf) {
    entries = [
      { championId: 103, level: 44, points: 459625 },
      { championId: 157, level: 39, points: 388120 },
      { championId: 99, level: 24, points: 93240 },
      { championId: 64, level: 18, points: 51200 },
      { championId: 51, level: 12, points: 18400 },
    ]
  } else {
    const byChampion = new Map()
    for (const item of MOCK_MATCH_GAMES) {
      const me = item.participants.find((p) => p.puuid === puuid)
      if (!me) continue
      byChampion.set(me.championId, (byChampion.get(me.championId) || 0) + 1)
    }
    entries = [...byChampion.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([championId, games], index) => ({
        championId,
        level: Math.min(30, 5 + Math.floor(games / 4)),
        points: 6000 + games * 1800 + (5 - index) * 4200,
      }))
    if (!entries.length) entries = [{ championId: 157, level: 9, points: 28000 }]
  }
  const totalPoints = entries.reduce((sum, row) => sum + row.points, 0)
  return {
    available: true,
    isSelf,
    puuid,
    summoner: {
      puuid,
      gameName: info.gameName,
      tagLine: info.tagLine,
      level: info.level,
      profileIconId: info.profileIconId,
    },
    ranked,
    mastery: { available: true, entries, totalPoints, score: totalPoints },
    fetchedAt: Date.now(),
    mock: true,
  }
}

function mockPlayerHistory(puuid) {
  const empty = {
    isSelf: true,
    puuid: puuid || null,
    count: 0,
    sameTeam: { games: 0, wins: 0, losses: 0 },
    versus: { games: 0, wins: 0, losses: 0 },
    games: [],
    mock: true,
  }
  if (!puuid || puuid === MOCK_SELF_PUUID) return empty
  const sameTeam = { games: 0, wins: 0, losses: 0 }
  const versus = { games: 0, wins: 0, losses: 0 }
  const rows = []
  const sorted = [...MOCK_MATCH_GAMES].sort((a, b) => b.game.creation - a.game.creation)
  for (const item of sorted) {
    const me = item.participants.find((p) => p.puuid === MOCK_SELF_PUUID)
    const him = item.participants.find((p) => p.puuid === puuid)
    if (!me || !him) continue
    const same = item.game.isCherrySubteam ? me.playerSubteamId === him.playerSubteamId : me.teamId === him.teamId
    const myWin = me.win === true
    const bucket = same ? sameTeam : versus
    bucket.games += 1
    if (myWin) bucket.wins += 1
    else bucket.losses += 1
    if (rows.length < 20) {
      rows.push({
        gameId: item.game.gameId,
        creation: item.game.creation,
        durationSec: item.game.durationSec,
        queueId: item.game.queueId,
        gameMode: item.game.gameMode,
        sameTeam: same,
        myWin,
        myChampionId: me.championId,
        hisChampionId: him.championId,
        hisKills: Number(him.kills) || 0,
        hisDeaths: Number(him.deaths) || 0,
        hisAssists: Number(him.assists) || 0,
        hisWin: him.win === true,
      })
    }
  }
  return {
    isSelf: false,
    puuid,
    selfPuuid: MOCK_SELF_PUUID,
    count: sameTeam.games + versus.games,
    total: sameTeam.games + versus.games,
    sameTeam,
    versus,
    games: rows,
    mock: true,
  }
}

function mockCompareRates(soloWins, soloGames, duoWins, duoGames) {
  if (!soloGames || !duoGames) return null
  const diff = soloWins * duoGames - duoWins * soloGames
  const denom = soloGames * duoGames
  if (diff * 100 > denom) return '内鬼'
  if (diff * 100 < -denom) return '混子'
  return null
}

function mockTeammateData(mode) {
  const key = mode === 'all' || ['normal', 'solo', 'flex', 'aram'].includes(mode) ? mode : 'normal'
  const { rows } = mockValidGames(key, 1000)
  const byFriend = new Map()
  for (const { item, self } of rows) {
    for (const p of item.participants) {
      if (p.puuid === MOCK_SELF_PUUID || p.teamId !== self.teamId) continue
      if (!MOCK_FRIENDS.some((friend) => friend.puuid === p.puuid)) continue
      const row = byFriend.get(p.puuid) || {
        puuid: p.puuid,
        name: `${p.gameName}#${p.tagLine}`,
        gameName: p.gameName,
        tagLine: p.tagLine,
        duoGames: 0,
        duoWins: 0
      }
      row.duoGames += 1
      if (self.win) row.duoWins += 1
      byFriend.set(p.puuid, row)
    }
  }
  const qualified = [...byFriend.values()]
    .filter((row) => row.duoGames >= 5)
    .sort((a, b) => b.duoGames - a.duoGames || a.name.localeCompare(b.name))
  const teammates = qualified.map((row, index) => {
    const duoWinRate = row.duoWins / row.duoGames
    const soloGames = 100
    let soloWins = Math.round(duoWinRate * soloGames)
    if (index === 0) soloWins = Math.min(100, soloWins + 10)
    if (index === 1) soloWins = Math.max(0, soloWins - 10)
    const soloWinRate = soloWins / soloGames
    const label = mockCompareRates(soloWins, soloGames, row.duoWins, row.duoGames)
    return {
      ...row,
      rank: index + 1,
      duoLosses: row.duoGames - row.duoWins,
      duoWinRate,
      soloGames,
      soloWins,
      soloLosses: soloGames - soloWins,
      soloWinRate,
      delta: soloWinRate - duoWinRate,
      verdict: label === '内鬼' ? 'traitor' : label === '混子' ? 'fish' : null,
      label,
      sampleState: 'ready',
      mock: true,
      soloFetchedAt: Date.now(),
      soloStale: false,
      soloError: null,
      soloFresh: true
    }
  })
  // 额外展示无单排样本与抓取失败两种降级态（仅 mock）
  if (!teammates.length) {
    teammates.push({
      puuid: 'mock-friend-insufficient', name: '样本不足队友#0001', gameName: '样本不足队友', tagLine: '0001', rank: 1,
      duoGames: 6, duoWins: 3, duoLosses: 3, duoWinRate: 0.5,
      soloGames: 0, soloWins: 0, soloLosses: 0, soloWinRate: null, delta: null, verdict: null, label: null,
      sampleState: 'insufficient', mock: true, soloFetchedAt: Date.now(), soloStale: false, soloError: null, soloFresh: true
    })
  }
  return {
    mode: key,
    selfPuuid: MOCK_SELF_PUUID,
    mock: true,
    minDuoGames: 5,
    threshold: 0.01,
    qualifiedCount: teammates.length,
    excludedCount: Math.max(0, byFriend.size - qualified.length),
    friendCount: MOCK_FRIENDS.length,
    friendsCount: MOCK_FRIENDS.length,
    friendsSource: 'lcu',
    friendsStale: false,
    friendsFetchedAt: Date.now(),
    teammates,
    window: mockWindow(rows, key)
  }
}

function mockDuoStats(mode, count) {
  const { rows } = mockValidGames(mode, count)
  const byFriend = new Map()
  for (const { item, self } of rows) {
    if (item.game.isCherrySubteam) continue
    for (const p of item.participants) {
      if (p.puuid === MOCK_SELF_PUUID || p.teamId !== self.teamId || !MOCK_FRIENDS.some((f) => f.puuid === p.puuid)) continue
      const st = byFriend.get(p.puuid) || { puuid: p.puuid, gameName: p.gameName, tagLine: p.tagLine, duoGames: 0, duoWins: 0, soloGames: 0, soloWins: 0, myWithoutGames: 0, myWithoutWins: 0 }
      st.duoGames += 1
      if (self.win) st.duoWins += 1
      byFriend.set(p.puuid, st)
    }
  }
  const baseGames = rows.length
  for (const st of byFriend.values()) {
    st.myWithoutGames = baseGames - st.duoGames
    st.myWithoutWins = rows.filter(({ self }) => self.win).length - st.duoWins
    const friendOnly = MOCK_MATCH_GAMES.filter((item) =>
      item.participants.some((p) => p.puuid === st.puuid) && !item.participants.some((p) => p.puuid === MOCK_SELF_PUUID))
    st.soloGames = friendOnly.length
    st.soloWins = friendOnly.filter((item) => item.participants[0].win).length
    const duoWinRate = st.duoGames ? st.duoWins / st.duoGames : null
    const soloWinRate = st.soloGames ? st.soloWins / st.soloGames : null
    st.duoWinRate = duoWinRate
    st.soloWinRate = soloWinRate
    st.delta = duoWinRate != null && soloWinRate != null ? duoWinRate - soloWinRate : null
    st.verdict = st.delta == null || st.soloGames < 5 ? 'insufficient' : st.delta <= -0.08 ? 'traitor' : st.delta >= 0.08 ? 'mvp' : 'normal'
  }
  const friends = [...byFriend.values()].sort((a, b) => b.duoGames - a.duoGames)
  const wins = rows.filter(({ self }) => self.win).length
  return {
    selfPuuid: MOCK_SELF_PUUID,
    mode: mockModeOf(mode),
    modeLabel: '全部',
    count,
    window: { start: rows.length ? rows[rows.length - 1].item.game.creation : null, end: rows.length ? rows[0].item.game.creation : null },
    self: {
      games: baseGames,
      wins,
      losses: baseGames - wins,
      winRate: baseGames ? wins / baseGames : null,
      aloneGames: 0,
      aloneWinRate: null,
      lpDeltaSum: null,
    },
    friends,
    config: { threshold: 0.08, minDuoGames: 20, minSoloGames: 5, minDuosToList: 2 },
  }
}

// ---------- 当前对局 mock（用于演示页与截图验收） ----------
function mockLiveRanked(index) {
  const tiers = [
    ['GOLD', '黄金', 'II', 46], ['PLATINUM', '铂金', 'IV', 12], ['DIAMOND', '钻石', 'III', 78],
    ['SILVER', '白银', 'I', 84], ['MASTER', '大师', '', 216], ['EMERALD', '翡翠', 'IV', 30]
  ]
  const make = (offset) => {
    const row = tiers[(index + offset) % tiers.length]
    const label = `${row[1]}${row[2] ? ` ${row[2]}` : ''}`
    return { tier: row[0], division: row[2], lp: row[3], label, text: `${label} ${row[3]}` }
  }
  return { solo: make(0), flex: make(3) }
}

function mockLiveHistory(playerIndex, championId) {
  const champPool = [championId, ...MOCK_OFF_CHAMPS].filter((id) => MOCK_CHAMPION_NAMES[id])
  const championIds = [...new Set(champPool)].slice(0, 5)
  const recent = []
  const now = Date.now()
  for (let i = 0; i < 10; i += 1) {
    const seed = playerIndex * 17 + i * 13
    const win = (seed % 5) !== 0 && (seed % 7) !== 1
    const kills = 3 + ((seed * 3) % 11)
    const deaths = 1 + ((seed * 5) % 8)
    const assists = 4 + ((seed * 7) % 14)
    recent.push({
      gameId: 9100000 + playerIndex * 100 + i,
      creation: now - (i + 1) * 3600 * 1000 - (seed % 6) * 1800 * 1000,
      queueId: [420, 420, 450, 430][(i + playerIndex) % 4],
      gameMode: 'CLASSIC',
      durationSec: 1500 + (seed % 900),
      championId: championIds[(i + playerIndex) % championIds.length],
      position: MOCK_POSITIONS[(playerIndex + i) % MOCK_POSITIONS.length],
      kills,
      deaths,
      assists,
      win,
      result: win ? 'win' : 'loss',
      isSurrender: !win && seed % 4 === 0,
      visionScore: 12 + (seed % 28),
      soloKills: seed % 5 === 0 ? 1 : 0,
    })
  }
  const wins = recent.filter((row) => row.win).length
  const sumKills = recent.reduce((sum, row) => sum + row.kills, 0)
  const sumDeaths = recent.reduce((sum, row) => sum + row.deaths, 0)
  const sumAssists = recent.reduce((sum, row) => sum + row.assists, 0)
  const counts = new Map()
  for (const row of recent) {
    const cur = counts.get(row.championId) || { championId: row.championId, games: 0, wins: 0 }
    cur.games += 1
    if (row.win) cur.wins += 1
    counts.set(row.championId, cur)
  }
  const champions = [...counts.values()]
    .map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : 0 }))
    .sort((a, b) => b.games - a.games)
  const positions = [...new Set(recent.map((row) => row.position))].slice(0, 2).map((position, idx) => ({ position, games: idx === 0 ? 7 : 3 }))
  return {
    count: recent.length,
    wins,
    losses: recent.length - wins,
    winRate: wins / recent.length,
    avgKda: (sumKills + sumAssists) / Math.max(1, sumDeaths),
    kills: sumKills / recent.length,
    deaths: sumDeaths / recent.length,
    assists: sumAssists / recent.length,
    recent,
    champions,
    currentChampion: champions.find((row) => row.championId === championId) || null,
    positions,
    mainPosition: positions[0] ? positions[0].position : '',
    source: 'mock',
    stale: false,
    error: null,
  }
}

function mockIngameRulesStateData() {
  return {
    active: true,
    enabled: true,
    gameTime: 767,
    mapName: '召唤师峡谷',
    watched: [
      { puuid: 'mock-live-player-5', name: '暗影猎手#7501', championId: 86, championName: '盖伦', teamKey: 'TEAM-200', alive: true, respawnTimer: 0 },
      { puuid: 'mock-live-player-7', name: '辅助只跟ADC#1188', championId: 92, championName: '锐雯', teamKey: 'TEAM-200', alive: true, respawnTimer: 0 },
      { puuid: 'mock-live-player-3', name: '中路法王#0817', championId: 64, championName: '李青', teamKey: 'TEAM-100', alive: false, respawnTimer: 14 },
    ],
    recent: [
      { key: 'hit-1', gameTime: 700, text: '敌方打野 出现在上半野区', player: { puuid: 'mock-live-player-5', displayName: '暗影猎手#7501', championId: 86 } },
      { key: 'hit-2', gameTime: 720, text: '敌方中单 回城补装', player: { puuid: 'mock-live-player-7', displayName: '辅助只跟ADC#1188', championId: 92 } },
      { key: 'hit-3', gameTime: 750, text: '我方上单 阵亡，14 秒后复活', player: { puuid: 'mock-live-player-3', displayName: '中路法王#0817', championId: 64 } },
    ],
  }
}

function mockLiveGame() {
  const names = [
    ['测试召唤师', '0823'], ['午夜狐狸', '5211'], ['峡谷钓鱼佬', '6616'], ['中路法王', '0817'], ['打野不背锅', '2233'],
    ['暗影猎手', '7501'], ['峡谷冲分怪', '9902'], ['辅助只跟ADC', '1188'], ['补刀鬼才', '4040'], ['凌晨五点上分', '0617']
  ]
  const champs = [103, 157, 99, 64, 51, 86, 67, 92, 53, 17]
  const positions = ['MIDDLE', 'JUNGLE', 'BOTTOM', 'TOP', 'UTILITY', 'TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
  const selfPuuid = MOCK_SELF_PUUID
  const liveKills = [2, 5, 3, 4, 6, 3, 4, 2, 3, 0]
  const liveDeaths = [1, 2, 3, 2, 1, 4, 3, 4, 2, 5]
  const liveAssists = [4, 9, 6, 8, 7, 5, 7, 6, 4, 8]
  const liveLevels = [11, 13, 12, 12, 11, 12, 11, 12, 12, 10]
  const liveItemGold = [4200, 6100, 5200, 5600, 5300, 5000, 4600, 4800, 4400, 3000]
  const liveDead = { 2: 14, 8: 9 }
  const players = names.map(([gameName, tagLine], index) => {
    const teamKey = index < 5 ? 'TEAM-100' : 'TEAM-200'
    const puuid = index === 0 ? selfPuuid : `mock-live-player-${index}`
    const championId = champs[index]
    const level = liveLevels[index]
    const itemGold = liveItemGold[index]
    const levelGold = level * 380
    const respawnTimer = liveDead[index] || 0
    return {
      puuid,
      teamKey,
      hidden: false,
      cellId: index,
      championId,
      position: positions[index],
      isAutofilled: index === 3,
      spell1Id: 4,
      spell2Id: 14,
      summonerId: 1000 + index,
      isSelf: index === 0,
      name: gameName,
      tagLine,
      displayName: `${gameName}#${tagLine}`,
      gameName,
      tagLine,
      level: 180 + ((index * 37) % 260),
      profileIconId: mockIconIdFor(puuid),
      ranked: mockLiveRanked(index),
      history: mockLiveHistory(index, championId),
      loading: false,
      kills: liveKills[index],
      deaths: liveDeaths[index],
      assists: liveAssists[index],
      liveDead: respawnTimer > 0,
      respawnTimer,
      economy: { level, itemGold, levelGold, totalValue: itemGold + levelGold, dead: respawnTimer > 0, respawnTimer, items: [] },
    }
  })
  const summarize = (list) => {
    let games = 0
    let wins = 0
    for (const player of list) {
      games += player.history.count
      wins += player.history.wins
    }
    return { games, wins, winRate: games ? wins / games : null, avgKda: list.reduce((sum, p) => sum + p.history.avgKda, 0) / list.length }
  }
  const teams = [
    {
      key: 'TEAM-100',
      label: '我方 · 蓝色方',
      side: 'ally',
      sideColor: 'blue',
      order: 0,
      players: players.slice(0, 5),
      summary: summarize(players.slice(0, 5)),
    },
    {
      key: 'TEAM-200',
      label: '敌方 · 红色方',
      side: 'enemy',
      sideColor: 'red',
      order: 1,
      players: players.slice(5, 10),
      summary: summarize(players.slice(5, 10)),
    },
  ]
  const allyValue = players.slice(0, 5).reduce((sum, player) => sum + player.economy.totalValue, 0)
  const enemyValue = players.slice(5, 10).reduce((sum, player) => sum + player.economy.totalValue, 0)
  return {
    connected: true,
    fetchedAt: Date.now(),
    stage: 'in-game',
    phase: 'InProgress',
    game: { time: 767, mode: 'CLASSIC', mapName: '召唤师峡谷', mapNumber: 11 },
    gameInfo: { gameId: 123456789, queueId: 420, gameMode: 'CLASSIC' },
    selfPuuid,
    handoff: false,
    teams,
    players,
    economy: {
      available: true,
      allyValue,
      enemyValue,
      diff: allyValue - enemyValue,
      note: '装备价值按商店价累计、等级价值按成长属性折算；不含未花金币与其他 9 人总经济',
    },
    summary: {
      allyTeam: 'TEAM-100',
      allyWinRate: teams[0].summary.winRate,
      allyKda: teams[0].summary.avgKda,
      playerCount: players.length,
      expectedPerTeam: 5,
      hasHiddenPlayers: false,
    },
    mock: true,
  }
}

// ---------- 客户端页面（房间 / 匹配 / BP / 结算）mock ----------
let mockPinned = false
let mockClientCache = null
let mockClientTimers = []
const mockClientListeners = new Set()

const MOCK_CLIENT_GROUPS = [
  { key: 'sr', category: 'pvp', name: '召唤师峡谷', en: "SUMMONER'S RIFT", badge: '5v5', desc: '五人一队，在核心竞技模式中战胜对手并摧毁敌方水晶枢纽。' },
  { key: 'classic', category: 'pvp', name: '经典召唤师峡谷', en: 'CLASSIC RIFT', badge: '5v5', desc: '来自《英雄联盟》初期的经典召唤师峡谷玩法，体验最初的设计。' },
  { key: 'aram', category: 'pvp', name: '极地大乱斗', en: 'ARAM', badge: '5v5', desc: '随机英雄，单线团战，节奏更快。' },
  { key: 'arena', category: 'pvp', name: '斗魂竞技场', en: 'ARENA', badge: '3x6', desc: '多支小队轮番激战，用强化符文搭配出最强组合。' },
  { key: 'tft', category: 'pvp', name: '云顶之弈', en: 'TEAMFIGHT TACTICS', badge: '8 人', desc: '招兵买马、组合羁绊，最后站着的人获胜。' },
  { key: 'other', category: 'pvp', name: '更多模式', en: 'ROTATION', badge: '轮换', desc: '客户端当前开放的限时与轮换模式。' },
  { key: 'ai-sr', category: 'ai', name: '召唤师峡谷', en: 'CO-OP VS AI', badge: '5v5', desc: '与其他玩家一起对抗人工智能组成的队伍，练习英雄与配合。' },
  { key: 'ai-classic', category: 'ai', name: '经典模式', en: 'CLASSIC VS AI', badge: '5v5', desc: '在经典召唤师峡谷玩法中组队与机器人进行 5v5 对战。' },
  { key: 'ai-aram', category: 'ai', name: '极地大乱斗', en: 'ARAM VS AI', badge: '5v5', desc: '极地大乱斗人机对战。' },
  { key: 'ai-other', category: 'ai', name: '更多模式', en: 'MORE', badge: '轮换', desc: '客户端当前开放的其他类人机模式。' },
  { key: 'training', category: 'training', name: '训练', en: 'TRAINING', badge: '', desc: '新手教程与训练模式，用来熟悉操作和练习英雄。' },
]

const MOCK_CLIENT_QUEUES = [
  { key: 'blind', queueId: 430, name: '自选模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '双方同时选择英雄，互相看不见对方阵容', category: 'pvp', group: 'sr', maxParty: 5, available: true },
  { key: 'swift', queueId: 480, name: '快速模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '节奏更快，约 20 分钟一局，开局前预设英雄与分路', category: 'pvp', group: 'sr', maxParty: 5, available: true },
  { key: 'quick', queueId: 490, name: '快速匹配', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '开局前预设英雄与分路，跳过选人阶段', category: 'pvp', group: 'sr', maxParty: 5, available: true },
  { key: 'normal', queueId: 400, name: '匹配模式（征召）', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '带禁用与轮选的人机/匹配征召模式', category: 'pvp', group: 'sr', maxParty: 5, available: true },
  { key: 'solo', queueId: 420, name: '排位赛 单排/双排', mode: '召唤师峡谷 · 5v5 · 竞技', detail: '单人或双人排队，最多 2 人', category: 'pvp', group: 'sr', maxParty: 2, available: true },
  { key: 'flex', queueId: 440, name: '排位赛 灵活排位', mode: '召唤师峡谷 · 5v5 · 排位', detail: '与 1–5 名好友组队（不能 4 人），按段位匹配', category: 'pvp', group: 'sr', maxParty: 5, available: true },
  { key: 'classic', queueId: 4310, name: '经典模式 5v5', mode: '经典召唤师峡谷 · 5v5 · 匹配', detail: '来自《英雄联盟》初期的经典召唤师峡谷玩法，5v5 对战', category: 'pvp', group: 'classic', maxParty: 5, available: true },
  { key: 'aram', queueId: 450, name: '极地大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '随机英雄，单线团战', category: 'pvp', group: 'aram', maxParty: 5, available: true },
  { key: 'hx-aram', queueId: 2400, name: '海克斯大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '极地大乱斗 + 海克斯强化符文', category: 'pvp', group: 'aram', maxParty: 5, available: true },
  { key: 'arena', queueId: 1750, name: '斗魂竞技场 3x6', mode: '斗魂竞技场 · 3x6 · 轮换', detail: '多支小队轮番对决，用强化符文搭配出最强组合', category: 'pvp', group: 'arena', maxParty: 2, available: true },
  { key: 'arena-classic', queueId: 1700, name: '斗魂竞技场', mode: '斗魂竞技场 · 2v2v2v2 · 轮换', detail: '双人小队多轮对决，强化符文搭配', category: 'pvp', group: 'arena', maxParty: 2, available: true },
  { key: 'tft-normal', queueId: 1090, name: '云顶之弈（匹配）', mode: '云顶之弈 · 8 人 · 匹配', detail: '8 人各自为战，不计算排位胜点', category: 'pvp', group: 'tft', maxParty: 8, available: true },
  { key: 'tft-ranked', queueId: 1100, name: '云顶之弈（排位）', mode: '云顶之弈 · 8 人 · 排位', detail: '8 人各自为战，计算排位胜点', category: 'pvp', group: 'tft', maxParty: 8, available: true },
  { key: 'ai-beginner', queueId: 870, name: '入门级', mode: '召唤师峡谷 · 5v5 · 人机', detail: '适合第一次接触英雄联盟的玩家', category: 'ai', group: 'ai-sr', maxParty: 5, available: true },
  { key: 'ai-novice', queueId: 840, name: '新手级', mode: '召唤师峡谷 · 5v5 · 人机', detail: '适合刚熟悉基本操作的玩家', category: 'ai', group: 'ai-sr', maxParty: 5, available: true },
  { key: 'ai-normal', queueId: 850, name: '一般级', mode: '召唤师峡谷 · 5v5 · 人机', detail: '更接近真人对局强度的人机模式', category: 'ai', group: 'ai-sr', maxParty: 5, available: true },
  { key: 'ai-classic', queueId: 4320, name: '经典模式 人机对战', mode: '经典召唤师峡谷 · 5v5 · 人机', detail: '组队与机器人进行经典模式 5v5 对战', category: 'ai', group: 'ai-classic', maxParty: 5, available: true },
  { key: 'practice', queueId: 0, name: '训练模式', mode: '召唤师峡谷 · 单人练习房', detail: '单人训练房，自由练习英雄、技能与连招', category: 'training', group: 'training', maxParty: 1, available: true, action: 'custom', preset: 'practice' },
]

// 可组队人数与排位标记和正式目录同口径（灵活排位不能 4 人）
for (const queue of MOCK_CLIENT_QUEUES) {
  queue.premadeSizes = queue.queueId === 440 ? [1, 2, 3, 5] : Array.from({ length: queue.maxParty }, (_, i) => i + 1)
  queue.ranked = /排位/.test(queue.name)
}

const MOCK_CUSTOM_PRESETS = [
  { key: 'sr-blind', queueId: 3100, name: '召唤师峡谷 5v5 自选', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10 },
  { key: 'sr-draft', queueId: 3110, name: '召唤师峡谷 5v5 征召', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 2, maxParty: 10 },
  { key: 'sr-1v1', queueId: 3100, name: '召唤师峡谷 1v1 自选', gameMode: 'CLASSIC', mapId: 11, teamSize: 1, mutatorsId: 1, maxParty: 2 },
  { key: 'aram', queueId: 3200, name: '嚎哭深渊 5v5 大乱斗', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10 },
  { key: 'aram-draft', queueId: 3210, name: '嚎哭深渊 5v5 征召', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 2, maxParty: 10 },
  { key: 'hex-aram', queueId: 3270, name: '海克斯大乱斗 5v5', gameMode: 'KIWI', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10 },
  { key: 'practice', queueId: 3140, name: '训练模式', gameMode: 'PRACTICETOOL', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10 },
]

const MOCK_CUSTOM_GAMES = [
  { partyId: 'mock-custom-1', lobbyName: '周末五排自定义', ownerName: '峡谷钓鱼佬', mapId: 11, gameType: 'CLASSIC', modeLabel: '召唤师峡谷', filled: 3, max: 10, full: false, hasPassword: false, spectatorPolicy: 'AllAllowed' },
  { partyId: 'mock-custom-2', lobbyName: '嚎哭深渊娱乐局', ownerName: '午夜狐狸', mapId: 12, gameType: 'ARAM', modeLabel: '极地大乱斗', filled: 5, max: 10, full: false, hasPassword: true, spectatorPolicy: 'AllAllowed' },
  { partyId: 'mock-custom-3', lobbyName: '1v1 单挑练英雄', ownerName: '中路法王', mapId: 11, gameType: 'CLASSIC', modeLabel: '召唤师峡谷', filled: 2, max: 2, full: true, hasPassword: false, spectatorPolicy: 'NotAllowed' },
]

function mockClientCustomLobby(presetKey, name, password, members) {
  const preset = MOCK_CUSTOM_PRESETS.find((item) => item.key === presetKey) || MOCK_CUSTOM_PRESETS[0]
  const self = mockClientMember(0, { self: true, leader: true })
  const list = Array.isArray(members) && members.length ? members : [self]
  return {
    exists: true,
    lobbyId: `mock-custom-${preset.key}`,
    partyId: `mock-custom-party-${preset.key}`,
    queueId: 0,
    queueKey: '',
    queueName: '自定义对局',
    isCustom: true,
    lobbyName: name || preset.name,
    gameMode: preset.gameMode,
    maxLobbySize: preset.maxParty || 10,
    isLeader: true,
    canStartActivity: list.every((m) => m.ready !== false),
    localReady: true,
    hasPassword: !!password,
    members: list,
    invitations: [],
  }
}

function mockClientSummoner() {
  return { summonerId: 1001, puuid: MOCK_SELF_PUUID, gameName: '晚风不渡', tagLine: '0520', displayName: '晚风不渡#0520', level: 214, iconId: 4568 }
}

function mockClientFriends() {
  const extra = [
    { summonerId: 2004, puuid: 'mock-friend-jungle', gameName: '暗影猎手', tagLine: '7501', availability: 'chat', iconId: 9 },
    { summonerId: 2005, puuid: 'mock-friend-adc', gameName: '峡谷冲分怪', tagLine: '9902', availability: 'offline', iconId: 12 },
    { summonerId: 2006, puuid: 'mock-friend-sup', gameName: '辅助只跟ADC', tagLine: '1188', availability: 'dnd', iconId: 16, inGame: true },
  ]
  const base = MOCK_FRIENDS.map((friend, index) => ({
    summonerId: 2001 + index,
    puuid: friend.puuid,
    gameName: friend.gameName,
    tagLine: friend.tagLine,
    name: `${friend.gameName}#${friend.tagLine}`,
    availability: 'chat',
    online: true,
    inGame: false,
    status: 'outOfGame',
    iconId: [5, 13, 21][index],
    groupName: '我的好友',
  }))
  return [...base, ...extra.map((f) => ({ ...f, name: `${f.gameName}#${f.tagLine}`, online: f.availability !== 'offline', inGame: !!f.inGame, status: f.inGame ? 'inGame' : '', groupName: '我的好友' }))]
}

function mockClientMember(index, { self = false, leader = false, ready = true } = {}) {
  const friends = mockClientFriends()
  if (self) {
    const sm = mockClientSummoner()
    return { summonerId: sm.summonerId, puuid: sm.puuid, name: sm.displayName, gameName: sm.gameName, tagLine: sm.tagLine, level: sm.level, iconId: sm.iconId, isSelf: true, isLeader: leader, ready, allowedStartActivity: leader, teamId: 0, position: 'middle' }
  }
  const f = friends[(index - 1) % friends.length]
  const positions = ['top', 'jungle', 'bottom', 'utility', 'top', 'mid']
  return { summonerId: f.summonerId, puuid: f.puuid, name: f.name, gameName: f.gameName, tagLine: f.tagLine, level: 180 + (index * 37) % 220, iconId: f.iconId, isSelf: false, isLeader: leader, ready, allowedStartActivity: true, teamId: 0, position: positions[index % positions.length] }
}

function mockClientLobby(queueKey, members) {
  const queue = MOCK_CLIENT_QUEUES.find((q) => q.key === queueKey) || MOCK_CLIENT_QUEUES[0]
  const list = (members || []).slice(0, queue.maxParty)
  const local = list.find((m) => m.isSelf)
  const leader = list.some((m) => m.isLeader)
  const allReady = list.every((m) => m.ready !== false)
  return {
    exists: true,
    lobbyId: `mock-lobby-${queue.key}`,
    partyId: `mock-party-${queue.key}`,
    queueId: queue.queueId,
    queueKey: queue.key,
    queueName: queue.name,
    isCustom: false,
    gameMode: 'CLASSIC',
    maxLobbySize: queue.maxParty,
    isLeader: !!(local && local.isLeader),
    canStartActivity: leader && allReady,
    localReady: local ? local.ready !== false : false,
    members: list,
    invitations: [],
  }
}

function mockClientEmptyReadyCheck() {
  return { active: false, state: '', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 0, declinerIds: [] }
}

function mockClientTeamMember(cellId, roleKey, opts = {}) {
  const positions = { top: 'top', jungle: 'jungle', mid: 'middle', bottom: 'bottom', utility: 'utility' }
  const labels = { top: '上路', jungle: '打野', middle: '中路', bottom: '下路', utility: '辅助' }
  return {
    cellId,
    puuid: opts.puuid || '',
    isSelf: !!opts.isSelf,
    team: opts.enemy ? 2 : 1,
    championId: opts.championId || 0,
    pickIntentId: opts.pickIntentId || 0,
    pickActionChampionId: 0,
    revealedChampionId: opts.championId || 0,
    revealedSource: opts.championId ? 'locked' : '',
    championForStats: opts.championId || opts.pickIntentId || 0,
    isLocked: !!opts.championId,
    assignedPosition: positions[roleKey],
    assignedPositionLabel: labels[positions[roleKey]],
    roleKey,
    summonerId: opts.summonerId || null,
    selectedSkinId: 0,
    isActing: !!opts.isActing,
  }
}

function mockClientChampSelect() {
  const friends = mockClientFriends()
  const teamPuuids = [MOCK_SELF_PUUID, friends[0].puuid, friends[1].puuid, friends[2].puuid, 'mock-friend-jungle']
  const myTeam = [
    mockClientTeamMember(1, 'top', { puuid: teamPuuids[1], championId: 86 }),
    mockClientTeamMember(3, 'jungle', { puuid: teamPuuids[4], championId: 64 }),
    mockClientTeamMember(2, 'mid', { puuid: teamPuuids[0], isSelf: true, isActing: true }),
    mockClientTeamMember(4, 'bottom', { puuid: teamPuuids[2], pickIntentId: 67 }),
    mockClientTeamMember(5, 'utility', { puuid: teamPuuids[3] }),
  ]
  const theirTeam = [
    mockClientTeamMember(6, 'top', { enemy: true, championId: 64 }),
    mockClientTeamMember(7, 'jungle', { enemy: true, championId: 103 }),
    mockClientTeamMember(8, 'mid', { enemy: true, pickIntentId: 11 }),
    mockClientTeamMember(9, 'bottom', { enemy: true }),
    mockClientTeamMember(10, 'utility', { enemy: true }),
  ]
  // 标准征召顺序：6 个禁用 → 6 手选择 → 4 个禁用 → 4 手选择；演示停在第 11 手（轮到我）
  const order = [
    ['ban', 1, true, 350], ['ban', 6, false, 238], ['ban', 3, true, 157], ['ban', 7, false, 22], ['ban', 2, true, 51], ['ban', 8, false, 99],
    ['pick', 1, true, 86], ['pick', 6, false, 64], ['pick', 7, false, 103], ['pick', 3, true, 64],
    ['pick', 2, true, 0],
    ['pick', 8, false, 0], ['pick', 9, false, 0], ['pick', 4, true, 0], ['pick', 5, true, 0], ['pick', 10, false, 0],
    ['ban', 9, false, 0], ['ban', 4, true, 0], ['ban', 10, false, 0], ['ban', 5, true, 0],
  ]
  const current = 10
  const actions = order.map(([type, actorCellId, isAlly, championId], index) => ({
    id: index + 1, actorCellId, type, championId: index < current ? championId : 0,
    completed: index < current, isInProgress: index === current, isAlly, isLocal: index === current,
  }))
  const action = actions[current]
  return {
    active: true,
    queueId: 420,
    gameMode: 'CLASSIC',
    side: 'blue',
    sideLabel: '蓝色方（左下侧）',
    localCellId: 2,
    myTeam,
    theirTeam,
    localMember: myTeam.find((m) => m.isSelf),
    bans: { myTeam: [350, 157, 51], theirTeam: [238, 22, 99] },
    actions,
    currentAction: action,
    localAction: action,
    turn: { active: true, type: 'pick', side: 'ally', actorCellId: 2, isLocal: true, championId: 0 },
    timer: { phase: 'BAN_PICK', leftMs: 27000, totalMs: 30000, isInfinite: false },
    chatRoom: 'mock-champ-room',
    isAram: false,
  }
}

function mockClientChampSelectAram() {
  const friends = mockClientFriends()
  const teamPuuids = [MOCK_SELF_PUUID, friends[0].puuid, friends[1].puuid, friends[2].puuid, 'mock-friend-jungle']
  const myTeam = [
    mockClientTeamMember(1, 'top', { puuid: teamPuuids[1], championId: 103 }),
    mockClientTeamMember(3, 'jungle', { puuid: teamPuuids[4], championId: 64 }),
    mockClientTeamMember(2, 'mid', { puuid: teamPuuids[0], isSelf: true, championId: 412 }),
    mockClientTeamMember(4, 'bottom', { puuid: teamPuuids[2], championId: 350 }),
    mockClientTeamMember(5, 'utility', { puuid: teamPuuids[3], championId: 67 }),
  ]
  for (const m of myTeam) m.isActing = false
  const theirTeam = [
    mockClientTeamMember(6, 'top', { enemy: true }),
    mockClientTeamMember(7, 'jungle', { enemy: true }),
    mockClientTeamMember(8, 'mid', { enemy: true }),
    mockClientTeamMember(9, 'bottom', { enemy: true }),
    mockClientTeamMember(10, 'utility', { enemy: true }),
  ]
  const benchIds = [17, 22, 99, 86, 157, 51, 92, 53, 145, 498, 110, 236]
  const currentChampion = 412
  return {
    active: true,
    queueId: 450,
    gameMode: 'ARAM',
    side: 'blue',
    sideLabel: '蓝色方（左下侧）',
    localCellId: 2,
    myTeam,
    theirTeam,
    localMember: myTeam.find((m) => m.isSelf),
    bans: { myTeam: [], theirTeam: [] },
    actions: [],
    currentAction: null,
    localAction: null,
    turn: { active: false, type: '', side: '', actorCellId: null, isLocal: false, championId: 0 },
    timer: { phase: 'BAN_PICK', leftMs: 0, totalMs: 0, isInfinite: true },
    chatRoom: 'mock-champ-room',
    isAram: true,
    benchEnabled: true,
    allowSubsetChampionPicks: true,
    subsetChampionList: [],
    pickableChampionIds: [currentChampion, ...benchIds],
    benchChampions: benchIds.map((championId) => ({ championId })),
    currentChampion,
  }
}

function buildMockClientState(stageKey) {
  const summoner = mockClientSummoner()
  const base = {
    connected: true,
    phase: 'Lobby',
    stage: 'lobby',
    summoner,
    lobby: { exists: false },
    search: { searching: false, state: '', startedAt: 0 },
    readyCheck: mockClientEmptyReadyCheck(),
    autoStartPause: null,
    champSelect: null,
    chat: [],
    friends: mockClientFriends(),
    queues: mockClientQueueList(),
    queueGroups: MOCK_CLIENT_GROUPS,
    queueCatalog: mockClientQueueCatalog(),
  }
  const key = String(stageKey || 'party').toLowerCase()
  if (key === 'disconnected') return { ...base, connected: false, phase: '', summoner: null, friends: [] }
  if (key === 'lobby') return base
  const self = mockClientMember(0, { self: true, leader: true })
  const mate1 = mockClientMember(1, { ready: true })
  const mate2 = mockClientMember(2, { ready: true })
  if (key === 'party' || key === 'room') {
    return { ...base, lobby: mockClientLobby('flex', [self, mate1, mate2]) }
  }
  if (key === 'solo') {
    return { ...base, lobby: mockClientLobby('solo', [self]), phase: 'Lobby' }
  }
  if (key === 'searching' || key === 'search') {
    const lobby = mockClientLobby('flex', [self, mate1, mate2])
    lobby.canStartActivity = false
    return { ...base, phase: 'Matchmaking', lobby, search: { searching: true, state: 'Searching', startedAt: Date.now() - 43000 } }
  }
  if (key === 'found' || key === 'ready') {
    const lobby = mockClientLobby('flex', [self, mate1, mate2])
    lobby.canStartActivity = false
    return {
      ...base,
      phase: 'ReadyCheck',
      lobby,
      search: { searching: false, state: 'Found', startedAt: 0 },
      readyCheck: { active: true, state: 'InProgress', playerResponse: 'None', accepted: false, declined: false, deadlineAt: Date.now() + 8600, declinerIds: [] },
    }
  }
  if (key === 'bp' || key === 'champselect' || key === 'draft') {
    const lobby = mockClientLobby('flex', [self, mate1, mate2, mockClientMember(3), mockClientMember(4)])
    lobby.canStartActivity = false
    const chatFriends = mockClientFriends()
    return {
      ...base,
      phase: 'ChampSelect',
      lobby,
      champSelect: mockClientChampSelect(),
      chat: [
        { id: 'm1', fromSummonerId: chatFriends[0].summonerId, fromName: chatFriends[0].name ? String(chatFriends[0].name).split('#')[0] : '队友', isSelf: false, isSystem: false, body: '我打下路，辅助跟我', type: 'chat' },
        { id: 'm2', fromSummonerId: summoner.summonerId, fromName: summoner.gameName || '我', isSelf: true, isSystem: false, body: '中单，别抢', type: 'chat' },
        { id: 'm3', fromSummonerId: chatFriends[1].summonerId, fromName: chatFriends[1].name ? String(chatFriends[1].name).split('#')[0] : '队友', isSelf: false, isSystem: false, body: '稳住，我们能赢！', type: 'chat' },
      ],
    }
  }
  if (key === 'aram') {
    const lobby = mockClientLobby('aram', [self, mate1, mate2, mockClientMember(3), mockClientMember(4)])
    lobby.canStartActivity = false
    const chatFriends = mockClientFriends()
    return {
      ...base,
      phase: 'ChampSelect',
      lobby,
      champSelect: mockClientChampSelectAram(),
      chat: [
        { id: 'm1', fromSummonerId: chatFriends[0].summonerId, fromName: chatFriends[0].name ? String(chatFriends[0].name).split('#')[0] : '队友', isSelf: false, isSystem: false, body: '这把随到锤石，能换就换', type: 'chat' },
        { id: 'm2', fromSummonerId: summoner.summonerId, fromName: summoner.gameName || '我', isSelf: true, isSystem: false, body: '我先看看备选池', type: 'chat' },
      ],
    }
  }
  if (key === 'ingame') {
    const lobby = mockClientLobby('flex', [self])
    lobby.canStartActivity = false
    return { ...base, phase: 'InProgress', lobby }
  }
  if (key === 'result') return { ...base, phase: 'EndOfGame', lobby: { exists: false } }
  return { ...base, lobby: mockClientLobby('flex', [self, mate1, mate2]) }
}

function mockClientStageParam() {
  try {
    const params = new URLSearchParams(location.search)
    return params.get('clientStage') || ''
  } catch {
    return ''
  }
}

// 模式目录的读取状态。?clientQueues=fallback 演示「读不到客户端列表」：只显示内置的常用模式 + 训练模式，页面明示原因
const MOCK_FALLBACK_QUEUE_IDS = [430, 480, 420, 440, 4310, 450, 2400, 1750, 1090, 1100, 4320, 0]
function mockClientQueuesFailed() {
  try {
    return new URLSearchParams(location.search).get('clientQueues') === 'fallback'
  } catch {
    return false
  }
}
function mockClientQueueList() {
  return mockClientQueuesFailed() ? MOCK_CLIENT_QUEUES.filter((q) => MOCK_FALLBACK_QUEUE_IDS.includes(q.queueId)) : MOCK_CLIENT_QUEUES
}
function mockClientQueueCatalog() {
  return mockClientQueuesFailed()
    ? { source: 'fallback', loading: false, error: '客户端 15 秒内没有响应', status: 0, ms: 15000, at: Date.now(), rawCount: 0 }
    : { source: 'client', loading: false, error: '', status: 200, ms: 0, at: 0, rawCount: MOCK_CLIENT_QUEUES.length }
}

function ensureMockClientState() {
  if (!mockClientCache) mockClientCache = buildMockClientState(mockClientStageParam() || 'party')
  return mockClientCache
}

function mockClientEmit() {
  if (!mockClientCache) return
  const snap = JSON.parse(JSON.stringify(mockClientCache))
  for (const listener of Array.from(mockClientListeners)) {
    try { listener(snap) } catch { /* ignore */ }
  }
}

function mockClientLater(ms, fn) {
  const id = setTimeout(() => {
    mockClientTimers = mockClientTimers.filter((t) => t !== id)
    try { fn() } catch { /* ignore */ }
  }, ms)
  mockClientTimers.push(id)
}

function mockClientClearTimers() {
  for (const id of mockClientTimers) clearTimeout(id)
  mockClientTimers = []
}

function mockClientStartChampSelect() {
  const state = ensureMockClientState()
  state.phase = 'ChampSelect'
  state.readyCheck = mockClientEmptyReadyCheck()
  state.search = { searching: false, state: '', startedAt: 0 }
  state.champSelect = mockClientChampSelect()
  mockClientEmit()
}

function mockClientAdvanceTurn(state) {
  const cs = state.champSelect
  if (!cs) return
  cs.turn = { active: true, type: 'pick', side: 'ally', actorCellId: 2, isLocal: true, championId: 0 }
  const action = { id: 21, actorCellId: 2, type: 'pick', championId: 0, completed: false, isInProgress: true, isAlly: true, isLocal: true }
  cs.actions = [action]
  cs.currentAction = action
  cs.localAction = action
  cs.timer = { phase: 'BAN_PICK', leftMs: 24000, totalMs: 30000, isInfinite: false }
  for (const m of cs.myTeam) m.isActing = m.cellId === 2
  mockClientEmit()
}

function mockClientApplyAction(payload) {
  const state = ensureMockClientState()
  const type = String(payload.type || '')
  if (type === 'queues:refresh') {
    // 与主进程一致：先标出读取中，读到后再换成客户端列表
    state.queueCatalog = { ...state.queueCatalog, loading: true }
    mockClientEmit()
    setTimeout(() => {
      const current = ensureMockClientState()
      current.queues = MOCK_CLIENT_QUEUES
      current.queueCatalog = { source: 'client', loading: false, error: '', status: 200, ms: 0, at: Date.now(), rawCount: MOCK_CLIENT_QUEUES.length }
      mockClientEmit()
    }, 900)
    return { ok: true, type }
  }
  if (type === 'chat:send') {
    const text = String(payload.text || '').trim().slice(0, 200)
    if (!text) return { ok: false, error: '消息不能为空' }
    if (!state.champSelect || !state.champSelect.chatRoom) return { ok: false, error: '当前没有可发言的聊天房间' }
    const me = state.summoner || {}
    state.chat = [...(Array.isArray(state.chat) ? state.chat : []), { id: 'm' + Date.now(), fromSummonerId: me.summonerId, fromName: me.gameName || '我', isSelf: true, isSystem: false, body: text, type: 'chat' }]
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'lobby:create') {
    const queue = MOCK_CLIENT_QUEUES.find((q) => (payload.queueId && Number(q.queueId) === Number(payload.queueId)) || (payload.queueKey && q.key === payload.queueKey)) || MOCK_CLIENT_QUEUES[0]
    if (queue.available === false) return { ok: false, error: '客户端当前不支持这个模式或房间设置，请先选一个显示为可用的模式' }
    if (queue.buildable === false) return { ok: false, error: '这个模式暂未支持建房，后续测试通过后会开放' }
    state.phase = 'Lobby'
    state.champSelect = null
    state.search = { searching: false, state: '', startedAt: 0 }
    state.readyCheck = mockClientEmptyReadyCheck()
    const self = mockClientMember(0, { self: true, leader: true })
    const existing = state.lobby && state.lobby.exists ? state.lobby.members.filter((m) => !m.isSelf) : []
    state.lobby = mockClientLobby(queue.key, [self, ...existing])
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'lobby:createCustom') {
    const preset = MOCK_CUSTOM_PRESETS.find((item) => item.key === payload.preset) || MOCK_CUSTOM_PRESETS[0]
    state.phase = 'Lobby'
    state.champSelect = null
    state.search = { searching: false, state: '', startedAt: 0 }
    state.readyCheck = mockClientEmptyReadyCheck()
    const keep = payload.replace && state.lobby && state.lobby.exists ? state.lobby.members.filter((m) => !m.isSelf).slice(0, 2) : []
    const self = mockClientMember(0, { self: true, leader: true })
    state.lobby = mockClientCustomLobby(preset.key, payload.name || preset.name, payload.password, [self, ...keep])
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'customGames:list') {
    mockClientLater(180, () => {})
    return { ok: true, type, customGames: MOCK_CUSTOM_GAMES.map((item) => ({ ...item })) }
  }
  if (type === 'customGames:join') {
    const game = MOCK_CUSTOM_GAMES.find((item) => item.partyId === String(payload.partyId || ''))
    if (!game) return { ok: false, error: '这个自定义房间已经关闭或不存在了，刷新列表后再试' }
    if (game.full) return { ok: false, error: '这个房间已经满了' }
    if (game.hasPassword && !String(payload.password || '').trim()) return { ok: false, error: '这个房间需要密码，请先填写房间密码' }
    const preset = MOCK_CUSTOM_PRESETS.find((item) => item.mapId === game.mapId && item.gameMode === game.gameType) || MOCK_CUSTOM_PRESETS[0]
    const self = mockClientMember(0, { self: true, leader: false })
    const mates = [mockClientMember(1), mockClientMember(2)].slice(0, Math.max(0, game.filled - 1))
    state.phase = 'Lobby'
    state.champSelect = null
    state.search = { searching: false, state: '', startedAt: 0 }
    state.readyCheck = mockClientEmptyReadyCheck()
    const lobby = mockClientCustomLobby(preset.key, game.lobbyName, game.hasPassword ? 'mock' : '', [self, ...mates])
    lobby.isLeader = false
    lobby.canStartActivity = false
    lobby.members = lobby.members.map((m) => (m.isSelf ? { ...m, isLeader: false, allowedStartActivity: false } : m))
    state.lobby = lobby
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'lobby:leave') {
    mockClientClearTimers()
    state.phase = 'Lobby'
    state.lobby = { exists: false }
    state.search = { searching: false, state: '', startedAt: 0 }
    state.champSelect = null
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'lobby:invite') {
    const friend = (state.friends || []).find((f) => Number(f.summonerId) === Number(payload.summonerId))
    if (!friend) return { ok: false, error: '找不到这名好友' }
    if (!state.lobby || !state.lobby.exists) return { ok: false, error: '还没有创建房间' }
    if (state.lobby.members.some((m) => m.puuid === friend.puuid)) return { ok: true, type }
    if (state.lobby.members.length >= state.lobby.maxLobbySize) return { ok: false, error: '房间已满' }
    state.lobby.members.push({
      summonerId: friend.summonerId, puuid: friend.puuid, name: friend.name, gameName: friend.gameName, tagLine: friend.tagLine,
      level: 200, iconId: friend.iconId, isSelf: false, isLeader: false, ready: true, allowedStartActivity: true, teamId: 0, position: 'top',
    })
    state.lobby.canStartActivity = state.lobby.members.every((m) => m.ready !== false)
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'lobby:ready') {
    if (!state.lobby || !state.lobby.exists) return { ok: false, error: '不在房间中' }
    state.lobby.localReady = payload.ready !== false
    const local = state.lobby.members.find((m) => m.isSelf)
    if (local) local.ready = state.lobby.localReady
    state.lobby.canStartActivity = state.lobby.isLeader && state.lobby.members.every((m) => m.ready !== false)
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'queue:start') {
    if (!state.lobby || !state.lobby.exists) return { ok: false, error: '不在房间中' }
    if (!state.lobby.isLeader) return { ok: false, error: '只有房主可以开始匹配' }
    if (state.lobby.isCustom) {
      mockClientClearTimers()
      mockClientStartChampSelect()
      return { ok: true, type }
    }
    state.phase = 'Matchmaking'
    state.lobby.canStartActivity = false
    state.search = { searching: true, state: 'Searching', startedAt: Date.now() }
    mockClientEmit()
    mockClientClearTimers()
    mockClientLater(6500, () => {
      if (state.phase !== 'Matchmaking') return
      state.phase = 'ReadyCheck'
      state.search = { searching: false, state: 'Found', startedAt: 0 }
      state.readyCheck = { active: true, state: 'InProgress', playerResponse: 'None', accepted: false, declined: false, deadlineAt: Date.now() + 9000, declinerIds: [] }
      mockClientEmit()
    })
    return { ok: true, type }
  }
  if (type === 'queue:cancel') {
    mockClientClearTimers()
    state.phase = 'Lobby'
    state.search = { searching: false, state: 'Invalid', startedAt: 0 }
    if (state.lobby && state.lobby.exists) state.lobby.canStartActivity = state.lobby.isLeader
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'ready:accept') {
    state.phase = 'ReadyCheck'
    state.readyCheck = { ...(state.readyCheck || mockClientEmptyReadyCheck()), active: true, state: 'InProgress', playerResponse: 'Accepted', accepted: true, declined: false, deadlineAt: (state.readyCheck && state.readyCheck.deadlineAt) || Date.now() + 8000 }
    mockClientEmit()
    mockClientClearTimers()
    mockClientLater(1000, () => mockClientStartChampSelect())
    return { ok: true, type }
  }
  if (type === 'ready:decline') {
    state.readyCheck = { ...(state.readyCheck || mockClientEmptyReadyCheck()), playerResponse: 'Declined', accepted: false, declined: true }
    mockClientEmit()
    mockClientClearTimers()
    mockClientLater(900, () => {
      state.phase = 'Lobby'
      state.readyCheck = mockClientEmptyReadyCheck()
      if (state.lobby && state.lobby.exists) state.lobby.canStartActivity = state.lobby.isLeader
      mockClientEmit()
    })
    return { ok: true, type }
  }
  if (type === 'champSelect:hover') {
    const cs = state.champSelect
    if (!cs) return { ok: false, error: '当前不在选人阶段' }
    const action = cs.localAction
    if (action) {
      action.championId = Number(payload.championId) || 0
      cs.turn.championId = action.championId
    }
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'champSelect:commit') {
    const cs = state.champSelect
    if (!cs) return { ok: false, error: '当前不在选人阶段' }
    const action = cs.localAction
    const championId = Number(payload.championId) || 0
    if (!action || !championId) return { ok: false, error: '还没有选择英雄' }
    const prevType = action.type
    action.completed = true
    action.isInProgress = false
    action.championId = championId
    if (prevType === 'ban') {
      if (!cs.bans.myTeam.includes(championId)) cs.bans.myTeam.push(championId)
    } else {
      const self = cs.myTeam.find((m) => m.isSelf)
      if (self) {
        self.championId = championId
        self.revealedChampionId = championId
        self.isLocked = true
        self.pickIntentId = championId
        self.isActing = false
      }
    }
    cs.turn = { active: false, type: '', side: '', actorCellId: null, isLocal: false, championId: 0 }
    cs.currentAction = null
    cs.localAction = null
    for (const m of cs.myTeam) m.isActing = false
    mockClientEmit()
    mockClientClearTimers()
    mockClientLater(1500, () => {
      if (state.phase !== 'ChampSelect' || state.champSelect !== cs) return
      if (prevType === 'ban') {
        mockClientAdvanceTurn(state)
      } else {
        state.champSelect = null
        state.phase = 'EndOfGame'
        mockClientEmit()
      }
    })
    return { ok: true, type }
  }
  if (type === 'champSelect:benchSwap') {
    const cs = state.champSelect
    if (!cs || !cs.isAram) return { ok: false, error: '当前不在大乱斗选人阶段' }
    const id = Number(payload.championId) || 0
    if (!id) return { ok: false, error: '缺少要换上的英雄' }
    const self = cs.myTeam.find((m) => m.isSelf)
    const old = Number(cs.currentChampion || (self && self.championId)) || 0
    if (id === old) return { ok: true, type }
    if (Array.isArray(cs.pickableChampionIds) && cs.pickableChampionIds.length && !cs.pickableChampionIds.includes(id)) {
      return { ok: false, error: '这个英雄当前不可更换' }
    }
    const bench = (Array.isArray(cs.benchChampions) ? cs.benchChampions : []).map((item) => ({ championId: Number(item && item.championId) || 0 })).filter((item) => item.championId > 0)
    const nextBench = bench.filter((item) => item.championId !== id)
    if (old && !nextBench.some((item) => item.championId === old)) nextBench.push({ championId: old })
    cs.benchChampions = nextBench
    cs.currentChampion = id
    cs.pickableChampionIds = [id, ...nextBench.map((item) => item.championId)]
    if (self) {
      self.championId = id
      self.revealedChampionId = id
      self.isLocked = true
    }
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'champSelect:benchPick') {
    const cs = state.champSelect
    if (!cs) return { ok: false, error: '当前不在选人阶段' }
    const id = Number(payload.championId) || 0
    if (!id) return { ok: false, error: '缺少要锁定的英雄' }
    const action = cs.actions && cs.actions.find((a) => a && a.id === payload.actionId) ? cs.actions.find((a) => a && a.id === payload.actionId) : cs.localAction
    if (action) {
      action.completed = true
      action.isInProgress = false
      action.championId = id
    }
    const self = cs.myTeam.find((m) => m.isSelf)
    if (self) {
      self.championId = id
      self.revealedChampionId = id
      self.isLocked = true
      self.isActing = false
    }
    cs.currentChampion = id
    cs.localAction = null
    cs.turn = { active: false, type: '', side: '', actorCellId: null, isLocal: false, championId: 0 }
    if (cs.timer) cs.timer = { ...cs.timer, phase: 'FINALIZATION' }
    const bench = (Array.isArray(cs.benchChampions) ? cs.benchChampions : []).map((item) => ({ championId: Number(item && item.championId) || 0 })).filter((item) => item.championId > 0 && item.championId !== id)
    cs.benchChampions = bench
    cs.pickableChampionIds = [id, ...bench.map((item) => item.championId)]
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'champSelect:exit' || type === 'champSelect:dodge') {
    mockClientClearTimers()
    const queueKey = (state.champSelect && state.champSelect.queueKey) || (state.lobby && state.lobby.queueKey) || 'flex'
    state.phase = 'Lobby'
    state.champSelect = null
    const self = mockClientMember(0, { self: true, leader: true })
    state.lobby = mockClientLobby(queueKey === 'solo' ? 'solo' : 'flex', [self])
    mockClientEmit()
    return { ok: true, type }
  }
  if (type === 'playAgain') {
    mockClientClearTimers()
    state.phase = 'Lobby'
    state.champSelect = null
    const self = mockClientMember(0, { self: true, leader: true })
    state.lobby = mockClientLobby('flex', [self])
    mockClientEmit()
    return { ok: true, type }
  }
  return { ok: false, error: '不支持的操作' }
}

const MOCK_CLIENT_OPGG_ROLES = {
  103: ['MIDDLE', 'TOP'], 157: ['MIDDLE', 'TOP'], 99: ['MIDDLE', 'UTILITY'], 64: ['JUNGLE'], 51: ['BOTTOM', 'UTILITY'],
  86: ['TOP'], 67: ['BOTTOM'], 92: ['TOP', 'MIDDLE'], 53: ['UTILITY'], 17: ['TOP', 'MIDDLE'],
  22: ['TOP', 'JUNGLE'], 412: ['UTILITY'], 238: ['MIDDLE', 'JUNGLE'], 145: ['MIDDLE', 'JUNGLE'], 498: ['BOTTOM'],
  350: ['BOTTOM', 'UTILITY'], 110: ['JUNGLE'], 236: ['TOP', 'MIDDLE'],
}

function mockClientOpggDetail(payload) {
  const championId = Number(payload && payload.championId) || 17
  const mode = payload && payload.mode === 'aram' ? 'aram' : 'ranked'
  const role = String((payload && payload.role) || 'mid')
  const list = mockClientOpggData(mode).list
  const entry = list.find((row) => row.championId === championId) || list[0]
  const pos = (entry && entry.positions && (entry.positions.find((p) => p.role === role || p.role === 'MIDDLE') || entry.positions[0])) || null
  const stats = pos || { tier: 'T2', play: 12000, winRate: 50.2, pickRate: 5.4, roleRate: 80 }
  const ids = list.map((row) => row.championId)
  const pick = (offset) => ids[(Math.max(0, ids.indexOf(championId)) + offset) % ids.length]
  return {
    championId,
    mode,
    position: mode === 'aram' ? 'none' : role,
    role,
    version: '16.24',
    region: 'kr',
    fetchedAt: Date.now(),
    stale: false,
    error: null,
    summary: {
      tier: stats.tier || 'T2',
      tierNum: Number(String(stats.tier || 'T2').replace(/[^0-9]/g, '')) || 2,
      rank: 5,
      winRate: (Number(stats.winRate) || 50) / 100,
      pickRate: (Number(stats.pickRate) || 5) / 100,
      banRate: 0.02,
      kda: 2.6,
      play: Number(stats.play) || 10000,
    },
    spells: [
      { ids: [4, 14], play: 880, win: 460, winRate: 0.5227, pickRate: 0.64 },
      { ids: [4, 12], play: 300, win: 146, winRate: 0.4867, pickRate: 0.22 },
    ],
    runes: [{
      id: 8112, primaryPageId: 8100, primaryRuneIds: [8112, 8139, 8140, 8106],
      secondaryPageId: 8200, secondaryRuneIds: [8210, 8226], statModIds: [5005, 5008, 5001],
      play: 1200, win: 620, winRate: 0.5167, pickRate: 0.48,
    }],
    skills: [
      { order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'], play: 700, win: 366, winRate: 0.5229, pickRate: 0.61 },
      { order: ['W', 'Q', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'], play: 120, win: 60, winRate: 0.5, pickRate: 0.11 },
    ],
    skillMasteries: [{
      ids: ['Q', 'W', 'E'], play: 900, win: 470, winRate: 0.5222, pickRate: 0.9,
      builds: [{ order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'], play: 700, win: 366, winRate: 0.5229, pickRate: 0.78 }],
    }],
    items: {
      starter: [{ ids: [1056, 2003, 2003], play: 900, win: 460, winRate: 0.5111, pickRate: 0.88 }],
      boots: [{ ids: [3020], play: 1200, win: 640, winRate: 0.5333, pickRate: 0.59 }],
      core: [{ ids: [3118, 4645, 3157], play: 500, win: 270, winRate: 0.54, pickRate: 0.2 }],
      last: [{ ids: [3089], play: 700, win: 380, winRate: 0.5429, pickRate: 0.3 }],
    },
    counters: [pick(2), pick(5), pick(7), pick(11)].map((champion, index) => ({
      championId: champion,
      play: 500 - index * 60,
      win: Math.round((500 - index * 60) * (0.43 + index * 0.02)),
      winRate: 0.43 + index * 0.02,
    })),
  }
}

function mockClientOpggData(mode) {
  const ids = Object.keys(MOCK_CHAMPION_NAMES).map(Number)
  const list = ids.map((id) => {
    const seed = mockHash(`${mode}:${id}`)
    const roles = MOCK_CLIENT_OPGG_ROLES[id] || ['MIDDLE']
    const positions = roles.map((role, index) => ({
      role,
      play: 1800 + ((seed + index * 97) % 16000),
      winRate: 47.5 + ((seed + index * 31) % 70) / 10,
      pickRate: 3 + ((seed + index * 53) % 110) / 10,
      roleRate: index === 0 ? 78 + (seed % 16) : 16 + (seed % 12),
      tier: `T${1 + ((seed + index * 7) % 5)}`,
      counters: [ids[(ids.indexOf(id) + 3) % ids.length], ids[(ids.indexOf(id) + 7) % ids.length]].map((cid, ci) => ({ championId: cid, play: 400 + ((seed + ci * 17) % 900), win: 180 + ((seed + ci * 29) % 300) })),
    }))
    return { championId: id, positions }
  })
  return { region: 'kr', mode: mode === 'aram_mayhem' ? 'aram_mayhem' : mode === 'aram' ? 'aram' : 'ranked', fetchedAt: Date.now(), list, stale: false, error: null }
}
