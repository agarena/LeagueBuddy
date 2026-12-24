'use strict'

const { getKnownError } = require('./error-catalog')
const { redactSensitive } = require('./diagnostics')

const MAX_INPUT_CHARS = 512 * 1024
const MAX_LINES = 4000
const MAX_EVIDENCE_CHARS = 240
const MAX_SOURCE_LINE_CHARS = 4000

const SEVERITY_RANK = Object.freeze({ info: 0, warning: 1, error: 2 })

const LOCAL_ERRORS = Object.freeze({
  LOW_SPEC_MODE: {
    title: '低配兼容模式已开启',
    reason: '设置中已开启低配兼容模式，程序关闭了硬件加速、全局快捷键钩子和局内实时轮询。',
    solutions: [
      '如果界面显示和操作正常，无需处理。',
      '如果需要硬件加速或局内实时功能，可在设置中关闭低配兼容模式后重启程序。',
    ],
  },
  DESKTOP_SHORTCUT_FAILED: {
    title: '桌面快捷方式创建失败',
    reason: '首次启动时未能在桌面创建快捷方式，不影响程序主体运行。',
    solutions: [
      '可以手动为程序目录中的 LeagueBuddy.exe 创建桌面快捷方式。',
      '如果同时出现其他启动异常，请复制 startup.log 发给开发者。',
    ],
  },
  UNKNOWN: {
    title: '未识别的启动问题',
    reason: '日志中出现无法归类的异常，或缺少主界面正常加载的记录，暂时无法确定具体原因。',
    solutions: [
      '点击「复制错误信息」或导出诊断包，把 startup.log 发给开发者排查。',
      '如果双击后没有窗口，请先在任务管理器中结束残留的 LeagueBuddy 进程后重试。',
      '重新完整解压最新安装包，不要只复制 exe；保留 程序文件\\userdata。',
    ],
  },
})

const LOW_SPEC_RE = /低配兼容模式(?:已开启|已启用|：已开启)/
const HEALTHY_RE = /主界面已就绪|主界面已加载|启动页已显示|启动页已加载/
const ERROR_HINT_RE = /未捕获异常|未处理 Promise 拒绝|\b(?:Error|Exception|Fatal)\b|crash(?:ed)?\b|EACCES|EPERM|ENOENT|ECONNREFUSED|ETIMEDOUT|错误码|启动失败|加载失败|初始化失败|退出码 (?!0x0+\b)/i
const BROAD_FAILURE_RE = /失败|错误|异常|超时/
const TIMESTAMP_RE = /^\[(\d{4}-\d{2}-\d{2}[T ][0-9:.+-]+Z?)\]/
const HEADER_RE = /^(?:=== LeagueBuddy startup ===|(?:version|electron|chrome|platform|osRelease|locale|cpu|memoryMB|exePath|userData|elevated):)/i

const RULES = [
  {
    code: 'SHUTDOWN_TIMEOUT',
    severity: 'warning',
    test: (line) => /退出等待服务停止超过|退出等待.*超时|强制结束进程，避免残留后台进程|\[shutdown\].*stop failed/i.test(line),
  },
  {
    code: 'LOW_SPEC_MODE',
    severity: 'info',
    test: (line) => LOW_SPEC_RE.test(line),
  },
  {
    code: 'SINGLE_INSTANCE_EXISTS',
    severity: 'warning',
    test: (line) => /单实例锁获取失败|已有 LeagueBuddy 实例|残留进程|second-instance|已激活现有的 LeagueBuddy 窗口|主程序以退出码 0 退出|主程序已退出，退出码 0x0+\b|启动后立即退出.*退出码 0/i.test(line),
  },
  {
    code: 'DESKTOP_SHORTCUT_FAILED',
    severity: 'warning',
    test: (line) => /创建桌面快捷方式失败/.test(line),
  },
  {
    code: 'WEGAME_NOT_FOUND',
    severity: 'warning',
    test: (line) => /WEGAME_NOT_FOUND|未找到 WeGame|找不到 WeGame|未检测到 WeGame|WeGame 系统探测失败|选择的程序不是 WeGame|WeGame 未安装/i.test(line),
  },
  {
    code: 'WEGAME_LAUNCH_FAILED',
    severity: (line) => (/失败|无法|拒绝/.test(line) ? 'error' : 'warning'),
    test: (line) => /WEGAME_LAUNCH_FAILED|启动 WeGame 失败|提权启动 WeGame 失败|无法以管理员权限启动 WeGame|直接启动 WeGame 权限不足|启动 WeGame.*(?:EACCES|EPERM)/i.test(line),
  },
  {
    code: 'ELEVATE_CANCELED',
    severity: 'warning',
    test: (line) => /ELEVATE_CANCELED|ELEVATION_CANCELED|已取消管理员权限请求|提权被取消|取消.*管理员|取消.*提权|UAC.*取消/i.test(line),
  },
  {
    code: 'ELEVATE_FAILED',
    severity: 'error',
    test: (line) => /ELEVATE_FAILED|ELEVATION_FAILED|以管理员身份重启失败|提权重启失败|提权.*失败|RunAs.*失败|relaunch.*失败/i.test(line),
  },
  {
    code: 'USERDATA_UNWRITABLE',
    severity: 'warning',
    test: (line) => /USERDATA_UNWRITABLE|首选数据目录不可用|数据目录不可写|userdata.*(?:不可写|无权限|写入失败|创建失败|EACCES|EPERM)|无法写入.*userdata|写入设置失败/i.test(line),
  },
  {
    code: 'CLIENT_RUNNING_NO_ACCESS',
    severity: 'warning',
    test: (line) => /CLIENT_RUNNING_NO_ACCESS|NEEDS_ELEVATION|读不到.*(?:连接凭据|凭据|lockfile)|读取.*lockfile.*(?:失败|权限)|客户端.*权限不足|权限不足.*客户端/i.test(line),
  },
  {
    code: 'CLIENT_NOT_RUNNING',
    severity: 'warning',
    test: (line) => /CLIENT_NOT_RUNNING|NO_CLIENT|未检测到英雄联盟客户端|没检测到英雄联盟客户端|没有发现.*英雄联盟客户端|客户端未运行|未找到.*lockfile/i.test(line),
  },
  {
    code: 'LOCKFILE_EMPTY',
    severity: 'warning',
    test: (line) => /LOCKFILE_EMPTY|客户端凭据暂时不可用|lockfile.*(?:为空|读取失败)|连接信息为空/i.test(line),
  },
  {
    code: 'MULTIPLE_CLIENTS',
    severity: 'warning',
    test: (line) => /MULTIPLE_CLIENTS|检测到多个.*客户端|多个客户端候选/i.test(line),
  },
  {
    code: 'UPDATE_CHECKSUM_MISMATCH',
    severity: 'error',
    test: (line) => /UPDATE_CHECKSUM_MISMATCH|UPDATE_SIZE_MISMATCH|更新包.*(?:SHA256|大小).*校验失败|SHA256 校验失败|校验失败.*SHA256/i.test(line),
  },
  {
    code: 'UPDATE_DISK_FULL',
    severity: 'error',
    test: (line) => /UPDATE_DISK_FULL|磁盘空间不足|磁盘剩余空间不足|ENOSPC|EDQUOT/i.test(line),
  },
  {
    code: 'UPDATE_PACKAGE_INVALID',
    severity: 'error',
    test: (line) => /UPDATE_PACKAGE_INVALID|UPDATE_INVALID_PACKAGE|更新包.*(?:内容异常|无效|损坏|超出允许范围|缺少)|缺少更新包信息/i.test(line),
  },
  {
    code: 'UPDATE_APPLY_LOCKED',
    severity: 'error',
    test: (line) => /UPDATE_APPLY_LOCKED|程序文件被占用|EBUSY/i.test(line),
  },
  {
    code: 'UPDATE_APPLY_PERMISSION',
    severity: 'error',
    test: (line) => /UPDATE_APPLY_PERMISSION|没有权限写入(?:安装目录|更新缓存目录)|无法准备更新程序/i.test(line),
  },
  {
    code: 'UPDATE_APPLY_FAILED',
    severity: 'error',
    test: (line) => /UPDATE_APPLY_FAILED|更新安装失败|启动更新程序失败|更新程序.*缺失|不是便携版布局|开发模式下不执行自动覆盖安装/i.test(line),
  },
  {
    code: 'UPDATE_BUSY',
    severity: 'warning',
    test: (line) => /UPDATE_BUSY|已有更新任务在进行/i.test(line),
  },
  {
    code: 'UPDATE_CHECK_FAILED',
    severity: 'warning',
    test: (line) => /UPDATE_CHECK_FAILED|检查更新失败|版本信息格式不正确|更新组件初始化失败|更新(?:下载)?地址(?:无效|不是官方域名|必须使用 HTTPS)|更新地址无效/i.test(line),
  },
  {
    code: 'UPDATE_DOWNLOAD_FAILED',
    severity: 'info',
    test: (line) => /UPDATE_CANCELED|更新下载已取消/i.test(line),
  },
  {
    code: 'UPDATE_DOWNLOAD_FAILED',
    severity: 'warning',
    test: (line) => /下载重试 \d+\/\d+/i.test(line),
  },
  {
    code: 'UPDATE_DOWNLOAD_FAILED',
    severity: 'error',
    test: (line) => /UPDATE_DOWNLOAD_FAILED|UPDATE_NETWORK|UPDATE_HTTP_\d+|更新下载失败|下载更新包失败|更新包下载失败|下载超时|更新包.*网络错误/i.test(line),
  },
  {
    code: 'UPDATE_DOWNLOAD_FAILED',
    severity: 'warning',
    test: (line) => /更新.*(?:失败|异常)/i.test(line),
  },
  {
    code: 'STARTUP_LOAD_FAILED',
    severity: 'error',
    test: (line) => /STARTUP_LOAD_FAILED|主界面加载失败|启动页加载失败|页面加载失败|did-fail-load|ERR_FILE_NOT_FOUND|ERR_ABORTED|ERR_FAILED|找不到主程序|找不到.*LeagueBuddyCore\.exe|程序文件.*缺失/i.test(line),
  },
  {
    code: 'STARTUP_WATCHDOG',
    severity: 'error',
    test: (line) => /STARTUP_WATCHDOG|启动看门狗触发|等待主界面就绪超过|主界面长时间未就绪|看门狗.*(?:触发|超时)|\[launcher\].*未检测到主程序窗口|等待 \d+ 秒未检测到主程序窗口|启动超时/i.test(line),
  },
  {
    code: 'STARTUP_INIT_FAILED',
    severity: (line) => (/初始化部分功能失败|读取设置失败|紧急录制采集器初始化失败/i.test(line) ? 'warning' : 'error'),
    test: (line) => /STARTUP_INIT_FAILED|应用启动失败|初始化部分功能失败|读取设置失败|紧急录制采集器初始化失败|未捕获异常|未处理 Promise 拒绝|启动主程序失败|系统不是 64 位|系统版本低于 Windows 10|\[launcher\].*主程序已退出，退出码 0x(?!0+\b)/i.test(line),
  },
  {
    code: 'GPU_ACCEL_UNAVAILABLE',
    severity: 'error',
    test: (line) => {
      if (/clean-exit/i.test(line)) return false
      return /子进程异常退出:\s*type=GPU/i.test(line)
        || /gpu-process-crashed|GPU 进程.*(?:异常|崩溃|退出|失败)|GPU.*崩溃|显卡驱动.*(?:异常|崩溃|失败)|硬件加速.*(?:失败|崩溃|异常|不可用)/i.test(line)
    },
  },
  {
    code: 'RENDERER_GONE',
    severity: (line) => (/killed|主界面无响应|渲染进程错误/i.test(line) ? 'warning' : 'error'),
    test: (line) => {
      if (/子进程异常退出:\s*type=Renderer.*clean-exit/i.test(line)) return false
      return /RENDERER_GONE|渲染进程异常退出|渲染进程意外退出|主界面异常退出|render-process-gone|渲染进程错误|主界面无响应|子进程异常退出:\s*type=Renderer/i.test(line)
    },
  },
  {
    code: 'GPU_ACCEL_UNAVAILABLE',
    severity: 'info',
    test: (line, ctx) => !ctx.lowSpec && /GPU 功能状态:/.test(line) && /"(?:gpu_compositing|2d_canvas)":"(?:disabled_software|unavailable)"/i.test(line),
  },
  {
    code: 'LCU_CONNECT_FAILED',
    severity: 'warning',
    test: (line) => !/更新|UPDATE_|下载重试/.test(line) && /LCU_CONNECT_FAILED|连接客户端失败|连接轮询失败|首次连接探测失败|探测客户端进程失败|客户端 WebSocket 异常|ECONNREFUSED|ETIMEDOUT|客户端未返回召唤师信息/i.test(line),
  },
  {
    code: 'PERMISSION_DENIED',
    severity: 'error',
    test: (line) => /PERMISSION_DENIED|ACCESS_DENIED|EACCES|EPERM|权限不足|拒绝访问|Access is denied|Permission denied|需要管理员权限|提权/i.test(line),
  },
]

function resolveMeta(code) {
  const known = getKnownError(code)
  if (known) {
    return {
      code: known.code,
      title: known.title,
      reason: known.reason,
      solutions: known.solutions,
    }
  }
  const local = LOCAL_ERRORS[code]
  if (local) {
    return {
      code,
      title: local.title,
      reason: local.reason,
      solutions: [...local.solutions],
    }
  }
  return null
}

function extractTimestamp(line) {
  const match = TIMESTAMP_RE.exec(String(line || ''))
  return match ? match[1] : ''
}

function clipEvidence(line) {
  const source = String(line == null ? '' : line).slice(0, MAX_SOURCE_LINE_CHARS)
  const safe = redactSensitive(source).replace(/\s+/g, ' ').trim()
  return safe.length > MAX_EVIDENCE_CHARS ? safe.slice(0, MAX_EVIDENCE_CHARS) + '…' : safe
}

function isHeaderOrNoise(line) {
  const trimmed = String(line == null ? '' : line).trim()
  if (!trimmed) return true
  if (HEADER_RE.test(trimmed)) return true
  if (/^at\s+/.test(trimmed)) return true
  return false
}

function recordFinding(map, { code, meta, severity, at, line, order }) {
  const evidence = clipEvidence(line)
  const existing = map.get(code)
  if (!existing) {
    map.set(code, {
      code,
      title: meta.title,
      reason: meta.reason,
      solutions: [...meta.solutions],
      severity,
      at,
      evidence,
      count: 1,
      order,
      lastAt: at,
    })
    return
  }
  const sameEvent = Boolean(at && existing.lastAt && at === existing.lastAt)
  const prevRank = SEVERITY_RANK[existing.severity] == null ? 0 : SEVERITY_RANK[existing.severity]
  const newRank = SEVERITY_RANK[severity] == null ? 0 : SEVERITY_RANK[severity]
  if (!sameEvent) {
    existing.count += 1
    existing.lastAt = at
  }
  if (newRank > prevRank) {
    existing.severity = severity
    existing.at = at || existing.at
    existing.evidence = evidence
  } else if (newRank === prevRank && !sameEvent) {
    existing.at = at || existing.at
    existing.evidence = evidence
  }
}

function toPublicFinding(item) {
  return {
    code: item.code,
    title: item.title,
    reason: item.reason,
    solutions: item.solutions,
    evidence: item.count > 1 ? `共 ${item.count} 次；${item.evidence}` : item.evidence,
    at: item.at || '',
    severity: item.severity,
  }
}

function buildUnknownFinding({ evidence, at, severity }) {
  const meta = resolveMeta('UNKNOWN')
  return {
    code: 'UNKNOWN',
    title: meta.title,
    reason: meta.reason,
    solutions: meta.solutions,
    evidence,
    at: at || '',
    severity,
  }
}

function buildSummary(findings, healthy) {
  if (!findings.length) {
    return healthy ? '启动日志未发现已知故障，主界面已正常加载。' : '启动日志未发现已知故障。'
  }
  const errors = findings.filter((item) => item.severity === 'error')
  const warnings = findings.filter((item) => item.severity === 'warning')
  const infos = findings.filter((item) => item.severity === 'info')
  const titles = findings.slice(0, 3).map((item) => item.title).join('、')
  const suffix = findings.length > 3 ? ' 等' : ''
  if (errors.length) {
    return `发现 ${findings.length} 类启动问题（${errors.length} 项错误）：${titles}${suffix}。建议先处理错误项，仍无法解决时导出诊断包发给开发者。`
  }
  if (warnings.length) {
    return `发现 ${findings.length} 类启动异常（${warnings.length} 项警告）：${titles}${suffix}。可以按建议逐项排查。`
  }
  return `启动日志未发现错误，仅有 ${infos.length} 项提示：${titles}${suffix}。`
}

function diagnoseStartupLog(text) {
  const raw = typeof text === 'string' ? text : (text == null ? '' : String(text))
  if (!raw.trim()) {
    return { findings: [], summary: '没有可分析的启动日志。' }
  }

  const clipped = raw.length > MAX_INPUT_CHARS ? raw.slice(-MAX_INPUT_CHARS) : raw
  const allLines = clipped.split(/\r?\n/)
  const lines = allLines.length > MAX_LINES ? allLines.slice(-MAX_LINES) : allLines
  const lowSpec = lines.some((line) => LOW_SPEC_RE.test(line))
  const ctx = { lowSpec }

  const map = new Map()
  let healthy = false
  let firstErrorHint = null
  let firstFailure = null
  let firstMeaningful = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line || !line.trim()) continue
    if (HEALTHY_RE.test(line)) healthy = true

    const matchLine = line.length > MAX_SOURCE_LINE_CHARS ? line.slice(0, MAX_SOURCE_LINE_CHARS) : line
    const at = extractTimestamp(matchLine)
    let matched = false
    for (const rule of RULES) {
      let hit = false
      try {
        hit = rule.test(matchLine, ctx)
      } catch {
        hit = false
      }
      if (!hit) continue
      const severity = typeof rule.severity === 'function' ? rule.severity(matchLine) : rule.severity
      if (!severity) continue
      const meta = resolveMeta(rule.code)
      if (!meta) continue
      matched = true
      recordFinding(map, { code: rule.code, meta, severity, at, line: matchLine, order: index })
      break
    }

    if (isHeaderOrNoise(matchLine)) continue
    if (!firstMeaningful) firstMeaningful = matchLine
    if (!matched) {
      if (!firstErrorHint && ERROR_HINT_RE.test(matchLine)) {
        firstErrorHint = { line: matchLine, at }
      }
      if (!firstFailure && BROAD_FAILURE_RE.test(matchLine)) {
        firstFailure = { line: matchLine, at }
      }
    }
  }

  const internal = [...map.values()]
  internal.sort((a, b) => {
    const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0)
    return rankDiff || a.order - b.order
  })
  const findings = internal.map(toPublicFinding)

  if (!findings.length) {
    if (firstErrorHint) {
      findings.push(buildUnknownFinding({
        evidence: clipEvidence(firstErrorHint.line),
        at: firstErrorHint.at,
        severity: 'error',
      }))
    } else if (!healthy && firstFailure) {
      findings.push(buildUnknownFinding({
        evidence: clipEvidence(firstFailure.line),
        at: firstFailure.at,
        severity: 'error',
      }))
    } else if (!healthy) {
      findings.push(buildUnknownFinding({
        evidence: clipEvidence(firstMeaningful || ''),
        at: firstMeaningful ? extractTimestamp(firstMeaningful) : '',
        severity: 'warning',
      }))
    }
  }

  return { findings, summary: buildSummary(findings, healthy) }
}

module.exports = {
  diagnoseStartupLog,
  SEVERITY_RANK,
  LOCAL_ERRORS,
}
