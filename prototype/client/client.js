/* 客户端样张 · 页面状态机与交互
 * 状态驱动：大厅 → 匹配（搜索 / 找到 / 未接受）→ BP（完整 20 手）→ 结算
 * 所有玩家内容来自 data.js，所有声音来自音频导演；页面不访问网络。
 */
(function () {
  'use strict';

  const DATA = window.CLIENT_DEMO;
  const audio = new window.ClientAudio(DATA.audio);
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  const CHAMP = new Map(DATA.champions.map((c) => [c.id, c]));
  const QUEUE = new Map(DATA.queues.map((q) => [q.key, q]));
  const PLAYER = DATA.players;
  const LOCAL_ID = DATA.draft.localPlayerId;
  const BLUE_ROSTER = DATA.draft.blueRoster;
  const RED_ROSTER = DATA.draft.redRoster;
  const DEFAULT_BUILD_CHAMPION = 84;
  const OPGG_SORT_DIR = { tier: 'asc', name: 'asc', win: 'desc', pick: 'desc', ban: 'desc', counter: 'asc' };
  const FIND_DELAY_MS = 3200;
  const FOUND_LIMIT_MS = 10000;
  const SELF_PIP_INDEX = 2;
  const OTHER_ACCEPT_STEPS = [
    { at: 880, pips: [0, 5] },
    { at: 1760, pips: [1, 7] },
    { at: 2520, pips: [3, 8] },
  ];

  const LS = {
    pin: 'lb.clientDemo.pin',
    load: 'lb.clientDemo.loadCount',
    buildPlans: 'lb.clientDemo.buildPlans',
    buildCustom: 'lb.clientDemo.buildCustom',
  };

  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : raw;
    } catch (err) {
      return fallback;
    }
  }
  function writeLocal(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch (err) {
      /* 本地文件权限受限时忽略，不影响使用 */
    }
  }

  function normalizeLoadCount(value) {
    const n = Number(value);
    return DATA.loadCounts.includes(n) ? n : DATA.defaultLoadCount;
  }

  const state = {
    stage: 'lobby',
    queueKey: (QUEUE.get('flex') && 'flex') || DATA.queues[0].key,
    party: DATA.party.initial.slice(),
    loadCount: normalizeLoadCount(readLocal(LS.load, DATA.defaultLoadCount)),
    pin: readLocal(LS.pin, '0') === '1',
    friendsOpen: false,
    toolView: null,
    friendQuery: '',
    freshMember: null,
    search: null,
    draft: null,
    builds: { plans: {}, custom: {} },
    modalPlayerId: null,
    modalLastFocus: null,
    result: {
      chosenChampionId: 84,
      honors: new Set(),
    },
  };

  function readJsonObject(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      return {};
    }
  }
  function loadBuildStorage() {
    state.builds = { plans: readJsonObject(LS.buildPlans), custom: readJsonObject(LS.buildCustom) };
  }
  function saveBuildStorage() {
    writeLocal(LS.buildPlans, JSON.stringify(state.builds.plans));
    writeLocal(LS.buildCustom, JSON.stringify(state.builds.custom));
  }

  const timers = {
    searchInterval: null,
    foundTimeout: null,
    acceptTimeouts: [],
    fillTimeouts: [],
    countRaf: 0,
    draftAuto: null,
    draftAdvance: null,
    draftInterval: null,
    draftChat: [],
    chatReply: null,
    resultPending: null,
    poolRaf: 0,
    toast: null,
    fresh: null,
    drawerHide: null,
  };

  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ============================================================
     小工具
     ============================================================ */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }
  function pad2(n) {
    return String(n).padStart(2, '0');
  }
  function icon(name, cls) {
    return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }
  function getQueue() {
    return QUEUE.get(state.queueKey) || DATA.queues[0];
  }
  function partyMax() {
    return Math.min(DATA.party.maxSize, getQueue().maxParty);
  }
  function championStats(playerId, count) {
    const p = PLAYER[playerId];
    return (p && p.stats && p.stats[count]) || { w: 0, l: 0, kda: 0 };
  }
  function winRate(stats) {
    const games = stats.w + stats.l;
    return games ? Math.round((stats.w / games) * 100) : 0;
  }
  function rankImg(player) {
    return DATA.ranks[player.rank.tier] || DATA.ranks.gold;
  }
  function partyLabel(kind) {
    return kind === 'party' ? '组队' : '疑似组队';
  }
  function rankText(player) {
    return player.rank.lp ? `${player.rank.name} · ${player.rank.lp} LP` : player.rank.name;
  }
  function roleIcon(role, cls) {
    const src = DATA.roleIcons && DATA.roleIcons[role];
    if (!src) return '';
    const label = (DATA.roles && DATA.roles[role]) || '';
    return `<img class="${cls || 'role-ico'}" src="${src}" alt="" title="${esc(label)}" draggable="false">`;
  }
  function summonerLink(pid, label, extraCls) {
    return `<button type="button" class="summoner-link${extraCls ? ' ' + extraCls : ''}" data-summoner="${esc(pid)}" title="查看 ${esc(label)} 的战绩详情">${esc(label)}</button>`;
  }
  function rosterSide(pid) {
    if (BLUE_ROSTER.includes(pid)) return 'blue';
    if (RED_ROSTER.includes(pid)) return 'red';
    return null;
  }

  function toast(text, options) {
    const opts = options || {};
    const el = $('#toast');
    $('#toastText').textContent = text;
    el.classList.toggle('is-warn', !!opts.warn);
    const use = el.querySelector('use');
    if (use) use.setAttribute('href', opts.warn ? '#i-clock' : '#i-check');
    el.classList.add('is-visible');
    clearTimeout(timers.toast);
    timers.toast = setTimeout(() => el.classList.remove('is-visible'), opts.duration || 2600);
  }

  function setLoadCount(next, options) {
    const count = normalizeLoadCount(next);
    if (count === state.loadCount && !(options && options.force)) {
      const sel = $('#loadSelect');
      if (sel) sel.value = String(count);
      return;
    }
    state.loadCount = count;
    writeLocal(LS.load, count);
    const sel = $('#loadSelect');
    if (sel) sel.value = String(count);
    if (state.draft) {
      renderDraftRoster();
      renderDraftHeader();
      renderStatsTab();
    }
    renderLobbyArtStats();
    if (!(options && options.silent)) toast(`已切换为近 ${count} 场统计口径`);
  }

  /* ============================================================
     顶栏、阶段切换
     ============================================================ */
  function syncToolButtons() {
    const pinBtn = $('#pinToggle');
    pinBtn.setAttribute('aria-pressed', state.pin ? 'true' : 'false');
    pinBtn.querySelector('span').textContent = state.pin ? '已置顶' : '置顶';
    pinBtn.title = state.pin ? '取消主窗口置顶' : '主窗口置顶';

    const soundBtn = $('#soundToggle');
    soundBtn.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
    soundBtn.classList.toggle('is-muted', !audio.enabled);
    soundBtn.querySelector('use').setAttribute('href', audio.enabled ? '#i-volume' : '#i-volume-off');
    soundBtn.querySelector('span').textContent = audio.enabled ? '音效' : '静音';
    soundBtn.title = audio.enabled ? '关闭音效' : '开启音效';
  }

  const TOOLS = {
    records: { label: '战绩', icon: 'chart', desc: '查看自己与好友的详细战绩、分路表现与近期对局，统计口径跟随默认加载局数。' },
    skins: { label: '皮肤', icon: 'star', desc: '浏览皮肤与炫彩内容。' },
    builds: { label: '方案', icon: 'sliders', desc: '管理符文、出装与召唤师技能方案。' },
    loot: { label: '战利品', icon: 'grid', desc: '查看海克斯战利品、宝箱与皮肤碎片。' },
    claim: { label: '领取', icon: 'check', desc: '领取活动奖励与自动签到。' },
    blue: { label: '蓝色精粹购买', icon: 'shield', desc: '用蓝色精粹购买英雄与道具。' },
  };

  function applyViewVisibility() {
    const away = !!state.toolView;
    $$('.stage-view[data-view]').forEach((view) => {
      view.hidden = away || view.dataset.view !== state.stage;
    });
    const tv = $('#toolView');
    if (tv) tv.hidden = !away;
  }

  function sessionSummary() {
    const q = getQueue();
    if (state.stage === 'lobby') {
      return { stage: '房间', detail: `${q.name} · 队伍 ${state.party.length} / ${DATA.party.slots} · 等待开始` };
    }
    if (state.stage === 'search') {
      const s = state.search;
      if (!s) return { stage: '匹配', detail: `${q.name} · 准备中` };
      if (s.phase === 'found') return { stage: '对局已找到', detail: '请在倒计时结束前接受对局' };
      if (s.phase === 'declined') return { stage: '匹配已结束', detail: '可以重新排队或返回大厅' };
      return { stage: '正在排队', detail: `${q.name} · 已等待 ${formatElapsed(s.elapsed)}` };
    }
    if (state.stage === 'draft') {
      const d = state.draft;
      if (!d) return { stage: 'BP 进行中', detail: '准备中' };
      if (d.completed) return { stage: 'BP 进行中', detail: '阵容已锁定，即将进入结算' };
      const turn = currentTurn();
      let turnText = '等待开始';
      if (turn) {
        if (turn.actorId === LOCAL_ID && turn.manual) turnText = turn.type === 'ban' ? '轮到你禁用' : '轮到你选择';
        else turnText = `${PLAYER[turn.actorId].name} 正在${turn.type === 'ban' ? '禁用' : '选择'}`;
      }
      return { stage: 'BP 进行中', detail: `${phaseLabelFor(d.step)} · ${turnText}` };
    }
    if (state.stage === 'result') {
      const s = DATA.settlement;
      return { stage: '结算', detail: `对局结束 · ${s.outcome === 'win' ? '胜利' : '失败'} ${s.scoreBlue} : ${s.scoreRed}` };
    }
    return { stage: '房间', detail: q.name };
  }

  function syncShell() {
    const summary = sessionSummary();
    const strip = $('#sessionStrip');
    const away = !!state.toolView;
    if (strip) {
      strip.dataset.state = state.stage;
      strip.classList.toggle('is-away', away);
    }
    const stageEl = $('#sessionStage');
    const detailEl = $('#sessionDetail');
    const goEl = $('#sessionGo');
    if (stageEl) stageEl.textContent = summary.stage;
    if (detailEl) detailEl.textContent = summary.detail;
    if (goEl) goEl.textContent = away ? '返回' : '查看';
    $$('.topnav-item').forEach((btn) => {
      const active = away ? btn.dataset.tool === state.toolView : btn.dataset.nav === 'room';
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    const dot = $('#roomNavDot');
    if (dot) dot.hidden = !away;
    $$('#stageSteps .session-jump').forEach((btn) => {
      const active = btn.dataset.stageJump === state.stage;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    if (away) {
      const titles = { draft: 'BP 正在进行', search: '正在匹配对局', result: '对局已结束', lobby: '房间仍在线' };
      const backs = { draft: '返回 BP', search: '返回匹配', result: '查看结算', lobby: '返回房间' };
      const title = $('#toolSessionTitle');
      const text = $('#toolSessionText');
      const back = $('#toolViewBack');
      if (title) title.textContent = titles[state.stage] || '房间仍在线';
      if (text) text.textContent = `${summary.stage} · ${summary.detail}`;
      if (back) back.textContent = backs[state.stage] || '返回房间';
    }
  }

  function openToolView(key) {
    const tool = TOOLS[key];
    if (!tool || state.toolView === key) return;
    state.toolView = key;
    const title = $('#toolViewTitle');
    const desc = $('#toolViewDesc');
    const use = $('#toolViewIconUse');
    if (title) title.textContent = tool.label;
    if (desc) desc.textContent = `${tool.desc} 正式版里这里直接显示现有的「${tool.label}」页面，离开房间、排队或 BP 期间对局状态不会中断。`;
    if (use) use.setAttribute('href', `#i-${tool.icon}`);
    const tv = $('#toolView');
    applyViewVisibility();
    if (tv) {
      tv.classList.remove('is-entering');
      void tv.offsetWidth;
      tv.classList.add('is-entering');
    }
    audio.play('click', { volume: 0.22 });
    syncShell();
  }

  function closeToolView(options) {
    if (!state.toolView) return;
    state.toolView = null;
    applyViewVisibility();
    const active = $(`.stage-view[data-view="${state.stage}"]`);
    if (active) {
      active.classList.remove('is-entering');
      void active.offsetWidth;
      active.classList.add('is-entering');
    }
    if (!(options && options.silent)) audio.play('click', { volume: 0.22 });
    syncShell();
    if (state.stage === 'draft' && state.draft && state.draft.tab === 'pick') {
      if (timers.poolRaf) cancelAnimationFrame(timers.poolRaf);
      timers.poolRaf = requestAnimationFrame(() => {
        timers.poolRaf = 0;
        if (state.stage === 'draft' && state.draft && state.draft.tab === 'pick') {
          syncPoolHeight();
          syncBuildFit();
        }
      });
    }
  }

  function setStage(stage, options) {
    state.stage = stage;
    state.toolView = null;
    $('#app').dataset.stage = stage;
    applyViewVisibility();
    const view = $(`.stage-view[data-view="${stage}"]`);
    if (view) {
      view.classList.remove('is-entering');
      if (!(options && options.noAnimation)) {
        // 让浏览器重新开始换场动画
        void view.offsetWidth;
        view.classList.add('is-entering');
      }
    }
    syncShell();
    if (state.stage !== 'search') $('.stage-search').classList.remove('is-found');
  }

  function clearSearchRuntime() {
    clearInterval(timers.searchInterval);
    timers.searchInterval = null;
    clearTimeout(timers.foundTimeout);
    timers.foundTimeout = null;
    timers.acceptTimeouts.forEach((t) => clearTimeout(t));
    timers.acceptTimeouts = [];
    timers.fillTimeouts.forEach((t) => clearTimeout(t));
    timers.fillTimeouts = [];
    if (timers.countRaf) cancelAnimationFrame(timers.countRaf);
    timers.countRaf = 0;
  }

  function clearDraftRuntime() {
    clearTimeout(timers.draftAuto);
    timers.draftAuto = null;
    clearTimeout(timers.draftAdvance);
    timers.draftAdvance = null;
    clearInterval(timers.draftInterval);
    timers.draftInterval = null;
    timers.draftChat.forEach((t) => clearTimeout(t));
    timers.draftChat = [];
    clearTimeout(timers.chatReply);
    timers.chatReply = null;
    if (timers.poolRaf) cancelAnimationFrame(timers.poolRaf);
    timers.poolRaf = 0;
    clearTimeout(timers.resultPending);
    timers.resultPending = null;
  }

  /* ============================================================
     大厅
     ============================================================ */
  function renderLobbyArtStats() {
    const artStat = $('.art-stat');
    if (!artStat) return;
    const st = championStats('self', state.loadCount);
    artStat.innerHTML = `<span>近 <b>${state.loadCount}</b> 场</span><b>${winRate(st)}%</b><span>胜率 · KDA ${st.kda.toFixed(2)}</span>`;
  }

  function queueTabsMarkup() {
    return DATA.queues.map((q, i) => {
      const selected = q.key === state.queueKey;
      return `
        <button type="button" class="queue-tab${selected ? ' is-selected' : ''}" role="tab" aria-selected="${selected}" data-queue="${q.key}" title="${esc(q.detail)}">
          <span class="qt-top"><span class="qt-idx">${pad2(i + 1)}</span><span class="qt-name">${esc(q.name)}</span></span>
          <span class="qt-meta">${q.maxParty === 2 ? '1–2 人' : '1–5 人'} · 预计 ${esc(q.estimate)}</span>
        </button>`;
    }).join('');
  }

  function partyRowMarkup(pid, index) {
    const p = PLAYER[pid];
    if (!p) return '';
    const isSelf = pid === LOCAL_ID;
    const fresh = state.freshMember === pid;
    return `
      <li>
        <div class="party-row filled${isSelf ? ' is-self' : ''}${fresh ? ' is-fresh' : ''}" data-member="${pid}">
          <span class="pr-idx">${pad2(index + 1)}</span>
          <span class="pr-avatar"><img src="${p.profile}" alt="${esc(p.name)} 的头像"></span>
          <div class="pr-main">
            <div class="pr-name">
              <b>${summonerLink(pid, p.name)}</b><i>#${esc(p.tag)}</i>
              ${isSelf ? `<span class="pr-chip is-leader">${icon('crown')}房主</span>` : ''}
            </div>
            <div class="pr-sub">
              <span>${esc(p.roleLabel)}</span><i>·</i><span class="note">${esc(p.note || '在线')}</span>
            </div>
          </div>
          <div class="pr-rank">
            <img src="${rankImg(p)}" alt="${esc(p.rank.name)} 徽章">
            <span>${esc(p.rank.name)}</span>
            ${p.rank.lp ? `<span class="lp">${p.rank.lp} LP</span>` : ''}
          </div>
          ${isSelf ? '<span class="pr-self-mark">你</span>' : `<button type="button" class="pr-remove" data-remove="${pid}" title="移出队伍" aria-label="将 ${esc(p.name)} 移出队伍">${icon('x')}</button>`}
        </div>
      </li>`;
  }

  function emptyPartyRowMarkup(index, maxAllowed) {
    const locked = index >= maxAllowed;
    if (locked) {
      return `
        <li>
          <div class="party-row empty is-locked" aria-disabled="true" style="cursor:default">
            <span class="pr-idx">${pad2(index + 1)}</span>
            <span class="pr-empty-avatar">${icon('lock')}</span>
            <div class="pr-empty-copy"><b>${esc(getQueue().name)}最多 ${maxAllowed} 人</b><span>切换模式后可邀请更多好友</span></div>
            <span class="pr-empty-action">${icon('lock')}不可加入</span>
          </div>
        </li>`;
    }
    return `
      <li>
        <button type="button" class="party-row empty" data-invite-slot="${index}" aria-label="邀请好友加入第 ${index + 1} 个位置">
          <span class="pr-idx">${pad2(index + 1)}</span>
          <span class="pr-empty-avatar">${icon('user-plus')}</span>
          <span class="pr-empty-copy"><b>邀请好友加入</b><span>空位 · 可邀请在线好友</span></span>
          <span class="pr-empty-action">${icon('user-plus')}邀请</span>
        </button>
      </li>`;
  }

  function renderLobby() {
    const q = getQueue();
    const maxAllowed = partyMax();
    const overLimit = state.party.length > maxAllowed;

    $('#queueTitle').textContent = q.name;
    $('#queueMode').textContent = q.mode;
    $('#queueEstimate').textContent = `预计 ${q.estimate}`;
    $('#queueTabs').innerHTML = queueTabsMarkup();
    $('#queueTabs').querySelectorAll('[role="tab"]').forEach((tab) => {
      tab.tabIndex = tab.dataset.queue === state.queueKey ? 0 : -1;
    });

    const hint = $('#queueHint');
    hint.classList.toggle('is-warn', overLimit);
    hint.textContent = overLimit
      ? `${q.name}最多 ${maxAllowed} 人：当前队伍 ${state.party.length} 人，请先移除队友，或改选其他模式。`
      : `${q.detail} · 未满 ${DATA.party.maxSize} 人时，匹配开始后会由系统补齐队友`;

    $('#partyCount').textContent = `${state.party.length} / ${DATA.party.slots}`;
    const rows = state.party.map((pid, i) => partyRowMarkup(pid, i));
    for (let i = state.party.length; i < DATA.party.slots; i += 1) rows.push(emptyPartyRowMarkup(i, maxAllowed));
    $('#partyList').innerHTML = rows.join('');
    $('#partyList').classList.toggle('is-full', state.party.length >= DATA.party.slots);

    const startBtn = $('#startMatch');
    startBtn.disabled = overLimit;
    startBtn.title = overLimit ? `${q.name}最多 ${maxAllowed} 人` : '';
    renderLobbyArtStats();
    renderFriends();
    syncShell();
  }

  function selectQueue(key) {
    if (!QUEUE.has(key) || key === state.queueKey) return;
    state.queueKey = key;
    audio.play('click');
    renderLobby();
    if (state.party.length > partyMax()) {
      toast(`${getQueue().name}最多 ${partyMax()} 人，请先调整队伍`, { warn: true });
    }
  }

  function removeMember(pid) {
    if (pid === LOCAL_ID) return;
    const p = PLAYER[pid];
    if (!p || !state.party.includes(pid)) return;
    state.party = state.party.filter((id) => id !== pid);
    if (state.freshMember === pid) state.freshMember = null;
    audio.play('revoke');
    renderLobby();
    toast(`${p.name} 已离开队伍`);
  }

  /* ============================================================
     好友抽屉
     ============================================================ */
  function openFriends() {
    const q = getQueue();
    if (state.party.length >= DATA.party.maxSize) {
      toast('队伍已满 5 人', { warn: true });
      return;
    }
    if (state.party.length >= q.maxParty) {
      toast(`${q.name}最多 ${q.maxParty} 人`, { warn: true });
      return;
    }
    clearTimeout(timers.drawerHide);
    const layer = $('#friendsLayer');
    state.friendsOpen = true;
    state.friendQuery = '';
    $('#friendSearch').value = '';
    renderFriends();
    layer.hidden = false;
    layer.classList.remove('is-open');
    void layer.offsetWidth;
    layer.classList.add('is-open');
    audio.play('drawer');
    timers.drawerHide = setTimeout(() => {
      if (state.friendsOpen) $('#friendSearch').focus();
    }, reducedMotion ? 0 : 120);
  }

  function closeFriends() {
    if (!state.friendsOpen) return;
    state.friendsOpen = false;
    const layer = $('#friendsLayer');
    layer.classList.remove('is-open');
    audio.play('click');
    clearTimeout(timers.drawerHide);
    timers.drawerHide = setTimeout(() => {
      if (!state.friendsOpen) layer.hidden = true;
    }, reducedMotion ? 0 : 220);
    const opener = $('#openFriends');
    if (opener && document.activeElement && layer.contains(document.activeElement)) opener.focus({ preventScroll: true });
  }

  function friendActionMarkup(friend) {
    const online = (friend.status || 'online') === 'online';
    if (state.party.includes(friend.id)) {
      return `<span class="fr-action is-in-party">${icon('check')}已在队伍</span>`;
    }
    if (!online) {
      return `<button type="button" class="fr-action is-locked" disabled>${friend.status === 'inGame' ? '游戏中' : '离线'}</button>`;
    }
    if (state.party.length >= partyMax()) {
      return `<button type="button" class="fr-action is-locked" disabled>队伍已满</button>`;
    }
    return `<button type="button" class="fr-action can-invite" data-invite="${friend.id}">邀请</button>`;
  }

  function renderFriends() {
    if (!state.friendsOpen) return;
    const q = getQueue();
    const maxAllowed = partyMax();
    const keyword = state.friendQuery.trim().toLowerCase();
    const list = DATA.friends.filter((f) => {
      if (!keyword) return true;
      return `${f.name} #${f.tag} ${f.roleLabel}`.toLowerCase().includes(keyword);
    });
    const groups = [
      { key: 'online', title: '在线', items: list.filter((f) => (f.status || 'online') === 'online') },
      { key: 'inGame', title: '游戏中', items: list.filter((f) => f.status === 'inGame') },
      { key: 'offline', title: '离线', items: list.filter((f) => f.status === 'offline') },
    ];

    const status = $('#drawerStatus');
    const remaining = Math.max(0, maxAllowed - state.party.length);
    status.classList.toggle('is-warn', remaining === 0);
    status.innerHTML = remaining === 0
      ? `<span>${esc(q.name)}队伍已满（${state.party.length} / ${maxAllowed}）</span><span>可移除队友后再邀请</span>`
      : `<span>还可邀请 ${remaining} 位好友</span><span>${esc(q.name)} ${state.party.length} / ${maxAllowed}</span>`;

    const onlineCount = DATA.friends.filter((f) => (f.status || 'online') === 'online').length;
    $('#friendOnlineCount').textContent = `${onlineCount} 人在线`;

    let html = '';
    let visible = 0;
    groups.forEach((group) => {
      if (!group.items.length) return;
      visible += group.items.length;
      html += `<section class="friend-group" aria-label="${group.title}好友">
        <h3 class="friend-group-title"><b>${group.title}</b><span>${pad2(group.items.length)}</span></h3>
        ${group.items.map((f) => {
          const st = f.status || 'online';
          return `<div class="friend-row is-${st}" data-friend="${f.id}">
            <span class="fr-avatar"><img src="${f.profile}" alt=""><i class="fr-dot"></i></span>
            <div class="fr-copy">
              <div class="fr-name"><b>${summonerLink(f.id, f.name)}</b><i>#${esc(f.tag)}</i></div>
              <div class="fr-sub"><img src="${DATA.ranks[f.rank.tier]}" alt="">${esc(f.rank.name)} · ${esc(f.roleLabel)} · ${esc(f.note)}</div>
            </div>
            ${friendActionMarkup(f)}
          </div>`;
        }).join('')}
      </section>`;
    });
    if (!visible) {
      html = `<p class="fr-empty">没有找到匹配的好友，换个昵称或编号试试。</p>`;
    }
    $('#friendGroups').innerHTML = html;
  }

  function inviteFriend(id) {
    const friend = DATA.friends.find((f) => f.id === id);
    if (!friend || state.party.includes(id)) return;
    if (state.party.length >= DATA.party.maxSize) {
      toast('队伍已满 5 人', { warn: true });
      return;
    }
    if (state.party.length >= partyMax()) {
      toast(`${getQueue().name}最多 ${partyMax()} 人`, { warn: true });
      return;
    }
    state.party.push(id);
    state.freshMember = id;
    clearTimeout(timers.fresh);
    timers.fresh = setTimeout(() => { state.freshMember = null; }, 800);
    audio.play('invite');
    renderLobby();
    renderFriends();
    toast(`${friend.name} 已加入队伍`);
  }

  /* ============================================================
     匹配
     ============================================================ */
  function formatElapsed(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${pad2(m)}:${pad2(s)}`;
  }

  function renderSearchParty() {
    const box = $('#searchParty');
    box.innerHTML = state.party.map((pid) => {
      const p = PLAYER[pid];
      return `<div class="sp-member">
        <span class="sp-avatar"><img src="${p.profile}" alt="">${pid === LOCAL_ID ? `<span class="crown">${icon('crown')}</span>` : ''}</span>
        <span class="sp-copy"><b>${summonerLink(pid, p.name)}</b><span>${esc(p.roleLabel)} · ${esc(p.rank.name)}</span></span>
      </div>`;
    }).join('');
  }

  function renderPips() {
    const box = $('#acceptPips');
    let html = '';
    for (let i = 0; i < 10; i += 1) {
      const cls = [i >= 5 ? 'is-red' : '', i === SELF_PIP_INDEX ? 'is-self' : ''].filter(Boolean).join(' ');
      html += `<span class="pip ${cls}" data-pip="${i}" title="${i >= 5 ? '对方' : '我方'}第 ${(i % 5) + 1} 位${i === SELF_PIP_INDEX ? '（你）' : ''}"><i></i></span>`;
    }
    box.innerHTML = html;
  }

  function updateSearchTimerText() {
    const el = $('#searchTimer');
    if (!el || !state.search) return;
    const text = formatElapsed(state.search.elapsed);
    el.textContent = text;
    el.setAttribute('datetime', `PT${state.search.elapsed}S`);
    syncShell();
  }

  function showSearchPane(pane) {
    $$('.search-state').forEach((el) => { el.hidden = el.dataset.searchState !== pane; });
    $('.stage-search').classList.toggle('is-found', pane === 'found');
    syncShell();
    if (pane === 'found' && state.friendsOpen) closeFriends();
  }

  function updateFoundUI() {
    const s = state.search;
    if (!s) return;
    const count = s.accepted.size;
    $('#acceptedCount').textContent = String(count);
    $$('#acceptPips .pip').forEach((pip) => {
      pip.classList.toggle('is-on', s.accepted.has(Number(pip.dataset.pip)));
    });
    const btn = $('#acceptMatch');
    const note = $('#acceptNote');
    if (s.selfAccepted) {
      btn.disabled = true;
      btn.classList.add('is-accepted');
      btn.querySelector('.accept-btn-idle span').textContent = s.allAccepted ? '全部已接受' : '已接受 · 等待其他玩家';
      btn.querySelector('use').setAttribute('href', '#i-check');
      btn.style.pointerEvents = 'none';
      note.textContent = s.allAccepted ? '10 人已全部接受，正在进入 BP…' : '你已接受，正在同步其余玩家…';
      note.classList.add('is-ok');
    } else {
      btn.disabled = false;
      btn.classList.remove('is-accepted');
      btn.querySelector('.accept-btn-idle span').textContent = '接受对局';
      btn.querySelector('use').setAttribute('href', '#i-check');
      btn.style.pointerEvents = '';
      note.textContent = '倒计时结束后将视为未接受';
      note.classList.remove('is-ok');
    }
    $('.found-stage').classList.toggle('is-accepted', !!s.selfAccepted);
  }

  function updateFoundClock(leftMs) {
    const s = state.search;
    if (!s) return;
    const clamped = Math.max(0, Math.min(FOUND_LIMIT_MS, leftMs));
    const ring = $('#foundRingWrap');
    ring.style.setProperty('--progress', String(clamped / FOUND_LIMIT_MS));
    const sec = Math.ceil(clamped / 1000);
    $('#foundSeconds').textContent = String(sec);
    ring.classList.toggle('is-urgent', clamped <= 5000 && clamped > 0 && !s.selfAccepted);
  }

  function foundTick() {
    const s = state.search;
    if (!s || state.stage !== 'search' || s.phase !== 'found' || s.selfAccepted) return;
    const left = s.foundDeadline - Date.now();
    updateFoundClock(left);
    const sec = Math.max(0, Math.ceil(left / 1000));
    if (sec !== s.lastTickSec) {
      s.lastTickSec = sec;
      if (sec <= 3 && sec > 0) audio.play('tick');
    }
    if (left <= 0) {
      showDeclined('timeout');
      return;
    }
    timers.countRaf = requestAnimationFrame(foundTick);
  }

  function addAcceptedPips(pips) {
    const s = state.search;
    if (!s || s.phase !== 'found') return;
    pips.forEach((idx) => s.accepted.add(idx));
    updateFoundUI();
  }

  function triggerFound() {
    const s = state.search;
    if (!s || state.stage !== 'search' || s.phase !== 'searching') return;
    clearInterval(timers.searchInterval);
    timers.searchInterval = null;
    s.phase = 'found';
    s.accepted = new Set();
    s.selfAccepted = false;
    s.allAccepted = false;
    s.lastTickSec = 10;
    s.foundDeadline = Date.now() + FOUND_LIMIT_MS;
    if (state.toolView) {
      state.toolView = null;
      applyViewVisibility();
    }
    showSearchPane('found');
    audio.play('match-found');
    updateFoundUI();
    updateFoundClock(FOUND_LIMIT_MS);
    OTHER_ACCEPT_STEPS.forEach((step) => {
      const id = setTimeout(() => {
        if (state.stage !== 'search' || state.search !== s || s.phase !== 'found') return;
        addAcceptedPips(step.pips);
      }, step.at);
      timers.acceptTimeouts.push(id);
    });
    timers.countRaf = requestAnimationFrame(foundTick);
  }

  function finishAcceptAndEnterDraft() {
    const s = state.search;
    if (!s || state.stage !== 'search') return;
    if (s.entryTimeout) return;
    s.entryTimeout = setTimeout(() => {
      if (state.stage === 'search' && state.search === s) enterDraft({ noAnimation: true });
    }, reducedMotion ? 150 : 700);
    timers.fillTimeouts.push(s.entryTimeout);
  }

  function acceptFoundMatch() {
    const s = state.search;
    if (!s || state.stage !== 'search' || s.phase !== 'found' || s.selfAccepted) return;
    s.selfAccepted = true;
    s.accepted.add(SELF_PIP_INDEX);
    if (timers.countRaf) cancelAnimationFrame(timers.countRaf);
    timers.countRaf = 0;
    timers.acceptTimeouts.forEach((t) => clearTimeout(t));
    timers.acceptTimeouts = [];
    $('#foundRingWrap').classList.remove('is-urgent');
    updateFoundClock(FOUND_LIMIT_MS);
    audio.play('accept');
    updateFoundUI();

    const remain = [];
    for (let i = 0; i < 10; i += 1) {
      if (!s.accepted.has(i)) remain.push(i);
    }
    if (!remain.length) {
      s.allAccepted = true;
      updateFoundUI();
      finishAcceptAndEnterDraft();
      return;
    }
    remain.forEach((pip, i) => {
      const id = setTimeout(() => {
        if (state.stage !== 'search' || state.search !== s || !s.selfAccepted) return;
        s.accepted.add(pip);
        if (i === remain.length - 1) {
          s.allAccepted = true;
          updateFoundUI();
          finishAcceptAndEnterDraft();
        } else {
          updateFoundUI();
        }
      }, (reducedMotion ? 30 : 150) + i * (reducedMotion ? 10 : 130));
      timers.fillTimeouts.push(id);
    });
  }

  function showDeclined(reason) {
    const s = state.search;
    if (!s) return;
    clearSearchRuntime();
    s.phase = 'declined';
    $('.stage-search').classList.remove('is-found');
    const title = $('#declineTitle');
    const desc = $('#declineReason');
    if (reason === 'timeout') {
      title.textContent = '未能在倒计时内接受';
      desc.textContent = '倒计时结束前没有接受对局，系统已取消本次匹配。可以重新排队，或回到大厅调整队伍。';
      audio.play('decline');
    } else {
      title.textContent = '本局未能开始';
      desc.textContent = '有玩家未接受对局，已返回房间。可以重新排队，或回到大厅调整队伍。';
    }
    showSearchPane('declined');
  }

  function renderSearchAll() {
    const q = getQueue();
    const s = state.search;
    $('#searchQueueName').textContent = q.name;
    $('#searchQueueMode').textContent = q.mode;
    $('#searchEstimate').textContent = q.estimate;
    $('#searchQueueId').textContent = String(q.id);
    const bg = $('#searchBg');
    if (bg.getAttribute('src') !== q.art) bg.src = q.art;
    renderSearchParty();
    renderPips();
    showSearchPane(s.phase === 'searching' ? 'searching' : s.phase === 'found' ? 'found' : 'declined');
    updateSearchTimerText();
    if (s.phase === 'found') {
      updateFoundUI();
      updateFoundClock(s.foundDeadline - Date.now());
    }
  }

  function enterSearch(options) {
    clearSearchRuntime();
    clearDraftRuntime();
    audio.stopVoice();
    hideSummonerModal();
    state.search = {
      phase: 'searching',
      elapsed: 0,
      foundDeadline: 0,
      accepted: new Set(),
      selfAccepted: false,
      allAccepted: false,
      lastTickSec: 10,
      entryTimeout: null,
      interval: null,
    };
    const s = state.search;
    setStage('search', options);
    renderSearchAll();
    audio.play('queue-start');
    timers.searchInterval = setInterval(() => {
      if (state.stage !== 'search' || state.search !== s || s.phase !== 'searching') return;
      s.elapsed += 1;
      updateSearchTimerText();
    }, 1000);
    timers.foundTimeout = setTimeout(triggerFound, FIND_DELAY_MS);
  }

  function cancelSearch() {
    if (state.stage !== 'search') return;
    clearSearchRuntime();
    audio.stopVoice();
    audio.play('click');
    enterLobby({ skipSound: true });
    toast('已取消匹配，返回大厅');
  }

  /* ============================================================
     BP（禁用 / 选择）
     ============================================================ */
  function createDraft() {
    return {
      step: -1,
      phase: 'ban',
      deadline: 0,
      resolving: false,
      completed: false,
      selectedChampionId: null,
      hoverChampionId: null,
      tab: 'pick',
      statsSide: 'blue',
      statsPlayerId: null,
      opgg: { mode: 'ranked', region: 'kr', tier: 'emerald', role: 'all', query: '', sort: 'tier', dir: 'asc', pinnedChampionId: null },
      buildEditorOpen: false,
      buildEditorChampId: null,
      buildEditorTarget: 'item',
      buildEditorIndex: 0,
      chat: [],
      chatCursor: 0,
      roleFilter: 'all',
      query: '',
      picks: { blue: {}, red: {} },
      bans: { blue: [null, null, null, null, null], red: [null, null, null, null, null] },
      used: new Map(),
      localChampionId: 84,
      lastAction: null,
      lastBan: null,
      lastPicked: null,
      lastTickSec: null,
      speedUp: false,
      turnToken: 0,
      localActed: false,
    };
  }

  function phaseLabelFor(step) {
    if (step < 0) return '准备阶段';
    if (step < 6) return '禁用阶段 · 1 / 2';
    if (step < 12) return '选择阶段 · 1 / 2';
    if (step < 16) return '禁用阶段 · 2 / 2';
    return '选择阶段 · 2 / 2';
  }

  function currentTurn() {
    const d = state.draft;
    if (!d || d.step < 0 || d.step >= DATA.draft.order.length) return null;
    return DATA.draft.order[d.step];
  }

  function availableChampion(desiredId, actorId) {
    const d = state.draft;
    if (desiredId && CHAMP.has(desiredId) && !d.used.has(desiredId)) return desiredId;
    const actor = PLAYER[actorId];
    const pool = (actor && actor.champions) || [];
    for (const id of pool) {
      if (CHAMP.has(id) && !d.used.has(id) && (actorId === LOCAL_ID || id !== 84 || pool.length > 2)) return id;
    }
    const fallback = DATA.champions.find((c) => !d.used.has(c.id) && (actorId === LOCAL_ID || c.id !== 84 || d.used.size > 40));
    return fallback ? fallback.id : null;
  }

  function renderDraftHeader() {
    const d = state.draft;
    if (!d) return;
    const turn = currentTurn();
    const actor = turn ? PLAYER[turn.actorId] : null;

    ['blue', 'red'].forEach((side) => {
      const box = $(side === 'blue' ? '#banBlue' : '#banRed');
      const slots = [];
      const activeIdx = turn && turn.type === 'ban' && turn.side === side && !d.completed
        ? d.bans[side].findIndex((x) => !x)
        : -1;
      for (let i = 0; i < 5; i += 1) {
        const cid = d.bans[side][i];
        const champ = cid ? CHAMP.get(cid) : null;
        const active = i === activeIdx && !d.resolving;
        const isNew = d.lastBan && d.lastBan.side === side && d.lastBan.index === i;
        const cls = ['ban-slot'];
        if (champ) cls.push('is-filled', `is-filled-${side}`);
        if (active) cls.push('is-active');
        if (isNew) cls.push('is-new');
        slots.push(`<div class="${cls.join(' ')}" title="${champ ? `禁用：${esc(champ.name)}` : `禁用位 ${i + 1}`}">
          ${champ ? `<img src="${champ.icon}" alt="">` : `<span class="ban-placeholder">${pad2(i + 1)}</span>`}
        </div>`);
      }
      box.innerHTML = slots.join('');
    });

    $('#draftPhaseLabel').textContent = phaseLabelFor(d.step);
    const turnEl = $('#draftTurnLabel');
    let labelHtml = '等待开始';
    let localTurn = false;
    if (turn && d.resolving && d.lastAction) {
      const lastActor = PLAYER[d.lastAction.actorId];
      const lastChamp = CHAMP.get(d.lastAction.championId);
      labelHtml = `${summonerLink(lastActor.id, lastActor.name)} 已${d.lastAction.type === 'ban' ? '禁用' : '锁定'} ${esc(lastChamp.name)}`;
      localTurn = d.lastAction.actorId === LOCAL_ID;
    } else if (turn) {
      localTurn = turn.actorId === LOCAL_ID;
      labelHtml = localTurn ? (turn.type === 'ban' ? '轮到你禁用' : '轮到你选择') : `${summonerLink(actor.id, actor.name)} 正在${turn.type === 'ban' ? '禁用' : '选择'}`;
    } else if (d.completed) {
      labelHtml = '阵容已锁定';
    }
    turnEl.innerHTML = labelHtml;
    turnEl.classList.toggle('is-local', localTurn);
    updateDraftClockText();
    syncShell();
  }

  function updateDraftClockText() {
    const d = state.draft;
    if (!d) return;
    const total = DATA.draft.localTimerSeconds * 1000;
    const left = d.completed ? 0 : Math.max(0, d.deadline - Date.now());
    const sec = d.completed ? 0 : Math.ceil(left / 1000);
    const urg = !d.completed && left <= 5000 && left > 0;
    $('#draftSeconds').textContent = String(sec);
    $('#draftClock').classList.toggle('is-urgent', urg);
    $('#draftTimerBar').style.transform = `scaleX(${Math.max(0, Math.min(1, left / total))})`;
  }

  function startDraftClock() {
    clearInterval(timers.draftInterval);
    timers.draftInterval = setInterval(() => {
      const d = state.draft;
      if (!d || state.stage !== 'draft' || d.completed || d.resolving) return;
      const turn = currentTurn();
      if (!turn) return;
      const left = d.deadline - Date.now();
      updateDraftClockText();
      const sec = Math.max(0, Math.ceil(left / 1000));
      if (turn.manual && sec !== d.lastTickSec) {
        d.lastTickSec = sec;
        if (sec <= 3 && sec > 0) audio.play('tick');
      }
      if (left <= 0 && turn.manual && !d.localActed && !d.resolving) {
        handleLocalTimeout();
      }
    }, 100);
  }

  function rosterCardMarkup(pid, index, side, turn) {
    const d = state.draft;
    const p = PLAYER[pid];
    const pickId = d.picks[side][pid] || null;
    const isSelf = pid === LOCAL_ID;
    const isActive = !!turn && turn.actorId === pid && !d.completed;
    const previewId = isActive && isSelf && !pickId && d.selectedChampionId ? d.selectedChampionId : null;
    const shownId = pickId || previewId;
    const champ = shownId ? CHAMP.get(shownId) : null;
    const st = championStats(pid, state.loadCount);
    const wr = winRate(st);
    const partyKind = p.partyKind;
    const inspecting = d.tab === 'stats' && d.statsPlayerId === pid;
    const cls = ['player-card'];
    if (pickId) cls.push('is-picked');
    if (previewId) cls.push('is-preview');
    if (isActive) cls.push('is-active');
    if (isSelf) cls.push('is-local');
    if (partyKind) cls.push(`party-${partyKind}`);
    if (inspecting) cls.push('is-inspecting');
    if (d.lastPicked && d.lastPicked.actorId === pid && pickId) cls.push('just-picked');
    if (!isActive && !pickId) cls.push('is-dim');

    let stateText = '';
    if (isActive) {
      if (d.resolving) stateText = '已确认';
      else stateText = turn.type === 'ban' ? '禁用中' : '选择中';
    }
    const miniChamps = (p.champions || []).slice(0, 3).map((cid) => {
      const c = CHAMP.get(cid);
      return c ? `<img src="${c.icon}" alt="${esc(c.name)}" title="${esc(c.name)}">` : '';
    }).join('');

    return `<article class="${cls.join(' ')}" data-player="${pid}" data-side="${side}" data-summoner="${pid}" role="button" tabindex="0" aria-pressed="${inspecting}" title="点击查看 ${esc(p.name)} 的战绩详情">
      <span class="pc-state">${stateText}</span>
      <div class="pc-portrait${champ ? '' : ' is-empty'}">
        ${champ ? `<img src="${champ.icon}" alt="${esc(champ.name)}">` : roleIcon(p.role, 'pc-role-icon')}
        ${pickId ? '' : `<span class="pc-order">${pad2(index + 1)}</span>`}
      </div>
      <div class="pc-info">
        <div class="pc-line pc-name"><b>${esc(p.name)}</b><i>#${esc(p.tag)}</i>${isSelf ? '<span class="pc-you">你</span>' : ''}</div>
        <div class="pc-line pc-rank">
          <img src="${rankImg(p)}" alt=""><span>${esc(p.rank.name)}</span><span class="pc-role-txt">${esc(p.roleLabel)}</span>
          <span class="kda">KDA ${st.kda.toFixed(2)}</span>
        </div>
        <div class="pc-line pc-stats">
          <span>近 ${state.loadCount} 场</span><b class="wr">${wr}%</b><span class="wl">${st.w}胜 ${st.l}负</span>
        </div>
        <div class="pc-line pc-pool">
          <span class="mini-champs">${miniChamps}</span>
          ${partyKind ? `<span class="party-chip party-${partyKind}">${partyLabel(partyKind)}</span>` : ''}
        </div>
      </div>
    </article>`;
  }

  function renderDraftRoster() {
    const d = state.draft;
    if (!d) return;
    const turn = currentTurn();
    $('#blueRoster').innerHTML = DATA.draft.blueRoster.map((pid, i) => rosterCardMarkup(pid, i, 'blue', turn && turn.side === 'blue' ? turn : null)).join('');
    $('#redRoster').innerHTML = DATA.draft.redRoster.map((pid, i) => rosterCardMarkup(pid, i, 'red', turn && turn.side === 'red' ? turn : null)).join('');
  }

  /* ============================================================
     战绩查询 / 召唤师详情 / 全局弹窗
     ============================================================ */
  function statCardMarkup(pid, index, side) {
    const p = PLAYER[pid];
    if (!p) return '';
    const isSelf = pid === LOCAL_ID;
    const st = championStats(pid, state.loadCount);
    const wr = winRate(st);
    const partyKind = p.partyKind;
    const recent = p.recent || [];
    const rw = recent.filter((m) => m.win).length;
    const champs = (p.champions || []).slice(0, 3).map((cid) => {
      const c = CHAMP.get(cid);
      return c ? `<img src="${c.icon}" alt="${esc(c.name)}" title="${esc(c.name)} · ${esc(c.title)}" draggable="false">` : '';
    }).join('');
    const matches = recent.slice(0, 4).map((m) => {
      const c = CHAMP.get(m.championId);
      if (!c) return '';
      return `<li class="sc-match ${m.win ? 'is-win' : 'is-loss'}">
        <img src="${c.icon}" alt="">
        <span class="sc-mname">${esc(c.name)}</span>
        <span class="sc-mkda">${m.kda[0]}/${m.kda[1]}/${m.kda[2]}</span>
        <em class="sc-mres">${m.win ? '胜' : '负'}</em>
      </li>`;
    }).join('');
    return `<article class="bp-stat-card${side === 'red' ? ' is-red' : ''}${isSelf ? ' is-self' : ''}" data-summoner="${esc(pid)}" role="button" tabindex="0" style="--i:${index}" title="点击查看 ${esc(p.name)} 的详细战绩">
      <header class="sc-head">
        <div class="sc-avatar"><img src="${esc(p.profile)}" alt=""><span class="sc-level">${esc(p.level)}</span></div>
        <div class="sc-id">
          <div class="sc-name"><b>${esc(p.name)}</b>${isSelf ? '<span class="pc-you">你</span>' : ''}</div>
          <div class="sc-rank">
            <img src="${rankImg(p)}" alt=""><span>${esc(p.rank.name)}</span>${roleIcon(p.role, 'sc-role')}
          </div>
        </div>
      </header>
      <div class="sc-main">
        <div class="sc-wr"><b>${wr}%</b><span>近 ${state.loadCount} 场胜率</span></div>
        <div class="sc-duo">
          <div><span>KDA</span><b>${st.kda.toFixed(2)}</b></div>
          <div><span>胜 / 负</span><b>${st.w} / ${st.l}</b></div>
        </div>
      </div>
      <div class="sc-pool">
        <span class="sc-label">常用英雄</span>
        <div class="sc-champs">${champs}</div>
      </div>
      <div class="sc-recent">
        <div class="sc-recent-head"><b>近期战绩</b><span>${recent.length} 场 ${rw} 胜 ${recent.length - rw} 负</span></div>
        <ul class="sc-matches">${matches}</ul>
      </div>
      <footer class="sc-foot">
        ${partyKind ? `<span class="party-chip party-${partyKind}">${partyLabel(partyKind)}</span>` : '<span class="sc-note">单排</span>'}
        <span class="sc-more">查看详情${icon('arrow-right')}</span>
      </footer>
    </article>`;
  }

  function playerDetailMarkup(pid) {
    const p = PLAYER[pid];
    if (!p) return '';
    const side = rosterSide(pid);
    const isSelf = pid === LOCAL_ID;
    const st = championStats(pid, state.loadCount);
    const wr = winRate(st);
    const partyKind = p.partyKind;
    const recent = p.recent || [];
    const rw = recent.filter((m) => m.win).length;
    const tiers = DATA.loadCounts.map((n) => {
      const s = championStats(pid, n);
      const cur = n === state.loadCount;
      return `<tr class="${cur ? 'is-current' : ''}"><td>近 ${n} 场</td><td>${winRate(s)}%</td><td>${s.w} / ${s.l}</td><td>${s.kda.toFixed(2)}</td></tr>`;
    }).join('');
    const matches = recent.map((m) => {
      const c = CHAMP.get(m.championId);
      if (!c) return '';
      return `<li class="sd-match ${m.win ? 'is-win' : 'is-loss'}">
        <img src="${c.icon}" alt="">
        <div class="sd-mcopy"><b>${esc(c.name)}</b><span>${esc(c.title)}</span></div>
        <span class="sd-mkda">${m.kda[0]} / ${m.kda[1]} / ${m.kda[2]}</span>
        <em class="sd-mres">${m.win ? '胜利' : '失败'}</em>
        <span class="sd-mwhen">${esc(m.when)}</span>
      </li>`;
    }).join('');
    const champs = (p.champions || []).map((cid) => {
      const c = CHAMP.get(cid);
      if (!c) return '';
      const roles = c.roles.map((r) => DATA.roles[r]).join(' / ');
      return `<span class="sd-champ"><img src="${c.icon}" alt=""><span>${esc(c.name)}</span><i>${esc(roles)}</i></span>`;
    }).join('');
    return `<div class="sd${side === 'red' ? ' is-red' : ''}">
      <header class="sd-head">
        <div class="sd-avatar"><img src="${esc(p.profile)}" alt=""><span class="sd-level">${esc(p.level)}</span></div>
        <div class="sd-id">
          <div class="sd-name">
            <b>${esc(p.name)}</b><i>#${esc(p.tag)}</i>
            ${isSelf ? '<span class="pc-you">你</span>' : ''}
            ${partyKind ? `<span class="party-chip party-${partyKind}">${partyLabel(partyKind)}</span>` : ''}
            ${side ? `<span class="sd-side${side === 'red' ? ' is-red' : ''}">${side === 'blue' ? '我方' : '敌方'}</span>` : ''}
          </div>
          <div class="sd-meta">
            <img src="${rankImg(p)}" alt=""><span class="sd-rank-name">${esc(rankText(p))}</span>
            ${roleIcon(p.role, 'sd-role-ico')}<span class="sd-role-name">${esc(p.roleLabel)}</span>
            <span class="sd-note">${esc(p.note || '')}</span>
          </div>
        </div>
        <div class="sd-bigwr"><b>${wr}%</b><span>近 ${state.loadCount} 场胜率</span></div>
      </header>
      <dl class="sd-tiles">
        <div><dt>KDA</dt><dd>${st.kda.toFixed(2)}</dd></div>
        <div><dt>近 ${state.loadCount} 场胜率</dt><dd class="is-wr">${wr}%</dd></div>
        <div><dt>胜 / 负</dt><dd>${st.w} / ${st.l}</dd></div>
        <div><dt>最近 ${recent.length} 场</dt><dd>${rw} 胜 ${recent.length - rw} 负</dd></div>
      </dl>
      <div class="sd-grid">
        <section class="sd-block">
          <h3 class="sd-block-title"><span>分口径战绩</span><i>跟随默认加载局数 · 近 ${state.loadCount} 场</i></h3>
          <table class="sd-tiers">
            <thead><tr><th>口径</th><th>胜率</th><th>胜 / 负</th><th>KDA</th></tr></thead>
            <tbody>${tiers}</tbody>
          </table>
        </section>
        <section class="sd-block">
          <h3 class="sd-block-title"><span>最近 ${recent.length} 场对局</span><i>演示数据</i></h3>
          <ul class="sd-matches">${matches}</ul>
        </section>
      </div>
      <section class="sd-block sd-champs-block">
        <h3 class="sd-block-title"><span>常用英雄</span><i>${esc(p.roleLabel)}</i></h3>
        <div class="sd-champs">${champs}</div>
      </section>
    </div>`;
  }

  function openStatsFor(pid) {
    const d = state.draft;
    if (!d || !PLAYER[pid]) return;
    const same = d.tab === 'stats' && d.statsPlayerId === pid;
    if (same) {
      d.statsPlayerId = null;
    } else {
      d.tab = 'stats';
      d.statsPlayerId = pid;
      d.statsSide = rosterSide(pid) || d.statsSide;
      d.hoverChampionId = null;
      d.buildEditorOpen = false;
    }
    audio.play(same ? 'click' : 'select', { volume: 0.22 });
    renderDraftRoster();
    renderDraftTabs();
    renderStatsTab();
    renderDraftPreviewBg();
    renderBuildEditor();
    const body = $('#bpStatsBody');
    if (body) body.scrollTop = 0;
  }

  function closeStatsDetail() {
    const d = state.draft;
    if (!d || !d.statsPlayerId) return;
    d.statsPlayerId = null;
    audio.play('click', { volume: 0.2 });
    renderDraftRoster();
    renderStatsTab();
    const body = $('#bpStatsBody');
    if (body) body.scrollTop = 0;
  }

  function stepStatsPlayer(step) {
    const d = state.draft;
    if (!d || !d.statsPlayerId) return;
    const list = BLUE_ROSTER.concat(RED_ROSTER);
    const idx = list.indexOf(d.statsPlayerId);
    if (idx < 0) return;
    const next = list[(idx + step + list.length) % list.length];
    d.statsPlayerId = next;
    d.statsSide = rosterSide(next) || d.statsSide;
    audio.play('select', { volume: 0.2 });
    renderDraftRoster();
    renderStatsTab();
    const body = $('#bpStatsBody');
    if (body) body.scrollTop = 0;
  }

  function setStatsSide(side) {
    const d = state.draft;
    if (!d || !['blue', 'red'].includes(side)) return;
    if (d.statsSide === side && !d.statsPlayerId) return;
    d.statsSide = side;
    d.statsPlayerId = null;
    audio.play('click', { volume: 0.2 });
    renderDraftRoster();
    renderStatsTab();
    const body = $('#bpStatsBody');
    if (body) body.scrollTop = 0;
  }

  function renderStatsTab() {
    const d = state.draft;
    if (!d) return;
    const bar = $('.stats-bar');
    const heading = $('#statsHeading');
    const back = $('#statsBack');
    const pager = $('#statsPager');
    const pagerText = $('#statsPagerText');
    const body = $('#bpStatsBody');
    const sideBtns = $$('#statsSideSwitch [data-stats-side]');
    if (!body) return;
    const inDetail = !!d.statsPlayerId && !!PLAYER[d.statsPlayerId];
    if (bar) bar.classList.toggle('is-detail', inDetail);
    if (back) back.hidden = !inDetail;
    if (pager) pager.hidden = !inDetail;
    sideBtns.forEach((btn) => {
      const active = !inDetail && btn.dataset.statsSide === d.statsSide;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (inDetail) {
      const p = PLAYER[d.statsPlayerId];
      const list = BLUE_ROSTER.concat(RED_ROSTER);
      if (heading) heading.textContent = `${p.name} · 战绩详情`;
      if (pagerText) pagerText.textContent = `${list.indexOf(d.statsPlayerId) + 1} / ${list.length}`;
      body.innerHTML = `<div class="stats-detail">${playerDetailMarkup(d.statsPlayerId)}</div>`;
    } else {
      const roster = d.statsSide === 'red' ? RED_ROSTER : BLUE_ROSTER;
      const sideLabel = d.statsSide === 'red' ? '敌方' : '我方';
      if (heading) heading.textContent = `${sideLabel} 5 人`;
      body.innerHTML = `<div class="stats-overview"><div class="stat-cards">${roster.map((pid, i) => statCardMarkup(pid, i, d.statsSide)).join('')}</div>
        <div class="stats-foot"><span>${icon('shield')}点击任意召唤师卡片查看详细战绩；左侧或右侧队伍卡片、聊天里的队友名字也都可以点</span><span>统计口径：近 ${state.loadCount} 场</span></div></div>`;
    }
  }

  /* 全局召唤师详情弹窗（大厅 / 好友 / 匹配 / 结算里点名字时打开） */
  function openSummonerModal(pid) {
    const p = PLAYER[pid];
    if (!p) return;
    const modal = $('#summonerModal');
    const body = $('#summonerModalBody');
    if (!modal || !body) return;
    state.modalPlayerId = pid;
    state.modalLastFocus = document.activeElement;
    const side = rosterSide(pid);
    const sideText = side === 'blue' ? '本局我方' : side === 'red' ? '本局敌方' : (p.status === 'inGame' ? '游戏中' : '召唤师档案');
    body.innerHTML = `<div class="summoner-modal-head"><b>召唤师战绩详情</b><span>${sideText} · 近 ${state.loadCount} 场口径</span></div>${playerDetailMarkup(pid)}`;
    modal.hidden = false;
    const closeBtn = $('#summonerModalClose');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
    audio.play('select', { volume: 0.22 });
  }

  function closeSummonerModal(options) {
    const modal = $('#summonerModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    const body = $('#summonerModalBody');
    if (body) body.innerHTML = '';
    state.modalPlayerId = null;
    const last = state.modalLastFocus;
    state.modalLastFocus = null;
    if (last && typeof last.focus === 'function') {
      try { last.focus({ preventScroll: true }); } catch (err) { /* 忽略 */ }
    }
    if (!(options && options.silent)) audio.play('click', { volume: 0.2 });
  }

  function hideSummonerModal() {
    const modal = $('#summonerModal');
    if (modal) modal.hidden = true;
    const body = $('#summonerModalBody');
    if (body) body.innerHTML = '';
    state.modalPlayerId = null;
    state.modalLastFocus = null;
  }

  function openSummoner(pid) {
    if (!PLAYER[pid]) return;
    if (state.stage === 'draft' && state.draft) {
      openStatsFor(pid);
      return;
    }
    openSummonerModal(pid);
  }

  /* ============================================================
     BP 中间三页签
     ============================================================ */
  function renderDraftTabs() {
    const d = state.draft;
    if (!d) return;
    $$('#bpTabs .bp-tab').forEach((btn) => {
      const active = btn.dataset.tab === d.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });
    $$('.bp-panel').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== d.tab;
    });
  }

  function setDraftTab(tab, options) {
    const d = state.draft;
    if (!d || !['pick', 'stats', 'opgg'].includes(tab)) return;
    if (d.tab === tab) return;
    d.tab = tab;
    d.hoverChampionId = null;
    d.buildEditorOpen = false;
    if (tab === 'stats') d.statsPlayerId = null;
    if (!(options && options.silent)) audio.play('click', { volume: 0.22 });
    renderDraftTabs();
    renderStatsTab();
    renderOpgg();
    renderBuildPanel();
    renderDraftPreviewBg();
    renderBuildEditor();
    if (tab === 'pick') {
      renderPool();
      if (timers.poolRaf) cancelAnimationFrame(timers.poolRaf);
      timers.poolRaf = requestAnimationFrame(() => {
        timers.poolRaf = 0;
        if (state.stage === 'draft' && state.draft === d) syncPoolHeight();
      });
    }
  }

  /* ============================================================
     OP.GG 梯队页
     ============================================================ */
  function opggRowsFor(d) {
    const o = d.opgg;
    const regionDelta = { kr: [0, 1], global: [-0.32, 1.04], cn: [0.41, 0.96] }[o.region] || [0, 1];
    const tierDelta = { emerald: [0, 1], diamond: [0.26, 0.94], master: [0.55, 0.86], all: [-0.72, 1.38] }[o.tier] || [0, 1];
    const keyword = o.query.trim().toLowerCase();
    const aram = o.mode === 'aram';
    const list = [];
    DATA.opgg.rows.forEach((r) => {
      const champ = CHAMP.get(r.championId);
      if (!champ) return;
      if (o.role !== 'all' && !champ.roles.includes(o.role)) return;
      if (keyword && !`${champ.name} ${champ.title}`.toLowerCase().includes(keyword)) return;
      let win = r.winRate;
      let pick = r.pickRate;
      if (aram) {
        win = r.winRate - 1.4 + (r.championId % 7) * 0.38;
        pick = r.pickRate * 0.72;
      }
      win = Number((win + regionDelta[0] + tierDelta[0]).toFixed(2));
      pick = Number((pick * regionDelta[1] * tierDelta[1]).toFixed(2));
      const ban = aram || r.banRate == null ? null : Number((r.banRate * (o.tier === 'master' ? 0.82 : o.tier === 'all' ? 1.12 : 1)).toFixed(1));
      list.push({
        championId: r.championId,
        name: champ.name,
        tier: r.tier,
        winRate: win,
        pickRate: pick,
        banRate: ban,
        counters: aram ? [] : r.counters.slice(),
      });
    });
    const dir = o.dir === 'asc' ? 1 : -1;
    const sortKey = o.sort;
    list.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'name') diff = a.name.localeCompare(b.name, 'zh-Hans-CN') * dir;
      else if (sortKey === 'tier') diff = (a.tier - b.tier) * dir;
      else if (sortKey === 'win') diff = (a.winRate - b.winRate) * dir;
      else if (sortKey === 'pick') diff = (a.pickRate - b.pickRate) * dir;
      else if (sortKey === 'ban') {
        if (a.banRate == null && b.banRate == null) diff = 0;
        else if (a.banRate == null) return 1;
        else if (b.banRate == null) return -1;
        else diff = (a.banRate - b.banRate) * dir;
      } else if (sortKey === 'counter') {
        diff = ((a.counters[0] || 999) - (b.counters[0] || 999)) * dir;
      }
      if (diff !== 0) return diff;
      return a.tier - b.tier || b.winRate - a.winRate || a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
    return list;
  }

  const OPGG_HEADERS = [
    { key: null, label: '#' },
    { key: 'name', label: '英雄', cls: 'opgg-th-champ' },
    { key: 'tier', label: '梯队' },
    { key: 'win', label: '胜率' },
    { key: 'pick', label: '登场率' },
    { key: 'ban', label: '禁用率' },
    { key: 'counter', label: '劣势对位' },
  ];

  function renderOpggControls(d) {
    const box = $('#opggFilters');
    if (!box) return;
    if (!box.querySelector('select[data-opgg-filter="mode"]')) {
      const f = DATA.opgg.filters;
      const selectMarkup = (name, items, label) => `<select data-opgg-filter="${name}" aria-label="${label}">${items.map((it) => `<option value="${esc(it.key)}">${esc(it.label)}</option>`).join('')}</select>`;
      box.innerHTML = [
        selectMarkup('mode', f.modes, '模式'),
        selectMarkup('region', f.regions, '地区'),
        selectMarkup('tier', f.tiers, '段位'),
        selectMarkup('role', f.roles, '位置'),
        `<select disabled aria-label="版本"><option>${esc(DATA.opgg.patch)}</option></select>`,
      ].join('');
    }
    const o = d.opgg;
    ['mode', 'region', 'tier', 'role'].forEach((key) => {
      const sel = box.querySelector(`select[data-opgg-filter="${key}"]`);
      if (sel && sel.value !== o[key]) sel.value = o[key];
    });
    const search = $('#opggSearch');
    if (search && search.value !== o.query) search.value = o.query;
    const note = $('#opggNote');
    if (note) note.textContent = DATA.opgg.note;
  }

  function renderOpgg() {
    const d = state.draft;
    if (!d) return;
    renderOpggControls(d);
    const head = $('#opggHead');
    const rowsBox = $('#opggRows');
    const empty = $('#opggEmpty');
    if (!head || !rowsBox) return;
    const o = d.opgg;
    head.innerHTML = OPGG_HEADERS.map((h) => {
      if (!h.key) return `<span aria-hidden="true">${h.label}</span>`;
      const sorted = o.sort === h.key;
      const cls = [h.cls || '', sorted ? 'is-sorted' : '', sorted ? `is-${o.dir}` : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-sort="${h.key}" title="按${h.label}排序">${h.label}<i class="sort" aria-hidden="true"></i></button>`;
    }).join('');
    const list = opggRowsFor(d);
    rowsBox.innerHTML = list.map((r, i) => {
      const champ = CHAMP.get(r.championId);
      const pinned = o.pinnedChampionId === r.championId;
      const counters = r.counters.length
        ? r.counters.map((cid) => { const c = CHAMP.get(cid); return c ? `<img src="${c.icon}" alt="" title="劣势对位：${esc(c.name)}">` : ''; }).join('')
        : '-';
      return `<div class="opgg-row${pinned ? ' is-active' : ''}" role="listitem" tabindex="0" data-opgg-row="${r.championId}" title="点击后右侧出装方案切换到 ${esc(r.name)}">
        <span class="opgg-rank">${i + 1}</span>
        <span class="opgg-champ"><img src="${champ.icon}" alt="" draggable="false"><b>${esc(r.name)}</b></span>
        <span class="opgg-tier is-t${r.tier}">${r.tier}</span>
        <span class="opgg-num opgg-win">${r.winRate.toFixed(2)}%</span>
        <span class="opgg-num">${r.pickRate.toFixed(2)}%</span>
        <span class="opgg-num">${r.banRate == null ? '-' : `${r.banRate.toFixed(1)}%`}</span>
        <span class="opgg-counters">${counters}</span>
      </div>`;
    }).join('');
    rowsBox.hidden = list.length === 0;
    if (empty) empty.hidden = list.length !== 0;
    renderOpggChip();
  }

  function renderOpggChip() {
    const d = state.draft;
    const chip = $('#opggChampChip');
    if (!d || !chip) return;
    const target = buildTarget(d);
    const champ = CHAMP.get(target.champId);
    if (!champ) return;
    chip.innerHTML = `<img src="${champ.icon}" alt=""><span>${esc(champ.name)}</span>`;
    chip.classList.toggle('is-pinned', target.pinned);
    chip.title = target.pinned ? '已锁定梯队表英雄：点击取消，恢复跟随当前选择' : '当前出装方案英雄：点击梯队表任意一行可锁定';
    $$('#opggRows .opgg-row').forEach((row) => {
      row.classList.toggle('is-active', target.pinned && Number(row.dataset.opggRow) === target.champId);
    });
  }

  function toggleOpggPin(champId) {
    const d = state.draft;
    if (!d || !CHAMP.has(champId)) return;
    const next = d.opgg.pinnedChampionId === champId ? null : champId;
    d.opgg.pinnedChampionId = next;
    d.buildEditorOpen = false;
    d.buildEditorChampId = null;
    audio.play(next ? 'select' : 'click', { volume: 0.22 });
    renderOpgg();
    renderBuildPanel();
    renderBuildEditor();
  }

  function unpinBuild() {
    const d = state.draft;
    if (!d || !d.opgg.pinnedChampionId) return;
    d.opgg.pinnedChampionId = null;
    audio.play('click', { volume: 0.22 });
    renderOpgg();
    renderBuildPanel();
    renderBuildEditor();
  }

  /* ============================================================
     右侧 OP.GG 出装方案 + 本地调整
     ============================================================ */
  function clonePlan(plan) {
    return { items: plan.items.slice(), spells: plan.spells.slice(), rune: plan.rune };
  }

  function getChampionBuild(champId) {
    return (DATA.opgg.builds && DATA.opgg.builds[champId]) || (DATA.opgg.builds && DATA.opgg.builds[DEFAULT_BUILD_CHAMPION]) || null;
  }

  function buildTarget(d) {
    if (!d) return { champId: DEFAULT_BUILD_CHAMPION, pinned: false };
    if (d.buildEditorOpen && d.buildEditorChampId && CHAMP.has(d.buildEditorChampId)) {
      return { champId: d.buildEditorChampId, pinned: d.opgg.pinnedChampionId === d.buildEditorChampId };
    }
    if (d.opgg.pinnedChampionId && CHAMP.has(d.opgg.pinnedChampionId)) {
      return { champId: d.opgg.pinnedChampionId, pinned: true };
    }
    const pv = previewChampion();
    if (pv) return { champId: pv.id, pinned: false };
    return { champId: DEFAULT_BUILD_CHAMPION, pinned: false };
  }

  function getLocalBuild(champId) {
    const entry = getChampionBuild(champId);
    if (!entry) return null;
    const popular = entry.plans.find((p) => p.id === 'popular') || entry.plans[0];
    const saved = state.builds.custom[champId];
    if (saved && Array.isArray(saved.items) && saved.items.length === 6 && Array.isArray(saved.spells) && saved.spells.length === 2 && DATA.runes[saved.rune]) {
      const items = saved.items.map((id) => (DATA.items[id] ? Number(id) : popular.items[0]));
      const spells = saved.spells.map((k) => (DATA.spells[k] ? k : 'flash'));
      return { items, spells, rune: saved.rune };
    }
    return clonePlan(popular);
  }

  function buildPlanId(champId) {
    const id = state.builds.plans[champId] || 'popular';
    return ['popular', 'alt', 'local'].includes(id) ? id : 'popular';
  }

  function resolveBuild(champId) {
    const entry = getChampionBuild(champId);
    if (!entry) return null;
    const planId = buildPlanId(champId);
    if (planId === 'local') {
      const local = getLocalBuild(champId);
      return { id: 'local', name: '本地方案', local: true, winRate: null, pickRate: null, items: local.items, spells: local.spells, rune: local.rune };
    }
    const plan = entry.plans.find((p) => p.id === planId) || entry.plans[0];
    return Object.assign({ local: false }, clonePlan(plan), { id: plan.id, name: plan.name, winRate: plan.winRate, pickRate: plan.pickRate });
  }

  function ensureLocalBuild(champId) {
    const current = buildPlanId(champId);
    if (!state.builds.custom[champId]) {
      const entry = getChampionBuild(champId);
      if (!entry) return;
      const base = entry.plans.find((p) => p.id === (current === 'alt' ? 'alt' : 'popular')) || entry.plans[0];
      state.builds.custom[champId] = clonePlan(base);
    }
    state.builds.plans[champId] = 'local';
    saveBuildStorage();
  }

  function setBuildPlan(champId, planId) {
    if (!['popular', 'alt', 'local'].includes(planId)) return;
    if (planId === 'local') ensureLocalBuild(champId);
    state.builds.plans[champId] = planId;
    saveBuildStorage();
    audio.play('click', { volume: 0.2 });
  }

  function syncBuildFit() {
    const build = $('#bpBuild');
    if (!build || !build.offsetParent) return;
    build.classList.remove('is-squeezed');
    if (build.scrollHeight > build.clientHeight + 1) build.classList.add('is-squeezed');
  }

  function renderBuildPanel() {
    const d = state.draft;
    const box = $('#bpBuild');
    if (!d || !box) return;
    const target = buildTarget(d);
    const champ = CHAMP.get(target.champId);
    const build = resolveBuild(target.champId);
    if (!champ || !build) return;
    const champBox = $('#buildChamp');
    const plansBox = $('#buildPlans');
    const bodyBox = $('#buildBody');
    const footBox = $('#buildFoot');
    const srcBox = $('#buildSource');
    if (srcBox) srcBox.textContent = build.local ? '本地' : (DATA.opgg.source || 'OP.GG');
    if (champBox) {
      champBox.innerHTML = `<img class="bb-face" src="${champ.icon}" alt=""><b>${esc(champ.name)}</b>${roleIcon(champ.roles[0], 'bb-role')}
        <span class="bb-ctx">${target.pinned ? '梯队表锁定 <button type="button" data-build-unpin title="取消锁定，跟随当前选择" aria-label="取消锁定">×</button>' : (build.local ? '本地方案' : '跟随当前选择')}</span>`;
    }
    if (plansBox) {
      const options = [{ id: 'popular', name: '主流出装' }, { id: 'alt', name: '高胜率' }, { id: 'local', name: '本地方案' }];
      plansBox.innerHTML = options.map((opt) => {
        const active = build.id === opt.id;
        const cls = ['bb-plan', active ? 'is-active' : '', opt.id === 'local' ? 'is-local' : ''].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" role="tab" aria-selected="${active}" data-build-plan="${opt.id}" title="切换到${opt.name}">${opt.name}</button>`;
      }).join('');
    }
    if (bodyBox) {
      const items = build.items.map((id, i) => {
        const name = (DATA.itemNames && DATA.itemNames[id]) || ('装备 ' + id);
        return `<span class="bb-item" title="${esc(name)}" data-item-index="${i}"><img src="${DATA.items[id]}" alt="${esc(name)}" draggable="false"></span>`;
      }).join('');
      const spells = build.spells.map((k) => {
        const name = (DATA.spellNames && DATA.spellNames[k]) || k;
        return `<img src="${DATA.spells[k]}" alt="${esc(name)}" title="${esc(name)}" draggable="false">`;
      }).join('');
      const rune = DATA.runes[build.rune] || { name: '', tree: '', icon: '' };
      bodyBox.innerHTML = `<div class="bb-items">${items}</div>
        <div class="bb-meta">
          <span class="bb-spells">${spells}</span>
          <span class="bb-rune" title="${esc(rune.tree)} · ${esc(rune.name)}"><img src="${rune.icon}" alt=""><span>${esc(rune.tree)} · ${esc(rune.name)}</span></span>
        </div>`;
    }
    if (footBox) {
      if (build.local) {
        footBox.innerHTML = `<span class="bb-win">本地方案</span><span class="bb-context">自动保存到本机</span>`;
      } else {
        footBox.innerHTML = `<span class="bb-win">胜率 <b>${build.winRate.toFixed(2)}%</b> · 登场 <b>${build.pickRate.toFixed(2)}%</b></span><span class="bb-context">${target.pinned ? '梯队表' : 'OP.GG 16.24'}</span>`;
      }
    }
    renderOpggChip();
    syncBuildFit();
  }

  function openBuildEditor() {
    const d = state.draft;
    if (!d) return;
    const target = buildTarget(d);
    d.buildEditorChampId = target.champId;
    ensureLocalBuild(target.champId);
    d.buildEditorOpen = true;
    d.buildEditorTarget = 'item';
    d.buildEditorIndex = 0;
    audio.play('click', { volume: 0.22 });
    renderBuildPanel();
    renderBuildEditor();
  }

  function closeBuildEditor() {
    const d = state.draft;
    if (!d || !d.buildEditorOpen) return;
    d.buildEditorOpen = false;
    d.buildEditorChampId = null;
    audio.play('click', { volume: 0.2 });
    renderBuildPanel();
    renderBuildEditor();
  }

  function saveLocalBuild(champId, local) {
    state.builds.custom[champId] = { items: local.items.slice(), spells: local.spells.slice(), rune: local.rune };
    saveBuildStorage();
  }

  function renderBuildEditor() {
    const d = state.draft;
    const box = $('#buildEditor');
    if (!d || !box) return;
    if (!d.buildEditorOpen || !d.buildEditorChampId) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    const champId = d.buildEditorChampId;
    const champ = CHAMP.get(champId);
    const local = getLocalBuild(champId);
    if (!champ || !local) { box.hidden = true; return; }
    const target = d.buildEditorTarget || 'item';
    const index = d.buildEditorIndex || 0;
    const itemIds = Object.keys(DATA.items).map((id) => Number(id));
    const itemSlots = local.items.map((id, i) => {
      const name = (DATA.itemNames && DATA.itemNames[id]) || ('装备 ' + id);
      const active = target === 'item' && index === i;
      return `<button type="button" class="be-slot${active ? ' is-active' : ''}" data-be-slot="item" data-index="${i}" title="第 ${i + 1} 件：${esc(name)}"><img src="${DATA.items[id]}" alt=""><em>${i + 1}</em></button>`;
    }).join('');
    const itemPalette = itemIds.map((id) => {
      const name = (DATA.itemNames && DATA.itemNames[id]) || ('装备 ' + id);
      const used = local.items.includes(id);
      return `<button type="button" class="be-pick${used ? ' is-used' : ''}" data-be-item="${id}" title="${esc(name)}"><img src="${DATA.items[id]}" alt="${esc(name)}" draggable="false"></button>`;
    }).join('');
    const spellSlots = local.spells.map((k, i) => {
      const name = (DATA.spellNames && DATA.spellNames[k]) || k;
      const active = target === 'spell' && index === i;
      return `<button type="button" class="be-slot be-slot-spell${active ? ' is-active' : ''}" data-be-slot="spell" data-index="${i}" title="技能 ${i + 1}：${esc(name)}"><img src="${DATA.spells[k]}" alt="${esc(name)}"></button>`;
    }).join('');
    const spellPalette = Object.keys(DATA.spells).map((k) => {
      const name = (DATA.spellNames && DATA.spellNames[k]) || k;
      const used = local.spells.includes(k);
      return `<button type="button" class="be-pick${used ? ' is-used' : ''}" data-be-spell="${k}" title="${esc(name)}"><img src="${DATA.spells[k]}" alt="${esc(name)}" draggable="false"></button>`;
    }).join('');
    const runeOptions = Object.entries(DATA.runes).map(([key, r]) => `<option value="${key}"${key === local.rune ? ' selected' : ''}>${esc(r.tree)} · ${esc(r.name)}</option>`).join('');
    box.hidden = false;
    box.innerHTML = `
      <header class="be-head">
        <div><b>本地出装调整 · ${esc(champ.name)}</b><i>修改会保存为「本地方案」，下次打开仍然保留</i></div>
        <button type="button" class="be-close" data-build-editor-close aria-label="关闭出装调整">${icon('x')}</button>
      </header>
      <section class="be-sec">
        <div class="be-label"><span>装备（6 件）</span><i>先选槽位，再点下方图标替换</i></div>
        <div class="be-slots">${itemSlots}</div>
        <div class="be-palette">${itemPalette}</div>
      </section>
      <section class="be-sec">
        <div class="be-label"><span>召唤师技能</span><i>先选槽位，再点下方图标替换</i></div>
        <div class="be-spells">${spellSlots}<div class="be-spell-palette">${spellPalette}</div></div>
      </section>
      <section class="be-sec be-rune-row">
        <label class="be-label" for="beRune"><span>符文基石</span></label>
        <select id="beRune" data-be-rune aria-label="符文基石">${runeOptions}</select>
      </section>
      <footer class="be-foot">
        <button type="button" class="be-reset" data-be-reset>恢复 OP.GG 默认</button>
        <button type="button" class="be-done" data-build-editor-close>完成</button>
      </footer>`;
  }

  function handleBuildEditorClick(event) {
    const d = state.draft;
    if (!d || !d.buildEditorOpen || !d.buildEditorChampId) return;
    const champId = d.buildEditorChampId;
    const local = getLocalBuild(champId);
    if (!local) return;
    if (event.target.closest('[data-build-editor-close]')) { closeBuildEditor(); return; }
    const slot = event.target.closest('[data-be-slot]');
    if (slot) {
      d.buildEditorTarget = slot.dataset.beSlot;
      d.buildEditorIndex = Number(slot.dataset.index) || 0;
      audio.play('click', { volume: 0.18 });
      renderBuildEditor();
      return;
    }
    const itemPick = event.target.closest('[data-be-item]');
    if (itemPick) {
      const id = Number(itemPick.dataset.beItem);
      if (!DATA.items[id]) return;
      const idx = d.buildEditorTarget === 'item' ? Math.min(d.buildEditorIndex, 5) : 0;
      const existing = local.items.indexOf(id);
      if (existing >= 0 && existing !== idx) {
        const tmp = local.items[idx];
        local.items[idx] = id;
        local.items[existing] = tmp;
      } else {
        local.items[idx] = id;
      }
      saveLocalBuild(champId, local);
      audio.play('select', { volume: 0.2 });
      d.buildEditorIndex = (idx + 1) % local.items.length;
      renderBuildPanel();
      renderBuildEditor();
      return;
    }
    const spellPick = event.target.closest('[data-be-spell]');
    if (spellPick) {
      const key = spellPick.dataset.beSpell;
      if (!DATA.spells[key]) return;
      const idx = d.buildEditorTarget === 'spell' ? Math.min(d.buildEditorIndex, 1) : 0;
      const existing = local.spells.indexOf(key);
      if (existing >= 0 && existing !== idx) {
        const tmp = local.spells[idx];
        local.spells[idx] = key;
        local.spells[existing] = tmp;
      } else {
        local.spells[idx] = key;
      }
      saveLocalBuild(champId, local);
      audio.play('select', { volume: 0.2 });
      d.buildEditorIndex = (idx + 1) % 2;
      renderBuildPanel();
      renderBuildEditor();
      return;
    }
    if (event.target.closest('[data-be-reset]')) {
      const entry = getChampionBuild(champId);
      const popular = entry && entry.plans.find((p) => p.id === 'popular');
      if (popular) {
        state.builds.custom[champId] = clonePlan(popular);
        state.builds.plans[champId] = 'local';
        saveBuildStorage();
        audio.play('click', { volume: 0.22 });
        renderBuildPanel();
        renderBuildEditor();
        toast('本地方案已恢复为 OP.GG 主流出装');
      }
    }
  }

  /* 左下队伍聊天：样张内模拟收发，正式版接入客户端聊天通道 */
  function renderChat() {
    const d = state.draft;
    const log = $('#chatLog');
    if (!d || !log) return;
    log.innerHTML = d.chat.map((m) => {
      if (m.kind === 'system') return `<div class="bp-chat-sys"><span>${esc(m.text)}</span></div>`;
      const self = m.kind === 'self';
      const pid = self ? LOCAL_ID : m.playerId;
      const who = self ? '你' : ((PLAYER[m.playerId] && PLAYER[m.playerId].name) || '队友');
      const nameEl = PLAYER[pid]
        ? `<button type="button" class="summoner-link bp-chat-name" data-summoner="${esc(pid)}" title="查看 ${esc(who)} 的战绩详情">${esc(who)}</button>`
        : `<span class="bp-chat-name">${esc(who)}</span>`;
      return `<div class="bp-chat-msg ${self ? 'is-self' : 'is-ally'}">${nameEl}<span class="bp-chat-text">${esc(m.text)}</span></div>`;
    }).join('');
    log.scrollTop = log.scrollHeight;
  }

  function pushChat(message) {
    const d = state.draft;
    if (!d) return;
    d.chat.push(message);
    if (d.chat.length > 40) d.chat.splice(0, d.chat.length - 40);
    renderChat();
  }

  function scheduleChat(messages, delay) {
    const d = state.draft;
    if (!d || !Array.isArray(messages) || !messages.length) return;
    const at = reducedMotion ? 60 : delay;
    const t = setTimeout(() => {
      if (state.stage !== 'draft' || state.draft !== d) return;
      messages.forEach((m) => pushChat(Object.assign({}, m)));
    }, at);
    timers.draftChat.push(t);
  }

  function seedDraftChat() {
    const d = state.draft;
    if (!d) return;
    const seed = (DATA.draft.chat && DATA.draft.chat.seed) || [];
    seed.forEach((m) => d.chat.push(Object.assign({}, m)));
    renderChat();
  }

  function sendChatMessage(raw) {
    const d = state.draft;
    if (!d || state.stage !== 'draft') return;
    const text = String(raw || '').trim().slice(0, 80);
    if (!text) return;
    const input = $('#chatInput');
    pushChat({ kind: 'self', text });
    if (input) input.value = '';
    audio.play('click', { volume: 0.2 });
    const cfg = DATA.draft.chat || {};
    const replies = cfg.replies || [];
    const allies = DATA.draft.blueRoster.filter((id) => id !== LOCAL_ID);
    if (!replies.length || !allies.length) return;
    const idx = d.chatCursor;
    d.chatCursor += 1;
    const who = allies[idx % allies.length];
    const reply = replies[idx % replies.length];
    clearTimeout(timers.chatReply);
    timers.chatReply = setTimeout(() => {
      timers.chatReply = null;
      if (state.stage !== 'draft' || state.draft !== d) return;
      pushChat({ kind: 'ally', playerId: who, text: reply });
      audio.play('select', { volume: 0.14 });
    }, reducedMotion ? 180 : 1100);
  }

  function renderDraftTools() {
    const d = state.draft;
    if (!d) return;
    $('#roleTabs').innerHTML = DATA.roleOptions.map((opt) => {
      const active = opt.key === d.roleFilter;
      const ico = opt.key === 'all' ? '' : roleIcon(opt.key, 'role-tab-ico');
      return `<button type="button" class="role-tab${active ? ' is-active' : ''}" role="tab" aria-selected="${active}" data-role="${opt.key}">${ico}<span>${esc(opt.label)}</span></button>`;
    }).join('');
    const sel = $('#loadSelect');
    if (sel.options.length !== DATA.loadCounts.length) {
      sel.innerHTML = DATA.loadCounts.map((n) => `<option value="${n}">${n}</option>`).join('');
    }
    sel.value = String(state.loadCount);
    const input = $('#champSearch');
    if (input.value !== d.query) input.value = d.query;
  }

  function canLocalAct() {
    const d = state.draft;
    const turn = currentTurn();
    return !!(d && turn && turn.manual && !d.resolving && !d.completed && !d.localActed);
  }

  function renderDraftFocus() {
    const d = state.draft;
    if (!d) return;
    const turn = currentTurn();
    const box = $('#draftFocus');
    if (!box) return;
    if (!turn) {
      box.className = 'draft-focus';
      box.innerHTML = `
        <div class="df-portrait is-empty">${icon('swords')}</div>
        <div class="df-copy">
          <div class="df-kicker">${d.completed ? '阵容已锁定' : 'BP 准备'}</div>
          <div class="df-name"><b>${d.completed ? '双方阵容已确认' : '即将开始禁用'}</b></div>
          <div class="df-hint">${d.completed ? '正在进入结算画面…' : '读取客户端选人状态…'}</div>
        </div>`;
      return;
    }

    const actor = PLAYER[turn.actorId];
    const isLocal = turn.actorId === LOCAL_ID;
    const selected = d.selectedChampionId ? CHAMP.get(d.selectedChampionId) : null;

    if (d.resolving && d.lastAction) {
      const actChamp = CHAMP.get(d.lastAction.championId);
      box.className = `draft-focus${d.lastAction.actorId === LOCAL_ID ? ' is-local' : ''}`;
      box.innerHTML = `
        <div class="df-portrait"><img src="${actChamp.icon}" alt=""></div>
        <div class="df-copy">
          <div class="df-kicker">${d.lastAction.actorId === LOCAL_ID ? '你的操作已确认' : '行动已确认'}</div>
          <div class="df-name"><b>${esc(actChamp.name)}</b><span>${esc(actChamp.title)}</span></div>
          <div class="df-hint">${summonerLink(actor.id, actor.name)} ${d.lastAction.type === 'ban' ? '已禁用' : '已锁定'} · 即将进入下一手</div>
        </div>
        <div class="df-actions"><span class="df-wait"><i></i>同步中</span></div>`;
      return;
    }

    if (isLocal) {
      box.className = 'draft-focus is-local';
      const actionLabel = turn.type === 'ban' ? '禁用' : '锁定';
      if (selected) {
        box.innerHTML = `
          <div class="df-portrait"><img src="${selected.icon}" alt=""></div>
          <div class="df-copy">
            <div class="df-kicker">轮到你${turn.type === 'ban' ? '禁用' : '选择'} · ${turn.type === 'ban' ? '禁用目标' : '待锁定英雄'}</div>
            <div class="df-name"><b>${esc(selected.name)}</b><span>${esc(selected.title)}</span></div>
            <div class="df-hint">${selected.roles.map((r) => DATA.roles[r]).join(' / ')}${turn.type === 'pick' ? ' · 确认后无法更改' : ' · 确认后本局不可选用'}</div>
          </div>
          <div class="df-actions">
            <button type="button" class="btn btn-quiet" data-action="cancel">取消</button>
            <button type="button" class="btn btn-gold" data-action="confirm">${icon(turn.type === 'pick' ? 'lock' : 'x')}${actionLabel}</button>
          </div>`;
      } else {
        box.innerHTML = `
          <div class="df-portrait is-empty">${roleIcon(actor.role, 'df-role-icon')}</div>
          <div class="df-copy">
            <div class="df-kicker">轮到你${turn.type === 'ban' ? '禁用' : '选择'}</div>
            <div class="df-name"><b>${turn.type === 'ban' ? '选择一名英雄禁用' : '选择本局要使用的英雄'}</b></div>
            <div class="df-hint">在下方英雄池点击头像${turn.type === 'pick' ? '，确认后锁定' : '，再按「禁用」确认'}</div>
          </div>
          <div class="df-actions">
            <button type="button" class="btn btn-gold" disabled>${icon(turn.type === 'pick' ? 'lock' : 'x')}${actionLabel}</button>
          </div>`;
      }
      return;
    }

    box.className = `draft-focus${turn.side === 'red' ? ' is-red-local' : ''}`;
    box.innerHTML = `
      <div class="df-portrait is-empty">${roleIcon(actor.role, 'df-role-icon')}</div>
      <div class="df-copy">
        <div class="df-kicker">当前行动 · ${turn.side === 'blue' ? '我方' : '敌方'}</div>
        <div class="df-name"><b>${summonerLink(actor.id, actor.name)} 正在${turn.type === 'ban' ? '禁用' : '选择'}</b><span>${esc(actor.rank.name)} · ${esc(actor.roleLabel)}</span></div>
        <div class="df-hint">等待客户端返回结果，你可以先查看双方近期战绩</div>
      </div>
      <div class="df-actions"><span class="df-wait"><i></i>等待结果</span></div>`;
  }

  function previewChampion() {
    const d = state.draft;
    if (!d) return null;
    if (d.selectedChampionId && CHAMP.has(d.selectedChampionId)) return CHAMP.get(d.selectedChampionId);
    if (d.tab === 'pick' && d.hoverChampionId && CHAMP.has(d.hoverChampionId) && !d.used.has(d.hoverChampionId)) return CHAMP.get(d.hoverChampionId);
    const ownPickId = d.picks.blue[LOCAL_ID];
    if (ownPickId && CHAMP.has(ownPickId)) return CHAMP.get(ownPickId);
    if (d.resolving && d.lastAction && d.lastAction.actorId === LOCAL_ID && CHAMP.has(d.lastAction.championId)) {
      return CHAMP.get(d.lastAction.championId);
    }
    return null;
  }

  function renderBpHoverPlate() {
    const d = state.draft;
    const plate = $('#bpPlate');
    if (!d || !plate) return;
    const hoverId = d.hoverChampionId;
    const valid = d.tab === 'pick' && hoverId && d.selectedChampionId !== hoverId && !d.used.has(hoverId);
    const champ = valid ? CHAMP.get(hoverId) : null;
    if (!champ) {
      plate.hidden = true;
      plate.innerHTML = '';
      return;
    }
    plate.hidden = false;
    plate.innerHTML = `<span class="bp-plate-kicker">英雄预览</span><b>${esc(champ.name)}</b><span class="bp-plate-title">${esc(champ.title)}</span><span class="bp-plate-roles">${champ.roles.map((r) => DATA.roles[r]).join(' / ')}</span>`;
  }

  function renderDraftPreviewBg() {
    const d = state.draft;
    const bg = $('#draftPreviewBg');
    if (!d || !bg) return;
    const champ = previewChampion();
    if (champ) {
      const url = `url("${champ.splash || champ.icon}")`;
      if (bg.dataset.bg !== url) {
        bg.style.backgroundImage = url;
        bg.dataset.bg = url;
      }
      bg.classList.add('is-visible');
      bg.classList.toggle('is-icon-fallback', !champ.splash);
    } else {
      bg.classList.remove('is-visible', 'is-icon-fallback');
    }
    renderBpHoverPlate();
  }

  function renderPool() {
    const d = state.draft;
    if (!d) return;
    const pool = $('#champPool');
    const empty = $('#champEmpty');
    const keyword = d.query.trim().toLowerCase();
    const list = DATA.champions.filter((c) => {
      const roleOk = d.roleFilter === 'all' || c.roles.includes(d.roleFilter);
      const textOk = !keyword || `${c.name} ${c.title}`.toLowerCase().includes(keyword);
      return roleOk && textOk;
    });
    const canAct = canLocalAct();
    const prevScroll = pool.scrollTop;
    pool.innerHTML = list.map((c) => {
      const used = d.used.get(c.id);
      const selected = d.selectedChampionId === c.id;
      const disabled = !!used || !canAct;
      const cls = ['champ-tile'];
      if (selected) cls.push('is-selected');
      if (used && used.type === 'ban') cls.push('is-banned');
      if (used && used.type === 'pick') cls.push('is-picked');
      if (used) cls.push('is-used');
      if (disabled) cls.push('is-disabled');
      const reason = used ? (used.type === 'ban' ? '已禁用' : '已选择') : '';
      return `<button type="button" class="${cls.join(' ')}" data-champ="${c.id}" role="option" aria-selected="${selected}" ${disabled ? 'disabled' : ''} title="${esc(c.name)} · ${esc(c.title)}${reason ? '（' + reason + '）' : ''}">
        <span class="champ-face"><img src="${c.icon}" alt="${esc(c.name)}" draggable="false"></span>
        <span class="champ-name">${esc(c.name)}</span>
      </button>`;
    }).join('');
    pool.hidden = list.length === 0;
    empty.hidden = list.length !== 0;
    pool.scrollTop = prevScroll;
    syncPoolHeight();
  }

  /* 英雄池只显示整行：按可用高度算出能放几整行，再把高度设成刚好那么高 */
  function syncPoolHeight() {
    const pool = $('#champPool');
    const center = $('.bp-center');
    const panel = $('#bpPanelPick');
    if (!pool || !center || !panel || !pool.offsetParent || pool.hidden) return;
    const tile = pool.querySelector('.champ-tile');
    if (!tile) return;
    const poolStyle = getComputedStyle(pool);
    const padT = parseFloat(poolStyle.paddingTop) || 0;
    const rowGap = parseFloat(poolStyle.rowGap) || 0;
    const tracks = (poolStyle.gridTemplateColumns || '').trim().split(/\s+/).filter(Boolean);
    const cols = Math.max(1, tracks.length);
    const tileH = tile.getBoundingClientRect().height;
    if (!tileH) return;
    const count = pool.querySelectorAll('.champ-tile').length;
    const needed = Math.ceil(count / cols);
    const tools = $('.draft-tools');
    const toolsH = tools ? tools.getBoundingClientRect().height : 0;
    const minHero = parseFloat(getComputedStyle(center).getPropertyValue('--bp-min-hero')) || 100;
    const avail = panel.clientHeight - toolsH - 2 - minHero;
    const capacity = Math.floor((avail - padT - rowGap) / (tileH + rowGap));
    const rows = Math.max(2, Math.min(4, capacity, Math.max(needed, 2)));
    const height = Math.ceil(padT + rows * tileH + Math.max(0, rows - 1) * rowGap) + 1;
    const next = `${height}px`;
    if (pool.style.height !== next) pool.style.height = next;
  }

  function renderDraftAll() {
    if (!state.draft) return;
    renderDraftHeader();
    renderDraftRoster();
    renderDraftTools();
    renderDraftFocus();
    renderDraftTabs();
    if (state.draft.tab === 'stats') renderStatsTab();
    if (state.draft.tab === 'opgg') renderOpgg();
    renderBuildPanel();
    renderDraftPreviewBg();
    renderPool();
    renderBuildEditor();
  }

  function selectChampion(id) {
    const d = state.draft;
    if (!d || !canLocalAct()) return;
    if (d.used.has(id) || !CHAMP.has(id)) return;
    if (d.selectedChampionId === id) return;
    d.selectedChampionId = id;
    audio.play('select');
    renderDraftRoster();
    renderDraftFocus();
    renderDraftPreviewBg();
    renderBuildPanel();
    renderPool();
  }

  function cancelSelection() {
    const d = state.draft;
    if (!d || !d.selectedChampionId) return;
    d.selectedChampionId = null;
    audio.play('click');
    renderDraftRoster();
    renderDraftFocus();
    renderDraftPreviewBg();
    renderBuildPanel();
    renderPool();
  }

  function applyDraftAction(turn, championId, options) {
    const d = state.draft;
    const opts = options || {};
    if (!d || !turn || !CHAMP.has(championId)) return;
    const champ = CHAMP.get(championId);
    d.resolving = true;
    d.localActed = turn.manual;
    d.selectedChampionId = null;
    d.hoverChampionId = null;
    d.lastAction = { type: turn.type, side: turn.side, actorId: turn.actorId, championId };
    clearTimeout(timers.draftAuto);
    timers.draftAuto = null;
    clearInterval(timers.draftInterval);
    timers.draftInterval = null;

    d.used.set(championId, { type: turn.type, side: turn.side, actorId: turn.actorId });
    if (turn.type === 'ban') {
      const arr = d.bans[turn.side];
      let slot = arr.findIndex((x) => !x);
      if (slot < 0) slot = arr.length;
      arr[slot] = championId;
      d.lastBan = { side: turn.side, index: slot };
      d.lastPicked = null;
      if (turn.manual) {
        audio.play('ban');
        if (championId === 84) audio.playVoice(84, 'ban');
      }
    } else {
      d.picks[turn.side][turn.actorId] = championId;
      d.lastPicked = { actorId: turn.actorId };
      d.lastBan = null;
      if (turn.actorId === LOCAL_ID) {
        d.localChampionId = championId;
        d.speedUp = true;
        audio.play('lock');
        if (!audio.playVoice(championId)) audio.play('your-pick', { volume: 0.35 });
      } else {
        audio.play('select', { volume: 0.16 });
      }
    }

    if (opts.timedOut) toast(`操作超时，已自动${turn.type === 'ban' ? '禁用' : '选择'} ${champ.name}`, { warn: true });

    if (turn.manual) {
      const chatCfg = DATA.draft.chat || {};
      if (turn.type === 'ban') {
        scheduleChat([{ kind: 'system', text: `你禁用了 ${champ.name}` }].concat(chatCfg.onLocalBan || []), 220);
      } else {
        scheduleChat([{ kind: 'system', text: `你锁定了 ${champ.name}` }], 220);
      }
    }

    renderDraftAll();
    const delay = opts.auto ? (d.speedUp ? 280 : 330) : 520;
    const stepAtApply = d.step;
    timers.draftAdvance = setTimeout(() => {
      if (state.stage !== 'draft' || state.draft !== d || d.step !== stepAtApply) return;
      beginDraftTurn(d.step + 1);
    }, reducedMotion ? 60 : delay);
  }

  function autoResolve(index, token) {
    const d = state.draft;
    if (!d || state.stage !== 'draft' || d.step !== index || d.turnToken !== token || d.resolving) return;
    const turn = DATA.draft.order[index];
    if (!turn || turn.manual) return;
    const champId = availableChampion(turn.autoChampion, turn.actorId);
    if (!champId) return;
    applyDraftAction(turn, champId, { auto: true });
  }

  function performLocalAction(championId, options) {
    const d = state.draft;
    const turn = currentTurn();
    if (!d || !turn || !turn.manual || d.resolving || d.completed) return;
    if (d.localActed) return;
    if (!CHAMP.has(championId) || d.used.has(championId)) return;
    applyDraftAction(turn, championId, options || {});
  }

  function handleLocalTimeout() {
    const d = state.draft;
    const turn = currentTurn();
    if (!d || !turn || !turn.manual || d.resolving) return;
    const fallback = d.selectedChampionId && !d.used.has(d.selectedChampionId)
      ? d.selectedChampionId
      : availableChampion(null, LOCAL_ID);
    if (!fallback) return;
    performLocalAction(fallback, { timedOut: true });
  }

  function beginDraftTurn(index) {
    const d = state.draft;
    if (!d) return;
    clearTimeout(timers.draftAuto);
    timers.draftAuto = null;
    clearTimeout(timers.draftAdvance);
    timers.draftAdvance = null;
    clearInterval(timers.draftInterval);
    timers.draftInterval = null;

    if (index >= DATA.draft.order.length) {
      d.completed = true;
      d.resolving = false;
      d.step = DATA.draft.order.length;
      d.deadline = Date.now();
      renderDraftAll();
      updateDraftClockText();
      scheduleChat((DATA.draft.chat && DATA.draft.chat.onDone) || [], 0);
      timers.resultPending = setTimeout(() => {
        if (state.stage === 'draft' && state.draft === d) enterResult({ fromDraft: true });
      }, reducedMotion ? 120 : 440);
      return;
    }

    const turn = DATA.draft.order[index];
    d.step = index;
    d.phase = turn.type;
    d.resolving = false;
    d.localActed = false;
    d.selectedChampionId = null;
    d.hoverChampionId = null;
    if (turn.manual) {
      d.tab = 'pick';
      d.buildEditorOpen = false;
      if (state.toolView) {
        state.toolView = null;
        applyViewVisibility();
      }
    }
    d.lastAction = null;
    d.lastBan = null;
    d.lastPicked = null;
    d.lastTickSec = null;
    d.turnToken += 1;
    d.deadline = Date.now() + DATA.draft.localTimerSeconds * 1000;

    if (index === 0 || index === 12) audio.play('ban-intro');
    if (index === 6 || index === 16) audio.play('pick-intro');
    if (turn.manual && turn.type === 'pick') scheduleChat((DATA.draft.chat && DATA.draft.chat.onLocalPick) || [], 420);

    renderDraftAll();
    updateDraftClockText();
    startDraftClock();

    if (turn.manual) {
      audio.play(turn.type === 'ban' ? 'your-ban' : 'your-pick');
    } else {
      const delay = index === 0 ? 580 : d.speedUp ? 240 : 520;
      const token = d.turnToken;
      timers.draftAuto = setTimeout(() => autoResolve(index, token), reducedMotion ? 40 : delay);
    }
  }

  function enterDraft(options) {
    clearSearchRuntime();
    clearDraftRuntime();
    audio.stopVoice();
    hideSummonerModal();
    state.draft = createDraft();
    const input = $('#chatInput');
    if (input) input.value = '';
    setStage('draft', options);
    seedDraftChat();
    renderDraftAll();
    updateDraftClockText();
    beginDraftTurn(0);
    if (timers.poolRaf) cancelAnimationFrame(timers.poolRaf);
    timers.poolRaf = requestAnimationFrame(() => {
      timers.poolRaf = 0;
      if (state.stage === 'draft') {
        syncPoolHeight();
        syncBuildFit();
      }
    });
  }

  function exitDraft() {
    if (state.stage !== 'draft') return;
    clearDraftRuntime();
    audio.stopVoice();
    enterLobby({ skipSound: true });
    audio.play('click', { volume: 0.26 });
    toast('已退出 BP，回到房间');
  }

  /* ============================================================
     结算
     ============================================================ */
  function renderScoreSection(team) {
    const s = DATA.settlement;
    const rows = s.rows.filter((r) => r.team === team);
    const maxDmg = Math.max.apply(null, s.rows.map((r) => r.damage));
    const totalDmg = rows.reduce((sum, r) => sum + r.damage, 0);
    const kills = team === 'blue' ? s.scoreBlue : s.scoreRed;
    const gold = team === 'blue' ? s.teamGoldBlue : s.teamGoldRed;
    const objectives = team === 'blue' ? '小龙 4 · 男爵 1' : '小龙 1 · 男爵 0';

    const head = `<div class="score-head">
      <div class="sh-team">${team === 'blue' ? '蓝色方' : '红色方'} <b>${kills}</b> 击杀 ${team === 'blue' ? '<i>· 胜利</i>' : '<i>· 落败</i>'}</div>
      <div class="sh-right"><span>总经济 ${gold.toFixed(1)}K</span><span>${objectives}</span></div>
    </div>`;

    const body = rows.map((row, localIndex) => {
      const p = PLAYER[row.playerId];
      const championId = row.playerId === LOCAL_ID ? state.result.chosenChampionId || 84 : row.championId;
      const champ = CHAMP.get(championId) || CHAMP.get(84);
      const isSelf = row.playerId === LOCAL_ID;
      const st = row.kda;
      const kda = ((st[0] + st[2]) / Math.max(1, st[1])).toFixed(1);
      const share = Math.round((row.damage / Math.max(1, maxDmg)) * 100);
      const honor = state.result.honors.has(row.playerId);
      const canHonor = team === 'blue' && !isSelf;
      const globalIndex = (team === 'blue' ? 0 : 5) + localIndex;
      const partyKind = p.partyKind;
      const items = row.items.slice(0, 4).map((id) => (DATA.items[id] ? `<img src="${DATA.items[id]}" alt="">` : '')).join('');
      const spells = row.spells.map((key) => (DATA.spells[key] ? `<img src="${DATA.spells[key]}" alt="">` : '')).join('');
      const tags = [
        row.mvp ? '<span class="mvp-tag">MVP</span>' : '',
        isSelf ? '<span class="you-tag">你</span>' : '',
        canHonor ? `<button type="button" class="honor-btn${honor ? ' is-on' : ''}" data-honor="${row.playerId}" aria-pressed="${honor}" aria-label="${honor ? '已赞' : '给'} ${esc(p.name)} 点赞">${icon('honor')}<span>${honor ? '已赞' : '点赞'}</span></button>` : '',
      ].join('');
      return `<div class="score-row${isSelf ? ' is-self' : ''}${row.mvp ? ' is-mvp' : ''}" style="--i:${globalIndex}" data-row="${row.playerId}">
        <div class="sr-champ"><img src="${champ.icon}" alt="${esc(champ.name)}"><span class="sr-role">${esc(p.roleLabel)}</span></div>
        <div class="sr-player">
          <img src="${p.profile}" alt="">
          <div>
            <b class="sr-pname">${summonerLink(row.playerId, p.name)} <i>#${esc(p.tag)}</i></b>
            ${partyKind ? `<span class="sr-party party-${partyKind}">${partyLabel(partyKind)}</span>` : ''}
          </div>
        </div>
        <div class="sr-spells">${spells}</div>
        <div class="sr-items">${items}</div>
        <div class="sr-kda"><b>${st[0]} / ${st[1]} / ${st[2]}</b><span>KDA ${kda}</span></div>
        <div class="sr-cs"><b>${row.cs}</b><span>补刀</span></div>
        <div class="sr-dmg"><b>${(row.damage / 1000).toFixed(1)}K</b><span class="dmg-track"><i style="--w:${share}"></i></span></div>
        <div class="sr-gold"><b>${row.gold.toFixed(1)}K</b></div>
        <div class="sr-tags">${tags}</div>
      </div>`;
    }).join('');

    return `<section class="score-section ${team}" aria-label="${team === 'blue' ? '蓝色方' : '红色方'}战绩">${head}${body}</section>`;
  }

  function renderResult() {
    const s = DATA.settlement;
    const view = $('[data-view="result"]');
    view.dataset.outcome = s.outcome;
    const chosen = CHAMP.get(state.result.chosenChampionId) || CHAMP.get(84);
    const selfRow = s.rows.find((r) => r.playerId === LOCAL_ID);
    const blueRows = s.rows.filter((r) => r.team === 'blue');
    const blueDamage = blueRows.reduce((sum, r) => sum + r.damage, 0);
    const share = Math.round((selfRow.damage / Math.max(1, blueDamage)) * 100);
    const kda = (selfRow.kda[0] + selfRow.kda[2]) / Math.max(1, selfRow.kda[1]);

    const splash = $('#resultSplash');
    splash.src = chosen.splash || chosen.icon;
    splash.classList.toggle('is-fallback', !chosen.splash);
    splash.alt = `${chosen.name} 原画`;

    const selfChampIcon = $('#resultChampIcon');
    selfChampIcon.src = chosen.icon;
    selfChampIcon.alt = chosen.name;
    $('#resultChampLine').textContent = `${chosen.name} · ${chosen.title}`;
    $('#resultAvatar').src = PLAYER[LOCAL_ID].profile;

    $('#resultQueue').textContent = getQueue().name;
    $('#resultOutcome').textContent = s.outcome === 'win' ? '胜利' : '失败';
    $('#resultBlueKills').textContent = String(s.scoreBlue);
    $('#resultRedKills').textContent = String(s.scoreRed);
    $('#resultDuration').textContent = s.duration;
    $('#resultTime').textContent = s.playedAt;
    $('#resultMvpChip').hidden = !selfRow.mvp;
    $('#selfKda').textContent = selfRow.kda.join(' / ');
    $('#selfKda').title = `KDA ${kda.toFixed(1)}`;
    $('#selfDamageShare').textContent = `${share}%`;
    $('#resultNote').textContent = `对局数据已保存到本地战绩，当前按近 ${state.loadCount} 场统计`;

    const cols = `<div class="score-cols" aria-hidden="true">
      <span>装备</span><span>战绩 KDA</span><span>补刀</span><span>伤害</span><span>经济</span>
    </div>`;
    $('#scoreboard').innerHTML = cols + renderScoreSection('blue') + renderScoreSection('red');
    syncShell();
  }

  function enterResult(options) {
    clearSearchRuntime();
    clearDraftRuntime();
    audio.stopVoice();
    hideSummonerModal();
    const fromDraft = !!(options && options.fromDraft);
    if (fromDraft && state.draft) {
      state.result.chosenChampionId = state.draft.localChampionId || 84;
    } else if (!options || !options.keepChampion) {
      state.result.chosenChampionId = 84;
    }
    state.result.honors = new Set();
    setStage('result', options);
    renderResult();
    const outcome = DATA.settlement.outcome;
    audio.play(outcome === 'win' ? 'victory' : 'defeat');
  }

  function toggleHonor(playerId, button) {
    const p = PLAYER[playerId];
    if (!p) return;
    const honors = state.result.honors;
    const on = !honors.has(playerId);
    if (on) honors.add(playerId);
    else honors.delete(playerId);
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', `${on ? '已赞' : '给'} ${p.name} 点赞`);
    button.querySelector('span').textContent = on ? '已赞' : '点赞';
    if (on) audio.play('honor');
    else audio.play('click');
    toast(on ? `已给 ${p.name} 点赞` : `已收回对 ${p.name} 的赞`);
  }

  /* ============================================================
     入口与总导航
     ============================================================ */
  function enterLobby(options) {
    clearSearchRuntime();
    clearDraftRuntime();
    audio.stopVoice();
    hideSummonerModal();
    state.search = null;
    state.draft = null;
    state.friendsOpen = false;
    $('#friendsLayer').classList.remove('is-open');
    $('#friendsLayer').hidden = true;
    setStage('lobby', options);
    renderLobby();
    if (!(options && options.skipSound)) audio.play('click');
  }

  function jumpToStage(stage) {
    if (!DATA.meta.stageOrder.includes(stage)) return;
    clearTimeout(timers.toast);
    if (stage === 'lobby') {
      enterLobby();
      return;
    }
    if (stage === 'search') {
      enterSearch();
      return;
    }
    if (stage === 'draft') {
      enterDraft();
      return;
    }
    if (stage === 'result') {
      enterResult();
    }
  }

  function resetDemo() {
    clearSearchRuntime();
    clearDraftRuntime();
    hideSummonerModal();
    clearTimeout(timers.toast);
    clearTimeout(timers.fresh);
    state.queueKey = 'flex';
    state.party = DATA.party.initial.slice();
    state.freshMember = null;
    state.loadCount = DATA.defaultLoadCount;
    writeLocal(LS.load, state.loadCount);
    const sel = $('#loadSelect');
    if (sel) sel.value = String(state.loadCount);
    state.search = null;
    state.draft = null;
    state.friendQuery = '';
    state.result.chosenChampionId = 84;
    state.result.honors = new Set();
    enterLobby({ skipSound: true });
    toast('演示已重置到初始状态');
  }

  /* ============================================================
     事件绑定
     ============================================================ */
  function bindEvents() {
    $('#pinToggle').addEventListener('click', () => {
      state.pin = !state.pin;
      writeLocal(LS.pin, state.pin ? '1' : '0');
      syncToolButtons();
      audio.play('click');
      toast(state.pin ? '主窗口已置顶，切到其他窗口也会保持在前' : '已取消主窗口置顶');
    });

    $('#soundToggle').addEventListener('click', () => {
      const nowMuted = audio.toggle();
      syncToolButtons();
      if (!nowMuted) audio.play('click');
      toast(nowMuted ? '音效已关闭，偏好已记住' : '音效已开启');
    });

    $('#resetDemo').addEventListener('click', resetDemo);

    $('#stageSteps').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-stage-jump]');
      if (!btn) return;
      if (!(btn.dataset.stageJump === 'lobby' && state.stage === 'lobby')) audio.play('click');
      jumpToStage(btn.dataset.stageJump);
    });

    $('.topnav').addEventListener('click', (event) => {
      const btn = event.target.closest('.topnav-item');
      if (!btn) return;
      if (btn.dataset.nav === 'room') {
        if (state.toolView) closeToolView();
        return;
      }
      if (btn.dataset.tool) openToolView(btn.dataset.tool);
    });
    $('#sessionChip').addEventListener('click', () => {
      if (state.toolView) closeToolView();
    });
    $('#toolViewBack').addEventListener('click', () => closeToolView());

    $('#queueTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-queue]');
      if (tab) selectQueue(tab.dataset.queue);
    });

    $('#partyList').addEventListener('click', (event) => {
      const removeBtn = event.target.closest('[data-remove]');
      if (removeBtn) {
        removeMember(removeBtn.dataset.remove);
        return;
      }
      const empty = event.target.closest('[data-invite-slot]');
      if (empty) openFriends();
    });

    $('#openFriends').addEventListener('click', openFriends);
    $('#closeFriends').addEventListener('click', closeFriends);
    $('#drawerBackdrop').addEventListener('click', closeFriends);

    $('#friendSearch').addEventListener('input', (event) => {
      state.friendQuery = event.target.value;
      renderFriends();
    });

    $('#friendGroups').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-invite]');
      if (btn) inviteFriend(btn.dataset.invite);
    });

    $('#startMatch').addEventListener('click', () => {
      if ($('#startMatch').disabled) return;
      enterSearch();
    });

    $('#cancelSearch').addEventListener('click', cancelSearch);
    $('#acceptMatch').addEventListener('click', acceptFoundMatch);
    $('#requeue').addEventListener('click', () => enterSearch());
    $('#backLobbyFromDecline').addEventListener('click', () => {
      enterLobby();
      toast('已返回大厅');
    });

    $('#roleTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-role]');
      const d = state.draft;
      if (!tab || !d || tab.dataset.role === d.roleFilter) return;
      d.roleFilter = tab.dataset.role;
      audio.play('click');
      renderDraftTools();
      renderPool();
    });

    $('#champSearch').addEventListener('input', (event) => {
      const d = state.draft;
      if (!d) return;
      d.query = event.target.value;
      renderPool();
    });

    $('#loadSelect').addEventListener('change', (event) => {
      setLoadCount(event.target.value);
      audio.play('click');
    });

    $('#champPool').addEventListener('click', (event) => {
      const tile = event.target.closest('.champ-tile');
      if (!tile || tile.disabled) return;
      selectChampion(Number(tile.dataset.champ));
    });

    const poolEl = $('#champPool');
    poolEl.addEventListener('mouseover', (event) => {
      const d = state.draft;
      if (!d) return;
      const tile = event.target.closest('.champ-tile');
      const id = tile && !tile.disabled ? Number(tile.dataset.champ) : null;
      if (id === d.hoverChampionId) return;
      d.hoverChampionId = id;
      renderDraftPreviewBg();
      renderBuildPanel();
    });
    poolEl.addEventListener('mouseleave', () => {
      const d = state.draft;
      if (!d || d.hoverChampionId == null) return;
      d.hoverChampionId = null;
      renderDraftPreviewBg();
      renderBuildPanel();
    });

    $('#draftFocus').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      if (btn.dataset.action === 'cancel') cancelSelection();
      if (btn.dataset.action === 'confirm') {
        const d = state.draft;
        if (!d || !d.selectedChampionId || !canLocalAct()) return;
        performLocalAction(d.selectedChampionId, { auto: false });
      }
    });

    $('#bpTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-tab]');
      if (tab) setDraftTab(tab.dataset.tab);
    });
    $('#bpTabs').addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = $$('#bpTabs .bp-tab');
      const cur = tabs.findIndex((t) => t.classList.contains('is-active'));
      if (cur < 0) return;
      let next = cur;
      if (event.key === 'ArrowLeft') next = (cur - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') next = (cur + 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      event.preventDefault();
      setDraftTab(tabs[next].dataset.tab);
      tabs[next].focus();
    });

    $('#bpPanelStats').addEventListener('click', (event) => {
      const sideBtn = event.target.closest('[data-stats-side]');
      if (sideBtn) { setStatsSide(sideBtn.dataset.statsSide); return; }
      if (event.target.closest('#statsBack')) { closeStatsDetail(); return; }
      const stepBtn = event.target.closest('[data-stats-step]');
      if (stepBtn) stepStatsPlayer(Number(stepBtn.dataset.statsStep) || 1);
    });

    $('#opggFilters').addEventListener('change', (event) => {
      const sel = event.target.closest('select[data-opgg-filter]');
      const d = state.draft;
      if (!sel || !d) return;
      const key = sel.dataset.opggFilter;
      if (!['mode', 'region', 'tier', 'role'].includes(key)) return;
      d.opgg[key] = sel.value;
      audio.play('click', { volume: 0.2 });
      renderOpgg();
    });
    $('#opggSearch').addEventListener('input', (event) => {
      const d = state.draft;
      if (!d) return;
      d.opgg.query = event.target.value;
      renderOpgg();
    });
    $('#opggHead').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-sort]');
      const d = state.draft;
      if (!btn || !d) return;
      const key = btn.dataset.sort;
      if (d.opgg.sort === key) d.opgg.dir = d.opgg.dir === 'asc' ? 'desc' : 'asc';
      else { d.opgg.sort = key; d.opgg.dir = OPGG_SORT_DIR[key] || 'desc'; }
      audio.play('click', { volume: 0.2 });
      renderOpgg();
    });
    const opggRowsEl = $('#opggRows');
    opggRowsEl.addEventListener('click', (event) => {
      const row = event.target.closest('[data-opgg-row]');
      if (row) toggleOpggPin(Number(row.dataset.opggRow));
    });
    opggRowsEl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const row = event.target.closest('[data-opgg-row]');
      if (!row) return;
      event.preventDefault();
      const id = Number(row.dataset.opggRow);
      toggleOpggPin(id);
      const again = $(`#opggRows .opgg-row[data-opgg-row="${id}"]`);
      if (again) again.focus();
    });
    $('#opggRefresh').addEventListener('click', () => {
      const btn = $('#opggRefresh');
      btn.classList.remove('is-spin');
      void btn.offsetWidth;
      btn.classList.add('is-spin');
      audio.play('click', { volume: 0.22 });
      renderOpgg();
      toast('OP.GG 数据已刷新（演示快照 16.24）');
    });
    $('#opggSettings').addEventListener('click', openBuildEditor);
    $('#opggChampChip').addEventListener('click', () => {
      const d = state.draft;
      if (d && d.opgg.pinnedChampionId) unpinBuild();
    });

    $('#buildPlans').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-build-plan]');
      const d = state.draft;
      if (!btn || !d) return;
      const target = buildTarget(d);
      if (buildPlanId(target.champId) === btn.dataset.buildPlan) return;
      setBuildPlan(target.champId, btn.dataset.buildPlan);
      renderBuildPanel();
      renderBuildEditor();
    });
    $('#buildEditBtn').addEventListener('click', openBuildEditor);
    $('#bpBuild').addEventListener('click', (event) => {
      if (event.target.closest('[data-build-unpin]')) unpinBuild();
    });
    const buildEditorEl = $('#buildEditor');
    buildEditorEl.addEventListener('click', handleBuildEditorClick);
    buildEditorEl.addEventListener('change', (event) => {
      const sel = event.target.closest('[data-be-rune]');
      const d = state.draft;
      if (!sel || !d || !d.buildEditorChampId) return;
      const champId = d.buildEditorChampId;
      const local = getLocalBuild(champId);
      if (!local || !DATA.runes[sel.value]) return;
      local.rune = sel.value;
      saveLocalBuild(champId, local);
      audio.play('click', { volume: 0.2 });
      renderBuildPanel();
    });

    $('#summonerModalClose').addEventListener('click', () => closeSummonerModal());
    $('#summonerModalBackdrop').addEventListener('click', () => closeSummonerModal());

    document.addEventListener('click', (event) => {
      const link = event.target.closest('[data-summoner]');
      if (!link) return;
      if (event.target.closest('.bp-placeholder')) return;
      event.preventDefault();
      openSummoner(link.dataset.summoner);
    });

    $('#chatForm').addEventListener('submit', (event) => {
      event.preventDefault();
      sendChatMessage($('#chatInput').value);
    });

    $('#bpExit').addEventListener('click', exitDraft);

    $('.stage-draft').addEventListener('click', (event) => {
      const ph = event.target.closest('[data-placeholder]');
      if (!ph) return;
      audio.play('click');
      toast(`样张占位：正式版接入「${ph.dataset.placeholder}」`);
    });

    window.addEventListener('resize', () => {
      if (timers.poolRaf) cancelAnimationFrame(timers.poolRaf);
      timers.poolRaf = requestAnimationFrame(() => {
        timers.poolRaf = 0;
        if (state.stage === 'draft') {
          syncPoolHeight();
          syncBuildFit();
        }
      });
    });

    $('#scoreboard').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-honor]');
      if (btn) toggleHonor(btn.dataset.honor, btn);
    });

    $('#openStats').addEventListener('click', () => {
      audio.play('click', { volume: 0.22 });
      openSummonerModal(LOCAL_ID);
    });

    $('#backToLobby').addEventListener('click', () => {
      enterLobby();
    });

    $('#playAgain').addEventListener('click', () => {
      enterLobby({ skipSound: true });
      audio.play('queue-start', { volume: 0.3 });
      toast('已回到房间，可以再来一局');
    });

    // 键盘与焦点
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.modalPlayerId != null) {
        event.preventDefault();
        closeSummonerModal();
        return;
      }
      if (event.key === 'Escape' && state.friendsOpen) {
        event.preventDefault();
        closeFriends();
        return;
      }
      if (event.key === 'Escape' && state.stage === 'draft' && state.draft) {
        const d = state.draft;
        if (d.buildEditorOpen) { event.preventDefault(); closeBuildEditor(); return; }
        if (d.tab === 'stats' && d.statsPlayerId) { event.preventDefault(); closeStatsDetail(); return; }
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target && event.target.closest) {
        const el = event.target.closest('[data-summoner]');
        if (el && !/^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
          event.preventDefault();
          const pid = el.dataset.summoner;
          openSummoner(pid);
          let refocus = null;
          if (state.stage === 'draft' && state.draft && state.draft.tab === 'stats' && state.draft.statsPlayerId) refocus = $('#statsBack');
          else if (state.stage === 'draft') refocus = $(`.player-card[data-player="${pid}"]`);
          else refocus = $('#summonerModalClose');
          if (refocus) refocus.focus({ preventScroll: true });
          return;
        }
      }
      if (state.friendsOpen && event.key === 'Tab') {
        const drawer = $('.friends-drawer');
        const focusables = $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', drawer)
          .filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target && event.target.tagName) || '');
      if (event.key === '/' && !typing && state.stage === 'draft' && state.draft) {
        if (state.draft.tab === 'opgg') {
          event.preventDefault();
          $('#opggSearch').focus();
        } else if (state.draft.tab === 'pick') {
          event.preventDefault();
          $('#champSearch').focus();
        }
      }
    });
  }

  function init() {
    state.queueKey = 'flex';
    loadBuildStorage();
    bindEvents();
    syncToolButtons();
    const sel = $('#loadSelect');
    sel.innerHTML = DATA.loadCounts.map((n) => `<option value="${n}">${n}</option>`).join('');
    sel.value = String(state.loadCount);
    state.friendsOpen = false;
    renderLobby();
    syncShell();
    renderSearchAllPlaceholder();
    $('.stage-view[data-view="lobby"]').classList.add('is-entering');
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (state.stage === 'draft') syncPoolHeight();
      });
    }
  }

  function renderSearchAllPlaceholder() {
    const q = getQueue();
    $('#searchQueueName').textContent = q.name;
    $('#searchQueueMode').textContent = q.mode;
    $('#searchEstimate').textContent = q.estimate;
    $('#searchQueueId').textContent = String(q.id);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
