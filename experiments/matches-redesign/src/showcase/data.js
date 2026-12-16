import { mockCollection, mockStoreItems, mockUsage, mockAnalysis } from '../../../../src/mock.js'
import { buildChampInfoMap, buildChromaMap } from '../../../../src/lib/skinCardData.js'
import { buildCtxMap, scoreSkin } from '../../../../src/lib/score.js'

export const RARITY_ORDER = ['kUltimate', 'kMythic', 'kLegendary', 'kEpic', 'kNoRarity']

export const RARITY_META = {
  kUltimate: { label: '终极', tone: 'ultimate' },
  kMythic: { label: '神话', tone: 'mythic' },
  kLegendary: { label: '传说', tone: 'legendary' },
  kEpic: { label: '史诗', tone: 'epic' },
  kRare: { label: '稀有', tone: 'normal' },
  kNoRarity: { label: '普通', tone: 'normal' },
}

export const champIcon = (championId) => `/game-assets/v1/champion-icons/${championId}.png`
export const skinImage = (skinId) => `/game-assets/showcase/skins/${skinId}.jpg`

export function fmtRp(value) {
  return Number(value || 0).toLocaleString('en-US')
}

export function fmtEssence(value) {
  const num = Number(value) || 0
  if (num >= 10000) return `${(num / 10000).toFixed(2)}万`
  return num.toLocaleString('en-US')
}

export const showcaseAccount = {
  gameName: mockCollection.summoner.gameName,
  tagLine: mockCollection.summoner.tagLine,
  level: mockCollection.summoner.level,
  rp: mockCollection.summoner.rp,
  blueEssence: mockCollection.summoner.ip,
  orangeEssence: mockCollection.summoner.orange,
  mythicEssence: mockCollection.summoner.mythic,
}

const champs = mockCollection.champions || []
const usageById = mockUsage.byChampion || {}
const ownedChamps = champs.filter((champ) => champ.owned)

const tierRows = RARITY_ORDER.map((key) => {
  let owned = 0
  let total = 0
  for (const champ of champs) {
    for (const skin of champ.skins || []) {
      if (skin.isBase || skin.rarity !== key) continue
      total += 1
      if (skin.owned) owned += 1
    }
  }
  const meta = RARITY_META[key]
  return { key, label: meta.label, tone: meta.tone, owned, total, rate: total ? owned / total : 0 }
}).filter((row) => row.total > 0)

function gapEntry(champ) {
  return { id: champ.id, name: champ.name, icon: champIcon(champ.id) }
}

const zeroSkin = ownedChamps
  .filter((champ) => (champ.ownedSkinCount || 0) === 0)
  .sort((a, b) => (usageById[b.id]?.score || 0) - (usageById[a.id]?.score || 0))
  .map(gapEntry)

const noEpic = ownedChamps
  .filter((champ) => (champ.maxOwnedRarityRank || 0) < 3)
  .map(gapEntry)

const noLegend = ownedChamps
  .filter((champ) => (champ.maxOwnedRarityRank || 0) < 4)
  .sort((a, b) => (usageById[b.id]?.score || 0) - (usageById[a.id]?.score || 0))
  .map(gapEntry)

const mainChampions = (mockUsage.champions || [])
  .map((usage) => {
    const champ = champs.find((item) => item.id === usage.championId)
    if (!champ || !champ.owned) return null
    const skins = (champ.skins || [])
      .filter((skin) => !skin.isBase)
      .slice()
      .sort((a, b) => Number(!!b.owned) - Number(!!a.owned) || (b.rarityRank || 0) - (a.rarityRank || 0))
    return {
      id: champ.id,
      name: champ.name,
      alias: champ.alias,
      icon: champIcon(champ.id),
      level: usage.masteryLevel,
      points: usage.masteryPoints,
      games: usage.games,
      winRate: usage.winRate,
      rank: usage.rank,
      ownedSkinCount: champ.ownedSkinCount || 0,
      totalSkins: skins.length,
      thumbs: skins.slice(0, 2).map((skin) => ({
        id: skin.id,
        name: skin.name,
        owned: !!skin.owned,
        tone: RARITY_META[skin.rarity]?.tone || 'normal',
        image: skinImage(skin.id),
      })),
    }
  })
  .filter(Boolean)
  .slice(0, 5)

const stats = mockCollection.stats || {}

export const overviewData = {
  summoner: showcaseAccount,
  stats: {
    championOwned: stats.championOwned || 0,
    championTotal: stats.championTotal || 0,
    skinOwned: stats.skinOwned || 0,
    skinTotal: stats.skinTotal || 0,
    skinRate: stats.skinTotal ? stats.skinOwned / stats.skinTotal : 0,
    championRate: stats.championTotal ? stats.championOwned / stats.championTotal : 0,
  },
  tiers: tierRows,
  gaps: { zeroSkin, noEpic, noLegend },
  mainChampions,
}

const DISPLAY_NAME_FIX = {
  157001: '西部牛仔 亚索',
  157009: '黑夜使者 亚索',
  92020: '玉剑传说 武剑仙',
}

const showcaseStats = { byChampion: {} }
const champInfoMap = buildChampInfoMap(mockCollection, mockUsage, showcaseStats)
const chromaMap = buildChromaMap(mockCollection)
const scoreCtxMap = buildCtxMap(mockCollection, mockUsage, showcaseStats)

const storeItems = (mockStoreItems.items || []).map((item, index) => {
  const meta = RARITY_META[item.rarity] || { label: item.rarityLabel || '普通', tone: 'normal' }
  const displayName = DISPLAY_NAME_FIX[item.skinId] || item.name
  const nameParts = String(displayName || '').trim().split(/\s+/)
  const series = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : ''
  const champInfo = champInfoMap[item.championId] || null
  const chromaInfo = chromaMap[item.skinId] || null
  const scoreInput = {
    ...item,
    id: item.skinId,
    name: displayName,
    price: { rp: item.rp, originalRp: item.originalRp },
  }
  const score = scoreSkin(scoreInput, scoreCtxMap)
  return {
    ...item,
    index,
    name: displayName,
    skinName: displayName,
    image: skinImage(item.skinId),
    championIcon: champIcon(item.championId),
    rarityLabel: meta.label,
    rarityTone: meta.tone,
    series: series || '藏品皮肤',
    champInfo,
    chromaInfo,
    score: { total: score.total, parts: score.parts },
  }
})

export const skinsData = {
  items: storeItems,
  counts: {
    all: storeItems.length,
    owned: storeItems.filter((item) => item.owned).length,
    unowned: storeItems.filter((item) => !item.owned).length,
    sale: storeItems.filter((item) => item.discountPct > 0).length,
    limited: storeItems.filter((item) => item.limitedTime).length,
    featured: storeItems.filter((item) => item.featured).length,
    high: storeItems.filter((item) => item.rarityRank >= 4).length,
  },
}

export const analysisPreview = {
  ...mockAnalysis,
  items: (mockAnalysis.items || []).map((item) => ({
    ...item,
    image: skinImage(item.skinId),
    championIcon: champIcon(item.championId),
    tone: RARITY_META[item.rarity]?.tone || 'normal',
  })),
  topItems: (mockAnalysis.items || [])
    .filter((item) => ['S', 'A', 'B'].includes(item.tier))
    .slice(0, 4)
    .map((item) => ({
      ...item,
      name: DISPLAY_NAME_FIX[item.skinId] || item.name,
      skinName: DISPLAY_NAME_FIX[item.skinId] || item.skinName,
      image: skinImage(item.skinId),
      championIcon: champIcon(item.championId),
      tone: RARITY_META[item.rarity]?.tone || 'normal',
    })),
}
