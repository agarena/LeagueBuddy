import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const PRODUCT = pkg.build.productName

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const body = token.slice(2)
    const eq = body.indexOf('=')
    if (eq >= 0) out[body.slice(0, eq)] = body.slice(eq + 1)
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[body] = argv[++i]
    else out[body] = true
  }
  return out
}

function exists(p) {
  try { return fs.existsSync(p) } catch { return false }
}

function removePath(p) {
  if (!exists(p)) return
  fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
}

function findDefaultSource(releaseDir) {
  for (const rel of ['portable', 'portable-alt']) {
    const dir = path.join(releaseDir, rel, PRODUCT)
    if (exists(path.join(dir, `${PRODUCT}.exe`))) return dir
  }
  return ''
}

function findDefaultZip(releaseDir, version) {
  const re = new RegExp(`^LeagueBuddy-${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{12}-x64\\.zip$`)
  const found = []
  for (const dir of [releaseDir, path.join(releaseDir, 'portable'), path.join(releaseDir, 'portable-alt')]) {
    if (!exists(dir)) continue
    for (const name of fs.readdirSync(dir)) {
      if (!re.test(name)) continue
      const full = path.join(dir, name)
      try {
        if (fs.statSync(full).isFile()) found.push({ full, mtime: fs.statSync(full).mtimeMs })
      } catch { /* 忽略 */ }
    }
  }
  found.sort((a, b) => b.mtime - a.mtime)
  return found[0] ? found[0].full : ''
}

function copySourceWithoutUserdata(source, dest) {
  const srcRoot = path.resolve(source)
  fs.cpSync(srcRoot, dest, {
    recursive: true,
    filter(src) {
      const rel = path.relative(srcRoot, src).replace(/\\/g, '/').toLowerCase()
      if (rel === '程序文件/userdata' || rel.startsWith('程序文件/userdata/')) return false
      return true
    },
  })
}

function moveChildren(fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true })
  for (const name of fs.readdirSync(fromDir)) {
    const from = path.join(fromDir, name)
    const to = path.join(toDir, name)
    try {
      fs.renameSync(from, to)
    } catch (error) {
      if (error && (error.code === 'EXDEV' || error.code === 'EPERM' || error.code === 'EACCES')) {
        fs.cpSync(from, to, { recursive: true })
        fs.rmSync(from, { recursive: true, force: true })
      } else {
        throw error
      }
    }
  }
}

function removeRuntimeExceptUserdata(appDir) {
  if (!exists(appDir)) return
  for (const name of fs.readdirSync(appDir)) {
    if (name.toLowerCase() === '程序文件') continue
    removePath(path.join(appDir, name))
  }
  const programDir = path.join(appDir, '程序文件')
  if (!exists(programDir)) return
  for (const name of fs.readdirSync(programDir)) {
    if (name.toLowerCase() === 'userdata') continue
    removePath(path.join(programDir, name))
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const releaseDir = path.resolve(String(args['release-dir'] || path.join(ROOT, 'release')))
  const version = String(args.version || pkg.version)
  let source = args.source ? path.resolve(String(args.source)) : findDefaultSource(releaseDir)
  let zip = args.zip ? path.resolve(String(args.zip)) : findDefaultZip(releaseDir, version)
  if (!source) throw new Error('找不到便携版产物目录（release/portable/' + PRODUCT + '），请先运行 npm run pack')
  if (!exists(source)) throw new Error('找不到便携版产物目录：' + source)
  if (!exists(path.join(source, `${PRODUCT}.exe`))) throw new Error('产物目录缺少外层启动器：' + path.join(source, `${PRODUCT}.exe`))
  if (!exists(path.join(source, '程序文件', `${PRODUCT}.exe`))) throw new Error('产物目录缺少主程序：' + path.join(source, '程序文件', `${PRODUCT}.exe`))
  if (!zip) throw new Error('找不到版本 ' + version + ' 的发布 zip，请传 --zip')
  if (!exists(zip)) throw new Error('找不到发布 zip：' + zip)
  const zipName = path.basename(zip)
  if (!new RegExp(`^LeagueBuddy-${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{12}-x64\\.zip$`).test(zipName)) {
    throw new Error('zip 文件名不符合当前版本或时间戳格式：' + zipName)
  }

  const currentRoot = path.join(releaseDir, 'current')
  const currentApp = path.join(currentRoot, PRODUCT)
  fs.mkdirSync(currentRoot, { recursive: true })
  const hadUserdata = exists(path.join(currentApp, '程序文件', 'userdata'))
  const staging = path.join(currentRoot, `.staging-${PRODUCT}-${process.pid}-${Date.now()}`)
  try {
    removePath(staging)
    fs.mkdirSync(staging, { recursive: true })
    copySourceWithoutUserdata(source, staging)
    if (!exists(path.join(staging, `${PRODUCT}.exe`)) || !exists(path.join(staging, '程序文件', `${PRODUCT}.exe`))) {
      throw new Error('暂存目录缺少主程序，无法覆盖')
    }

    if (exists(currentApp)) removeRuntimeExceptUserdata(currentApp)
    else fs.mkdirSync(currentApp, { recursive: true })

    // 根目录文件：先移动非程序文件，再合并程序文件目录
    for (const name of fs.readdirSync(staging)) {
      const from = path.join(staging, name)
      if (name.toLowerCase() === '程序文件') continue
      const to = path.join(currentApp, name)
      try { fs.renameSync(from, to) } catch (e) {
        if (e && (e.code === 'EXDEV' || e.code === 'EPERM' || e.code === 'EACCES')) {
          fs.cpSync(from, to, { recursive: true })
          removePath(from)
        } else throw e
      }
    }
    const stageProgram = path.join(staging, '程序文件')
    if (exists(stageProgram)) moveChildren(stageProgram, path.join(currentApp, '程序文件'))
    removePath(staging)

    const targetZip = path.join(currentRoot, zipName)
    if (path.resolve(zip) !== path.resolve(targetZip)) {
      if (exists(targetZip)) fs.rmSync(targetZip, { force: true })
      fs.copyFileSync(zip, targetZip)
      fs.rmSync(zip, { force: true })
    }
    for (const name of fs.readdirSync(currentRoot)) {
      const full = path.join(currentRoot, name)
      if (name === PRODUCT) continue
      if (name === zipName) continue
      removePath(full)
    }
    for (const name of fs.readdirSync(releaseDir)) {
      if (name === 'current') continue
      removePath(path.join(releaseDir, name))
    }
    if (!exists(path.join(currentApp, `${PRODUCT}.exe`)) || !exists(path.join(currentApp, '程序文件', `${PRODUCT}.exe`))) {
      throw new Error('覆盖后未找到主程序，请重新打包')
    }
    if (hadUserdata && !exists(path.join(currentApp, '程序文件', 'userdata'))) {
      throw new Error('覆盖后 userdata 丢失，请停止操作并检查备份')
    }
  } catch (error) {
    removePath(staging)
    throw error
  }

  console.log('current=' + currentApp)
  console.log('zip=' + path.join(currentRoot, zipName))
  console.log('userdata=' + (hadUserdata ? 'preserved' : 'none'))
  console.log('version=' + version)
}

try {
  main()
} catch (error) {
  console.error('[update-current] ' + ((error && error.message) || error))
  process.exit(1)
}
