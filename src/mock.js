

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

function champ(id, name, alias, owned, skins) {
  const nb = skins.filter((s) => !s.isBase)
  const own = nb.filter((s) => s.owned)
  const max = own.reduce((m, s) => Math.max(m, s.rarityRank), 0)
  const top = own.filter((s) => s.rarityRank === max)[0]
  return {
    ...C(id, name, alias),
    owned,
    freeToPlay: false,
    skins: [{ id: id * 1000, name: `${name} 默认`, isBase: true, owned: true, rarity: '', rarityLabel: '普通', rarityRank: 1, tilePath: '' }, ...skins],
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
      skin(103001, 'K/DA 阿狸', 'kEpic', '史诗', 3, true),
      skin(103002, '灵魂莲华 阿狸', 'kEpic', '史诗', 3, true),
      skin(103003, '星之守护者 阿狸', 'kLegendary', '传说', 4, false),
      skin(103004, '魅惑女巫 阿狸', 'kEpic', '史诗', 3, false),
    ]),
    champ(157, '疾风剑豪', 'Yasuo', true, [
      skin(157001, '西部魔影 亚索', 'kLegendary', '传说', 4, true),
      skin(157002, '灵魂莲华 亚索', 'kEpic', '史诗', 3, true),
      skin(157003, '夜使者 亚索', 'kLegendary', '传说', 4, false),
      skin(157004, '真实伤害 亚索', 'kEpic', '史诗', 3, false),
    ]),
    champ(99, '光辉女郎', 'Lux', true, [
      skin(99001, '战斗学院 拉克丝', 'kEpic', '史诗', 3, true),
      skin(99002, '大元素使 拉克丝', 'kUltimate', '终极', 6, false),
      skin(99003, '星之守护者 拉克丝', 'kLegendary', '传说', 4, false),
    ]),
    champ(11, '无极剑圣', 'MasterYi', true, [
      skin(11001, '源计划：林 易', 'kLegendary', '传说', 4, false),
      skin(11002, '武术大师 易', 'kEpic', '史诗', 3, false),
    ]),
    champ(41, '酒桶', 'Gangplank', true, [
      skin(41001, '泳池派对 古拉加斯', 'kEpic', '史诗', 3, false),
      skin(41002, '雪装 古拉加斯', 'kNoRarity', '普通', 1, false),
    ]),
    champ(86, '德玛西亚之力', 'Garen', true, [
      skin(86001, '神王 盖伦', 'kLegendary', '传说', 4, true),
      skin(86002, '德玛西亚警官 盖伦', 'kEpic', '史诗', 3, true),
    ]),
    champ(92, '放逐之刃', 'Riven', true, [
      skin(92001, '黎明使者 锐雯', 'kLegendary', '传说', 4, true),
      skin(92002, '玉剑传说 锐雯', 'kMythic', '神话', 5, false),
    ]),
    champ(67, '暗夜猎手', 'Vayne', true, [
      skin(67001, '光明哨兵 薇恩', 'kLegendary', '传说', 4, true),
      skin(67002, '摄魂使者 薇恩', 'kMythic', '神话', 5, false),
    ]),
    champ(238, '影流之主', 'Zed', true, []),
    champ(64, '盲僧', 'LeeSin', true, [skin(64001, '龙的传人 李青', 'kLegendary', '传说', 4, true)]),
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
    mkItem(11, '无极剑圣', 11001, '源计划：林 易', 'kLegendary', '传说', 4, 'S', '无极剑圣 目前一件皮肤都没有，这件直接补齐空缺', P(4950, 50, '2026-11-26')),
    mkItem(41, '酒桶', 41001, '泳池派对 古拉加斯', 'kEpic', '史诗', 3, 'S', '酒桶 目前一件皮肤都没有，这件直接补齐空缺', P(3450, 50, '2026-11-26')),
    mkItem(103, '九尾妖狐', 103003, '星之守护者 阿狸', 'kLegendary', '传说', 4, 'A', '传说 > 你现有最高档 史诗，属于明显升级', P(4950, 50, '2026-11-26')),
    mkItem(99, '光辉女郎', 99002, '大元素使 拉克丝', 'kUltimate', '终极', 6, 'A', '终极 > 你现有最高档 史诗，属于明显升级', P(9950, 50, '2026-11-26')),
    mkItem(92, '放逐之刃', 92002, '玉剑传说 锐雯', 'kMythic', '神话', 5, 'A', '神话 > 你现有最高档 传说，属于明显升级', null),
    mkItem(67, '暗夜猎手', 67002, '摄魂使者 薇恩', 'kMythic', '神话', 5, 'A', '神话 > 你现有最高档 传说，属于明显升级', null),
    mkItem(157, '疾风剑豪', 157003, '夜使者 亚索', 'kLegendary', '传说', 4, 'B', '与你最高档同为 传说，但当前折扣 45%', P(5450, 45, '2026-11-24')),
    mkItem(99, '光辉女郎', 99003, '星之守护者 拉克丝', 'kLegendary', '传说', 4, 'C', '与你已有最高档（史诗）同级，属于收藏向', P(4950, 50, '2026-11-26')),
    mkItem(157, '疾风剑豪', 157004, '真实伤害 亚索', 'kEpic', '史诗', 3, 'D', '等级（史诗）低于你已有的 传说，优先级低', P(4450, 35, '2026-11-26')),
    mkItem(103, '九尾妖狐', 103001, 'K/DA 阿狸', 'kEpic', '史诗', 3, 'skip', '这件你已经有，不用重复购买', null, true),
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

let mockPoroConfig = { items: [{ goodsId: 402, name: '蓝色精粹x100' }], updatedAt: null }

const mockBlueEssenceItems = [
  {
    key: 'CHAMPION_SKIN::103001', inventoryType: 'CHAMPION_SKIN', itemId: 103001, subInventoryType: '', category: 'skin', categoryLabel: '皮肤',
    name: 'K/DA 阿狸', championId: 103, championName: '阿狸', skinId: 103001, baseSkinOwned: null,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 4950, originalPrice: 4950, currency: 'IP', owned: false, active: true, limited: true, saleEnd: '2027-01-31T00:00:00.000Z', tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:2001', inventoryType: 'CHAMPION_SKIN', itemId: 2001, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: 'K/DA 阿狸 · 星晴', championId: 103, championName: '阿狸', skinId: 103001, baseSkinOwned: false,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', tilePath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg', splashPath: '/lol-game-data/assets/v1/champion/splashes/Ahri_0.jpg',
    price: 2000, originalPrice: 2000, currency: 'IP', owned: false, active: true, limited: false, saleEnd: null, tags: [], description: '',
  },
  {
    key: 'CHAMPION_SKIN:RECOLOR:2002', inventoryType: 'CHAMPION_SKIN', itemId: 2002, subInventoryType: 'RECOLOR', category: 'chroma', categoryLabel: '炫彩',
    name: 'K/DA 阿狸 · 夜莺', championId: 103, championName: '阿狸', skinId: 103001, baseSkinOwned: false,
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

export const mockApi = {
  info: async () => ({ ok: true, data: { version: '0.2.0', electron: '33.x', chrome: '130', userData: 'C:\\mock', dev: true } }),
  status: async () => ({
    ok: true,
    data: {
      connected: true,
      port: 51234,
      source: 'lockfile',
      summoner: { summonerId: 1, gameName: '测试召唤师', tagLine: '0823', level: 214 },
    },
  }),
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
  bePurchasePreview: async (items = []) => {
    const total = items.reduce((sum, item) => sum + Number(item.price || 0), 0)
    return { ok: true, data: { total, balance: 25680, afterBalance: 25680 - total, affordable: total <= 25680, currency: 'IP' } }
  },
  bePurchaseStart: async (items = []) => ({ ok: true, data: { ok: true, sent: items.length, results: items.map((item, index) => ({ item, index, status: 'sent' })) } }),
  bePurchaseStop: async () => ({ ok: true, data: true }),
  bePurchaseStatus: async () => ({ ok: true, data: { running: false } }),
  voiceStatus: async () => ({ ok: true, data: { running: false, hotkey: '', provider: 'local', online: {}, localOnly: true, transcript: '' } }),
  voiceStart: async () => ({ ok: true, data: false }),
  voiceStop: async () => ({ ok: true, data: true }),
  voiceSend: async () => ({ ok: true, data: { ok: false, error: 'mock 模式不支持语音发送', text: '' } }),
  voiceConfig: async (config = {}) => ({ ok: true, data: { provider: 'local', hotkey: '', online: {}, ...config } }),
  voiceAudio: async () => ({ ok: true, data: false }),
  voiceStartRecording: async () => ({ ok: true, data: false }),
  voiceEndRecording: async () => ({ ok: true, data: null }),
  onVoiceStatus: () => () => {},
  onVoiceKey: () => () => {},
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
            title: 'Mythic Shop: 本周轮换',
            isMythic: true,
            endsAt: '2026-11-27',
            items: [
              { name: '至臻 阿狸', englishName: 'Prestige K/DA Ahri', type: '皮肤', amount: 100, currency: 'Mythic Essence', owned: false, matched: true, skinId: 103003, rarityLabel: '神话' },
              { name: '摄魂使者 薇恩', englishName: 'Soulstealer Vayne', type: '皮肤', amount: 100, currency: 'Mythic Essence', owned: false, matched: true, skinId: 67002, rarityLabel: '神话' },
              { name: '玉剑传说 锐雯', englishName: 'Mythmaker Riven', type: '皮肤', amount: 125, currency: 'Mythic Essence', owned: false, matched: true, skinId: 92002, rarityLabel: '神话' },
              { name: 'K/DA 阿狸', englishName: 'K/DA Ahri', type: '皮肤', amount: 100, currency: 'Mythic Essence', owned: true, matched: true, skinId: 103001, rarityLabel: '史诗' },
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
    if (op === 'save') mockPoroConfig = { items: (payload.items || []).slice(), updatedAt: new Date().toISOString() }
    else if (op === 'clear') mockPoroConfig = { items: [], updatedAt: new Date().toISOString() }
    return mockPoroConfig
  },
  checkUpdate: async () => ({ ok: true, data: { available: false, currentVersion: 'mock', checkedAt: Date.now() } }),
}
