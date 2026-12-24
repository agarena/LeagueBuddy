'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')

const ROOT = path.resolve(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')
const modelDir = path.join(ROOT, 'resources', 'models', 'asr-zh')
const modelManifest = JSON.parse(fs.readFileSync(path.join(modelDir, 'MODEL.json'), 'utf8'))
const requiredModelFiles = ['encoder.int8.onnx', 'decoder.onnx', 'joiner.int8.onnx', 'tokens.txt', 'bpe.model']

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(file) : [file]
  })
}

for (const lifecycle of ['prepack', 'predev', 'prestart']) {
  test(`${lifecycle} builds native before vendor bundles`, () => {
    assert.equal(pkg.scripts[lifecycle], 'npm run build:native && npm run build:vendor')
  })
}

test('native build forces Python UTF-8 to avoid Windows GBK project parsing failures', () => {
  assert.match(pkg.scripts['build:native'], /^cross-env\s+PYTHONUTF8=1\s+node\s+/)
})

test('start and dev use the Electron launcher instead of Electron Node mode', () => {
  assert.equal(pkg.scripts.start, 'node tools/start-electron.js .')
  assert.match(pkg.scripts.dev, /node tools\/start-electron\.js \./)
  assert.doesNotMatch(`${pkg.scripts.start}\n${pkg.scripts.dev}`, /ELECTRON_RUN_AS_NODE/)
})

test('Electron launcher removes ELECTRON_RUN_AS_NODE before spawning', () => {
  const launcher = path.join(ROOT, 'tools', 'start-electron.js')
  assert.ok(fs.existsSync(launcher), 'tools/start-electron.js must exist')
  const { launchElectron } = require(launcher)
  const env = { ELECTRON_RUN_AS_NODE: '', VITE_DEV_URL: 'http://127.0.0.1:5199' }
  const child = {}
  let spawned
  const returned = launchElectron({
    electronPath: 'C:/fake/electron.exe',
    args: ['.'],
    env,
    spawn: (...args) => { spawned = args; return child },
  })
  assert.equal(returned, child)
  assert.equal(spawned[0], 'C:/fake/electron.exe')
  assert.deepEqual(spawned[1], ['.'])
  assert.equal(spawned[2].stdio, 'inherit')
  assert.equal(Object.hasOwn(spawned[2].env, 'ELECTRON_RUN_AS_NODE'), false)
  assert.equal(spawned[2].env.VITE_DEV_URL, 'http://127.0.0.1:5199')
  assert.equal(env.ELECTRON_RUN_AS_NODE, '', 'launcher must not mutate the caller environment')
})

test('asarUnpack includes native addons, sherpa runtime, and utilityProcess worker scripts', () => {
  assert.ok(pkg.build.asarUnpack.includes('**/*.node'))
  assert.ok(pkg.build.asarUnpack.includes('**/*.dll'))
  assert.ok(pkg.build.asarUnpack.includes('electron/voice-worker.js'))
  assert.ok(pkg.build.asarUnpack.includes('electron/voice-protocol.js'))
  assert.ok(pkg.build.asarUnpack.includes('node_modules/sherpa-onnx-node/**'))
  assert.ok(pkg.build.asarUnpack.includes('node_modules/sherpa-onnx-win-x64/**'))
})

test('optional ASR models stay out of the main portable package', () => {
  assert.ok(Array.isArray(pkg.build.extraResources), 'extraResources must be configured')
  assert.equal(
    pkg.build.extraResources.some((entry) => entry.from === 'resources/models/asr-zh'),
    false,
    'local speech models are distributed as the optional model pack, keeping the main zip at ~120 MB'
  )
  assert.ok(
    pkg.build.extraResources.some((entry) => entry.from === 'resources/report' && entry.to === 'report'),
    'report resources remain beside app.asar'
  )
})

test('安装包语言包只保留 zh-CN 与 en-US（build.electronLanguages 存在时校验）', () => {
  const languages = pkg.build.electronLanguages
  if (languages === undefined) return
  assert.ok(Array.isArray(languages), 'build.electronLanguages 必须是数组')
  assert.ok(languages.length > 0, 'build.electronLanguages 不能为空')
  assert.equal(new Set(languages).size, languages.length, 'electronLanguages 不应有重复项')
  for (const language of languages) {
    assert.ok(
      ['zh-CN', 'en-US'].includes(language),
      `electronLanguages 只允许 zh-CN、en-US，实际包含 ${language}`
    )
  }
  assert.ok(languages.includes('zh-CN'), '必须保留 zh-CN 语言包')
  assert.ok(languages.includes('en-US'), '必须保留 en-US 回退语言包')
})

test('打包脚本按 electronLanguages 清理多余语言包，并校验语音模型与原生输入运行库仍在', () => {
  const pack = fs.readFileSync(path.join(ROOT, 'tools', 'package-portable.mjs'), 'utf8')
  assert.match(pack, /pkg\.build\.electronLanguages/)
  assert.match(pack, /localesDir = path\.join\(appDir, 'locales'\)/)
  assert.match(pack, /\.endsWith\('\.pak'\)/)
  assert.match(pack, /语言包缺失/)
  for (const dll of ['onnxruntime.dll', 'onnxruntime_providers_shared.dll', 'sherpa-onnx-c-api.dll', 'sherpa-onnx.node']) {
    assert.ok(pack.includes(dll), `打包脚本缺少语音模型运行库校验：${dll}`)
  }
  assert.match(pack, /akari-input-win64\.node/)
  assert.match(pack, /缺少运行库/)
})

test('语音模型运行库随主包打包，且不会被 build.files 排除规则误删', () => {
  const sherpaDir = path.join(ROOT, 'node_modules', 'sherpa-onnx-win-x64')
  for (const name of ['onnxruntime.dll', 'onnxruntime_providers_shared.dll', 'sherpa-onnx-c-api.dll', 'sherpa-onnx.node']) {
    assert.ok(fs.existsSync(path.join(sherpaDir, name)), `缺少语音模型运行库源文件：${name}`)
  }
  assert.ok(pkg.build.asarUnpack.includes('node_modules/sherpa-onnx-win-x64/**'))
  assert.ok(pkg.build.asarUnpack.includes('node_modules/sherpa-onnx-node/**'))
  const excludes = pkg.build.files.filter((pattern) => pattern.startsWith('!'))
  assert.equal(
    excludes.some((pattern) => /sherpa|\.dll|\.node/i.test(pattern)),
    false,
    'build.files 的排除规则不得命中语音模型 dll 或原生模块'
  )
  assert.ok(pkg.build.files.includes('electron/**/*'))
})

test('zip 重排规则未被破坏：非 PE 在前、PE 按路径深度垫底、UTF-8 标记与内容校验', () => {
  const reorder = fs.readFileSync(path.join(ROOT, 'tools', 'reorder-zip.py'), 'utf8')
  assert.match(reorder, /PE_EXTS = \{'\.exe', '\.dll', '\.node'\}/)
  assert.match(reorder, /return \(0, 0, index\)/)
  assert.match(reorder, /depth = info\.filename\.count\('\/'\)/)
  assert.match(reorder, /return \(1, depth, index\)/)
  assert.match(reorder, /flag_bits \| 0x800/)
  assert.match(reorder, /重排后条目顺序校验失败/)
  assert.match(reorder, /重排后文件内容校验失败/)
  assert.match(reorder, /重排后 UTF-8 标记缺失/)
  const pack = fs.readFileSync(path.join(ROOT, 'tools', 'package-portable.mjs'), 'utf8')
  const reorderIndex = pack.indexOf("path.join(ROOT, 'tools', 'reorder-zip.py')")
  const shaIndex = pack.indexOf('[pack] SHA256=')
  assert.ok(reorderIndex > 0 && shaIndex > reorderIndex, '打包流程必须先重排 zip 再输出 SHA256')
  assert.match(pack, /if \(reorder\.status !== 0\) fail\('zip 条目重排失败'\)/)
  assert.match(pack, /buildZipName\(version, stamp\)/)
})

test('third-party notices and vendored Akari license are included in the package', () => {
  assert.ok(pkg.build.files.includes('core/**/*'))
  assert.ok(
    pkg.build.extraFiles.some((entry) =>
      entry.from === 'THIRD_PARTY_NOTICES.md' && entry.to === 'THIRD_PARTY_NOTICES.md'
    )
  )
  assert.match(fs.readFileSync(path.join(ROOT, 'vendor', 'league-akari', 'LICENSE'), 'utf8'), /MIT License/)
})

test('third-party notices document required licenses and local Akari patches', () => {
  assert.match(notices, /League Akari[\s\S]*?License: MIT/)
  assert.match(notices, /sherpa-onnx-node[\s\S]*?Apache-2\.0/)
  assert.match(notices, /Model:[\s\S]*?Apache-2\.0/)
  assert.match(notices, /Integration-only additions\/adaptations:/)
})

const mitNotices = [
  ['axios', /Copyright \(c\) 2014-present Matt Zabriskie & Collaborators/],
  ['React and ReactDOM', /Copyright \(c\) Facebook, Inc\. and its affiliates\./],
  ['react-chartjs-2', /Copyright 2020 Jeremy Ayerst/],
  ['chartjs-chart-matrix', /Copyright \(c\) 2019-2021 Jukka Kurkela/],
  ['Electron', /Copyright \(c\) Electron contributors[\s\S]*Copyright \(c\) 2013-2020 GitHub Inc\./],
  ['Chart.js', /Copyright \(c\) 2014-2024 Chart\.js Contributors/],
]

for (const [name, copyrightPattern] of mitNotices) {
  test(`third-party notices include ${name} copyright and full MIT text`, () => {
    const section = notices.split(/^## /m).find((part) => part.startsWith(`${name}\n`))
    assert.ok(section, `missing ${name} section`)
    assert.match(section, /MIT License/i)
    assert.match(section, copyrightPattern)
    const licenseText = notices.split(/^### /m).find((part) => part.startsWith(`${name}\n`))
    assert.ok(licenseText, `missing ${name} full license text`)
    assert.match(licenseText, /Permission is hereby granted, free of charge/)
    assert.match(licenseText, /The above copyright notice and this permission notice shall be\s+included/)
    assert.match(licenseText, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/)
  })
}

test('voice model resolver follows electron-builder extraResources layout in packaged mode', () => {
  const { resolveVoiceModelDir } = require('../electron/voice-service')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-layout-'))
  try {
    const resourcesPath = path.join(temp, 'resources')
    const dirname = path.join(resourcesPath, 'app.asar', 'electron')
    const packagedModels = path.join(resourcesPath, 'models', 'asr-zh')
    fs.mkdirSync(packagedModels, { recursive: true })
    const resolved = resolveVoiceModelDir({ isPackaged: true, resourcesPath, dirname })
    assert.equal(resolved, packagedModels)
    assert.equal(fs.existsSync(path.join(resolved, 'encoder.onnx')), false)
    assert.equal(resolved.includes('app.asar'), false)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('voice worker resolver uses app.asar.unpacked in packaged mode', () => {
  const { resolveVoiceWorkerPath } = require('../electron/voice-service')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-worker-layout-'))
  try {
    const resourcesPath = path.join(temp, 'resources')
    const dirname = path.join(resourcesPath, 'app.asar', 'electron')
    const packagedWorker = path.join(resourcesPath, 'app.asar.unpacked', 'electron', 'voice-worker.js')
    assert.equal(
      resolveVoiceWorkerPath({ isPackaged: true, resourcesPath, dirname }),
      packagedWorker
    )
    assert.equal(
      resolveVoiceWorkerPath({ isPackaged: false, resourcesPath, dirname }),
      path.join(dirname, 'voice-worker.js')
    )
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('voice service uses development model path unless explicitly overridden', () => {
  const { createVoiceService } = require('../electron/voice-service')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-dev-'))
  try {
    const dirname = path.join(temp, 'electron')
    const developmentModels = path.join(temp, 'resources', 'models', 'asr-zh')
    fs.mkdirSync(developmentModels, { recursive: true })
    for (const name of requiredModelFiles) fs.writeFileSync(path.join(developmentModels, name), '')
    const service = createVoiceService({
      dirname,
      isPackaged: false,
      resourcesPath: path.join(temp, 'packaged-resources'),
      nativeInputService: { refCount: 0 },
      configFile: path.join(temp, 'voice-config.json'),
    })
    const status = service.getStatus()
    assert.equal(status.modelDir, developmentModels)
    assert.equal(status.modelAvailable, true)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('model manifest pins all X-ASR runtime files with sizes, hashes, and Apache license', () => {
  assert.equal(modelManifest.name, 'sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05')
  assert.equal(modelManifest.variant, 'int8')
  assert.equal(modelManifest.version, '2026-06-05')
  assert.equal(modelManifest.license, 'Apache-2.0')
  assert.match(modelManifest.sourceRevision, /^[a-f0-9]{40}$/)
  assert.deepEqual(Object.keys(modelManifest.files).sort(), [...requiredModelFiles].sort())
  for (const name of requiredModelFiles) {
    const metadata = modelManifest.files[name]
    assert.match(metadata.sha256, /^[a-f0-9]{64}$/)
    assert.ok(Number.isInteger(metadata.bytes) && metadata.bytes > 0)
    assert.ok(fs.existsSync(path.join(modelDir, name)))
  }
  assert.ok(fs.existsSync(path.join(modelDir, 'LICENSE-2.0.txt')))
})

test('vendored Akari source contains no GPL-licensed code', () => {
  const vendorRoot = path.join(ROOT, 'vendor', 'league-akari')
  const textExtensions = new Set(['.ts', '.js', '.json', '.cc', '.h', '.gyp', '.md', '.txt'])
  const gplMarker = /GNU GENERAL PUBLIC LICENSE|GPL-[0-9]|SPDX-License-Identifier:\s*GPL|General Public License/i
  const offenders = walk(vendorRoot)
    .filter((file) => textExtensions.has(path.extname(file).toLowerCase()))
    .filter((file) => gplMarker.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(ROOT, file).replaceAll('\\', '/'))

  assert.deepEqual(offenders, [])
  assert.match(fs.readFileSync(path.join(vendorRoot, 'LICENSE'), 'utf8'), /MIT License/)
})

test('Windows x64 packaging opens without forced administrator elevation', () => {
  assert.ok(pkg.build.win.target.some((entry) => entry.arch.includes('x64')))
  assert.equal(pkg.build.win.requestedExecutionLevel, 'asInvoker')
  const manifest = fs.readFileSync(path.join(ROOT, 'tools', 'launcher', 'launcher.manifest'), 'utf8')
  assert.match(manifest, /requestedExecutionLevel level="asInvoker"/)
  assert.doesNotMatch(manifest, /requireAdministrator/)
})

test('portable launcher clears Mark-of-the-Web and disables Electron sandbox on first launch', () => {
  const launcher = fs.readFileSync(path.join(ROOT, 'tools', 'launcher', 'Launcher.cs'), 'utf8')
  assert.match(launcher, /Zone\.Identifier/)
  assert.match(launcher, /static extern bool DeleteFile/)
  assert.match(launcher, /UnblockAppFiles\(baseDir, appDir, Application\.ExecutablePath\)/)
  assert.match(launcher, /--no-sandbox/)
  assert.match(launcher, /Arguments = BuildArguments\(args\)/)
  assert.match(launcher, /退出码/)
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(main, /appendSwitch\('no-sandbox'\)/)
  assert.match(main, /relaunchArgs[\s\S]{0,160}'--no-sandbox'/)
})

test('portable launcher 不会在盘符根目录递归整盘，并以置顶提示覆盖所有静默退出路径', () => {
  const launcher = fs.readFileSync(path.join(ROOT, 'tools', 'launcher', 'Launcher.cs'), 'utf8')
  assert.match(launcher, /UnblockFile\(selfExe\)/)
  assert.match(launcher, /UnblockTree\(appDir\)/)
  assert.doesNotMatch(launcher, /UnblockDirectory\(baseDir\)/)
  assert.match(launcher, /\[launcher\]/)
  assert.match(launcher, /DescribeSameNameProcesses/)
  assert.match(launcher, /TryActivateExistingWindow/)
  assert.match(launcher, /exitCode == 0/)
  assert.match(launcher, /LeagueBuddy 启动超时/)
  assert.match(launcher, /Windows 10 及以上/)
  assert.match(launcher, /DefaultDesktopOnly/)
})

test('便携版内外层 exe 不同名：外层 LeagueBuddy.exe、内层 LeagueBuddyCore.exe，并保留旧版更新器兼容入口', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.build.productName, 'LeagueBuddy')
  assert.equal(pkg.build.executableName, 'LeagueBuddyCore')
  const launcher = fs.readFileSync(path.join(ROOT, 'tools', 'launcher', 'Launcher.cs'), 'utf8')
  assert.match(launcher, /InnerExeName = "LeagueBuddyCore\.exe"/)
  assert.match(launcher, /--from-launcher/)
  const forwarder = fs.readFileSync(path.join(ROOT, 'tools', 'launcher', 'Forwarder.cs'), 'utf8')
  assert.match(forwarder, /LeagueBuddyCore\.exe/)
  assert.match(forwarder, /--from-launcher/)
  const pack = fs.readFileSync(path.join(ROOT, 'tools', 'package-portable.mjs'), 'utf8')
  assert.match(pack, /LeagueBuddyCore\.exe/)
  assert.match(pack, /Forwarder\.cs/)
  const updateCurrent = fs.readFileSync(path.join(ROOT, 'tools', 'update-current.mjs'), 'utf8')
  assert.match(updateCurrent, /LeagueBuddyCore\.exe/)
  const updater = fs.readFileSync(path.join(ROOT, 'tools', 'updater', 'Updater.cs'), 'utf8')
  assert.match(updater, /程序文件\/LeagueBuddyCore\.exe/)
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(main, /--from-launcher/)
  assert.match(main, /自动转交上一级启动器/)
  assert.match(main, /LeagueBuddyCore\.exe/)
  assert.match(main, /function cleanupLegacyInnerEntry\(\)/)
})

test('首次启动只创建一次桌面快捷方式，删掉后不再重建', () => {
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(main, /function ensureFirstRunDesktopShortcut\(\)/)
  assert.match(main, /desktop-shortcut\.json/)
  assert.match(main, /writeShortcutLink\(linkPath, 'create'/)
  assert.match(main, /LeagueBuddy\.lnk/)
  assert.match(main, /if \(fs\.existsSync\(marker\)\) return/)
  assert.match(main, /ensureFirstRunDesktopShortcut\(\)/)
})

test('使用说明保持精简，只保留启动、连接、排查与数据位置', () => {
  const text = fs.readFileSync(path.join(ROOT, 'docs', '使用说明.txt'), 'utf8')
  assert.ok(text.length < 3000, '使用说明应保持精简')
  assert.ok(text.includes('LeagueBuddy.exe'))
  assert.ok(text.includes('LeagueBuddyCore.exe'))
  assert.ok(text.includes('startup.log'))
  assert.ok(text.includes('userdata'))
})

test('主窗口记住上次大小与位置，换屏后回退到可见区域', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /function savedWindowState\(\)/)
  assert.match(source, /function windowBoundsVisible\(bounds\)/)
  assert.match(source, /getAllDisplays\(\)/)
  assert.match(source, /getNormalBounds\(\)/)
  assert.match(source, /thisWin\.on\('resize', schedulePersist\)/)
  assert.match(source, /thisWin\.on\('close', \(\) => \{/)
  assert.match(source, /settingsStore\.save\(\{\s*window:/)
})

test('窗口状态在提权重启、退出与会话结束时都会落盘，且单实例锁文件落在便携目录内', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /persistWindowStateNow\?\.\('relaunch'\)/)
  assert.match(source, /persistWindowStateNow\?\.\('quit'\)/)
  assert.match(source, /persistWindowStateNow\?\.\('session-end'\)/)
  assert.match(source, /窗口状态：记录=/)
  assert.match(source, /窗口状态已保存（/)
  assert.match(source, /收到关闭主窗口请求（标题栏关闭按钮）/)
  assert.match(source, /主窗口收到关闭事件/)
  assert.match(source, /主窗口已关闭，退出应用/)
  assert.match(source, /后台服务已停止，结束进程退出/)
  assert.match(source, /app\.exit\(0\)\n\}\)\n\napp\.on\('window-all-closed'/) 
  const setPathIndex = source.indexOf("app.setPath('userData'")
  const lockIndex = source.indexOf('const gotSingleInstanceLock = app.requestSingleInstanceLock()')
  assert.ok(setPathIndex > 0 && lockIndex > setPathIndex, '单实例锁应在 userData 重定向之后获取')
})

test('低配兼容模式：关闭硬件加速、按需安装全局钩子并暂停局内轮询', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /function isLowSpecMode\(\)/)
  assert.match(source, /app\.disableHardwareAcceleration\(\)/)
  assert.match(source, /低配兼容模式已启用：关闭硬件加速/)
  assert.match(source, /getLowSpecMode: isLowSpecMode/)
  assert.match(source, /inGameHotkeys\?\.sync\?\.\(\)/)
  assert.match(source, /liveGameService\?\.stop\(\)/)
  const hotkeys = fs.readFileSync(path.join(ROOT, 'electron', 'in-game-hotkeys.js'), 'utf8')
  assert.match(hotkeys, /function needsHook\(\)/)
  assert.match(hotkeys, /function sync\(\)/)
  assert.match(hotkeys, /bindings\.length > 0 \|\| !!\(settings\.inGameSend && settings\.inGameSend\.tauntEnabled\)/)
  const service = fs.readFileSync(path.join(ROOT, 'electron', 'in-game-service.js'), 'utf8')
  assert.match(service, /getLowSpecMode/)
  assert.match(service, /setLiveLoop\(!isLowSpec\(\)\)/)
  const settingsPage = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'SettingsPage.jsx'), 'utf8')
  assert.match(settingsPage, /低配兼容模式/)
  assert.match(settingsPage, /compat: \{ \.\.\.compat, lowSpecMode: e\.target\.checked \}/)
})

test('main process 在单实例锁失败、模块加载失败与退出卡住时都会记录日志或提示', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /\[early\]/)
  assert.match(source, /单实例锁获取失败/)
  assert.match(source, /启动模块加载失败/)
  assert.match(source, /退出等待服务停止超过 8 秒/)
  assert.match(source, /\[shutdown\] 服务停止超过 8 秒，强制退出/)
  assert.match(source, /installConsoleLogBridge\(\)/)
  assert.match(source, /child-process-gone/)
  assert.match(source, /GPU 功能状态/)
  assert.match(source, /主显示器/)
  assert.match(source, /渲染进程错误/)
})

function loadMainShutdownHarness(options = {}) {
  const app = new EventEmitter()
  const quits = []
  app.requestSingleInstanceLock = () => false
  app.quit = () => quits.push('quit')
  app.exit = () => quits.push('exit')
  app.setAppUserModelId = () => {}
  if (options.logDir) {
    app.isPackaged = false
    app.getPath = (name) => (name === 'userData' ? options.logDir : '')
  }
  const processStub = new EventEmitter()
  processStub.env = {}
  processStub.platform = process.platform
  processStub.argv = []
  const logs = []
  const electron = {
    app,
    BrowserWindow: {},
    ipcMain: {},
    protocol: { registerSchemesAsPrivileged() {} },
    shell: {},
    Notification: { isSupported: () => false },
  }
  const context = {
    require(name) {
      if (name === 'electron') return electron
      if (name === '../core') return { connection: {}, catalog: {} }
      if (name === '../core/lcu/store') return {}
      if (name === '../core/claim-notify') return { buildClaimNotification: () => ({ title: '', body: '' }) }
      if (name === './diagnostics') return require('../electron/diagnostics')
      if (name === '../core/error-catalog') return require('../core/error-catalog')
      if (name === '../core/lcu/connection-manager') return {
        createConnectionManager: () => ({
          subscribe() {}, start() {}, stop() {}, async refresh() { return {} }, getStatus() { return {} },
          async connect() { return {} }, async retry() { return {} }, listClients() { return [] },
        }),
      }
      if (name === '../core/game/wegame') return {
        createWeGameService: () => ({
          async discover() { return { ok: false } }, async launch() { return { ok: true } },
          validateWeGamePath() { return { ok: false } }, resetCache() {},
        }),
      }
      if (name === './user-data') return require('../electron/user-data')
      if (name === 'node:os') return require('node:os')
      if (name === '../core/app-settings') return {
        createSettingsStore: () => ({ get: () => ({ defaultLoadCount: 50 }), save: () => ({}) }),
        LOAD_COUNT_OPTIONS: [10, 20, 40, 100],
        DEFAULT_LOAD_COUNT: 20,
      }
      if (name === './test-auto-exit') return require('../electron/test-auto-exit')
      if (name === 'node:path') return path
      if (name === 'node:fs') return fs
      if (name === 'node:crypto') return require('node:crypto')
      throw new Error(`Unexpected require: ${name}`)
    },
    process: processStub,
    console: {
      log() {},
      warn: (...args) => logs.push(['warn', ...args]),
      error: (...args) => logs.push(['error', ...args]),
    },
    URL,
    Response,
    setTimeout,
    clearTimeout,
    __dirname: path.join(ROOT, 'electron'),
    module: { exports: {} },
    exports: {},
  }
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8'), context, {
    filename: path.join(ROOT, 'electron', 'main.js'),
  })
  quits.length = 0
  return { app, context, logs, quits }
}

async function runBeforeQuit(harness, services) {
  Object.assign(harness.context, {
    __voiceService: services.voiceService,
    __chatService: services.chatService,
    __nativeInputService: services.nativeInputService,
  })
  vm.runInContext(
    'voiceService = __voiceService; chatService = __chatService; nativeInputService = __nativeInputService',
    harness.context,
  )
  const handler = harness.app.listeners('before-quit')[0]
  let prevented = false
  await handler({ preventDefault: () => { prevented = true } }).catch(() => {})
  return prevented
}

test('单实例锁失败会写入启动日志，不再静默退出', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lqb-lock-'))
  try {
    loadMainShutdownHarness({ logDir: dir })
    const log = fs.readFileSync(path.join(dir, 'startup.log'), 'utf8')
    assert.match(log, /单实例锁获取失败/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

for (const failing of ['voice', 'chat']) {
  test(`before-quit attempts every stop and skips forceStop when ${failing} fails`, async () => {
    const harness = loadMainShutdownHarness()
    const calls = []
    const stop = (name) => async () => {
      calls.push(name)
      if (failing === name) throw new Error(`${name} persist failed`)
    }
    const prevented = await runBeforeQuit(harness, {
      voiceService: { stop: stop('voice') },
      chatService: { stop: stop('chat') },
      nativeInputService: { forceStop: () => calls.push('force') },
    })
    assert.equal(prevented, true)
    assert.deepEqual(calls, ['voice', 'chat'])
    assert.deepEqual(harness.quits, ['exit'])
    assert.ok(harness.logs.some((entry) => entry[0] === 'error' && entry.join(' ').includes('persist failed')))
    assert.equal(vm.runInContext('voiceService === null && chatService === null', harness.context), true)
  })
}

test('before-quit force-stops native input only after every service stop succeeds', async () => {
  const harness = loadMainShutdownHarness()
  const calls = []
  const prevented = await runBeforeQuit(harness, {
    voiceService: { stop: async () => { calls.push('voice') } },
    chatService: { stop: async () => { calls.push('chat') } },
    nativeInputService: { forceStop: () => calls.push('force') },
  })
  assert.equal(prevented, true)
  assert.deepEqual(calls, ['voice', 'chat', 'force'])
  assert.deepEqual(harness.quits, ['exit'])
  assert.deepEqual(harness.logs, [])
})

test('test auto-exit flag parses only explicit positive minutes', () => {
  const { parseTestAutoExitMinutes } = require('../electron/test-auto-exit')
  assert.equal(parseTestAutoExitMinutes([]), 0)
  assert.equal(parseTestAutoExitMinutes(['--other']), 0)
  assert.equal(parseTestAutoExitMinutes(['--test-auto-exit=abc']), 0)
  assert.equal(parseTestAutoExitMinutes(['--test-auto-exit=0']), 0)
  assert.equal(parseTestAutoExitMinutes(['--test-auto-exit=-5']), 0)
  assert.equal(parseTestAutoExitMinutes(['--test-auto-exit=15']), 15)
})

test('test auto-exit schedules a single normal quit after the requested minutes', () => {
  const { scheduleTestAutoExit } = require('../electron/test-auto-exit')
  let scheduled = null
  let quitCalls = 0
  const handle = scheduleTestAutoExit(['--test-auto-exit=15'], () => { quitCalls += 1 }, {
    setTimer: (fn, ms) => { scheduled = { fn, ms }; return 1 },
    log: () => {},
  })
  assert.equal(handle, 1)
  assert.equal(scheduled.ms, 15 * 60 * 1000)
  assert.equal(quitCalls, 0)
  scheduled.fn()
  assert.equal(quitCalls, 1)
  assert.equal(
    scheduleTestAutoExit([], () => {}, { setTimer: () => { throw new Error('无参数时不应安排定时器') } }),
    null
  )
})

test('main process wires test auto-exit only when launched with the explicit flag', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /require\('\.\/test-auto-exit'\)/)
  assert.match(source, /scheduleTestAutoExit\(process\.argv, \(\) => app\.quit\(\)\)/)
})

test('closing the main window quits even when the capsule window stays alive', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  const closedHandler = source.match(/(?:thisWin|win)\.on\('closed', \(\) => \{[\s\S]*?\n  \}\)/)
  assert.ok(closedHandler, 'main window closed handler must exist')
  assert.match(closedHandler[0], /win = null/)
  assert.match(closedHandler[0], /app\.quit\(\)/)
  const second = source.match(/app\.on\('second-instance', \(\) => \{[\s\S]*?\n  \}\)/)
  assert.ok(second, 'second-instance handler must exist')
  assert.match(second[0], /if \(!win\)[\s\S]*createWindow\(\)/)
})


test('便携版打包包含安全更新程序且主进程接入更新下载与安装 IPC', () => {
  const pack = fs.readFileSync(path.join(ROOT, 'tools', 'package-portable.mjs'), 'utf8')
  assert.match(pack, /LeagueBuddyUpdater\.exe/)
  assert.match(pack, /tools', 'updater', 'Updater\.cs'/)
  assert.match(pack, /System\.IO\.Compression\.dll/)
  assert.match(pack, /reorder-zip\.py/)
  assert.match(pack, /\[pack\] SHA256=/)
  assert.ok(fs.existsSync(path.join(ROOT, 'tools', 'updater', 'Updater.cs')))
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(main, /createUpdateDownloader/)
  for (const channel of ['app:updateState', 'app:updateDownload', 'app:updateCancel', 'app:updateApply', 'app:updateOpenLog']) {
    assert.ok(main.includes(`handle('${channel}'`), `missing IPC ${channel}`)
  }
  const preload = fs.readFileSync(path.join(ROOT, 'electron', 'preload.js'), 'utf8')
  for (const method of ['updateState', 'updateDownload', 'updateCancel', 'updateApply', 'updateOpenLog', 'onUpdateState']) {
    assert.ok(preload.includes(`${method}:`), `missing preload api ${method}`)
  }
})

test('启动先显示窗口和启动页，再初始化，加载失败显示错误页', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  const readyStart = source.indexOf('app.whenReady().then(')
  const readyEnd = source.indexOf("}).catch((error) => {", readyStart)
  assert.ok(readyStart > 0 && readyEnd > readyStart)
  const readyBlock = source.slice(readyStart, readyEnd)
  assert.ok(readyBlock.indexOf('createWindow({ load: false })') >= 0, 'whenReady must create window')
  assert.ok(readyBlock.indexOf('await loadSplash()') > readyBlock.indexOf('createWindow({ load: false })'), '启动页必须在窗口创建后立即显示')
  assert.ok(
    readyBlock.indexOf('createWindow({ load: false })') < readyBlock.indexOf('core.configure('),
    '窗口必须在其它初始化之前显示'
  )
  assert.match(source, /function loadMainUI\(\)/)
  assert.match(source, /function loadSplash\(\)/)
  assert.match(source, /splash\.html/)
  assert.match(source, /thisWin\.show\(\)/)
  assert.match(source, /thisWin\.webContents\.on\('did-fail-load'/)
  assert.match(source, /showStartupErrorPage\(/)
  assert.match(source, /try \{\s*registerIpc\(\)\s*\} catch \(error\)/)
  assert.match(source, /resolveUserDataDir\(/)
  assert.match(source, /app\.setPath\('userData', userDataChoice\.dir\)/)
  const splash = fs.readFileSync(path.join(ROOT, 'electron', 'splash.html'), 'utf8')
  assert.match(splash, /正在打开主界面/)
  assert.ok(fs.existsSync(path.join(ROOT, 'core', 'diagnostics.js')))
  assert.ok(fs.existsSync(path.join(ROOT, 'core', 'error-catalog.js')))
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  assert.match(html, /id="boot-splash"/)
  assert.match(html, /正在打开主界面/)
  const appSource = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8')
  assert.match(appSource, /getElementById\('boot-splash'\)\?\.remove\(\)/)
})

test('启动初始化失败会显示错误页并记录日志，第二次启动在未就绪时也会拉起窗口', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  assert.match(source, /function appendStartupLog\(message, error\)/)
  assert.match(source, /startup\.log/)
  assert.match(source, /function buildErrorPage\(error,/)
  assert.match(source, /formatErrorPageHtml\(/)
  assert.match(source, /function showStartupErrorPage\(error, title/)
  assert.match(source, /dialog\.showErrorBox\('LeagueBuddy 启动失败'/)
  assert.match(source, /startStartupWatchdog\(\)/)
  assert.match(source, /STARTUP_WATCHDOG/)
  assert.match(source, /formatStartupHeader\(/)
  assert.match(source, /redactSensitive\(/)
  assert.match(source, /\}\)\.catch\(\(error\) => \{\s*console\.error\('\[startup\] 应用启动失败'/)
  assert.match(source, /showStartupErrorPage\(error, '应用启动失败'/)
  assert.match(source, /if \(!win\) \{\s*if \(app\.isReady\(\)\) createWindow\(\)\s*else app\.whenReady\(\)\.then\(\(\) => \{ if \(!win\) createWindow\(\) \}\)\.catch\(\(\) => \{\}\)/)
  assert.match(source, /try \{ inGameService\?\.start\(\) \} catch/)
  assert.match(source, /窗口已显示（启动/)
  assert.match(source, /主界面已就绪（首个请求/)
})

test('提权重启前释放单实例锁，取消 UAC 后能恢复原实例', () => {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8')
  const start = source.indexOf("handle('app:relaunchElevated'")
  const end = source.indexOf("handle('lcu:collection'", start)
  assert.ok(start > 0 && end > start, 'app:relaunchElevated handler must exist')
  const block = source.slice(start, end)
  assert.match(block, /app\.releaseSingleInstanceLock\(\)/)
  assert.match(block, /reacquireLock\(\)/)
  assert.match(block, /app\.requestSingleInstanceLock\(\)/)
  assert.match(block, /'-EncodedCommand', encoded/)
  assert.doesNotMatch(block, /'-Command', cmd/)
  assert.match(block, /let workdir = path\.dirname\(exe\)/)
})

test('便携版根目录附带给 AI 助手看的 AGENTS.md 使用指南', () => {
  const packScript = fs.readFileSync(path.join(ROOT, 'tools', 'package-portable.mjs'), 'utf8')
  assert.match(packScript, /AGENTS-portable\.md/)
  assert.match(packScript, /path\.join\(stage, 'AGENTS\.md'\)/)
  const guide = fs.readFileSync(path.join(ROOT, 'docs', 'AGENTS-portable.md'), 'utf8')
  assert.match(guide, /ai-state\.json/)
  assert.match(guide, /ai-events\.jsonl/)
  assert.match(guide, /tools\/mcp-server\.mjs/)
  assert.match(guide, /ELECTRON_RUN_AS_NODE/)
  assert.match(guide, /coach-rules\.json/)
  assert.match(guide, /不绕过总开关/)
})
