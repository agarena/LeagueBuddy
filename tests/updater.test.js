'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const archiver = require('archiver')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
]
const csc = cscCandidates.find((p) => fs.existsSync(p))

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-updater-test-'))
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, 'utf8')
}

function createZip(zipPath, entries) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', resolve)
    archive.on('error', reject)
    archive.pipe(output)
    for (const [name, content] of entries) archive.append(content, { name })
    archive.finalize()
  })
}

function compileUpdater(outDir) {
  const exe = path.join(outDir, 'LeagueBuddyUpdater-test.exe')
  const result = spawnSync(csc, [
    '/nologo',
    '/target:winexe',
    '/platform:anycpu',
    '/codepage:65001',
    '/r:System.IO.Compression.dll',
    '/out:' + exe,
    path.join(ROOT, 'tools', 'updater', 'Updater.cs'),
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, `csc failed: ${result.stdout || ''}${result.stderr || ''}`)
  return exe
}

function makeOldInstall(target) {
  writeFile(path.join(target, 'LeagueBuddy.exe'), 'old-outer')
  writeFile(path.join(target, '使用说明.txt'), 'old-readme')
  writeFile(path.join(target, '程序文件', 'LeagueBuddy.exe'), 'old-inner')
  writeFile(path.join(target, '程序文件', 'old.dll'), 'old-dll')
  writeFile(path.join(target, '程序文件', 'resources', 'old.txt'), 'old-resource')
  writeFile(path.join(target, '程序文件', 'userdata', 'data', 'keep.json'), '{"keep":true}')
  writeFile(path.join(target, '程序文件', 'userdata', 'startup.log'), 'startup log')
}

test('compiled updater replaces runtime, preserves userdata and rejects zip traversal', { skip: !csc }, async () => {
  const dir = tempDir()
  try {
    const updater = compileUpdater(dir)
    const target = path.join(dir, '中文 路径', 'LeagueBuddy')
    makeOldInstall(target)

    const zipPath = path.join(dir, 'LeagueBuddy-1.1.20-202612211200-x64.zip')
    await createZip(zipPath, [
      ['LeagueBuddy/LeagueBuddy.exe', 'new-outer'],
      ['LeagueBuddy/使用说明.txt', 'new-readme'],
      ['LeagueBuddy/程序文件/LeagueBuddyCore.exe', 'new-inner'],
      ['LeagueBuddy/程序文件/LeagueBuddy.exe', 'new-forwarder'],
      ['LeagueBuddy/程序文件/new.dll', 'new-dll'],
      ['LeagueBuddy/程序文件/resources/new.txt', 'new-resource'],
    ])
    const logFile = path.join(target, '程序文件', 'userdata', 'update.log')
    const resultFile = path.join(target, '程序文件', 'userdata', 'updates', 'last-result.json')
    const args = [
      '--zip', zipPath,
      '--target', target,
      '--wait-pid', '0',
      '--log', logFile,
      '--result', resultFile,
      '--version', '1.1.20',
      '--from-version', '1.1.18',
    ]
    const run = spawnSync(updater, args, { encoding: 'utf8', timeout: 20000 })
    assert.equal(run.status, 0, run.error ? String(run.error) : `updater failed ${run.stdout || ''}${run.stderr || ''}`)
    assert.equal(fs.readFileSync(path.join(target, 'LeagueBuddy.exe'), 'utf8'), 'new-outer')
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'LeagueBuddyCore.exe'), 'utf8'), 'new-inner')
    assert.equal(fs.existsSync(path.join(target, '程序文件', 'LeagueBuddy.exe')), false)
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'new.dll'), 'utf8'), 'new-dll')
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'resources', 'new.txt'), 'utf8'), 'new-resource')
    assert.equal(fs.existsSync(path.join(target, '程序文件', 'old.dll')), false)
    assert.equal(fs.existsSync(path.join(target, '程序文件', 'resources', 'old.txt')), false)
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'userdata', 'data', 'keep.json'), 'utf8'), '{"keep":true}')
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'userdata', 'startup.log'), 'utf8'), 'startup log')
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
    assert.equal(result.status, 'installed')
    assert.equal(result.version, '1.1.20')
    assert.equal(fs.readFileSync(logFile, 'utf8').includes('更新完成'), true)
    assert.equal(fs.readdirSync(path.dirname(target)).some((n) => n.includes('.lb-')), false)

    // 含路径穿越的更新包必须被拒绝，旧版本保持可用
    const badTarget = path.join(dir, 'badtarget', 'LeagueBuddy')
    makeOldInstall(badTarget)
    const badZip = path.join(dir, 'bad.zip')
    const py = [
      'import sys, zipfile',
      "with zipfile.ZipFile(sys.argv[1], 'w') as z:",
      "    z.writestr('LeagueBuddy/LeagueBuddy.exe', 'bad')",
      "    z.writestr('LeagueBuddy/程序文件/LeagueBuddyCore.exe', 'bad')",
      "    z.writestr('LeagueBuddy/../evil.txt', 'evil')",
    ].join('\n')
    const pyRun = spawnSync('python', ['-I', '-c', py, badZip], { encoding: 'utf8' })
    assert.equal(pyRun.status, 0, pyRun.stderr || 'python zip creation failed')
    const badResult = path.join(badTarget, '程序文件', 'userdata', 'updates', 'last-result.json')
    const badRun = spawnSync(updater, [
      '--zip', badZip,
      '--target', badTarget,
      '--wait-pid', '0',
      '--log', path.join(badTarget, '程序文件', 'userdata', 'update.log'),
      '--result', badResult,
      '--version', '1.1.20',
    ], { encoding: 'utf8', timeout: 20000 })
    assert.equal(badRun.status, 1)
    assert.equal(fs.readFileSync(path.join(badTarget, 'LeagueBuddy.exe'), 'utf8'), 'old-outer')
    assert.equal(fs.readFileSync(path.join(badTarget, '程序文件', 'old.dll'), 'utf8'), 'old-dll')
    assert.equal(fs.existsSync(path.join(badTarget, 'evil.txt')), false)
    assert.equal(fs.existsSync(path.join(dir, 'bad.zip')), true)
    const badRes = JSON.parse(fs.readFileSync(badResult, 'utf8'))
    assert.equal(badRes.status, 'failed')
    assert.equal(badRes.code, 'UPDATE_PACKAGE_INVALID')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('updater waits for target process timeout and leaves old install intact', { skip: !csc }, () => {
  const dir = tempDir()
  const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'ignore' })
  try {
    const updater = compileUpdater(dir)
    const target = path.join(dir, 'target', 'LeagueBuddy')
    makeOldInstall(target)
    const zipPath = path.join(dir, 'new.zip')
    // 同步写入最小 zip 由 python 完成，避免异步 archiver 与外层同步测试冲突
    const py = [
      'import sys, zipfile',
      "with zipfile.ZipFile(sys.argv[1], 'w') as z:",
      "    z.writestr('LeagueBuddy/LeagueBuddy.exe', 'new-outer')",
      "    z.writestr('LeagueBuddy/程序文件/LeagueBuddyCore.exe', 'new-inner')",
    ].join('\n')
    const pyRun = spawnSync('python', ['-I', '-c', py, zipPath], { encoding: 'utf8' })
    assert.equal(pyRun.status, 0, pyRun.stderr || 'python zip creation failed')
    const resultFile = path.join(target, '程序文件', 'userdata', 'updates', 'last-result.json')
    const run = spawnSync(updater, [
      '--zip', zipPath,
      '--target', target,
      '--wait-pid', String(child.pid),
      '--wait-timeout', '400',
      '--log', path.join(target, '程序文件', 'userdata', 'update.log'),
      '--result', resultFile,
      '--version', '1.1.20',
    ], { encoding: 'utf8', timeout: 20000 })
    assert.equal(run.status, 1)
    assert.equal(fs.readFileSync(path.join(target, 'LeagueBuddy.exe'), 'utf8'), 'old-outer')
    assert.equal(fs.readFileSync(path.join(target, '程序文件', 'old.dll'), 'utf8'), 'old-dll')
    const res = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
    assert.equal(res.status, 'failed')
    assert.equal(res.code, 'UPDATE_APPLY_LOCKED')
  } finally {
    try { child.kill() } catch { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
