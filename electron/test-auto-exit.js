'use strict'

// 测试启动参数：仅当显式传入 --test-auto-exit=<分钟> 时，到点正常退出应用。
// 正常启动（不带该参数）完全不受影响。

const FLAG = '--test-auto-exit='

function parseTestAutoExitMinutes(argv) {
  const arg = (argv || []).find((item) => typeof item === 'string' && item.startsWith(FLAG))
  if (!arg) return 0
  const minutes = Number(arg.slice(FLAG.length))
  if (!Number.isFinite(minutes) || minutes <= 0) return 0
  return minutes
}

function scheduleTestAutoExit(argv, quit, { setTimer = setTimeout, log = console.log } = {}) {
  const minutes = parseTestAutoExitMinutes(argv)
  if (!minutes) return null
  log(`[test] 已启用测试保护：本次启动将在 ${minutes} 分钟后自动退出`)
  return setTimer(() => {
    log('[test] 到达自动退出时间，正在正常关闭应用')
    quit()
  }, Math.round(minutes * 60 * 1000))
}

module.exports = { FLAG, parseTestAutoExitMinutes, scheduleTestAutoExit }
