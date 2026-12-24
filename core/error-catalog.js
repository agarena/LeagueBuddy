'use strict'

const ERRORS = Object.freeze({
  STARTUP_LOAD_FAILED: {
    title: '主界面加载失败',
    reason: '程序无法加载主界面文件，可能是文件缺失、被杀毒软件隔离或安装目录损坏。',
    solutions: [
      '关闭程序后重新解压完整压缩包，不要只复制 exe。',
      '检查杀毒软件是否隔离了程序文件，必要时恢复并加入白名单。',
      '如果仍然失败，请复制下方错误信息或 startup.log 发给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  STARTUP_INIT_FAILED: {
    title: '程序初始化失败',
    reason: '启动时某个后台服务初始化失败。',
    solutions: [
      '点击「重试进入主界面」；如果反复失败，请重新解压覆盖程序文件并保留 程序文件\\userdata。',
      '检查 程序文件\\userdata 是否可写；磁盘空间是否充足。',
      '复制下方错误信息或 startup.log 发给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  STARTUP_WATCHDOG: {
    title: '启动超时',
    reason: '程序长时间没有完成主界面加载，可能被系统、杀毒软件或残留进程阻塞。',
    solutions: [
      '点击「重试进入主界面」；如果仍无反应，关闭窗口后重新打开。',
      '在任务管理器中结束残留的 LeagueBuddy 进程后再试。',
      '复制下方错误信息或 startup.log 发给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  RENDERER_GONE: {
    title: '主界面异常退出',
    reason: '界面渲染进程意外退出。',
    solutions: [
      '点击「重试进入主界面」重新加载。',
      '如果反复出现，请附带 startup.log 反馈给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  USERDATA_UNWRITABLE: {
    title: '数据目录不可写',
    reason: '程序无法在安装目录创建或写入 userdata，已尝试改用其他目录。',
    solutions: [
      '把程序解压到当前用户可写的目录（例如 D:\\Tools\\LeagueBuddy），不要放在 Program Files 或只读盘。',
      '检查磁盘空间和目录权限后重新打开程序。',
    ],
    actions: ['openLogFolder', 'copyError'],
  },
  CLIENT_NOT_RUNNING: {
    title: '未检测到英雄联盟客户端',
    reason: '当前没有发现正在运行的英雄联盟客户端。',
    solutions: [
      '点击「启动 WeGame」，在 WeGame 中启动并登录英雄联盟。',
      '登录进入大厅后程序会自动连接，不需要手动刷新。',
      '打开游戏并进入大厅后，工具会在后台自动连接，无需手动刷新。',
    ],
    actions: ['launchWeGame', 'retry'],
  },
  CLIENT_RUNNING_NO_ACCESS: {
    title: '已检测到客户端，但读不到连接凭据',
    reason: '英雄联盟客户端正在运行，但当前权限无法读取它的启动参数或 lockfile。',
    solutions: [
      '点击「以管理员身份重启」，在系统弹窗中选择「是」。',
      '如果取消系统弹窗，程序会继续以普通权限运行，可以稍后再试。',
      '请尽量通过 WeGame 启动英雄联盟，并停留在登录后的大厅界面。',
    ],
    actions: ['elevate', 'copyError'],
  },
  PROCESS_PROBE_FAILED: {
    title: '暂时无法检测客户端进程',
    reason: '程序尝试原生接口、客户端日志、tasklist 和 PowerShell 多种方式，仍无法确认客户端进程状态，可能是安全软件拦截或系统接口异常。',
    solutions: [
      '稍等几秒，程序会自动重试；已打开客户端时请保持在登录后的大厅界面。',
      '检查安全软件（如火绒）是否拦截了 LeagueBuddy 或系统命令，可将程序加入白名单后重试。',
      '点击「复制错误信息」或查看 startup.log 发给开发者排查。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  CLIENT_STARTING: {
    title: '检测到客户端，正在等待连接',
    reason: '检测到英雄联盟客户端，正在等待客户端就绪后自动连接。',
    solutions: [
      '等待几秒会自动连接，不需要任何操作。',
      '如果长时间停在这里，请关闭多余的客户端进程或重新登录英雄联盟。',
    ],
    actions: ['retry', 'copyError'],
  },
  MULTIPLE_CLIENTS: {
    title: '检测到多个英雄联盟客户端',
    reason: '同时检测到多个英雄联盟客户端，请选择要连接的一个。',
    solutions: [
      '在客户端列表里点击要连接的一个，会立即连接并进入对应账号。',
      '如果其中一个是多开的客户端或尚未退出的残留进程，关掉多余的客户端后会自动连接剩下的那个。',
    ],
    actions: ['copyError'],
  },
  LOCKFILE_EMPTY: {
    title: '客户端凭据暂时不可用',
    reason: '检测到客户端，但连接信息为空或读取失败。',
    solutions: [
      '退出 WeGame 后重新登录英雄联盟客户端。',
      '如果上方出现「以管理员身份重启」，请按提示操作。',
      '等待客户端完全进入大厅后程序会自动重试连接。',
    ],
    actions: ['launchWeGame', 'retry', 'copyError'],
  },
  LCU_CONNECT_FAILED: {
    title: '与客户端的连接失败',
    reason: '检测到客户端，但暂时无法建立 LCU 连接。',
    solutions: [
      '等待几秒，程序会自动重试。',
      '如果持续失败，请重启英雄联盟客户端后重试。',
      '仍无法连接时请复制错误信息发给开发者。',
    ],
    actions: ['retry', 'copyError'],
  },
  WEGAME_NOT_FOUND: {
    title: '未找到 WeGame',
    reason: '程序没有在注册表或常见安装目录中找到 WeGame。',
    solutions: [
      '点击「选择 WeGame 位置」，手动选择 wegame.exe 或 WeGameLauncher\\launcher.exe。',
      '如果尚未安装 WeGame，请先安装 WeGame 和英雄联盟。',
      '选择后程序会记住路径，下次直接显示启动入口。',
    ],
    actions: ['chooseWeGame', 'retry'],
  },
  WEGAME_LAUNCH_FAILED: {
    title: '启动 WeGame 失败',
    reason: '程序尝试启动 WeGame，但系统拒绝了操作或目标路径不可用。',
    solutions: [
      '确认 WeGame 可以正常手动打开；必要时重新选择 WeGame 位置。',
      '检查安全软件是否拦截了启动操作；如果系统弹出管理员权限确认，请选择「是」。',
      '也可以手动启动 WeGame 和英雄联盟，程序会自动连接。',
    ],
    actions: ['chooseWeGame', 'retry', 'copyError'],
  },
  ELEVATE_CANCELED: {
    title: '已取消管理员权限请求',
    reason: '系统弹窗被取消或拒绝，程序继续以普通权限运行。',
    solutions: [
      '需要读取客户端凭据时，再次点击「以管理员身份重启」并在弹窗中选择「是」。',
      '也可以以普通权限继续查看其它功能。',
    ],
    actions: ['elevate', 'retry'],
  },
  ELEVATE_FAILED: {
    title: '以管理员身份重启失败',
    reason: '系统未能启动管理员进程。',
    solutions: [
      '关闭程序后，右键 LeagueBuddy.exe 选择「以管理员身份运行」。',
      '检查系统账户是否允许 UAC 提权，安全软件是否拦截。',
    ],
    actions: ['elevate', 'copyError'],
  },
  UPDATE_CHECK_FAILED: {
    title: '检查更新失败',
    reason: '暂时无法读取线上版本信息。',
    solutions: [
      '检查网络连接后点击「重试」。',
      '不影响当前版本正常使用，也可以稍后手动检查。',
    ],
    actions: ['retryUpdate', 'manualDownload'],
  },
  UPDATE_BUSY: {
    title: '已有更新任务在进行',
    reason: '当前正在下载或校验更新包，请等待完成或先取消。',
    solutions: [
      '等待当前下载完成，或点击「取消」后再重试。',
    ],
    actions: ['retryUpdate'],
  },
  UPDATE_DOWNLOAD_FAILED: {
    title: '更新包下载失败',
    reason: '下载更新包时网络中断、被拦截或服务器返回异常。',
    solutions: [
      '确认网络连接后点击「重试」。',
      '如果多次失败，请点击「手动下载」，用浏览器下载后在关闭程序后解压覆盖。',
    ],
    actions: ['retryUpdate', 'manualDownload', 'copyError'],
  },
  UPDATE_CHECKSUM_MISMATCH: {
    title: '更新包校验失败',
    reason: '下载到的文件与线上版本信息中的大小或 SHA256 不一致，已拒绝安装。',
    solutions: [
      '删除已下载的更新包后重新下载。',
      '如果仍然校验失败，请使用「手动下载」并核对页面上的 SHA256。',
    ],
    actions: ['retryUpdate', 'manualDownload', 'copyError'],
  },
  UPDATE_DISK_FULL: {
    title: '磁盘空间不足',
    reason: '保存或解压更新包需要更多磁盘空间。',
    solutions: [
      '清理安装目录所在磁盘的空间后重试。',
      '关闭其他占用空间的程序，或手动下载后解压到空间充足的目录。',
    ],
    actions: ['retryUpdate', 'manualDownload'],
  },
  UPDATE_PACKAGE_INVALID: {
    title: '更新包内容异常',
    reason: '更新包结构不符合预期，可能存在损坏或异常路径。',
    solutions: [
      '点击「手动下载」重新获取安装包，并核对页面 SHA256。',
      '如果问题反复出现，请把错误信息发给开发者。',
    ],
    actions: ['manualDownload', 'retryUpdate', 'copyError'],
  },
  UPDATE_APPLY_FAILED: {
    title: '更新安装失败',
    reason: '替换程序文件时失败，已保留旧版本。',
    solutions: [
      '关闭可能占用程序文件的程序（包括残留的 LeagueBuddy 进程）和杀毒软件后重试。',
      '确认安装目录可写、磁盘空间充足。',
      '仍失败时请手动下载并解压到新的目录。',
    ],
    actions: ['retryUpdate', 'manualDownload', 'openLogFolder', 'copyError'],
  },
  UPDATE_APPLY_LOCKED: {
    title: '程序文件被占用',
    reason: '有进程正在占用即将替换的程序文件。',
    solutions: [
      '在任务管理器中结束所有 LeagueBuddy 进程后重试。',
      '等待杀毒软件扫描结束后再试。',
    ],
    actions: ['retryUpdate', 'manualDownload', 'copyError'],
  },
  UPDATE_APPLY_PERMISSION: {
    title: '没有权限写入安装目录',
    reason: '当前目录不可写，程序无法替换文件。',
    solutions: [
      '把程序移到当前用户可写的目录，例如 D:\\Tools\\LeagueBuddy。',
      '不要放在 Program Files 等需要管理员权限的目录，或手动解压新版本到新目录。',
    ],
    actions: ['manualDownload', 'copyError'],
  },
  GPU_ACCEL_UNAVAILABLE: {
    title: '图形加速异常',
    reason: '图形进程崩溃或硬件加速不可用，可能导致窗口黑屏、花屏、白屏或界面卡顿。',
    solutions: [
      '在设置中开启「低配兼容模式」并重启程序，让程序改用软件渲染。',
      '更新显卡驱动；如果最近更新过驱动或超频，先恢复默认后重试。',
      '仍然黑屏或崩溃时，请导出诊断包或复制 startup.log 发给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  SINGLE_INSTANCE_EXISTS: {
    title: '已有实例或残留进程',
    reason: '已经有一个 LeagueBuddy 在运行，或上次异常退出留下了残留进程，本次启动被接管或直接退出。',
    solutions: [
      '如果之前打开的 LeagueBuddy 窗口还在，直接切换到那个窗口即可。',
      '在任务管理器中结束所有 LeagueBuddy / LeagueBuddyCore 进程后重新打开。',
      '如果仍然没有窗口，请复制 startup.log 发给开发者。',
    ],
    actions: ['retry', 'copyError', 'openLogFolder'],
  },
  SHUTDOWN_TIMEOUT: {
    title: '退出等待超时',
    reason: '关闭程序时后台服务未在限定时间内停止，程序强制结束了进程，可能留下未保存的数据或残留进程。',
    solutions: [
      '确认没有残留的 LeagueBuddy / LeagueBuddyCore 进程；必要时在任务管理器中结束。',
      '重新打开程序后检查设置和数据是否正常。',
      '如果反复出现，请复制 startup.log 发给开发者。',
    ],
    actions: ['copyError', 'openLogFolder'],
  },
  PERMISSION_DENIED: {
    title: '权限不足',
    reason: '当前权限不足，程序无法访问或启动目标文件或目录。',
    solutions: [
      '点击「以管理员身份重启」，或在关闭程序后右键 LeagueBuddy.exe 选择「以管理员身份运行」。',
      '把程序解压到当前用户可写的目录（例如 D:\\Tools\\LeagueBuddy），不要放在 Program Files 或只读盘。',
      '检查安全软件是否拦截了程序或目标程序；必要时加入白名单后重试。',
    ],
    actions: ['elevate', 'retry', 'copyError'],
  },
})

const CODE_ALIASES = Object.freeze({
  NO_CLIENT: 'CLIENT_NOT_RUNNING',
  NEEDS_ELEVATION: 'CLIENT_RUNNING_NO_ACCESS',
  PROBE_FAILED: 'PROCESS_PROBE_FAILED',
  CLIENT_PROBE_FAILED: 'PROCESS_PROBE_FAILED',
  ELEVATION_CANCELED: 'ELEVATE_CANCELED',
  ELEVATION_FAILED: 'ELEVATE_FAILED',
  UPDATE_CANCELED: 'UPDATE_DOWNLOAD_FAILED',
  UPDATE_BUSY: 'UPDATE_BUSY',
  UPDATE_NETWORK: 'UPDATE_DOWNLOAD_FAILED',
  UPDATE_HTTP_403: 'UPDATE_DOWNLOAD_FAILED',
  UPDATE_HTTP_404: 'UPDATE_DOWNLOAD_FAILED',
  UPDATE_HTTP_5XX: 'UPDATE_DOWNLOAD_FAILED',
  UPDATE_SIZE_MISMATCH: 'UPDATE_CHECKSUM_MISMATCH',
  UPDATE_INVALID_PACKAGE: 'UPDATE_PACKAGE_INVALID',
  ENOSPC: 'UPDATE_DISK_FULL',
  EBUSY: 'UPDATE_APPLY_LOCKED',
  EACCES: 'UPDATE_APPLY_PERMISSION',
  EPERM: 'UPDATE_APPLY_PERMISSION',
  ACCESS_DENIED: 'PERMISSION_DENIED',
  PERMISSION_ERROR: 'PERMISSION_DENIED',
  GPU_CRASH: 'GPU_ACCEL_UNAVAILABLE',
  GPU_CRASHED: 'GPU_ACCEL_UNAVAILABLE',
  GPU_PROCESS_CRASHED: 'GPU_ACCEL_UNAVAILABLE',
  HARDWARE_ACCELERATION_FAILED: 'GPU_ACCEL_UNAVAILABLE',
  SINGLE_INSTANCE: 'SINGLE_INSTANCE_EXISTS',
  SECOND_INSTANCE: 'SINGLE_INSTANCE_EXISTS',
  RESIDUAL_PROCESS: 'SINGLE_INSTANCE_EXISTS',
  EXIT_WAIT_TIMEOUT: 'SHUTDOWN_TIMEOUT',
  ELEVATION_DENIED: 'ELEVATE_CANCELED',
  WEGAME_EACCES: 'WEGAME_LAUNCH_FAILED',
})

function normalizeCode(code) {
  if (!code) return ''
  const key = String(code).trim()
  if (ERRORS[key]) return key
  return CODE_ALIASES[key] || ''
}

function getKnownError(code) {
  const key = normalizeCode(code)
  if (!key) return null
  const entry = ERRORS[key]
  return {
    code: key,
    title: entry.title,
    reason: entry.reason,
    solutions: [...entry.solutions],
    actions: [...entry.actions],
  }
}

function listErrorCodes() {
  return Object.keys(ERRORS)
}

module.exports = { ERRORS, CODE_ALIASES, normalizeCode, getKnownError, listErrorCodes }
