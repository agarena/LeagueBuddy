// 一次性缓存试验用皮肤原画（来源：Data Dragon 公共静态资源；规则：skinId = championId * 1000 + 原画编号）。
// 运行后页面只读本地 public/game-assets/showcase/skins/*.jpg；缺失图片时卡片回退到渐变占位。
import fs from 'node:fs/promises'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const projectRoot = path.resolve(experimentRoot, '../..')
const outDir = path.join(experimentRoot, 'public', 'game-assets', 'showcase', 'skins')

const bundle = await build({
  entryPoints: [path.join(projectRoot, 'src/mock.js')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
})
const mock = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

const tasks = []
for (const champ of mock.mockCollection.champions) {
  for (const skin of champ.skins || []) {
    if (skin.isBase) continue
    const num = Number(skin.id) % 1000
    tasks.push({
      id: skin.id,
      name: skin.name,
      url: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champ.alias}_${num}.jpg`,
      dest: path.join(outDir, `${skin.id}.jpg`),
    })
  }
}

function download(url, redirects = 4, attempt = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'LeagueBuddyShowcaseLab/0.1', Accept: 'image/jpeg,image/*' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        resolve(download(new URL(res.headers.location, url).href, redirects - 1, attempt))
        return
      }
      if (res.statusCode !== 200) {
        res.resume()
        if (attempt < 2) setTimeout(() => resolve(download(url, redirects, attempt + 1)), 500)
        else reject(new Error(`HTTP ${res.statusCode}`))
        return
      }
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve(Buffer.concat(chunks)))
    })
    req.setTimeout(20000, () => req.destroy(new Error('timeout')))
    req.on('error', (error) => {
      if (attempt < 2) setTimeout(() => resolve(download(url, redirects, attempt + 1)), 600)
      else reject(error)
    })
  })
}

let downloaded = 0
let cached = 0
const missing = []
await fs.mkdir(outDir, { recursive: true })
let cursor = 0
await Promise.all(
  Array.from({ length: Math.min(4, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++]
      try {
        const stat = await fs.stat(task.dest).catch(() => null)
        if (stat && stat.size > 1000) {
          cached += 1
          continue
        }
        const buffer = await download(task.url)
        if (!buffer.length) throw new Error('empty')
        await fs.writeFile(task.dest, buffer)
        downloaded += 1
      } catch (error) {
        missing.push(`${task.id} ${task.name}: ${error.message}`)
      }
    }
  })
)

console.log(JSON.stringify({ total: tasks.length, downloaded, cached, missingCount: missing.length, missing: missing.slice(0, 10) }, null, 2))
