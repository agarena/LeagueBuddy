import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vendorRoot = path.join(root, 'vendor', 'league-akari')
const outDir = path.join(root, 'core', 'vendor', 'akari')
const commit = 'def10653d491959597f41e06c6e9b4fd7a227646'
const banner = `/*! League Akari selected modules | MIT License | Copyright (c) 2026 Hanxven | ${commit} */`

const entryPoints = {
  sgp: path.join(vendorRoot, 'src', 'sgp-entry.ts'),
  analysis: path.join(vendorRoot, 'src', 'analysis-entry.ts'),
  chat: path.join(vendorRoot, 'src', 'shared', 'http-api-axios-helper', 'league-client', 'chat.ts'),
  'send-executor': path.join(vendorRoot, 'src', 'main', 'shards', 'in-game-send', 'send-executor.ts'),
  'native-types': path.join(vendorRoot, 'src', 'main', 'native', 'input-only.ts')
}

await fs.mkdir(outDir, { recursive: true })

const nativeAddon = path.join(vendorRoot, 'native', 'win32-x64', 'addons', 'akari-input-win64.node')
await fs.copyFile(nativeAddon, path.join(outDir, 'akari-input-win64.node'))

await Promise.all(
  Object.keys(entryPoints).map((name) =>
    fs.rm(path.join(outDir, `${name}.js`), { force: true })
  )
)

const result = await build({
  entryPoints: Object.entries(entryPoints).map(([name, file]) => ({ in: file, out: name })),
  outdir: outDir,
  entryNames: '[name]',
  write: true,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  sourcemap: false,
  minify: false,
  legalComments: 'inline',
  banner: { js: banner },
  metafile: true,
  alias: {
    '@shared': path.join(vendorRoot, 'src', 'shared')
  },
  plugins: [
    {
      name: 'akari-shared-native-runtime',
      setup(build) {
        build.onResolve({ filter: /^@main\/native$/ }, () => ({
          path: './native-types.js',
          external: true
        }))
      }
    },
    {
      name: 'akari-native-binary',
      setup(build) {
        build.onResolve({ filter: /\.node$/ }, () => ({
          path: './akari-input-win64.node',
          external: true
        }))
      }
    }
  ],
  logLevel: 'info'
})

const forbidden = /(?:^|\/)(?:vue|pinia|mobx|naive-ui|akari-shard)(?:\/|$)/i
const unexpected = Object.keys(result.metafile.inputs).filter(
  (file) => forbidden.test(file.replaceAll('\\', '/')) || /\.(?:vue|svelte)$/.test(file)
)
if (unexpected.length) {
  throw new Error(`Forbidden upstream modules entered the bundle:\n${unexpected.join('\n')}`)
}

await Promise.all([
  fs.copyFile(path.join(vendorRoot, 'LICENSE'), path.join(outDir, 'LICENSE')),
  fs.writeFile(
    path.join(outDir, 'UPSTREAM.json'),
    JSON.stringify(
      {
        project: 'LeagueAkari/LeagueAkari',
        commit,
        license: 'MIT',
        source: `https://github.com/LeagueAkari/LeagueAkari/tree/${commit}`,
        entries: Object.fromEntries(
          Object.entries(entryPoints).map(([name, file]) => [
            name,
            path.relative(root, file).replaceAll('\\', '/')
          ])
        )
      },
      null,
      2
    ) + '\n'
  )
])

const expectedExports = {
  sgp: [
    'MatchHistoryQueryHttpApi',
    'BUILTIN_SGP_LEAGUE_SERVERS_CONFIG',
    'getSgpServerId'
  ],
  analysis: ['analyzeGames', 'analyzeGame', 'analyzeRelationship', 'analyzePlayers', 'and', 'not'],
  chat: ['ChatHttpApi'],
  'send-executor': ['InGameSendExecutor', 'normalizeInGameSendLines'],
  'native-types': ['AkariNativeInput', 'instance', 'load', 'isLoaded', 'VKEY_MAP']
}
for (const [name, exports] of Object.entries(expectedExports)) {
  const mod = require(path.join(outDir, `${name}.js`))
  for (const key of exports) {
    if (!(key in mod)) throw new Error(`${name}.js does not export ${key}`)
  }
  console.log(`[vendor] CommonJS load OK: ${name}.js (${Object.keys(mod).length} exports)`)
}

const sgp = require(path.join(outDir, 'sgp.js'))
const requests = []
const http = { get: (...args) => (requests.push(args), Promise.resolve({ data: {} })) }
await new sgp.MatchHistoryQueryHttpApi(http).getMatchHistorySummaryByPlayerPuuid('puuid', {
  count: 1,
  __sgpServerId: 'TENCENT-HN10'
})
if (!requests[0][0].endsWith('/player/puuid/SUMMARY')) throw new Error('SGP endpoint smoke test failed')

const analysis = require(path.join(outDir, 'analysis.js'))
if (analysis.analyzeGames([], 'puuid') !== null) throw new Error('Empty analysis smoke test failed')
if (!analysis.and((v) => v > 0, (v) => v < 2)(1)) throw new Error('Predicate smoke test failed')
if (Object.keys(analysis.analyzeRelationship([])).length !== 0) {
  throw new Error('Relationship smoke test failed')
}

const chat = require(path.join(outDir, 'chat.js'))
const sent = []
new chat.ChatHttpApi({ post: (...args) => (sent.push(args), Promise.resolve({})) }).chatSend(
  'conversation',
  'hello'
)
if (sent[0][1].body !== 'hello') throw new Error('Chat payload smoke test failed')

const sender = require(path.join(outDir, 'send-executor.js'))
if (sender.normalizeInGameSendLines(['', '  ', 'hello']).join() !== 'hello') {
  throw new Error('Send executor smoke test failed')
}

const native = require(path.join(outDir, 'native-types.js'))
const { createNativeInputGate } = require('../electron/send-gate.js')
const nativeCalls = []
const originalSendKey = native.instance.sendKey
const originalSendString = native.instance.sendString
const originalGetKeyStates = native.instance.getKeyStates
const originalIsProcessForeground = native.instance.isProcessForeground
const originalInstall = native.instance.install
const originalUninstall = native.instance.uninstall
native.instance.sendKey = async (...args) => nativeCalls.push(['key', ...args])
native.instance.sendString = async (...args) => nativeCalls.push(['string', ...args])
native.instance.getKeyStates = () => []
native.instance.isProcessForeground = () => true

native.instance.install = () => { native.instance.installed = true }
native.instance.uninstall = () => { native.instance.installed = false }
const inputGate = createNativeInputGate({
  nativeModule: native,
  getGamePid: async () => 1,
  clipboard: {
    availableFormats: () => ['text/plain'],
    readText: () => 'original clipboard',
    writeText() {}
  }
})
try {
  inputGate.start()
  const executor = new sender.InGameSendExecutor({
    logger: { info() {}, warn: console.warn },
    settings: { sendInterval: 0 },
    ongoingGame: { state: { queryStage: { phase: 'in-game' } } },
    isGameClientForeground: async () => true,
    inputGate
  })
  if (!(await executor.sendLines(['hello']))) {
    throw new Error('Send executor cannot see externally loaded native runtime')
  }
  if (nativeCalls.some(([kind]) => kind === 'string')) {
    throw new Error('Send executor must paste text instead of sending individual characters')
  }
  if (nativeCalls.filter(([kind, key, press]) => kind === 'key' && key === 86 && press).length !== 1) {
    throw new Error('Send executor did not perform exactly one paste')
  }
  if (nativeCalls.filter(([kind, key, press]) => kind === 'key' && key === 13 && press).length !== 2) {
    throw new Error('Send executor did not open and submit chat exactly once')
  }
  console.log('[vendor] Native state OK: send-executor uses the shared gated native runtime')
} finally {
  inputGate.stop()
  native.instance.sendKey = originalSendKey
  native.instance.sendString = originalSendString
  native.instance.getKeyStates = originalGetKeyStates
  native.instance.isProcessForeground = originalIsProcessForeground
  native.instance.install = originalInstall
  native.instance.uninstall = originalUninstall
}

console.log(`[vendor] Built 5 CommonJS modules in ${path.relative(root, outDir)}`)
console.log(`[vendor] Upstream commit ${commit}; no UI/state frameworks bundled`)
