// 对局档案两侧的“招牌英雄 / 常用皮肤”立绘选择。
// 对局记录本身不保存皮肤字段，所以这里按当前窗口出场最多的英雄取招牌英雄，
// 皮肤优先取藏品里已拥有且品质最高的一款，没有则回退默认原画。

function toAssetUrl(path) {
  if (!path) return ''
  const raw = String(path).replace(/\\/g, '/')
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw
  const clean = raw.replace(/^\/+/, '')
  if (clean.startsWith('lcu://')) return clean
  if (clean.startsWith('lol-game-data/')) return 'lcu://' + clean
  return 'lcu://lol-game-data/assets/v1/' + clean
}

export function splashCandidateUrls({ alias, skinId, splashPath = '', mock = false } = {}) {
  const urls = []
  if (splashPath) urls.push(toAssetUrl(splashPath))
  const num = Number.isFinite(Number(skinId)) ? Math.abs(Number(skinId)) % 1000 : 0
  if (alias) {
    if (mock) {
      urls.push(`https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${alias}_${num}.jpg`)
      if (num !== 0) urls.push(`https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${alias}_0.jpg`)
    } else {
      urls.push(`lcu://lol-game-data/assets/v1/champion/splashes/${alias}_${num}.jpg`)
      if (num !== 0) urls.push(`lcu://lol-game-data/assets/v1/champion/splashes/${alias}_0.jpg`)
    }
  }
  return [...new Set(urls.filter(Boolean))]
}

function findCollectionChampion(collection, championId) {
  const id = Number(championId)
  const list = (collection && collection.champions) || []
  return list.find((item) => item && Number(item.id) === id) || null
}

function ownedSkinsSorted(entry) {
  const skins = (entry && entry.skins) || []
  return skins
    .filter((skin) => skin && !skin.isBase && skin.owned)
    .slice()
    .sort((a, b) => (Number(b.rarityRank) || 1) - (Number(a.rarityRank) || 1) || Number(b.id) - Number(a.id))
}

function baseSkinOf(entry, championId, championName) {
  const skins = (entry && entry.skins) || []
  const base = skins.find((skin) => skin && skin.isBase)
  if (base) return base
  return {
    id: Number(championId) * 1000,
    name: `${championName} 默认`,
    isBase: true,
    owned: true,
    rarityLabel: '',
    splashPath: ''
  }
}

export function pickSignatureArts(dash, collection, assets, limit = 2) {
  const rows = ((dash && dash.champions && dash.champions.all) || [])
    .filter((row) => row && Number(row.games) > 0)
    .slice()
    .sort((a, b) => Number(b.games) - Number(a.games) || Number(b.winRate || 0) - Number(a.winRate || 0) || Number(a.championId) - Number(b.championId))

  if (!rows.length || limit <= 0) return []
  const mock = !!(collection && collection.stats && collection.stats.catalogSource === 'mock')
  const used = new Set()
  const arts = []

  const pushArt = (row, skin, entry) => {
    if (arts.length >= limit) return false
    const id = Number(row.championId)
    const alias = (entry && entry.alias) || (assets && assets.champions && assets.champions[id] && assets.champions[id].alias) || ''
    const championName = (entry && entry.name) || (assets && assets.champions && assets.champions[id] && assets.champions[id].name) || row.name || `英雄 ${id}`
    const skinId = skin && skin.id != null ? Number(skin.id) : id * 1000
    const urls = splashCandidateUrls({ alias, skinId, splashPath: (skin && skin.splashPath) || '', mock })
    if (!urls.length) return false
    const primary = urls[0]
    if (used.has(primary)) return false
    used.add(primary)
    const winRate = Number(row.winRate)
    arts.push({
      championId: id,
      championName,
      games: Number(row.games) || 0,
      winRate: Number.isFinite(winRate) ? winRate : null,
      skinId,
      skinName: skin ? (skin.isBase ? '默认原画' : (skin.name || '常用皮肤')) : '默认原画',
      skinRarityLabel: skin && !skin.isBase ? (skin.rarityLabel || '') : '',
      urls
    })
    return true
  }

  for (const row of rows) {
    if (arts.length >= limit) break
    const entry = findCollectionChampion(collection, row.championId)
    const owned = ownedSkinsSorted(entry)
    const base = baseSkinOf(entry, row.championId, (entry && entry.name) || row.name || '')
    const skin = owned[0] || base
    pushArt(row, skin, entry)
  }

  // 只有一位招牌英雄时，第二张用同一英雄的另一款已拥有皮肤
  if (arts.length === 1 && rows.length) {
    const row = rows[0]
    const entry = findCollectionChampion(collection, row.championId)
    const owned = ownedSkinsSorted(entry)
    const base = baseSkinOf(entry, row.championId, (entry && entry.name) || row.name || '')
    const extras = [...owned, base].filter((skin) => Number(skin.id) !== Number(arts[0].skinId))
    for (const skin of extras) {
      if (pushArt(row, skin, entry)) break
    }
  }

  return arts
}
