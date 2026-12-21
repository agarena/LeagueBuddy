'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { resolveUserDataDir, isWritableDir } = require('../electron/user-data')

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-userdata-test-'))
}

test('resolveUserDataDir uses portable userdata beside exe when writable', () => {
  const root = tempRoot()
  try {
    const exeDir = path.join(root, '测试 目录', '程序文件')
    fs.mkdirSync(exeDir, { recursive: true })
    const choice = resolveUserDataDir({
      isPackaged: true,
      exePath: path.join(exeDir, 'LeagueBuddy.exe'),
      env: { LOCALAPPDATA: path.join(root, 'local') },
      osImpl: { homedir: () => root, tmpdir: () => path.join(root, 'tmp') },
    })
    assert.equal(choice.source, 'portable')
    assert.equal(choice.fallback, false)
    assert.equal(choice.dir, path.join(exeDir, 'userdata'))
    assert.equal(fs.existsSync(choice.dir), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('resolveUserDataDir falls back to LocalAppData then temp when portable dir cannot be written', () => {
  const root = tempRoot()
  try {
    const exeDir = path.join(root, '程序文件')
    fs.mkdirSync(exeDir, { recursive: true })
    const portable = path.join(exeDir, 'userdata')
    const local = path.join(root, 'local')
    const fakeFs = {
      mkdirSync(dir, opts) {
        if (dir === portable) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
        return fs.mkdirSync(dir, opts)
      },
      writeFileSync: (...args) => fs.writeFileSync(...args),
      rmSync: (...args) => fs.rmSync(...args),
    }
    const choice = resolveUserDataDir({
      isPackaged: true,
      exePath: path.join(exeDir, 'LeagueBuddy.exe'),
      env: { LOCALAPPDATA: local },
      fsImpl: fakeFs,
      osImpl: { homedir: () => root, tmpdir: () => path.join(root, 'tmp') },
    })
    assert.equal(choice.source, 'localappdata')
    assert.equal(choice.fallback, true)
    assert.equal(choice.dir, path.join(local, 'LeagueBuddy'))
    assert.ok(choice.failures.some((f) => f.dir === portable))
    assert.equal(fs.existsSync(path.join(choice.dir, 'data')), false)
    assert.equal(isWritableDir(choice.dir), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('resolveUserDataDir uses project dev directory in development mode', () => {
  const root = tempRoot()
  try {
    const choice = resolveUserDataDir({
      isPackaged: false,
      exePath: '',
      appPath: path.join(root, '项目 目录'),
      env: {},
      osImpl: { homedir: () => root, tmpdir: () => path.join(root, 'tmp') },
    })
    assert.equal(choice.source, 'dev')
    assert.equal(choice.dir, path.join(root, '项目 目录', '.dev-userdata'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('prestige and release store data under configured userData instead of app bundle', () => {
  const root = tempRoot()
  try {
    const prestige = require('../core/prestige')
    const release = require('../core/release')
    const userData = path.join(root, 'userdata')
    prestige.configure({ userDataDir: userData })
    release.configure({ userDataDir: userData })
    assert.equal(prestige.getFile(), path.join(userData, 'data', 'prestige-chromas.json'))
    assert.equal(release.getFile(), path.join(userData, 'data', 'skin-release.json'))
    assert.equal(prestige.getFile().includes('app.asar'), false)
    assert.equal(release.getFile().includes('app.asar'), false)
    // 读取时仍可回退内置 data 文件
    assert.ok(prestige.load())
    assert.ok(release.load())
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
