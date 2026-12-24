'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { redactSensitive, buildDiagnostic, formatErrorPageHtml } = require('../core/diagnostics')
const { getKnownError, normalizeCode, listErrorCodes } = require('../core/error-catalog')

test('redactSensitive hides LCU tokens, auth headers and credentials', () => {
  const raw = [
    '--remoting-auth-token=Sup3rSecret123 --app-port=12345',
    '--riotclient-auth-token "AnotherSecret"',
    'Authorization: Basic cmlvdDpTZWNyZXQ=',
    'Cookie: session=abc123; other=def',
    'riot:SecretToken@127.0.0.1:12345',
    '{"password":"hunter2","token":"tok_123","name":"demo"}',
    'https://user:pass@example.com/path',
  ].join('\n')
  const out = redactSensitive(raw)
  assert.doesNotMatch(out, /Sup3rSecret123/)
  assert.doesNotMatch(out, /AnotherSecret/)
  assert.doesNotMatch(out, /cmlvdDpTZWNyZXQ=/)
  assert.doesNotMatch(out, /session=abc123/)
  assert.doesNotMatch(out, /SecretToken/)
  assert.doesNotMatch(out, /hunter2/)
  assert.doesNotMatch(out, /tok_123/)
  assert.doesNotMatch(out, /user:pass@/)
  assert.match(out, /--app-port=12345/)
  assert.match(out, /name":"demo/)
  assert.match(out, /<redacted>/)
})

test('buildDiagnostic contains code, title, context and redacted stack', () => {
  const err = new Error('connect failed https://riot:Secret@127.0.0.1 --remoting-auth-token=abc')
  err.stack = `Error: boom\n at run (--remoting-auth-token=abc)`
  const text = buildDiagnostic({
    code: 'LCU_CONNECT_FAILED',
    title: '连接失败',
    reason: '读取失败',
    error: err,
    context: { version: '1.1.16', exe: 'C:\\Program Files\\LeagueBuddy' },
  })
  assert.match(text, /错误码: LCU_CONNECT_FAILED/)
  assert.match(text, /标题: 连接失败/)
  assert.match(text, /version: 1\.1\.16/)
  assert.doesNotMatch(text, /Secret/)
  assert.doesNotMatch(text, /--remoting-auth-token=abc/)
})

test('formatErrorPageHtml escapes content and includes diagnostic actions', () => {
  const html = formatErrorPageHtml({
    title: '测试<script>',
    detail: 'line1\nline2',
    code: 'WEGAME_NOT_FOUND',
    reason: '未找到',
    solutions: ['选择路径', '手动打开'],
    logFile: 'C:\\Users\\a\\userdata\\startup.log',
  })
  assert.match(html, /测试&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>alert/)
  assert.match(html, /复制错误信息/)
  assert.match(html, /打开日志目录/)
  assert.match(html, /选择路径/)
  assert.match(html, /WEGAME_NOT_FOUND/)
  assert.match(html, /line1\nline2/)
})

test('error catalog maps aliases and returns structured known errors', () => {
  assert.equal(normalizeCode('NO_CLIENT'), 'CLIENT_NOT_RUNNING')
  assert.equal(normalizeCode('NEEDS_ELEVATION'), 'CLIENT_RUNNING_NO_ACCESS')
  const known = getKnownError('CLIENT_RUNNING_NO_ACCESS')
  assert.ok(known)
  assert.ok(known.solutions.length >= 1)
  assert.ok(known.actions.includes('elevate'))
  assert.equal(getKnownError('NOT_A_REAL_CODE'), null)
  assert.ok(listErrorCodes().includes('WEGAME_NOT_FOUND'))
  assert.ok(listErrorCodes().includes('UPDATE_CHECKSUM_MISMATCH'))

  assert.equal(normalizeCode('PROBE_FAILED'), 'PROCESS_PROBE_FAILED')
  assert.equal(normalizeCode('CLIENT_PROBE_FAILED'), 'PROCESS_PROBE_FAILED')
  const probe = getKnownError('PROCESS_PROBE_FAILED')
  assert.ok(probe)
  assert.equal(probe.title, '暂时无法检测客户端进程')
  assert.ok(probe.actions.includes('retry') && probe.actions.includes('copyError'))
  assert.equal(probe.actions.includes('elevate'), false, '探测失败不应引导管理员重启')
  assert.ok(listErrorCodes().includes('PROCESS_PROBE_FAILED'))
})
