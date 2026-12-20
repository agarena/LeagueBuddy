import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = path.join(ROOT, 'data')
const VERSION = process.env.LOL_DDRAGON_VERSION || '16.24.1'

function getJson(url) {
  return new Promise((resolve, reject) => {
    const request = (target, redirects = 0) => {
      https.get(target, { rejectUnauthorized: false }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          if (redirects > 5) return reject(new Error('too many redirects'))
          return request(new URL(res.headers.location, target).href, redirects + 1)
        }
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error(`HTTP ${res.statusCode} ${target}`))
        }
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (error) {
            reject(error)
          }
        })
      }).on('error', reject)
    }
    request(url)
  })
}

async function main() {
  const base = `https://ddragon.leagueoflegends.com/cdn/${VERSION}/data/zh_CN`
  const [championDoc, itemDoc] = await Promise.all([
    getJson(`${base}/champion.json`),
    getJson(`${base}/item.json`),
  ])
  const fetchedAt = new Date().toISOString()

  const names = {}
  const titles = {}
  const aliases = {}
  for (const champ of Object.values(championDoc.data || {})) {
    const id = Number(champ.key)
    if (!Number.isFinite(id) || !champ.name) continue
    names[String(id)] = champ.title || champ.name
    titles[String(id)] = champ.name || ''
    aliases[String(id)] = champ.id || ''
  }
  fs.writeFileSync(
    path.join(DATA_DIR, 'champion-names.json'),
    JSON.stringify({ version: VERSION, source: `${base}/champion.json`, fetchedAt, names, titles, aliases }, null, 2) + '\n',
    'utf8'
  )

  const items = {}
  for (const [key, item] of Object.entries(itemDoc.data || {})) {
    const id = Number(key)
    if (!Number.isFinite(id) || !item) continue
    const stats = item.stats || {}
    items[String(id)] = {
      name: item.name || '',
      gold: Number(item.gold && item.gold.total) || 0,
      ad: Number(stats.FlatPhysicalDamageMod) || 0,
      ap: Number(stats.FlatMagicDamageMod) || 0,
      armor: Number(stats.FlatArmorMod) || 0,
      mr: Number(stats.FlatSpellBlockMod) || 0,
      hp: Number(stats.FlatHPPoolMod) || 0,
      tags: Array.isArray(item.tags) ? item.tags : [],
    }
  }
  fs.writeFileSync(
    path.join(DATA_DIR, 'item-stats.json'),
    JSON.stringify({ version: VERSION, source: `${base}/item.json`, fetchedAt, items }, null, 2) + '\n',
    'utf8'
  )

  const rates = {
    version: 1,
    source: 'Data Dragon 基础件金币校准',
    calibratedFrom: {
      ad: '长剑 350 金 = 10 AD → 35 金/点',
      ap: '增幅典籍 400 金 = 20 AP → 20 金/点',
      armor: '布甲 300 金 = 15 护甲 → 20 金/点',
      mr: '抗魔斗篷 400 金 = 20 魔抗 → 20 金/点',
      hp: '红水晶 400 金 = 150 生命 → 8/3 金/点',
    },
    ad: 35,
    ap: 20,
    armor: 20,
    mr: 20,
    hp: 8 / 3,
  }
  fs.writeFileSync(path.join(DATA_DIR, 'item-gold-rates.json'), JSON.stringify(rates, null, 2) + '\n', 'utf8')

  console.log(`champion names: ${Object.keys(names).length}, items: ${Object.keys(items).length}, version ${VERSION}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
