import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = process.cwd()

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) process.exit(result.status || 1)
}

function fail(message) {
  console.error('[sync-current] ' + message)
  process.exit(1)
}

const currentResources = path.join(ROOT, 'release', 'current', 'LeagueBuddy', '程序文件', 'resources')
if (!fs.existsSync(currentResources)) fail('找不到 release/current/LeagueBuddy，请先完成一次完整打包')

console.log('[sync-current] 打包 app.asar（不生成 zip、不重排）…')
run('npx', ['electron-builder', '--win', '--dir'])

const builtResources = path.join(ROOT, 'release', 'win-unpacked', 'resources')
const builtAsar = path.join(builtResources, 'app.asar')
if (!fs.existsSync(builtAsar)) fail('electron-builder 没有产出 app.asar')

try {
  fs.copyFileSync(builtAsar, path.join(currentResources, 'app.asar'))
  const builtUnpacked = path.join(builtResources, 'app.asar.unpacked')
  const currentUnpacked = path.join(currentResources, 'app.asar.unpacked')
  if (fs.existsSync(builtUnpacked)) {
    fs.mkdirSync(currentUnpacked, { recursive: true })
    const copy = spawnSync('robocopy', [builtUnpacked, currentUnpacked, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { stdio: 'ignore' })
    if (copy.status == null || copy.status >= 8) throw new Error('robocopy 同步 app.asar.unpacked 失败（退出码 ' + copy.status + '）')
  }
} catch (error) {
  fail('覆盖 release/current 失败，可能程序正在运行，请先关闭 LeagueBuddy 再重试：' + ((error && error.message) || error))
}

fs.rmSync(path.join(ROOT, 'release', 'win-unpacked'), { recursive: true, force: true })
console.log('[sync-current] 已同步 app.asar 到 release/current/LeagueBuddy（保留 userdata，未生成 zip）')
