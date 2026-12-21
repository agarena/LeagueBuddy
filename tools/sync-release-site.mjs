import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const DEFAULTS = {
  site: path.join(ROOT, 'site'),
  base: 'https://skin-advisor-58797.app.workbuddy.host/assets/downloads/',
  sharecode: '2SLFJLFSPC',
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const body = token.slice(2)
    const eq = body.indexOf('=')
    if (eq >= 0) {
      out[body.slice(0, eq)] = body.slice(eq + 1)
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[body] = argv[++i]
    } else {
      out[body] = true
    }
  }
  return out
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]))
}

function sha256File(file) {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024)
    while (true) {
      const read = fs.readSync(fd, buf, 0, buf.length, null)
      if (!read) break
      hash.update(buf.subarray(0, read))
    }
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex').toUpperCase()
}

function parseStampFromName(fileName) {
  const m = /-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})-x64\.zip$/i.exec(fileName)
  if (!m) return null
  const [, y, mo, d, h, min] = m.map(Number)
  const ms = Date.UTC(y, mo - 1, d, h - 8, min, 0, 0)
  if (!Number.isFinite(ms)) return null
  return {
    stamp: `${String(y)}${String(mo).padStart(2, '0')}${String(d).padStart(2, '0')}${String(h).padStart(2, '0')}${String(min).padStart(2, '0')}`,
    date: new Date(ms),
    iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+08:00`,
    day: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    cnDay: `${y}年${mo}月${d}日`,
  }
}

function stampFromDate(value) {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(value))
  if (!m) return null
  const [, y, mo, d, h = '00', min = '00'] = m
  const ms = Date.parse(String(value))
  return {
    stamp: `${y}${mo}${d}${h}${min}`,
    date: Number.isFinite(ms) ? new Date(ms) : new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h) - 8, Number(min))),
    iso: `${y}-${mo}-${d}T${h}:${min}:00+08:00`,
    day: `${y}-${mo}-${d}`,
    cnDay: `${Number(y)}年${Number(mo)}月${Number(d)}日`,
  }
}

function formatSize(bytes) {
  return (Number(bytes) / 1024 / 1024).toFixed(1) + ' MB'
}

function normalizeNotes(notes) {
  return String(notes || '').replace(/\r\n/g, '\n').trim().slice(0, 8000)
}

function notesToItems(notes) {
  const lines = String(notes || '').split('\n').map((line) => line.trim()).filter(Boolean)
  const items = []
  for (const line of lines) {
    if (/^v?\d+\.\d+\.\d+/.test(line) && lines.length > 1 && items.length === 0) continue
    items.push(line.replace(/^[-*·•]\s*/, ''))
  }
  return items.length ? items : ['本次更新内容请参见首页说明。']
}

function normalizeReleases(value) {
  if (!Array.isArray(value)) throw new Error('releases 必须是数组')
  return value.slice(0, 30).map((item) => {
    if (!item || typeof item !== 'object' || !/^\d+\.\d+\.\d+(?:[-+].+)?$/.test(String(item.version || ''))) {
      throw new Error('releases 中存在无效版本条目')
    }
    const rel = {
      version: String(item.version),
      publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt : '',
      notes: typeof item.notes === 'string' ? item.notes.slice(0, 1600) : '',
    }
    if (item.downloadUrl && /^https?:\/\//i.test(String(item.downloadUrl))) rel.downloadUrl = String(item.downloadUrl)
    if (item.sha256 && /^[a-f0-9]{64}$/i.test(String(item.sha256))) rel.sha256 = String(item.sha256).toUpperCase()
    if (Number.isFinite(Number(item.size)) && Number(item.size) > 0) rel.size = Math.round(Number(item.size))
    return rel
  })
}

function updateIndexHtml(html, { oldLatest, version, size, sha256, fileName, published }) {
  const oldVersion = String(oldLatest.version || '')
  const oldFileName = path.posix.basename(String(oldLatest.downloadUrl || '').split('?')[0])
  const oldSha = String(oldLatest.sha256 || '').toUpperCase()
  const oldSizeText = Number(oldLatest.size) > 0 ? formatSize(oldLatest.size) : ''
  const newSizeText = formatSize(size)
  const oldPublished = stampFromDate(oldLatest.publishedAt)
  let out = html

  if (oldFileName) out = out.split(oldFileName).join(fileName)
  if (oldVersion) {
    out = out.replace(new RegExp(`v${escapeRegExp(oldVersion)}(?![0-9])`, 'g'), 'v' + version)
    out = out.replace(new RegExp(`("softwareVersion"\\s*:\\s*")${escapeRegExp(oldVersion)}(")`), `$1${version}$2`)
  }
  if (oldPublished && oldPublished.day) {
    out = out.split(oldPublished.day).join(published.day)
  }
  if (oldSizeText && oldSizeText !== newSizeText) {
    out = out.replace(
      /(<meta name="description" content="[^"]*便携版 v[^，]+，)[\d.]+ MB/,
      `$1${newSizeText}`
    )
    out = out.replace(
      /(<meta name="twitter:description" content="[^"]*Windows 便携版 v[^，]+，)[\d.]+ MB/,
      `$1${newSizeText}`
    )
    out = out.replace(
      /(<p class="meta-line"><b>v[^<]+<\/b><span>Windows 10\/11 x64<\/span><span>)[\d.]+ MB(<\/span>)/,
      `$1${newSizeText}$2`
    )
    out = out.replace(
      /(<p class="dl-sub">Windows 10 \/ 11 x64 <span>·<\/span> )[\d.]+ MB( <span>·<\/span>)/,
      `$1${newSizeText}$2`
    )
    out = out.replace(
      /(<a class="btn btn-primary btn-xl btn-download"[\s\S]*?<small>)[\d.]+ MB(<\/small>)/,
      `$1${newSizeText}$2`
    )
  }
  if (oldSha) {
    out = out.replace(new RegExp(escapeRegExp(oldSha), 'gi'), sha256)
  }
  out = out.replace(/(<code id="shaText">)[^<]*(<\/code>)/, `$1${sha256}$2`)
  return out
}

function updateChangelogHtml(html, { version, notes, published, fileName }) {
  let out = html
  out = out.replace(
    /(<a class="btn btn-primary btn-small" href="index\.html#download">下载 )v[^<]+(<\/a>)/,
    `$1v${version}$2`
  )
  out = out.replace(
    /(<span class="foot-license">MIT License · )v[^<·]+( · )\d{4}-\d{2}-\d{2}(<\/span>)/,
    `$1v${version}$2${published.day}$3`
  )
  const hasEntry = new RegExp(`<article[^>]*data-version="${escapeRegExp(version)}"`).test(out)
  if (hasEntry) return out

  out = out.replace(/<span class="cl-latest">当前版本<\/span>\s*/g, '')
  const id = 'v' + version.replace(/[^0-9A-Za-z]+/g, '-').replace(/^-+|-+$/g, '')
  const items = notesToItems(notes).map((line) => `              <li>${escapeHtml(line)}</li>`).join('\n')
  const entry = `      <article class="cl-entry reveal" id="${escapeHtml(id)}" data-version="${escapeHtml(version)}">
        <header class="cl-entry-head">
          <div class="cl-meta">
            <span class="cl-version">v${escapeHtml(version)}</span>
            <time class="cl-date" datetime="${published.day}">发布于 ${published.cnDay}</time>
            <span class="cl-latest">当前版本</span>
          </div>
          <a class="btn btn-ghost btn-small" href="index.html#download">下载 v${escapeHtml(version)}</a>
        </header>
        <h2 class="cl-title">Release v${escapeHtml(version)}</h2>
        <div class="cl-blocks">
          <section class="cl-block cl-block-site" data-update-type="site">
            <header class="cl-block-head">
              <span class="cl-tag cl-tag-site">网站更新</span>
              <h3>下载页同步 ${escapeHtml(version)} 安装包</h3>
            </header>
            <ul class="cl-items">
              <li>下载页与版本信息 JSON 同步升级到 ${escapeHtml(version)}，安装包文件名、大小与 SHA256 全部更新。</li>
              <li>安装包 ${escapeHtml(fileName)} 已按发布规则重排并同步到下载目录。</li>
            </ul>
          </section>
          <section class="cl-block cl-block-app" data-update-type="app">
            <header class="cl-block-head">
              <span class="cl-tag cl-tag-app">安装包更新</span>
              <h3>${escapeHtml(version)} 更新</h3>
            </header>
            <ul class="cl-items">
${items}
            </ul>
          </section>
        </div>
      </article>

`
  const marker = /(<div class="cl-list">\s*\n?)/
  if (!marker.test(out)) throw new Error('changelog.html 中找不到 .cl-list 容器')
  out = out.replace(marker, (match) => match + entry)
  return out
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.zip) throw new Error('需要 --zip <最终安装包路径>')
  const zipPath = path.resolve(String(args.zip))
  if (!fs.existsSync(zipPath)) throw new Error('找不到安装包：' + zipPath)
  const fileName = path.basename(zipPath)
  const stampInfo = parseStampFromName(fileName)
  if (!stampInfo) throw new Error('安装包文件名必须形如 LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip：' + fileName)
  const version = String(args.version || (/^LeagueBuddy-(.+?)-\d{12}-x64\.zip$/.exec(fileName) || [])[1] || '')
  if (!/^\d+\.\d+\.\d+(?:[-+].+)?$/.test(version)) throw new Error('无法从文件名解析版本号，请传 --version')

  const siteDir = path.resolve(String(args.site || DEFAULTS.site))
  const downloadsDir = path.join(siteDir, 'assets', 'downloads')
  const latestPath = path.join(siteDir, 'api', 'latest.json')
  const indexPath = path.join(siteDir, 'index.html')
  const changelogPath = path.join(siteDir, 'changelog.html')
  for (const file of [latestPath, indexPath, changelogPath]) {
    if (!fs.existsSync(file)) throw new Error('缺少站点文件：' + file)
  }
  fs.mkdirSync(downloadsDir, { recursive: true })

  let notes = ''
  if (args['notes-file']) notes = fs.readFileSync(path.resolve(String(args['notes-file'])), 'utf8')
  else if (typeof args.notes === 'string') notes = args.notes
  notes = normalizeNotes(notes)
  if (!notes) throw new Error('请通过 --notes 或 --notes-file 提供更新说明')

  let releases = null
  if (args['releases-file']) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(String(args['releases-file'])), 'utf8'))
    releases = normalizeReleases(Array.isArray(raw) ? raw : raw.releases)
  }

  const published = args['published-at']
    ? stampFromDate(String(args['published-at']))
    : parseStampFromName(fileName)
  if (!published) throw new Error('无法解析发布日期，请传 --published-at（ISO 时间）')
  const publishedIso = args['published-at'] ? String(args['published-at']) : stampInfo.iso

  const sha256 = sha256File(zipPath)
  const size = fs.statSync(zipPath).size
  const targetZip = path.join(downloadsDir, fileName)
  if (path.resolve(zipPath) !== path.resolve(targetZip)) fs.copyFileSync(zipPath, targetZip)
  for (const name of fs.readdirSync(downloadsDir)) {
    if (!/^LeagueBuddy-.*-x64\.zip$/i.test(name)) continue
    if (name === fileName) continue
    fs.rmSync(path.join(downloadsDir, name), { force: true })
  }

  const oldLatest = JSON.parse(fs.readFileSync(latestPath, 'utf8').replace(/^\uFEFF/, ''))
  const base = String(args.base || DEFAULTS.base).replace(/\/?$/, '/')
  const sharecode = String(args.sharecode || DEFAULTS.sharecode)
  const downloadUrl = `${base}${encodeURIComponent(fileName)}?sharecode=${encodeURIComponent(sharecode)}`
  const latest = {
    schemaVersion: 1,
    version,
    publishedAt: publishedIso,
    notes,
    downloadUrl,
    sha256,
    size,
    ...(oldLatest.models ? { models: oldLatest.models } : {}),
    ...(releases ? { releases } : {}),
  }
  fs.writeFileSync(latestPath, JSON.stringify(latest, null, 2) + '\n', 'utf8')

  const oldIndex = fs.readFileSync(indexPath, 'utf8')
  const newIndex = updateIndexHtml(oldIndex, { oldLatest, version, size, sha256, fileName, published })
  fs.writeFileSync(indexPath, newIndex, 'utf8')

  const oldChangelog = fs.readFileSync(changelogPath, 'utf8')
  const newChangelog = updateChangelogHtml(oldChangelog, { version, notes, published, fileName })
  fs.writeFileSync(changelogPath, newChangelog, 'utf8')

  const mtime = published.date
  for (const file of [indexPath, latestPath, changelogPath, targetZip]) {
    try { fs.utimesSync(file, mtime, mtime) } catch { /* 时间对齐失败不阻断同步 */ }
  }

  console.log(`version=${version}`)
  console.log(`file=${fileName}`)
  console.log(`size=${size}`)
  console.log(`sha256=${sha256}`)
  console.log(`downloadUrl=${downloadUrl}`)
  console.log(`site=${siteDir}`)
  console.log(`publishedAt=${publishedIso}`)
}

try {
  main()
} catch (error) {
  console.error('[sync-site] ' + ((error && error.message) || error))
  process.exit(1)
}
