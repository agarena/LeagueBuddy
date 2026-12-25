'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-release-tools-'))
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function shaFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase()
}

function py(code, args) {
  return spawnSync('python', ['-I', '-c', code, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

test('reorder-zip.py puts non-PE first, PE by slash depth, sets UTF-8 flags and keeps contents', () => {
  const dir = tempDir()
  try {
    const src = path.join(dir, 'in.zip')
    const dst = path.join(dir, 'out.zip')
    const create = py([
      'import sys, zipfile',
      "with zipfile.ZipFile(sys.argv[1], 'w') as z:",
      "    z.writestr('程序文件/resources/deep.node', 'node-content')",
      "    z.writestr('LeagueBuddy/LeagueBuddy.exe', 'outer-exe')",
      "    z.writestr('readme.txt', 'readme-content')",
      "    z.writestr('程序文件/a.dll', 'dll-content')",
      "    z.writestr('程序文件/中文.txt', '中文内容')",
    ].join('\n'), [src])
    assert.equal(create.status, 0, create.stderr)
    const srcSha = shaFile(src)
    const run = spawnSync('python', [path.join(ROOT, 'tools', 'reorder-zip.py'), src, dst], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr || run.stdout)
    assert.match(run.stdout, /entries=5 \(non_pe=2, pe=3\)/)
    assert.match(run.stdout, new RegExp(`size=${fs.statSync(dst).size}`))
    assert.ok(run.stdout.includes('sha256=' + shaFile(dst)))

    const inspect = py([
      'import sys, zipfile, hashlib, json',
      "z = zipfile.ZipFile(sys.argv[1])",
      "print(json.dumps({'names': z.namelist(), 'flags': [i.flag_bits for i in z.infolist()], 'hashes': {n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}}))",
    ].join('\n'), [dst])
    assert.equal(inspect.status, 0, inspect.stderr)
    const out = JSON.parse(inspect.stdout)
    assert.deepEqual(out.names, [
      'readme.txt',
      '程序文件/中文.txt',
      'LeagueBuddy/LeagueBuddy.exe',
      '程序文件/a.dll',
      '程序文件/resources/deep.node',
    ])
    assert.equal(out.flags.every((f) => (f & 0x800) !== 0), true)
    assert.equal(out.hashes['readme.txt'], crypto.createHash('sha256').update('readme-content').digest('hex'))
    assert.equal(out.hashes['程序文件/中文.txt'], crypto.createHash('sha256').update('中文内容', 'utf8').digest('hex'))
    assert.notEqual(shaFile(dst), srcSha)

    // 原地重排同样可用
    const inplace = spawnSync('python', [path.join(ROOT, 'tools', 'reorder-zip.py'), dst], { encoding: 'utf8' })
    assert.equal(inplace.status, 0, inplace.stderr || inplace.stdout)
    assert.ok(inplace.stdout.includes('sha256=' + shaFile(dst)))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('reorder-zip.py rejects path traversal and leaves output untouched', () => {
  const dir = tempDir()
  try {
    const bad = path.join(dir, 'bad.zip')
    const out = path.join(dir, 'out.zip')
    const create = py([
      'import sys, zipfile',
      "with zipfile.ZipFile(sys.argv[1], 'w') as z:",
      "    z.writestr('LeagueBuddy/ok.txt', 'ok')",
      "    z.writestr('../evil.txt', 'evil')",
    ].join('\n'), [bad])
    assert.equal(create.status, 0, create.stderr)
    const raw = fs.readFileSync(bad)
    const run = spawnSync('python', [path.join(ROOT, 'tools', 'reorder-zip.py'), bad, out], { encoding: 'utf8' })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /不安全路径/)
    assert.equal(fs.existsSync(out), false)
    assert.equal(fs.readFileSync(bad).equals(raw), true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('sync-release-site.mjs updates site files, preserves models, prunes old zips and aligns mtime', () => {
  const dir = tempDir()
  try {
    const site = path.join(dir, 'site')
    fs.mkdirSync(path.join(site, 'api'), { recursive: true })
    fs.mkdirSync(path.join(site, 'assets', 'downloads'), { recursive: true })
    fs.copyFileSync(path.join(ROOT, 'site', 'index.html'), path.join(site, 'index.html'))
    fs.copyFileSync(path.join(ROOT, 'site', 'changelog.html'), path.join(site, 'changelog.html'))
    fs.copyFileSync(path.join(ROOT, 'site', 'api', 'latest.json'), path.join(site, 'api', 'latest.json'))
    const oldLatest = JSON.parse(fs.readFileSync(path.join(site, 'api', 'latest.json'), 'utf8'))
    const oldZipName = path.basename(oldLatest.downloadUrl.split('?')[0])
    write(path.join(site, 'assets', 'downloads', oldZipName), 'old-main-zip')
    write(path.join(site, 'assets', 'downloads', 'LOL-Skin-Advisor-0.2.0-x64-models.zip'), 'models-zip')

    // 测试目标版本用独立虚构版本号，避免与仓库当前对外发布版本（如 1.2.0）撞名导致替换断言误命中
    const newVersion = '9.9.9'
    const zipName = `LeagueBuddy-${newVersion}-202612211230-x64.zip`
    const zipPath = path.join(dir, zipName)
    const zipContent = crypto.randomBytes(64 * 1024)
    write(zipPath, zipContent)
    const expectedSha = crypto.createHash('sha256').update(zipContent).digest('hex').toUpperCase()
    const releasesFile = path.join(dir, 'releases.json')
    write(releasesFile, JSON.stringify([
      { version: newVersion, publishedAt: '2026-12-21T12:30:00+08:00', notes: '最新版本说明', size: 100, sha256: 'a'.repeat(64) },
      { version: '1.1.2', publishedAt: '2026-12-20T10:00:00+08:00', notes: '中间版本说明' },
    ]))

    const args = [
      path.join(ROOT, 'tools', 'sync-release-site.mjs'),
      '--site', site,
      '--zip', zipPath,
      '--notes', `v${newVersion} 更新\n- 新功能一\n- 修复问题二`,
      '--releases-file', releasesFile,
    ]
    const run = spawnSync(process.execPath, args, { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr || run.stdout)
    assert.match(run.stdout, new RegExp(`version=${newVersion.replace(/\./g, '\\.')}`))
    assert.ok(run.stdout.includes('sha256=' + expectedSha))

    const latest = JSON.parse(fs.readFileSync(path.join(site, 'api', 'latest.json'), 'utf8'))
    assert.equal(latest.schemaVersion, 1)
    assert.equal(latest.version, newVersion)
    assert.equal(latest.sha256, expectedSha)
    assert.equal(latest.size, zipContent.length)
    assert.equal(latest.publishedAt, '2026-12-21T12:30:00+08:00')
    assert.ok(latest.downloadUrl.endsWith(`/assets/downloads/${zipName}?sharecode=2SLFJLFSPC`))
    assert.deepEqual(latest.models, oldLatest.models)
    assert.equal(latest.releases.length, 2)
    assert.equal(latest.releases[1].version, '1.1.2')

    const index = fs.readFileSync(path.join(site, 'index.html'), 'utf8')
    assert.ok(index.includes(zipName))
    assert.ok(index.includes('v' + newVersion))
    assert.ok(index.includes(expectedSha))
    assert.ok(index.includes((zipContent.length / 1048576).toFixed(1) + ' MB'))
    assert.ok(index.includes('2026-12-21'))
    assert.equal(index.includes(oldZipName), false)
    assert.equal(index.includes('v' + oldLatest.version), false)
    assert.equal(index.includes(oldLatest.sha256), false)
    assert.equal(index.includes('120.9 MB'), false)
    assert.ok(index.includes('123.1 MB'), 'models pack size must remain untouched')

    const changelog = fs.readFileSync(path.join(site, 'changelog.html'), 'utf8')
    assert.ok(changelog.includes(`data-version="${newVersion}"`))
    assert.ok(changelog.includes('id="v9-9-9"'))
    assert.ok(changelog.includes('发布于 2026年12月21日'))
    assert.ok(changelog.includes('<li>新功能一</li>'))
    assert.ok(changelog.includes('<li>修复问题二</li>'))
    assert.ok(changelog.includes(`下载 v${newVersion}`))
    assert.ok(changelog.includes(`MIT License · v${newVersion} · 2026-12-21`))
    assert.equal((changelog.match(/class="cl-latest"/g) || []).length, 1)
    assert.equal((changelog.match(/data-version="9\.9\.9"/g) || []).length, 1)

    const downloads = fs.readdirSync(path.join(site, 'assets', 'downloads')).sort()
    assert.deepEqual(downloads, [zipName, 'LOL-Skin-Advisor-0.2.0-x64-models.zip'].sort())
    assert.equal(fs.readFileSync(path.join(site, 'assets', 'downloads', zipName)).equals(zipContent), true)

    const expectedMtime = Date.UTC(2026, 11, 21, 4, 30, 0) / 1000
    for (const rel of ['index.html', 'api/latest.json', 'changelog.html']) {
      const stat = fs.statSync(path.join(site, rel))
      assert.ok(Math.abs(stat.mtimeMs / 1000 - expectedMtime) <= 2 * 3600, `${rel} mtime aligned`)
    }

    // 重复同步同一版本不应重复插入条目
    const again = spawnSync(process.execPath, args, { encoding: 'utf8' })
    assert.equal(again.status, 0, again.stderr || again.stdout)
    const changelog2 = fs.readFileSync(path.join(site, 'changelog.html'), 'utf8')
    assert.equal((changelog2.match(/data-version="1\.2\.0"/g) || []).length, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('update-current.mjs replaces runtime, preserves userdata, moves zip and cleans release artifacts', () => {
  const dir = tempDir()
  try {
    const releaseDir = path.join(dir, 'release')
    const source = path.join(releaseDir, 'portable', 'LeagueBuddy')
    write(path.join(source, 'LeagueBuddy.exe'), 'new-outer')
    write(path.join(source, '使用说明.txt'), 'new-readme')
    write(path.join(source, '程序文件', 'LeagueBuddyCore.exe'), 'new-inner')
    write(path.join(source, '程序文件', 'new.dll'), 'new-dll')
    write(path.join(source, '程序文件', 'resources', 'new.txt'), 'new-resource')
    write(path.join(source, '程序文件', 'userdata', 'should-not-copy.txt'), 'source-userdata')

    const currentRoot = path.join(releaseDir, 'current')
    const currentApp = path.join(currentRoot, 'LeagueBuddy')
    write(path.join(currentApp, 'LeagueBuddy.exe'), 'old-outer')
    write(path.join(currentApp, '程序文件', 'LeagueBuddyCore.exe'), 'old-inner')
    write(path.join(currentApp, '程序文件', 'old.dll'), 'old-dll')
    write(path.join(currentApp, '程序文件', 'userdata', 'data', 'keep.json'), '{"keep":true}')
    write(path.join(currentApp, '程序文件', 'userdata', 'startup.log'), 'log')
    write(path.join(currentRoot, 'LeagueBuddy-1.1.18-202612211100-x64.zip'), 'old-current-zip')
    write(path.join(releaseDir, 'win-unpacked', 'junk.txt'), 'junk')
    write(path.join(releaseDir, 'LeagueBuddy-1.1.17-202612211000-x64.zip'), 'old-root-zip')

    const zipName = `LeagueBuddy-${PKG.version}-202612211200-x64.zip`
    const zipPath = path.join(releaseDir, zipName)
    write(zipPath, 'new-zip-content')

    const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'update-current.mjs'), '--release-dir', releaseDir], {
      encoding: 'utf8',
    })
    assert.equal(run.status, 0, run.stderr || run.stdout)
    assert.match(run.stdout, /userdata=preserved/)
    assert.equal(fs.readFileSync(path.join(currentApp, 'LeagueBuddy.exe'), 'utf8'), 'new-outer')
    assert.equal(fs.readFileSync(path.join(currentApp, '程序文件', 'LeagueBuddyCore.exe'), 'utf8'), 'new-inner')
    assert.equal(fs.readFileSync(path.join(currentApp, '程序文件', 'new.dll'), 'utf8'), 'new-dll')
    assert.equal(fs.readFileSync(path.join(currentApp, '程序文件', 'resources', 'new.txt'), 'utf8'), 'new-resource')
    assert.equal(fs.existsSync(path.join(currentApp, '程序文件', 'old.dll')), false)
    assert.equal(fs.existsSync(path.join(currentApp, '程序文件', 'userdata', 'should-not-copy.txt')), false)
    assert.equal(fs.readFileSync(path.join(currentApp, '程序文件', 'userdata', 'data', 'keep.json'), 'utf8'), '{"keep":true}')
    assert.equal(fs.readFileSync(path.join(currentApp, '程序文件', 'userdata', 'startup.log'), 'utf8'), 'log')
    assert.deepEqual(fs.readdirSync(currentRoot).sort(), ['LeagueBuddy', zipName].sort())
    assert.deepEqual(fs.readdirSync(releaseDir), ['current'])
    assert.equal(fs.readFileSync(path.join(currentRoot, zipName), 'utf8'), 'new-zip-content')
    assert.equal(fs.readdirSync(currentRoot).some((n) => n.startsWith('.staging-')), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
