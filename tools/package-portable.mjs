import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { buildZipName, formatStamp, parseStamp } from './release-stamp.mjs'

const ROOT = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const productName = pkg.build.productName
const innerExeName = 'LeagueBuddyCore.exe'
const version = pkg.version
const unpacked = path.join(ROOT, process.env.PACK_UNPACKED || path.join('release', 'win-unpacked'))
const launcherSrc = path.join(ROOT, 'tools', 'launcher')
const stageRootDefault = path.join(ROOT, 'release', 'portable')
let stageRoot = stageRootDefault
try {
  fs.rmSync(stageRoot, { recursive: true, force: true })
} catch {
  console.log('[pack] release/portable 清理受阻（旧文件被系统占用），改用备用 stage 目录')
  stageRoot = process.env.PACK_STAGE_DIR || path.join(ROOT, 'release', 'portable-alt')
  fs.rmSync(stageRoot, { recursive: true, force: true })
}
const stage = path.join(stageRoot, productName)
const appDir = path.join(stage, '程序文件')
const stamp = process.env.PACK_STAMP || formatStamp()
if (parseStamp(stamp) == null) {
  console.error('[pack] PACK_STAMP 必须是 YYYYMMDDHHMM 格式：' + stamp)
  process.exit(1)
}
const zipPath = path.join(ROOT, 'release', buildZipName(version, stamp))

function fail(message) {
  console.error('[pack] ' + message)
  process.exit(1)
}

if (!fs.existsSync(unpacked)) fail('找不到 release/win-unpacked，先运行 electron-builder --win --dir')

console.log('[pack] stage 目录：' + path.relative(ROOT, stageRoot))
fs.mkdirSync(appDir, { recursive: true })

console.log('[pack] 搬运 Electron 运行时 → 程序文件/')
for (const name of fs.readdirSync(unpacked)) {
  const from = path.join(unpacked, name)
  const to = path.join(appDir, name)
  try {
    fs.renameSync(from, to)
  } catch {

    console.log(`[pack] rename 被占用，改用 robocopy 复制：${name}`)
    const r = spawnSync('robocopy', [from, to, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { stdio: 'inherit' })
    if (r.status == null || r.status > 7) {
      console.log('[pack] robocopy 失败，改用 cpSync 复制')
      fs.cpSync(from, to, { recursive: true })
    }
  }
}

const innerReadme = path.join(appDir, '使用说明.txt')
if (fs.existsSync(innerReadme)) fs.rmSync(innerReadme, { force: true })
fs.copyFileSync(path.join(ROOT, 'docs', '使用说明.txt'), path.join(stage, '使用说明.txt'))

console.log('[pack] 编译启动器')
const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
]
const csc = cscCandidates.find((p) => fs.existsSync(p))
if (!csc) fail('找不到 csc.exe（.NET Framework 4），无法编译启动器')

const icon = path.join(ROOT, 'build', 'icon.ico')
const cscArgs = [
  '/nologo',
  '/target:winexe',
  '/platform:anycpu',
  '/codepage:65001',
  '/r:System.Windows.Forms.dll',
]
if (fs.existsSync(icon)) cscArgs.push('/win32icon:' + icon)
cscArgs.push(
  '/win32manifest:' + path.join(launcherSrc, 'launcher.manifest'),
  '/out:' + path.join(stage, `${productName}.exe`),
  path.join(launcherSrc, 'Launcher.cs')
)
execFileSync(csc, cscArgs, { stdio: 'inherit' })

console.log('[pack] 编译旧版兼容转发入口（程序文件/LeagueBuddy.exe）')
const forwarderOut = path.join(appDir, `${productName}.exe`)
const forwarderSrc = path.join(launcherSrc, 'Forwarder.cs')
if (!fs.existsSync(forwarderSrc)) fail('找不到 tools/launcher/Forwarder.cs')
execFileSync(csc, [
  '/nologo',
  '/target:winexe',
  '/platform:anycpu',
  '/codepage:65001',
  '/r:System.Windows.Forms.dll',
  '/out:' + forwarderOut,
  forwarderSrc,
], { stdio: 'inherit' })
if (!fs.existsSync(forwarderOut)) fail('兼容转发入口编译失败：' + forwarderOut)

console.log('[pack] 编译更新程序')
const updaterOut = path.join(appDir, 'LeagueBuddyUpdater.exe')
const updaterSrc = path.join(ROOT, 'tools', 'updater', 'Updater.cs')
if (!fs.existsSync(updaterSrc)) fail('找不到 tools/updater/Updater.cs')
const updaterArgs = [
  '/nologo',
  '/target:winexe',
  '/platform:anycpu',
  '/codepage:65001',
  '/r:System.IO.Compression.dll',
  '/win32manifest:' + path.join(launcherSrc, 'launcher.manifest'),
  '/out:' + updaterOut,
  updaterSrc,
]
if (fs.existsSync(icon)) updaterArgs.splice(updaterArgs.length - 1, 0, '/win32icon:' + icon)
execFileSync(csc, updaterArgs, { stdio: 'inherit' })
if (!fs.existsSync(updaterOut)) fail('更新程序编译失败：' + updaterOut)
if (!fs.existsSync(path.join(stage, `${productName}.exe`))) fail('启动器编译失败')
if (!fs.existsSync(path.join(appDir, innerExeName))) fail('主程序缺失：' + path.join(appDir, innerExeName))

console.log('[pack] 生成 zip → ' + path.relative(ROOT, zipPath))
if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true })
const zipScript = [
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  '[System.IO.Compression.ZipFile]::CreateFromDirectory($env:PACK_SRC, $env:PACK_ZIP, [System.IO.Compression.CompressionLevel]::Optimal, $true)',
].join('; ')
const zipResult = spawnSync(
  'powershell.exe',
  ['-NoProfile', '-NonInteractive', '-Command', zipScript],
  {
    env: { ...process.env, PACK_SRC: stage, PACK_ZIP: zipPath },
    stdio: 'inherit',
  }
)
if (zipResult.status !== 0) fail('zip 生成失败')

console.log('[pack] 重排 zip 条目（非 PE 在前，PE 按路径深度垫底，UTF-8 标记）')
const reorderScript = path.join(ROOT, 'tools', 'reorder-zip.py')
const reorder = spawnSync('python', [reorderScript, zipPath], { stdio: 'inherit' })
if (reorder.error) fail('无法执行 Python 重排 zip：' + reorder.error.message)
if (reorder.status !== 0) fail('zip 条目重排失败')

const size = fs.statSync(zipPath).size
const zipSha = (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex').toUpperCase()
console.log(`[pack] 完成：${path.relative(ROOT, stage)} → ${path.relative(ROOT, zipPath)} (${(size / 1048576).toFixed(1)} MB)`)
console.log(`[pack] SHA256=${zipSha}`)
