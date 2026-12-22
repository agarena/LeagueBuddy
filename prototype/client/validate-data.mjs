#!/usr/bin/env node
/* 样张数据校验：检查演示数据结构、BP 顺序、资源文件是否完整
 * 用法：node prototype/client/validate-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

const context = { window: {} };
vm.createContext(context);
try {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'), context, { filename: 'data.js' });
} catch (err) {
  console.error('data.js 无法执行：', err.message);
  process.exit(1);
}
const D = context.window.CLIENT_DEMO;
if (!D) {
  console.error('data.js 没有导出 window.CLIENT_DEMO');
  process.exit(1);
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);
const rel = (p) => p.replace(/^\.\//, '');
const assetExists = (p) => isNonEmptyString(p) && fs.existsSync(path.join(ROOT, p)) && fs.statSync(path.join(ROOT, p)).size > 0;

function checkAsset(p, label, { minBytes = 1, localOnly = true } = {}) {
  if (!isNonEmptyString(p)) { fail(`${label} 缺少资源路径`); return false; }
  if (localOnly && !p.startsWith('assets/local/') && !p.startsWith('assets/vendor/')) {
    fail(`${label} 必须是本地相对资源（当前：${p}）`);
    return false;
  }
  if (p.startsWith('..') || p.startsWith('/') || /^[a-z]+:/i.test(p)) {
    fail(`${label} 路径必须位于样张目录内（当前：${p}）`);
    return false;
  }
  const full = path.join(ROOT, p);
  if (!fs.existsSync(full)) { fail(`${label} 文件不存在：${p}`); return false; }
  const size = fs.statSync(full).size;
  if (size < minBytes) { fail(`${label} 文件过小（${size} 字节）：${p}`); return false; }
  return true;
}

/* ---------- 基础 ---------- */
const STAGES = ['lobby', 'search', 'draft', 'result'];
if (!isObj(D.meta)) fail('meta 缺失');
else {
  if (JSON.stringify(D.meta.stageOrder) !== JSON.stringify(STAGES)) fail(`meta.stageOrder 应为 ${STAGES.join(' → ')}`);
  STAGES.forEach((s) => { if (!isNonEmptyString(D.meta.stageNames && D.meta.stageNames[s])) fail(`meta.stageNames 缺少 ${s}`); });
}
if (!Array.isArray(D.loadCounts) || JSON.stringify(D.loadCounts) !== JSON.stringify([50, 100, 200, 500, 1000])) {
  fail('loadCounts 必须是 [50, 100, 200, 500, 1000]');
}
if (D.defaultLoadCount !== 50) fail('defaultLoadCount 必须是 50');
if (Array.isArray(D.loadCounts) && !D.loadCounts.includes(D.defaultLoadCount)) fail('defaultLoadCount 不在 loadCounts 中');

/* ---------- 账号 ---------- */
if (!isObj(D.account)) fail('account 缺失');
else {
  checkAsset(D.account.profile, 'account.profile');
  if (!isNonEmptyString(D.account.name)) fail('account.name 缺失');
  if (!(D.account.rank && D.ranks && D.ranks[D.account.rank.tier])) fail('account.rank.tier 未在 ranks 中定义');
}

/* ---------- 段位图标 ---------- */
if (!isObj(D.ranks) || !Object.keys(D.ranks).length) fail('ranks 缺失');
else Object.entries(D.ranks).forEach(([tier, p]) => checkAsset(p, `ranks.${tier}`));

/* ---------- 模式 ---------- */
if (!Array.isArray(D.queues) || D.queues.length < 2) fail('queues 至少需要 2 个模式');
else {
  const keys = new Set();
  const ids = new Set();
  D.queues.forEach((q, i) => {
    ["key", "name", "mode", "detail", "estimate"].forEach((f) => { if (!isNonEmptyString(q[f])) fail(`queues[${i}].${f} 缺失`); });
    if (!isInt(q.id)) fail(`queues[${i}].id 必须是数字`);
    if (keys.has(q.key)) fail(`queues[${i}].key 重复：${q.key}`);
    if (ids.has(q.id)) fail(`queues[${i}].id 重复：${q.id}`);
    keys.add(q.key); ids.add(q.id);
    if (!isInt(q.maxParty) || q.maxParty < 1) fail(`queues[${i}].maxParty 无效`);
    checkAsset(q.art, `queues[${i}].art`);
  });
  if (!ids.has(D.defaultQueueId)) fail('defaultQueueId 未对应任何模式');
}

/* ---------- 玩家 ---------- */
const players = D.players || {};
if (!isObj(players) || Object.keys(players).length < 10) fail('players 至少需要 10 名玩家');
const roles = D.roles || {};
Object.entries(players).forEach(([id, p]) => {
  ['name', 'tag', 'roleLabel'].forEach((f) => { if (!isNonEmptyString(p[f])) fail(`players.${id}.${f} 缺失`); });
  if (p.id !== id) fail(`players.${id}.id 与键名不一致`);
  if (!roles[p.role]) fail(`players.${id}.role 无效：${p.role}`);
  checkAsset(p.profile, `players.${id}.profile`);
  if (!p.rank || !D.ranks[p.rank.tier]) fail(`players.${id}.rank.tier 无效`);
  if (!isObj(p.stats)) fail(`players.${id}.stats 缺失`);
  else (D.loadCounts || []).forEach((n) => {
    const s = p.stats[n];
    if (!s || !isInt(s.w) || !isInt(s.l) || typeof s.kda !== 'number' || s.w < 0 || s.l < 0) fail(`players.${id}.stats[${n}] 无效`);
  });
  if (!Array.isArray(p.champions)) fail(`players.${id}.champions 必须是数组`);
});

/* ---------- 队伍与好友 ---------- */
if (!isObj(D.party)) fail('party 缺失');
else {
  if (D.party.maxSize !== 5 || D.party.slots !== 5) fail('party.maxSize / slots 应均为 5');
  if (!players[D.party.localPlayerId]) fail('party.localPlayerId 不在 players 中');
  if (!Array.isArray(D.party.initial) || !D.party.initial.length) fail('party.initial 不能为空');
  else {
    if (new Set(D.party.initial).size !== D.party.initial.length) fail('party.initial 有重复玩家');
    D.party.initial.forEach((pid) => { if (!players[pid]) fail(`party.initial 含未知玩家：${pid}`); });
    if (!D.party.initial.includes(D.party.localPlayerId)) fail('party.initial 必须包含自己');
    const flex = (D.queues || []).find((q) => q.id === D.defaultQueueId);
    if (flex && D.party.initial.length > flex.maxParty) fail('party.initial 超过默认模式人数上限');
  }
}
if (!Array.isArray(D.friends) || D.friends.length < 4) fail('friends 至少需要 4 名好友');
else {
  const seen = new Set();
  const statuses = new Set(['online', 'inGame', 'offline']);
  D.friends.forEach((f, i) => {
    if (seen.has(f.id)) fail(`friends[${i}].id 重复：${f.id}`);
    seen.add(f.id);
    if (!players[f.id]) fail(`friends[${i}] 引用了未知玩家：${f.id}`);
    if (f.id === (D.party && D.party.localPlayerId)) fail('friends 不应包含自己');
    if (!statuses.has(f.status)) fail(`friends[${i}].status 无效：${f.status}`);
    checkAsset(f.profile, `friends[${i}].profile`);
    if (!f.rank || !D.ranks[f.rank.tier]) fail(`friends[${i}].rank.tier 无效`);
  });
  const onlineInvitable = D.friends.filter((f) => f.status === 'online' && !((D.party && D.party.initial) || []).includes(f.id));
  if (!onlineInvitable.length) warn('初始队伍之外没有可邀请的在线好友，演示里无法测试邀请');
}

/* ---------- 英雄 ---------- */
const champions = D.champions || [];
const champMap = new Map();
if (!Array.isArray(champions) || champions.length < 20) fail('champions 数量过少');
champions.forEach((c, i) => {
  if (!isInt(c.id)) fail(`champions[${i}].id 必须是数字`);
  if (champMap.has(c.id)) fail(`champions[${i}].id 重复：${c.id}`);
  champMap.set(c.id, c);
  ['name', 'title'].forEach((f) => { if (!isNonEmptyString(c[f])) fail(`champions[${i}].${f} 缺失`); });
  if (!Array.isArray(c.roles) || !c.roles.length || c.roles.some((r) => !roles[r])) fail(`champions[${i}](${c.name}).roles 无效`);
  checkAsset(c.icon, `champions.${c.id}.icon`);
  if (c.splash) checkAsset(c.splash, `champions.${c.id}.splash`);
});
if (!Array.isArray(D.roleOptions) || !D.roleOptions.length) fail('roleOptions 缺失');
else D.roleOptions.forEach((o) => { if (o.key !== 'all' && !roles[o.key]) fail(`roleOptions 含未知位置：${o.key}`); });

/* ---------- 阵容 ---------- */
const rosterBlue = (D.roster && D.roster.blue) || [];
const rosterRed = (D.roster && D.roster.red) || [];
if (rosterBlue.length !== 5 || rosterRed.length !== 5) fail('roster.blue / roster.red 必须各 5 人');
if (new Set(rosterBlue).size !== 5 || new Set(rosterRed).size !== 5) fail('roster 中有重复玩家');
rosterBlue.forEach((id) => { if (!players[id]) fail(`roster.blue 含未知玩家：${id}`); });
rosterRed.forEach((id) => { if (!players[id]) fail(`roster.red 含未知玩家：${id}`); });
rosterBlue.forEach((id) => { if (rosterRed.includes(id)) fail(`roster 中玩家 ${id} 同时出现在两边`); });
if (D.party && !rosterBlue.includes(D.party.localPlayerId)) fail('roster.blue 必须包含自己');

/* ---------- 近期战绩（召唤师详情） ---------- */
const archiveCountHolder = { n: 0 };
Object.entries(players).forEach(([pid, p]) => {
  const rr = p.rankRecord;
  if (!isObj(rr) || !isObj(rr.solo) || !isObj(rr.flex)) fail(`players.${pid}.rankRecord 缺失`);
  else ['solo', 'flex'].forEach((k) => {
    const e = rr[k];
    if (!D.ranks[e.tier] || !isNonEmptyString(e.name) || !isInt(e.wins) || e.wins < 0 || !isInt(e.lp) || e.lp < 0) fail(`players.${pid}.rankRecord.${k} 无效`);
  });
  const de = p.detail;
  if (!isObj(de)) fail(`players.${pid}.detail 缺失`);
  else {
    ['score', 'csPerMin'].forEach((f) => { if (typeof de[f] !== 'number' || de[f] <= 0) fail(`players.${pid}.detail.${f} 无效`); });
    ['participation', 'damageShare', 'goldShare'].forEach((f) => { if (!isInt(de[f]) || de[f] < 0 || de[f] > 100) fail(`players.${pid}.detail.${f} 无效`); });
  }
  if (!Array.isArray(p.mastery) || p.mastery.length < 3) fail(`players.${pid}.mastery 至少需要 3 个英雄`);
  else p.mastery.forEach((m, i) => {
    if (!isObj(m) || !champMap.has(m.championId) || !isInt(m.level) || !isInt(m.points) || m.points < 0) fail(`players.${pid}.mastery[${i}] 无效`);
  });
  const w = p.wallet;
  if (!isObj(w) || ['rp', 'blue', 'orange', 'mythic'].some((k) => !isInt(w[k]) || w[k] < 0)) fail(`players.${pid}.wallet 无效`);
  const col = p.collection;
  if (!isObj(col) || !isInt(col.championsOwned) || !isInt(col.skinsOwned) || col.championsOwned < 0 || col.skinsOwned < 0) fail(`players.${pid}.collection 无效`);
  const ar = p.archive;
  if (!Array.isArray(ar) || ar.length < 5) fail(`players.${pid}.archive 至少需要 5 场对局`);
  else {
    archiveCountHolder.n += ar.length;
    ar.forEach((m, i) => {
      if (!isObj(m) || !champMap.has(m.championId)) fail(`players.${pid}.archive[${i}].championId 不在英雄表中`);
      if (typeof m.win !== 'boolean') fail(`players.${pid}.archive[${i}].win 必须是布尔值`);
      if (!Array.isArray(m.kda) || m.kda.length !== 3 || m.kda.some((n) => !isInt(n) || n < 0)) fail(`players.${pid}.archive[${i}].kda 无效`);
      ['cs', 'damage'].forEach((f) => { if (!isInt(m[f]) || m[f] < 0) fail(`players.${pid}.archive[${i}].${f} 无效`); });
      if (!Array.isArray(m.items) || m.items.length < 4 || m.items.length > 7 || m.items.some((id) => !(D.items || {})[id])) fail(`players.${pid}.archive[${i}].items 含未定义装备`);
      if (!Array.isArray(m.spells) || m.spells.length !== 2 || m.spells[0] === m.spells[1] || m.spells.some((k) => !(D.spells || {})[k])) fail(`players.${pid}.archive[${i}].spells 无效`);
      if (!Array.isArray(m.tags) || !m.tags.length || m.tags.some((t) => !isNonEmptyString(t))) fail(`players.${pid}.archive[${i}].tags 无效`);
      if (!['solo', 'flex', 'normal', 'aram'].includes(m.queue)) fail(`players.${pid}.archive[${i}].queue 无效`);
      ['duration', 'when', 'map'].forEach((f) => { if (!isNonEmptyString(m[f])) fail(`players.${pid}.archive[${i}].${f} 缺失`); });
    });
  }
  const recent = p.recent;
  if (!Array.isArray(recent) || recent.length < 3) { fail(`players.${pid}.recent 至少需要 3 条近期战绩`); return; }
  recent.forEach((m, i) => {
    if (!isObj(m) || !champMap.has(m.championId)) fail(`players.${pid}.recent[${i}].championId 不在英雄表中`);
    if (!Array.isArray(m.kda) || m.kda.length !== 3 || m.kda.some((n) => !isInt(n) || n < 0)) fail(`players.${pid}.recent[${i}].kda 无效`);
    if (typeof m.win !== 'boolean') fail(`players.${pid}.recent[${i}].win 必须是布尔值`);
    if (!isNonEmptyString(m.when)) fail(`players.${pid}.recent[${i}].when 缺失`);
  });
});
if (!isObj(D.collectionTotals) || !isInt(D.collectionTotals.champions) || !isInt(D.collectionTotals.skins)) fail('collectionTotals 缺失或无效');

/* ---------- 官方分路图标 / 符文 / 装备名称 ---------- */
const roleIcons = D.roleIcons || {};
Object.keys(roles).forEach((r) => {
  if (!roleIcons[r]) fail(`roleIcons 缺少分路图标：${r}`);
  else checkAsset(roleIcons[r], `roleIcons.${r}`);
});
const runes = D.runes || {};
if (Object.keys(runes).length < 5) fail('runes 至少需要 5 个符文基石');
Object.entries(runes).forEach(([key, r]) => {
  ['name', 'tree'].forEach((f) => { if (!isNonEmptyString(r[f])) fail(`runes.${key}.${f} 缺失`); });
  if (!['keystone', 'minor', 'shard'].includes(r.kind)) fail(`runes.${key}.kind 无效`);
  checkAsset(r.icon, `runes.${key}.icon`);
});
const runeTreeIcons = D.runeTreeIcons || {};
['精密', '主宰', '巫术', '坚决', '启迪'].forEach((t) => {
  if (!runeTreeIcons[t]) fail(`runeTreeIcons 缺少符文系图标：${t}`);
  else checkAsset(runeTreeIcons[t], `runeTreeIcons.${t}`);
});
const runeTrees = new Set(Object.values(runes).map((r) => r.tree));
if (Object.values(runes).filter((r) => r.kind === 'keystone').length < 5) fail('runes 至少需要 5 个基石符文');
if (!Object.values(runes).some((r) => r.kind === 'minor') || !Object.values(runes).some((r) => r.kind === 'shard')) fail('runes 缺少小符文或属性碎片');
const spellNames = D.spellNames || {};
Object.keys(D.spells || {}).forEach((k) => { if (!isNonEmptyString(spellNames[k])) fail(`spellNames 缺少召唤师技能名称：${k}`); });
const itemNames = D.itemNames || {};
Object.keys(D.items || {}).forEach((k) => { if (!isNonEmptyString(itemNames[k])) fail(`itemNames 缺少装备名称：${k}`); });
Object.keys(itemNames).forEach((k) => { if (!(D.items || {})[k]) fail(`itemNames 含未定义装备：${k}`); });

/* ---------- BP 顺序 ---------- */
const draft = D.draft || {};
const order = draft.order || [];
const localId = D.party && D.party.localPlayerId;
if (!isInt(draft.localTimerSeconds) || draft.localTimerSeconds < 5) fail('draft.localTimerSeconds 无效');
if (order.length !== 20) fail(`draft.order 必须正好 20 手（当前 ${order.length}）`);
else {
  const counts = { blue: { ban: 0, pick: 0, manual: 0 }, red: { ban: 0, pick: 0, manual: 0 } };
  const manualSteps = [];
  const autoPicks = [];
  order.forEach((step, i) => {
    if (!['blue', 'red'].includes(step.side)) fail(`draft.order[${i}].side 无效`);
    if (!['ban', 'pick'].includes(step.type)) fail(`draft.order[${i}].type 无效`);
    const roster = step.side === 'blue' ? rosterBlue : rosterRed;
    if (!roster.includes(step.actorId)) fail(`draft.order[${i}] 的操作者 ${step.actorId} 不在 ${step.side} 阵容中`);
    counts[step.side][step.type] += 1;
    if (step.manual) {
      counts[step.side].manual += 1;
      manualSteps.push(i);
      if (step.actorId !== localId) fail(`draft.order[${i}] 标记为 manual，但操作者不是自己`);
      if (step.autoChampion != null) warn(`draft.order[${i}] 是手动步骤，autoChampion 会被忽略`);
    } else {
      if (!champMap.has(step.autoChampion)) fail(`draft.order[${i}] 的 autoChampion ${step.autoChampion} 不在英雄表中`);
      autoPicks.push(step.autoChampion);
    }
  });
  ['blue', 'red'].forEach((side) => {
    if (counts[side].ban !== 5) fail(`${side} 方禁用次数应为 5（当前 ${counts[side].ban}）`);
    if (counts[side].pick !== 5) fail(`${side} 方选择次数应为 5（当前 ${counts[side].pick}）`);
  });
  if (manualSteps.length !== 2) fail(`应恰好有 2 手手动操作（自己 1 禁 1 选），当前 ${manualSteps.length}`);
  else {
    if (order[manualSteps[0]].type !== 'ban') fail('第一手手动操作应为禁用');
    if (order[manualSteps[1]].type !== 'pick') fail('第二手手动操作应为选择');
  }
  const dupAuto = autoPicks.filter((id, i) => autoPicks.indexOf(id) !== i);
  if (dupAuto.length) fail(`draft.order 中自动步骤重复使用英雄：${[...new Set(dupAuto)].join(', ')}`);
}
if (order.length === 20 && order.every((s) => s.manual || champMap.has(s.autoChampion)) && Array.isArray(champions) && champions.length < order.filter((s) => !s.manual).length + 2) {
  fail(`英雄池至少需要 ${order.filter((s) => !s.manual).length + 2} 名英雄，才能容纳 18 个自动选择 + 手动选择`);
}

/* ---------- BP 队伍聊天文案 ---------- */
const chat = draft.chat || {};
const validChatMsg = (m, i, label) => {
  if (!isObj(m)) { fail(`${label}[${i}] 格式错误`); return; }
  if (!['system', 'ally', 'self'].includes(m.kind)) fail(`${label}[${i}].kind 无效`);
  if (!isNonEmptyString(m.text)) fail(`${label}[${i}].text 缺失`);
  if (m.kind === 'ally' && !rosterBlue.includes(m.playerId)) fail(`${label}[${i}].playerId 必须是蓝方队友`);
};
if (!Array.isArray(chat.seed) || chat.seed.length < 1) fail('draft.chat.seed 不能为空');
else chat.seed.forEach((m, i) => validChatMsg(m, i, 'draft.chat.seed'));
['onLocalBan', 'onLocalPick', 'onDone'].forEach((key) => {
  if (!Array.isArray(chat[key])) { fail(`draft.chat.${key} 必须是数组`); return; }
  chat[key].forEach((m, i) => validChatMsg(m, i, `draft.chat.${key}`));
});
if (!Array.isArray(chat.replies) || !chat.replies.length || chat.replies.some((t) => !isNonEmptyString(t))) fail('draft.chat.replies 需要非空文本数组');

/* ---------- OP.GG 梯队与出装 ---------- */
const opgg = D.opgg || {};
['source', 'patch', 'note'].forEach((f) => { if (!isNonEmptyString(opgg[f])) fail(`opgg.${f} 缺失`); });
const opggFilters = opgg.filters || {};
['modes', 'regions', 'tiers', 'roles'].forEach((f) => {
  if (!Array.isArray(opggFilters[f]) || opggFilters[f].length < 2) fail(`opgg.filters.${f} 至少需要 2 个选项`);
  else opggFilters[f].forEach((o, i) => { if (!isObj(o) || !isNonEmptyString(o.key) || !isNonEmptyString(o.label)) fail(`opgg.filters.${f}[${i}] 无效`); });
});
const opggRows = Array.isArray(opgg.rows) ? opgg.rows : [];
if (opggRows.length < 30) fail(`opgg.rows 至少需要 30 名英雄（当前 ${opggRows.length}）`);
else {
  const seen = new Set();
  opggRows.forEach((r, i) => {
    if (!champMap.has(r.championId)) fail(`opgg.rows[${i}].championId 不在英雄表中`);
    if (seen.has(r.championId)) fail(`opgg.rows[${i}].championId 重复：${r.championId}`);
    seen.add(r.championId);
    if (!isInt(r.tier) || r.tier < 1 || r.tier > 5) fail(`opgg.rows[${i}].tier 应为 1–5`);
    if (typeof r.winRate !== 'number' || r.winRate < 40 || r.winRate > 65) fail(`opgg.rows[${i}].winRate 超出合理范围`);
    if (typeof r.pickRate !== 'number' || r.pickRate < 0 || r.pickRate > 60) fail(`opgg.rows[${i}].pickRate 超出合理范围`);
    if (r.banRate !== null && (typeof r.banRate !== 'number' || r.banRate < 0 || r.banRate > 60)) fail(`opgg.rows[${i}].banRate 应为 null 或 0–60`);
    if (!Array.isArray(r.counters) || r.counters.some((c) => !champMap.has(c) || c === r.championId)) fail(`opgg.rows[${i}].counters 含无效英雄`);
  });
  const builds = opgg.builds || {};
  opggRows.forEach((r) => {
    const b = builds[r.championId];
    if (!isObj(b) || !Array.isArray(b.plans) || b.plans.length < 2) { fail(`opgg.builds.${r.championId} 至少需要 2 套出装方案`); return; }
    const ids = new Set();
    b.plans.forEach((p, i) => {
      if (!['popular', 'alt'].includes(p.id)) fail(`opgg.builds.${r.championId}.plans[${i}].id 无效`);
      if (ids.has(p.id)) fail(`opgg.builds.${r.championId}.plans id 重复：${p.id}`);
      ids.add(p.id);
      if (!isNonEmptyString(p.name)) fail(`opgg.builds.${r.championId}.plans[${i}].name 缺失`);
      if (typeof p.winRate !== 'number' || typeof p.pickRate !== 'number') fail(`opgg.builds.${r.championId}.plans[${i}] 缺少胜率/登场率`);
      if (!Array.isArray(p.items) || p.items.length !== 6 || p.items.some((id) => !(D.items || {})[id])) fail(`opgg.builds.${r.championId}.plans[${i}].items 需要 6 件已定义装备`);
      if (!Array.isArray(p.spells) || p.spells.length !== 2 || p.spells[0] === p.spells[1] || p.spells.some((k) => !(D.spells || {})[k])) fail(`opgg.builds.${r.championId}.plans[${i}].spells 无效`);
      if (!runes[p.rune] || runes[p.rune].kind !== 'keystone') fail(`opgg.builds.${r.championId}.plans[${i}].rune 不是已定义的基石符文：${p.rune}`);
    });
  });
  const pages = opgg.championPages || {};
  opggRows.forEach((r) => {
    const cid = r.championId;
    const pg = pages[cid];
    if (!isObj(pg)) { fail(`opgg.championPages.${cid} 缺失`); return; }
    ['ranked', 'aram'].forEach((mk) => {
      const sp = pg.spells && pg.spells[mk];
      if (!Array.isArray(sp) || sp.length < 2) fail(`opgg.championPages.${cid}.spells.${mk} 至少需要 2 行`);
      else sp.forEach((row, i) => {
        if (!Array.isArray(row.spells) || row.spells.length !== 2 || row.spells[0] === row.spells[1] || row.spells.some((k) => !(D.spells || {})[k])) fail(`opgg.championPages.${cid}.spells.${mk}[${i}] 无效`);
        if (typeof row.pickRate !== 'number' || typeof row.winRate !== 'number' || !isInt(row.games) || row.games < 1) fail(`opgg.championPages.${cid}.spells.${mk}[${i}] 数值无效`);
      });
      const rp = pg.runes && pg.runes[mk];
      if (!Array.isArray(rp) || rp.length < 2) fail(`opgg.championPages.${cid}.runes.${mk} 至少需要 2 页`);
      else rp.forEach((page, i) => {
        const ks = runes[page.keystone];
        if (!ks || ks.kind !== 'keystone') fail(`opgg.championPages.${cid}.runes.${mk}[${i}].keystone 无效`);
        if (!Array.isArray(page.primary) || page.primary.length !== 3 || page.primary.some((k) => !runes[k] || runes[k].kind !== 'minor' || (ks && runes[k].tree !== ks.tree))) fail(`opgg.championPages.${cid}.runes.${mk}[${i}].primary 无效`);
        if (!runeTrees.has(page.secondaryTree) || page.secondaryTree === '属性碎片') fail(`opgg.championPages.${cid}.runes.${mk}[${i}].secondaryTree 无效`);
        if (!Array.isArray(page.secondary) || page.secondary.length !== 2 || page.secondary.some((k) => !runes[k] || runes[k].kind !== 'minor' || runes[k].tree !== page.secondaryTree)) fail(`opgg.championPages.${cid}.runes.${mk}[${i}].secondary 无效`);
        if (!Array.isArray(page.shards) || page.shards.length !== 3 || page.shards.some((k) => !runes[k] || runes[k].kind !== 'shard')) fail(`opgg.championPages.${cid}.runes.${mk}[${i}].shards 无效`);
        if (typeof page.pickRate !== 'number' || typeof page.winRate !== 'number' || !isInt(page.games) || page.games < 1) fail(`opgg.championPages.${cid}.runes.${mk}[${i}] 数值无效`);
      });
    });
    if (!Array.isArray(pg.skills) || pg.skills.length < 2) fail(`opgg.championPages.${cid}.skills 至少需要 2 行`);
    else pg.skills.forEach((sk, i) => {
      if (!Array.isArray(sk.priority) || sk.priority.length !== 3 || new Set(sk.priority).size !== 3 || sk.priority.some((x) => !['Q', 'W', 'E'].includes(x))) fail(`opgg.championPages.${cid}.skills[${i}].priority 无效`);
      if (typeof sk.order !== 'string' || sk.order.length !== 15 || /[^QWER]/.test(sk.order) || (sk.order.match(/R/g) || []).length !== 2) fail(`opgg.championPages.${cid}.skills[${i}].order 无效`);
      if (typeof sk.pickRate !== 'number' || typeof sk.winRate !== 'number' || !isInt(sk.games) || sk.games < 1) fail(`opgg.championPages.${cid}.skills[${i}] 数值无效`);
    });
    if (!Array.isArray(pg.augments) || pg.augments.length < 2) fail(`opgg.championPages.${cid}.augments 至少需要 2 行`);
    else pg.augments.forEach((a, i) => {
      if (!isNonEmptyString(a.name) || typeof a.pickRate !== 'number' || typeof a.winRate !== 'number' || !isInt(a.games) || a.games < 1) fail(`opgg.championPages.${cid}.augments[${i}] 无效`);
    });
  });
}

/* ---------- 结算 ---------- */
const st = D.settlement || {};
const spells = D.spells || {};
const items = D.items || {};
Object.entries(spells).forEach(([k, p]) => checkAsset(p, `spells.${k}`));
Object.entries(items).forEach(([k, p]) => checkAsset(p, `items.${k}`));
if (!['win', 'defeat'].includes(st.outcome)) fail('settlement.outcome 必须是 win 或 defeat');
['playedAt', 'duration'].forEach((f) => { if (!isNonEmptyString(st[f])) fail(`settlement.${f} 缺失`); });
if (!isInt(st.scoreBlue) || !isInt(st.scoreRed)) fail('settlement 比分必须是整数');
if (typeof st.teamGoldBlue !== 'number' || typeof st.teamGoldRed !== 'number') fail('settlement 团队经济必须是数字');
const rows = st.rows || [];
if (rows.length !== 10) fail(`settlement.rows 必须正好 10 行（当前 ${rows.length}）`);
else {
  const blues = rows.filter((r) => r.team === 'blue');
  const reds = rows.filter((r) => r.team === 'red');
  if (blues.length !== 5 || reds.length !== 5) fail('settlement.rows 必须蓝红各 5 行');
  const seenPlayers = new Set();
  rows.forEach((r, i) => {
    if (!['blue', 'red'].includes(r.team)) fail(`settlement.rows[${i}].team 无效`);
    const roster = r.team === 'blue' ? rosterBlue : rosterRed;
    if (!roster.includes(r.playerId)) fail(`settlement.rows[${i}] 的玩家 ${r.playerId} 不在对应阵容中`);
    if (seenPlayers.has(r.playerId)) fail(`settlement.rows 玩家重复：${r.playerId}`);
    seenPlayers.add(r.playerId);
    if (r.playerId === localId) {
      if (r.championId !== null) warn(`settlement.rows[${i}] 是自己：championId 应为 null，由 BP 结果/默认英雄决定`);
    } else if (!champMap.has(r.championId)) {
      fail(`settlement.rows[${i}] 的英雄 ${r.championId} 不在英雄表中`);
    }
    if (!Array.isArray(r.kda) || r.kda.length !== 3 || r.kda.some((n) => !isInt(n) || n < 0)) fail(`settlement.rows[${i}].kda 无效`);
    ['cs', 'damage', 'gold'].forEach((f) => { if (typeof r[f] !== 'number' || r[f] < 0) fail(`settlement.rows[${i}].${f} 无效`); });
    if (!Array.isArray(r.spells) || r.spells.length !== 2 || r.spells.some((k) => !spells[k])) fail(`settlement.rows[${i}].spells 无效`);
    if (!Array.isArray(r.items) || !r.items.length || r.items.some((id) => !items[id])) fail(`settlement.rows[${i}].items 含未定义装备：${r.items.filter((id) => !items[id]).join(', ')}`);
    if (typeof r.mvp !== 'boolean') fail(`settlement.rows[${i}].mvp 必须是布尔值`);
  });
  if (rows.filter((r) => r.mvp).length !== 1) fail('settlement.rows 应恰好有 1 名 MVP');
  const selfRow = rows.find((r) => r.playerId === localId);
  if (!selfRow) fail('settlement.rows 缺少自己的数据');
  const mvpRow = rows.find((r) => r.mvp);
  if (mvpRow && mvpRow.team !== 'blue') warn('MVP 不在胜利方，请确认演示数据');
}

/* ---------- 音频 ---------- */
const cues = (D.audio && D.audio.cues) || {};
const cueNames = Object.keys(cues);
if (cueNames.length < 10) fail('audio.cues 数量过少');
cueNames.forEach((name) => {
  const cue = cues[name];
  if (!isObj(cue)) { fail(`audio.cues.${name} 格式错误`); return; }
  checkAsset(cue.file, `audio.cues.${name}.file`, { minBytes: 1024 });
  if (typeof cue.volume !== 'number' || cue.volume < 0 || cue.volume > 1) fail(`audio.cues.${name}.volume 应在 0–1`);
  if (typeof cue.gap !== 'number' || cue.gap < 0) fail(`audio.cues.${name}.gap 应为非负数字`);
});
['click', 'queue-start', 'match-found', 'accept', 'decline', 'ban', 'lock', 'victory', 'defeat', 'honor'].forEach((name) => {
  if (!cues[name]) fail(`audio.cues 缺少必需提示音：${name}`);
});
[84, 103, 157, 238, 412].forEach((id) => {
  if (!cues[`voice-${id}`]) fail(`audio.cues 缺少英雄语音：voice-${id}`);
});
if (!cues['voice-84-ban']) fail('audio.cues 缺少 voice-84-ban');

/* ---------- 页面引用的静态资源 ---------- */
const staticRefs = [
  'index.html',
  'styles/tokens.css',
  'styles/base.css',
  'styles/stages.css',
  'audio.js',
  'client.js',
];
const assetPattern = /assets\/(?:local|vendor)\/[A-Za-z0-9_./-]+\.(?:png|jpg|jpeg|svg|webp|mp3|wav|ogg|woff2?|ttf)/g;
staticRefs.forEach((file) => {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) { fail(`页面文件缺失：${file}`); return; }
  const text = fs.readFileSync(full, 'utf8');
  const refs = new Set(text.match(assetPattern) || []);
  refs.forEach((p) => checkAsset(rel(p), `${file} 引用`));
});
/* HTML 的 src / href 不允许指向网络或外部目录 */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const remote = html.match(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/[^"']+/gi) || [];
remote.forEach((m) => fail(`index.html 含外部链接：${m}`));
const dataRemote = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8').match(/https?:\/\//g) || [];
if (dataRemote.length) fail('data.js 不允许包含网络地址');

/* ---------- 输出 ---------- */
warnings.forEach((w) => console.log('提示：' + w));
if (errors.length) {
  console.error(`\n数据校验未通过（${errors.length} 项）：`);
  errors.forEach((e, i) => console.error(`  ${i + 1}. ${e}`));
  process.exit(1);
}
const localAssetCount = (() => {
  const dir = path.join(ROOT, 'assets/local');
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { if (e.isDirectory()) walk(path.join(d, e.name)); else n += 1; });
  walk(dir);
  return n;
})();
const recentCount = Object.values(players).reduce((n, p) => n + ((p.recent && p.recent.length) || 0), 0);
const chatCount = [chat.seed, chat.onLocalBan, chat.onLocalPick, chat.onDone, chat.replies].reduce((n, arr) => n + ((arr && arr.length) || 0), 0);
const opggRowCount = (opgg.rows || []).length;
const opggBuildCount = Object.keys(opgg.builds || {}).length;
const opggPageCount = Object.keys(opgg.championPages || {}).length;
console.log(`数据校验通过：${champMap.size} 名英雄 · ${Object.keys(players).length} 名玩家（近期战绩 ${recentCount} 条 · 对局档案 ${archiveCountHolder.n} 场） · ${D.friends.length} 名好友 · 20 手 BP · 聊天文案 ${chatCount} 条 · OP.GG 梯队 ${opggRowCount} 行 / 出装 ${opggBuildCount} 套 / 英雄详情 ${opggPageCount} 个 · ${rows.length} 行结算 · ${Object.keys(runes).length} 个符文 · ${Object.keys(D.items).length} 件装备 · ${cueNames.length} 个音频提示 · 本地素材文件 ${localAssetCount} 个`);
