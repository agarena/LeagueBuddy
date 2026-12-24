// 把 LeagueBuddy 的 matchAssets() 数据适配成阿卡丽组件使用的 AkariResourceProvider。
const MAP_NAMES = {
  11: '召唤师峡谷',
  12: '嚎哭深渊',
  21: '斗魂竞技场',
  22: '斗魂竞技场',
  30: '统治战场',
  33: '扭曲丛林',
  35: '屠夫之桥',
  36: '海克斯大乱斗'
}

const QUEUE_NAMES = {
  0: '自定义',
  400: '匹配模式',
  420: '单双排',
  430: '匹配模式',
  440: '灵活排位',
  450: '极地大乱斗',
  700: '冠军杯赛',
  830: '人机',
  840: '人机',
  850: '人机',
  900: '无限火力',
  1020: '无限乱斗',
  1300: '极限闪击',
  1400: '极限闪击',
  1700: '斗魂竞技场',
  1900: '无限乱斗',
  2400: '海克斯大乱斗',
  2401: '海克斯大乱斗',
  2402: '海克斯大乱斗'
}

const RARITIES = new Map([
  [1, 'kSilver'],
  [2, 'kGold'],
  [4, 'kGold'],
  [8, 'kPrismatic']
])

function championIcon(assets, id) {
  const entry = assets && assets.champions ? assets.champions[Number(id)] : null
  if (entry && entry.icon) return entry.icon
  return `lcu://lol-game-data/assets/v1/champion-icons/${Number(id)}.png`
}

export function createAkariResourceProvider(getAssets) {
  const read = () => getAssets() || {}
  const pick = (map, id) => {
    const assets = read()
    const bucket = assets[map]
    return bucket ? bucket[Number(id)] || null : null
  }

  const inlineItem = (id) => {
    const entry = pick('items', id)
    if (!entry) return { id: Number(id), name: '', iconPath: '' }
    return { id: Number(id), name: entry.name || '', iconPath: entry.icon || '' }
  }

  return {
    runtime: {
      locale: 'zh-CN',
      colorMode: 'dark'
    },
    assets: {
      resolve: (source) => source || null
    },
    champions: {
      ids: [],
      roles: () => [],
      name: (id) => {
        const entry = pick('champions', id)
        return entry ? entry.name || '' : ''
      },
      icon: (id) => {
        const assets = read()
        const entry = assets.champions ? assets.champions[Number(id)] : null
        if (!entry && !assets.champions) return null
        return { id: Number(id), iconPath: championIcon(assets, id) }
      },
      baseSplash: () => null,
      searchKeywords: () => [],
      aramBalance: () => null
    },
    queues: {
      name: (id) => QUEUE_NAMES[Number(id)] || ''
    },
    maps: {
      name: (id) => MAP_NAMES[Number(id)] || ''
    },
    items: {
      display: (id) => {
        const entry = pick('items', id)
        if (!entry) return null
        return {
          id: Number(id),
          name: entry.name || '',
          iconPath: entry.icon || '',
          descriptionHtml: entry.descriptionHtml || '',
          price: Number(entry.price) || 0,
          totalPrice: Number(entry.totalPrice) || Number(entry.price) || 0,
          from: Array.isArray(entry.from) ? entry.from.map(inlineItem) : [],
          to: Array.isArray(entry.to) ? entry.to.map(inlineItem) : []
        }
      }
    },
    perks: {
      name: (id) => {
        const entry = pick('perks', id)
        return entry ? entry.name || '' : ''
      },
      display: (id) => {
        const entry = pick('perks', id)
        if (!entry) return null
        return {
          id: Number(id),
          name: entry.name || '',
          iconPath: entry.icon || '',
          longDescriptionHtml: entry.longDescriptionHtml || '',
          endOfGameStatDescriptions: Array.isArray(entry.endOfGameStatDescriptions) ? entry.endOfGameStatDescriptions : []
        }
      }
    },
    perkStyles: {
      display: (id) => {
        const entry = pick('perkStyles', id)
        if (!entry) return null
        return {
          id: Number(id),
          name: entry.name || '',
          iconPath: entry.icon || '',
          tooltip: entry.tooltip || ''
        }
      }
    },
    summonerSpells: {
      name: (id) => {
        const entry = pick('spells', id)
        return entry ? entry.name || '' : ''
      },
      display: (id) => {
        const entry = pick('spells', id)
        if (!entry) return null
        return {
          id: Number(id),
          name: entry.name || '',
          iconPath: entry.icon || '',
          description: entry.description || '',
          cooldown: Number(entry.cooldown) || 0,
          summonerLevel: Number(entry.summonerLevel) || 0
        }
      }
    },
    augments: {
      rarities: RARITIES,
      name: (id) => {
        const entry = pick('augments', id)
        return entry ? entry.name || '' : ''
      },
      display: (id) => {
        const entry = pick('augments', id)
        if (!entry) return null
        const rarity = typeof entry.rarity === 'string' && entry.rarity.startsWith('k')
          ? entry.rarity
          : (RARITIES.get(Number(entry.rarity)) || 'kSilver')
        return {
          id: Number(id),
          name: entry.name || '',
          iconPath: entry.icon || '',
          rarity,
          tooltipHtml: entry.tooltipHtml || ''
        }
      }
    }
  }
}
