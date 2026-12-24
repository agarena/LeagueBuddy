'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { buildSync } = require('esbuild')
const { getKnownError } = require('../core/error-catalog')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('NotConnected：PROCESS_PROBE_FAILED 显示真实原因与复制错误信息，不误导为未启动客户端', () => {
  const NotConnected = loadBundled('src/components/NotConnected.jsx').default
  const status = {
    state: 'disconnected',
    code: 'PROCESS_PROBE_FAILED',
    reason: '真实探测失败原因：所有通道都被拦截',
    error: '通道=tasklist 耗时=6000ms 结果=失败 exitCode=1；通道=powershell 耗时=15000ms 结果=失败 killed=true signal=SIGTERM',
    clientRunning: false,
    needsElevation: false,
    elevated: false,
    known: getKnownError('PROCESS_PROBE_FAILED'),
    clients: [],
  }
  const html = renderToStaticMarkup(React.createElement(NotConnected, { status, onElevate: () => {}, hint: '连接客户端后显示' }))
  assert.ok(html.includes('暂时无法检测客户端进程'), '使用 PROCESS_PROBE_FAILED 标题')
  assert.ok(html.includes('真实探测失败原因：所有通道都被拦截'), '显示真实 status.reason')
  assert.ok(html.includes('复制错误信息'), '提供复制错误信息按钮')
  assert.ok(html.includes('PROBE FAILED'))
  assert.equal(html.includes('启动 WeGame'), false, '探测失败时不应按未启动客户端引导')
  assert.equal(html.includes('以管理员身份重启'), false, '探测失败不能引导提权')
})

test('NotConnected：needsElevation 时优先显示真实 status.reason，不再被错误目录覆盖', () => {
  const NotConnected = loadBundled('src/components/NotConnected.jsx').default
  const status = {
    state: 'disconnected',
    code: 'CLIENT_RUNNING_NO_ACCESS',
    reason: '真实原因：客户端在运行但进程参数不可读',
    error: '',
    clientRunning: true,
    needsElevation: true,
    elevated: false,
    known: getKnownError('CLIENT_RUNNING_NO_ACCESS'),
    clients: [],
  }
  const html = renderToStaticMarkup(React.createElement(NotConnected, { status, onElevate: () => {}, hint: '' }))
  assert.ok(html.includes('真实原因：客户端在运行但进程参数不可读'), '显示真实 status.reason')
  assert.ok(html.includes('以管理员身份重启'))
  const source = read('src/components/NotConnected.jsx')
  assert.match(source, /const \[elevateBusy, setElevateBusy\] = useState\(false\)/)
  assert.match(source, /disabled=\{elevateBusy\}/)
  assert.match(source, /elevateBusy \? '正在重启…' : '以管理员身份重启'/)
  assert.match(source, /setElevateBusy\(true\)[\s\S]*?finally \{[\s\S]*?setElevateBusy\(false\)/)
})

test('ClientPage：PROCESS_PROBE_FAILED / status.error 显示错误卡片与复制按钮，提权后仍保留错误', () => {
  const source = read('src/pages/ClientPage.jsx')
  assert.match(source, /const probeFailed = !!\(status && status\.code === 'PROCESS_PROBE_FAILED'\)/)
  assert.match(source, /const showError = !!\(status && \(probeFailed \|\| status\.error\)\)/)
  assert.match(source, /const noClient = !!status && !clientRunning && !status\.connected && !needsElevation && !showError/)
  assert.match(source, /showError\s*\n\s*\? \(known && known\.title\) \|\| '连接客户端失败'/)
  assert.match(source, /className="lb-off-error"/)
  assert.match(source, /复制错误信息/)
  assert.match(source, /const copyStatus = useCallback/)
  assert.match(source, /elevated: s\.elevated/)
  assert.match(read('src/styles/deck/flow.css'), /\.lb-off-error/)
})

test('提权重启 IPC 增加进行中锁，连点两次复用同一个启动任务', () => {
  const source = read('electron/main.js')
  assert.match(source, /let relaunchElevatedInFlight = null/)
  assert.match(source, /if \(relaunchElevatedInFlight\) return relaunchElevatedInFlight/)
  assert.match(source, /relaunchElevatedInFlight = \(async \(\) => \{/)
  assert.match(source, /\.finally\(\(\) => \{ relaunchElevatedInFlight = null \}\)/)
})
