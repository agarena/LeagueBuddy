'use strict'

// 自动开始匹配的临时暂停状态（运行期，不写入设置）：
// 用户手动拒绝一场对局后暂停自动匹配，但保持「自动开始匹配」开关不变；下次开始匹配后恢复。
let pause = null

function getAutoStartPause() {
  return pause ? { ...pause } : null
}

function pauseAutoStart(info = {}) {
  const next = {
    reason: String(info.reason || 'declined'),
    partyId: String(info.partyId || ''),
    at: Number(info.at) || Date.now(),
  }
  if (pause && pause.reason === next.reason && pause.partyId === next.partyId) return false
  pause = next
  return true
}

function clearAutoStartPause() {
  if (!pause) return false
  pause = null
  return true
}

function isAutoStartPaused() {
  return !!pause
}

function resetAutoStartPause() {
  pause = null
}

module.exports = {
  getAutoStartPause,
  pauseAutoStart,
  clearAutoStartPause,
  isAutoStartPaused,
  resetAutoStartPause,
}
