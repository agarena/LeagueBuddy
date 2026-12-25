// 文案与选项定义逐字来自 League Akari（dev 分支，MIT）：
// src/shared/i18n/zh-CN/renderer/toolkit.yaml、settings.yaml 及 presets/*.ts 的选项表。

export const PRESET_TABS = [
  { key: 'rating', label: '表现评分' },
  { key: 'jungle', label: '打野偏好' },
  { key: 'premade', label: '组队状况' },
  { key: 'fixed', label: '固定文案' },
  { key: 'advanced', label: '高级模式' },
]

export const PRESET_TARGETS = [
  { id: 'friendly', label: '发送我方', description: '发送的对象是我方已选成员', shortLabel: '我方', icon: 'friendly' },
  { id: 'enemy', label: '发送敌方', description: '发送的对象是敌方已选成员', shortLabel: '敌方', icon: 'enemy' },
  { id: 'all', label: '发送全体', description: '发送的对象是双方已选成员', shortLabel: '全体', icon: 'all' },
]

export const CONTROLS_TEXT = {
  shortcut: '快捷键',
  sendToGame: '发送到游戏',
  sendToChat: '发送到聊天',
  send: '发送',
  dryRun: '试运行',
  dryRunDescription: '生成发送内容并在下方预览，不会写入客户端',
  sendSucceeded: (preset, target) => `已提交发送 (${preset} → ${target})`,
  draftOnly: '草稿模式仅支持试运行',
  unavailable: '仅可在英雄选择、房间或游戏内使用',
  saveFirst: '请先保存当前修改',
}

export const PREVIEW_TEXT = {
  title: '试运行',
  empty: '无可发送内容',
  copy: '复制',
  copied: '已复制到剪贴板',
  close: '关闭',
}

export const SELECTION_TEXT = {
  selectAll: '全选',
  clear: '清空',
  playersTitle: (s, t) => `发送的目标 (${s} / ${t})`,
  premadeTitle: (s, t) => `选中的小队 (${s} / ${t})`,
  groupCount: (n) => `${n} 组开黑`,
  emptyPremadeGroups: '无开黑组合',
  bucketSize: (n) => `${n} 黑`,
}

export const NAME_STRATEGIES = [
  { value: 'preferChampionName', label: '优先展示英雄名', description: '没选英雄或存在重复英雄时展示玩家名' },
  { value: 'preferName', label: '优先展示玩家名', description: '使用玩家名作为输出中的玩家标识' },
  { value: 'championNameWithName', label: '英雄名附带玩家名', description: '使用英雄名（玩家名）作为输出中的玩家标识，括号内为玩家名' },
]

export const RATING_DISPLAY_OPTIONS = [
  { value: 'winRate', label: '胜率', description: '近期对局胜率' },
  { value: 'kda', label: 'KDA', description: '击杀 / 死亡 / 助攻表现' },
  { value: 'avgSoloKills', label: '场均单杀', description: '场均单杀次数，需使用 SGP 数据源' },
  { value: 'avgVisionScore', label: '场均视野得分', description: '近期对局的场均视野得分' },
  { value: 'avgChampionDamage', label: '场均伤害', description: '展示平均队伍伤害占比' },
  { value: 'avgDamageTaken', label: '场均承伤', description: '展示平均队伍承伤占比' },
  { value: 'avgGold', label: '经济', description: '展示平均队伍经济占比' },
  { value: 'avgCsPerMinute', label: '补兵', description: '展示平均每分钟补兵数' },
  { value: 'avgKillParticipation', label: '参团率', description: '展示平均击杀参与率' },
  { value: 'avgDamageGoldEfficiency', label: '伤转比', description: '展示平均伤害经济转化比例' },
  { value: 'mainChampions', label: '主玩英雄', description: '展示最多三个明显主玩英雄；未识别到时显示“无明显主玩英雄”，开启按当前英雄筛选后不展示此项' },
  { value: 'mainPositions', label: '主玩位置', description: '当近期战绩中存在明确位置信息和主玩位置时展示最多两个位置' },
]

export const RATING_CONFIG_OPTIONS = [
  { value: 'showCurrentChampion', label: '按当前英雄筛选', description: '仅统计每名玩家当前已选择英雄的近期对局，尚未选择英雄时会输出提示' },
]

export const JUNGLE_DISPLAY_OPTIONS = [
  { value: 'activityPreference', label: '活动偏好', description: '展示前期更偏向照顾的地图分区，并附上上中下分布' },
  { value: 'firstClearDistribution', label: '开野分布', description: '展示蓝方和红方的常规开、入侵开比例及首营分布，仅按当前英雄筛选时生效' },
  { value: 'earlyGank', label: '早抓倾向', description: '展示 3 级和 4 级抓人触发概率' },
  { value: 'dragonControl', label: '控龙', description: '展示一龙率、平均首龙时间和场均小龙数' },
  { value: 'monsterControl', label: '野怪资源', description: '展示场均巢虫、先锋和大龙数量' },
  { value: 'mainChampions', label: '主玩英雄', description: '展示打野样本中明显更多的最多三个英雄；未识别到时显示“无明显主玩英雄”，仅未按当前英雄筛选时生效' },
]

export const JUNGLE_CONFIG_OPTIONS = [
  { value: 'showCurrentChampion', label: '按当前英雄筛选', description: '仅统计每名玩家当前已选择英雄的打野明细，尚未选择英雄时会输出提示，默认开启' },
]

export const PANE_DESCRIPTIONS = {
  rating: '统计每位玩家近期表现，输出胜率/KDA/常玩英雄。',
  jungle: '展示打野选手的前期活动、开野分布和资源控制倾向。',
  premade: '识别队伍内开黑组合，按组别展示成员。',
}

export const FOOTER_TEXT = [
  '如果设置了「快捷键」，则可在英雄选择 / 房间阶段发送在聊天中，或在游戏进行阶段且位于前台时以模拟键盘输入的方式发送在游戏中。',
  '草稿模式仅支持试运行，不会发送到聊天或游戏。',
]

export const SHORTCUT_TEXT = {
  title: '快捷键设定',
  hint: '按下按键以记录快捷键',
  clear: '清除',
  unset: '未设置',
  reservedShortcut: '此快捷键不可用',
  beingOccupied: '此快捷键被占用',
  tooComplicated: '该快捷键组合具有较高复杂度，请确认',
  ok: '确认',
  cancel: '取消',
  select: '选择',
}

export const FIXED_TEXT_TEXT = {
  emptyDescription: '还没有固定文案。新增一条后，设置标题、快捷键和多行内容即可发送。',
  emptyAction: '新增固定文案',
  listTitle: '文案列表',
  addLimitReached: '最多只能创建 50 条固定文案',
  unnamed: '未命名',
  unsaved: '有未保存的修改',
  editTitle: '编辑标题',
  expand: '放大编辑',
  shortcutLabel: '快捷键',
  shortcutDescription: '按下后发送此条已保存的固定文案',
  save: '保存',
  revert: '还原',
  saved: '已保存',
  createFailed: '新增失败',
  delete: '删除',
  deleted: '已删除',
  deleteConfirm: '确认删除？',
  sendSucceededWithTitle: (title) => `已提交发送（固定文案：${title}）`,
  noSelection: '请选择一条固定文案',
  saveFirst: '请先保存当前修改',
  draftOnly: '草稿模式不可发送',
  unavailable: '仅可在英雄选择、房间或游戏内使用',
}

export const CUSTOM_TEMPLATE_TEXT = {
  riskTitle: '使用前请注意',
  riskDescription: '自定义模板具有读取和修改应用信息的能力。来源不明、未经审查或存在缺陷的模板，可能导致信息泄露、数据损坏或应用崩溃。请仅使用来源可信且内容已经确认的模板；若无法确认其具体行为，请勿使用。AI 生成的模板同样应在使用前经过审查。',
  riskOk: '我知道了',
  listTitle: '模板列表',
  addLimitReached: '最多只能创建 20 条自定义模板',
  unnamed: '未命名模板',
  unsaved: '有未保存的修改',
  editTitle: '编辑标题',
  copyItem: '复制模板',
  expand: '放大编辑',
  save: '保存',
  saved: '已保存',
  revert: '还原',
  delete: '删除',
  deleted: '已删除',
  deleteConfirm: '确认删除此模板？',
  runFailed: '模板运行失败，请查看错误提示',
  lastErrorTitle: '上一次执行模板出现错误',
  saveFirst: '请先保存当前修改',
  copied: '已复制到剪贴板',
  copyFailed: '复制失败',
}

export const SETTINGS_TEXT = {
  presetsTitle: '预设发送',
  settingsTitle: '发送设置',
  cancelLabel: '取消发送',
  cancelDesc: '设置快捷键，以取消发送当前的任何发送任务',
  intervalLabel: '发送间隔 (ms)',
  intervalDesc: '模拟发送时的间隔时间',
}
