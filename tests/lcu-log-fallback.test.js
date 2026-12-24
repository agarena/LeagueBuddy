'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const { parseClientLogText } = require('../core/lcu/connection')

test('非管理员连接兜底：从 LeagueClientUx 日志开头解析端口、令牌与 PID', () => {
  const sample = [
    '000000.001| ALWAYS| Logging started',
    '000000.001| OKAY| Command line arguments: --riotclient-auth-token=r1 --region=TENCENT --rso_platform_id=TJ101 --rso_original_platform_id=WT4_NEW --remoting-auth-token=abc123 --app-port=14765 --app-pid=62972 --no-proxy-server',
  ].join('\n')
  assert.deepEqual(parseClientLogText(sample), {
    port: 14765,
    token: 'abc123',
    protocol: 'https',
    source: 'client-log',
    pid: 62972,
    region: 'TENCENT',
    rsoPlatformId: 'TJ101',
    originalRsoPlatformId: 'WT4_NEW',
  })
  assert.equal(parseClientLogText('没有启动参数'), null)
  assert.equal(parseClientLogText('--app-port=14765'), null, '缺少令牌时不能当成可用连接')
})

test('非管理员连接兜底已接入客户端探测，且不再依赖环境变量开关', () => {
  const source = fs.readFileSync(path.join(ROOT, 'core/lcu/connection.js'), 'utf8')
  assert.match(source, /fromClientLogs\(\{ force \}\)/)
  assert.match(source, /proc\.uxProcessCount \|\| 0\) \+ \(proc\.clientProcessCount \|\| 0\) > 0/)
  assert.equal(source.includes('LEAGUEBUDDY_LOG_FALLBACK'), false, '日志兜底应默认生效，不靠环境变量')
})
