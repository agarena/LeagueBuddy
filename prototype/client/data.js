/* 客户端页高保真样张 · 演示内容
 * 玩家昵称与战绩全部为虚构演示数据；英雄、段位、图标与音效来自本机客户端真实素材。
 * 修改后运行：node prototype/client/validate-data.mjs
 */
(function () {
  const A = 'assets/local';

  const championRows = [
    [84, '阿卡丽', '离群之刺', ['mid'], true],
    [238, '劫', '影流之主', ['mid', 'jungle'], true],
    [103, '阿狸', '九尾妖狐', ['mid'], true],
    [777, '永恩', '封魔剑魂', ['mid', 'top'], true],
    [157, '亚索', '疾风剑豪', ['mid', 'top'], true],
    [105, '菲兹', '潮汐海灵', ['mid'], false],
    [711, '薇古丝', '愁云使者', ['mid'], false],
    [61, '奥莉安娜', '发条魔灵', ['mid'], false],
    [69, '卡西奥佩娅', '魔蛇之拥', ['mid', 'top'], false],
    [38, '卡萨丁', '虚空行者', ['mid'], true],
    [1, '安妮', '黑暗之女', ['mid', 'support'], false],
    [115, '吉格斯', '爆破鬼才', ['mid'], false],
    [161, '维克兹', '虚空之眼', ['mid', 'support'], false],
    [517, '塞拉斯', '解脱者', ['mid', 'top', 'jungle'], false],
    [86, '盖伦', '德玛西亚之力', ['top'], false],
    [164, '卡蜜尔', '青钢影', ['top'], true],
    [62, '孙悟空', '齐天大圣', ['top', 'jungle'], true],
    [92, '锐雯', '放逐之刃', ['top'], true],
    [875, '瑟提', '腕豪', ['top', 'support'], false],
    [150, '纳尔', '迷失之牙', ['top'], true],
    [85, '凯南', '狂暴之心', ['top', 'mid'], false],
    [17, '提莫', '迅捷斥候', ['top', 'support'], false],
    [64, '李青', '盲僧', ['jungle'], false],
    [11, '易', '无极剑圣', ['jungle'], true],
    [120, '赫卡里姆', '战争之影', ['jungle'], false],
    [234, '佛耶戈', '破败之王', ['jungle'], false],
    [145, '卡莎', '虚空之女', ['adc'], true],
    [202, '烬', '戏命师', ['adc'], false],
    [22, '艾希', '寒冰射手', ['adc'], true],
    [222, '金克丝', '暴走萝莉', ['adc'], false],
    [236, '卢锡安', '圣枪游侠', ['adc', 'mid'], false],
    [51, '凯特琳', '皮城女警', ['adc'], false],
    [15, '希维尔', '战争女神', ['adc'], false],
    [429, '卡莉丝塔', '复仇之矛', ['adc'], false],
    [81, '伊泽瑞尔', '探险家', ['adc'], false],
    [360, '莎弥拉', '沙漠玫瑰', ['adc'], false],
    [119, '德莱文', '荣耀行刑官', ['adc'], false],
    [89, '蕾欧娜', '曙光女神', ['support'], true],
    [497, '洛', '幻翎', ['support'], true],
    [412, '锤石', '魂锁典狱长', ['support'], true],
    [350, '悠米', '魔法猫猫', ['support'], false],
    [40, '迦娜', '风暴之怒', ['support'], false],
    [53, '布里茨', '蒸汽机器人', ['support'], true],
    [518, '妮蔻', '万花通灵', ['support', 'mid'], true],
  ];

  const champions = championRows.map(([id, name, title, roles, hasSplash]) => ({
    id,
    name,
    title,
    roles,
    icon: `${A}/champions/${id}.png`,
    splash: hasSplash ? `${A}/splashes/${id}.jpg` : null,
  }));

  const roleOptions = [
    { key: 'all', label: '全部' },
    { key: 'top', label: '上单' },
    { key: 'jungle', label: '打野' },
    { key: 'mid', label: '中单' },
    { key: 'adc', label: '下路' },
    { key: 'support', label: '辅助' },
  ];

  const loadCounts = [50, 100, 200, 500, 1000];

  const queues = [
    {
      id: 440,
      key: 'flex',
      name: '灵活组排',
      mode: '召唤师峡谷 · 5v5 · 排位',
      detail: '与 1–5 名好友组队，按段位匹配',
      maxParty: 5,
      estimate: '约 1:40',
      art: `${A}/splashes/rift.jpg`,
    },
    {
      id: 420,
      key: 'solo',
      name: '单双排',
      mode: '召唤师峡谷 · 5v5 · 竞技',
      detail: '单人或双人排队，最多 2 人',
      maxParty: 2,
      estimate: '约 2:10',
      art: `${A}/splashes/rift.jpg`,
    },
    {
      id: 400,
      key: 'normal',
      name: '匹配模式',
      mode: '召唤师峡谷 · 5v5 · 匹配',
      detail: '轻松组队，不计算排位胜点',
      maxParty: 5,
      estimate: '约 1:20',
      art: `${A}/splashes/rift.jpg`,
    },
  ];

  const players = {
    self: {
      id: 'self',
      name: '晚风不渡',
      tag: '0520',
      level: 326,
      profile: `${A}/profiles/self.png`,
      rank: { tier: 'emerald', name: '翡翠 I', lp: 68 },
      role: 'mid',
      roleLabel: '中单',
      party: 'blue-a',
      partyKind: 'party',
      note: '状态在线',
      isSelf: true,
      champions: [84, 238, 103],
      recent: [
        { championId: 84, kda: [11, 2, 7], win: true, when: '2 小时前' },
        { championId: 103, kda: [6, 3, 9], win: true, when: '4 小时前' },
        { championId: 238, kda: [5, 6, 4], win: false, when: '昨天 23:12' },
        { championId: 84, kda: [9, 1, 8], win: true, when: '昨天 21:40' },
      ],
      rankRecord: { solo: { tier: 'emerald', name: '翡翠 I', wins: 184, lp: 68 }, flex: { tier: 'platinum', name: '铂金 II', wins: 16, lp: 34 } },
      detail: { score: 3.96, participation: 67, damageShare: 24, goldShare: 23, csPerMin: 6.6 },
      mastery: [
        { championId: 84, level: 19, points: 179791 },
        { championId: 238, level: 19, points: 155618 },
        { championId: 103, level: 17, points: 133755 },
        { championId: 777, level: 14, points: 128326 },
      ],
      wallet: { rp: 0, blue: 75124, orange: 34442, mythic: 15 },
      collection: { championsOwned: 139, skinsOwned: 642 },
      archive: [
        { championId: 84, win: true, kda: [16, 2, 16], cs: 232, damage: 25991, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'ignite'], tags: ['五杀', '伤害率', '金币', '参团', '击杀'], queue: 'solo', duration: '23:52', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 238, win: true, kda: [13, 0, 5], cs: 219, damage: 35638, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], tags: ['双杀', '金币', '伤害率', '控制', '参团'], queue: 'solo', duration: '36:29', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 103, win: false, kda: [6, 4, 7], cs: 273, damage: 30771, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], tags: ['伤害', '金币', '伤害率', '控制'], queue: 'flex', duration: '27:24', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 84, win: false, kda: [8, 10, 3], cs: 277, damage: 33909, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], tags: ['参团', '击杀', '伤害', '控制'], queue: 'solo', duration: '29:52', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 238, win: false, kda: [5, 6, 5], cs: 46, damage: 28864, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'snowball'], tags: ['金币', '参团', '伤害率', '击杀'], queue: 'aram', duration: '22:19', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 103, win: false, kda: [5, 7, 9], cs: 227, damage: 15389, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'teleport'], tags: ['击杀', '伤害率', '参团', '金币'], queue: 'normal', duration: '33:56', when: '2 天前', map: '召唤师峡谷' },
        { championId: 84, win: true, kda: [9, 0, 4], cs: 36, damage: 26255, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'snowball'], tags: ['三杀', '参团', '控制', '金币', '伤害'], queue: 'aram', duration: '23:24', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 29, l: 21, kda: 3.68 },
        100: { w: 56, l: 44, kda: 3.52 },
        200: { w: 109, l: 91, kda: 3.41 },
        500: { w: 266, l: 234, kda: 3.28 },
        1000: { w: 526, l: 474, kda: 3.22 },
      },
    },
    zheyue: {
      id: 'zheyue',
      name: '折月',
      tag: '7712',
      level: 288,
      profile: `${A}/profiles/zheyue.png`,
      rank: { tier: 'platinum', name: '铂金 I', lp: 42 },
      role: 'support',
      roleLabel: '辅助',
      party: 'blue-a',
      partyKind: 'party',
      note: '视野核心',
      champions: [89, 497, 412],
      recent: [
        { championId: 89, kda: [1, 3, 21], win: true, when: '1 小时前' },
        { championId: 497, kda: [2, 4, 18], win: true, when: '3 小时前' },
        { championId: 412, kda: [0, 5, 9], win: false, when: '昨天 22:05' },
        { championId: 89, kda: [1, 6, 7], win: false, when: '昨天 20:31' },
      ],
      rankRecord: { solo: { tier: 'platinum', name: '铂金 I', wins: 285, lp: 42 }, flex: { tier: 'gold', name: '黄金 I', wins: 38, lp: 76 } },
      detail: { score: 3.96, participation: 53, damageShare: 9, goldShare: 14, csPerMin: 1.5 },
      mastery: [
        { championId: 89, level: 19, points: 170859 },
        { championId: 497, level: 19, points: 152465 },
        { championId: 412, level: 17, points: 132449 },
        { championId: 350, level: 14, points: 80430 },
      ],
      wallet: { rp: 2650, blue: 33952, orange: 21582, mythic: 35 },
      collection: { championsOwned: 164, skinsOwned: 666 },
      archive: [
        { championId: 497, win: false, kda: [2, 8, 5], cs: 40, damage: 13687, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], tags: ['参团', '伤害', '治疗', '控制'], queue: 'solo', duration: '24:50', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 412, win: true, kda: [0, 3, 19], cs: 52, damage: 18125, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'exhaust'], tags: ['三杀', '金币', '伤害', '参团', '承伤'], queue: 'solo', duration: '36:53', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 89, win: true, kda: [0, 6, 21], cs: 65, damage: 17381, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'ignite'], tags: ['伤害', '承伤', '控制', '金币'], queue: 'flex', duration: '31:38', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 497, win: false, kda: [1, 7, 9], cs: 37, damage: 17963, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'exhaust'], tags: ['参团', '治疗', '金币', '承伤'], queue: 'solo', duration: '35:20', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 412, win: true, kda: [4, 6, 21], cs: 25, damage: 23902, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'snowball'], tags: ['治疗', '参团', '控制', '伤害'], queue: 'aram', duration: '18:13', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 89, win: false, kda: [1, 3, 13], cs: 66, damage: 7121, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], tags: ['控制', '伤害', '金币', '承伤'], queue: 'normal', duration: '23:25', when: '2 天前', map: '召唤师峡谷' },
        { championId: 497, win: false, kda: [0, 5, 13], cs: 22, damage: 18282, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'snowball'], tags: ['控制', '承伤', '金币', '伤害'], queue: 'aram', duration: '23:31', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 27, l: 23, kda: 4.12 },
        100: { w: 53, l: 47, kda: 4.02 },
        200: { w: 104, l: 96, kda: 3.96 },
        500: { w: 258, l: 242, kda: 3.88 },
        1000: { w: 510, l: 490, kda: 3.84 },
      },
    },
    wudao: {
      id: 'wudao',
      name: '雾岛听雨',
      tag: '1024',
      level: 412,
      profile: `${A}/profiles/wudao.png`,
      rank: { tier: 'diamond', name: '钻石 IV', lp: 12 },
      role: 'adc',
      roleLabel: '下路',
      party: 'blue-a',
      partyKind: 'party',
      note: '输出机器',
      champions: [145, 202, 51],
      recent: [
        { championId: 145, kda: [10, 3, 8], win: true, when: '35 分钟前' },
        { championId: 202, kda: [7, 2, 11], win: true, when: '4 小时前' },
        { championId: 51, kda: [4, 6, 5], win: false, when: '昨天 23:40' },
        { championId: 145, kda: [12, 4, 6], win: true, when: '昨天 21:18' },
      ],
      rankRecord: { solo: { tier: 'diamond', name: '钻石 IV', wins: 145, lp: 12 }, flex: { tier: 'emerald', name: '翡翠 II', wins: 16, lp: 55 } },
      detail: { score: 3.84, participation: 52, damageShare: 33, goldShare: 28, csPerMin: 8.3 },
      mastery: [
        { championId: 145, level: 19, points: 165814 },
        { championId: 202, level: 19, points: 140150 },
        { championId: 51, level: 17, points: 133766 },
        { championId: 22, level: 14, points: 93796 },
      ],
      wallet: { rp: 0, blue: 43438, orange: 16131, mythic: 9 },
      collection: { championsOwned: 138, skinsOwned: 806 },
      archive: [
        { championId: 51, win: true, kda: [8, 4, 7], cs: 242, damage: 28207, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['五杀', '参团', '伤害', '击杀', '伤害率'], queue: 'solo', duration: '23:29', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 145, win: true, kda: [9, 3, 13], cs: 234, damage: 15729, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], tags: ['伤害率', '双杀', '参团', '伤害'], queue: 'solo', duration: '31:08', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 202, win: false, kda: [1, 5, 2], cs: 270, damage: 36283, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['双杀', '金币', '伤害', '参团'], queue: 'flex', duration: '30:34', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 51, win: false, kda: [4, 7, 9], cs: 219, damage: 40123, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['击杀', '双杀', '金币', '伤害'], queue: 'solo', duration: '36:21', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 145, win: true, kda: [13, 2, 8], cs: 15, damage: 32911, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'snowball'], tags: ['击杀', '伤害', '双杀', '参团'], queue: 'aram', duration: '22:39', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 202, win: true, kda: [16, 6, 8], cs: 230, damage: 31343, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['参团', '金币', '伤害率', '双杀'], queue: 'normal', duration: '26:02', when: '2 天前', map: '召唤师峡谷' },
        { championId: 51, win: false, kda: [2, 9, 4], cs: 24, damage: 22153, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'snowball'], tags: ['伤害率', '参团', '双杀', '击杀'], queue: 'aram', duration: '19:16', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 31, l: 19, kda: 3.55 },
        100: { w: 59, l: 41, kda: 3.48 },
        200: { w: 115, l: 85, kda: 3.36 },
        500: { w: 277, l: 223, kda: 3.28 },
        1000: { w: 540, l: 460, kda: 3.19 },
      },
    },
    koi: {
      id: 'koi',
      name: 'Koi',
      tag: '0719',
      level: 351,
      profile: `${A}/profiles/koi.png`,
      rank: { tier: 'diamond', name: '钻石 II', lp: 46 },
      role: 'jungle',
      roleLabel: '打野',
      party: null,
      partyKind: null,
      note: '节奏发动机',
      champions: [64, 11, 120],
      recent: [
        { championId: 64, kda: [8, 2, 13], win: true, when: '1 小时前' },
        { championId: 120, kda: [6, 3, 14], win: true, when: '1 小时前' },
        { championId: 11, kda: [5, 7, 3], win: false, when: '昨天 23:02' },
        { championId: 64, kda: [9, 4, 10], win: true, when: '昨天 21:07' },
      ],
      rankRecord: { solo: { tier: 'diamond', name: '钻石 II', wins: 180, lp: 46 }, flex: { tier: 'emerald', name: '翡翠 I', wins: 70, lp: 72 } },
      detail: { score: 3.8, participation: 52, damageShare: 22, goldShare: 19, csPerMin: 5.4 },
      mastery: [
        { championId: 64, level: 19, points: 157053 },
        { championId: 11, level: 19, points: 132865 },
        { championId: 120, level: 17, points: 94559 },
        { championId: 234, level: 14, points: 105207 },
      ],
      wallet: { rp: 1300, blue: 144176, orange: 27584, mythic: 46 },
      collection: { championsOwned: 167, skinsOwned: 1376 },
      archive: [
        { championId: 64, win: false, kda: [2, 8, 3], cs: 217, damage: 24389, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'smite'], tags: ['击杀', '控制', '参团', '承伤'], queue: 'solo', duration: '26:15', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 11, win: true, kda: [14, 5, 15], cs: 199, damage: 32019, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['ghost', 'smite'], tags: ['三杀', '伤害', '金币', '控制', '承伤'], queue: 'solo', duration: '37:54', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 120, win: false, kda: [5, 6, 8], cs: 162, damage: 35626, items: [1055, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'smite'], tags: ['承伤', '击杀', '伤害', '金币'], queue: 'flex', duration: '23:33', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 64, win: true, kda: [10, 1, 6], cs: 187, damage: 34473, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['ghost', 'smite'], tags: ['三杀', '伤害', '参团', '击杀', '金币'], queue: 'solo', duration: '35:47', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 11, win: false, kda: [3, 4, 3], cs: 47, damage: 27214, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['flash', 'snowball'], tags: ['击杀', '控制', '参团', '承伤'], queue: 'aram', duration: '17:27', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 120, win: true, kda: [8, 6, 16], cs: 184, damage: 29654, items: [1055, 3047, 3078, 3071, 6333, 3053], spells: ['ghost', 'smite'], tags: ['金币', '伤害', '击杀', '承伤'], queue: 'normal', duration: '23:05', when: '2 天前', map: '召唤师峡谷' },
        { championId: 64, win: true, kda: [16, 1, 7], cs: 20, damage: 40096, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'snowball'], tags: ['参团', '金币', '控制', '伤害'], queue: 'aram', duration: '16:43', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 33, l: 17, kda: 3.93 },
        100: { w: 62, l: 38, kda: 3.78 },
        200: { w: 119, l: 81, kda: 3.65 },
        500: { w: 280, l: 220, kda: 3.51 },
        1000: { w: 548, l: 452, kda: 3.44 },
      },
    },
    beidao: {
      id: 'beidao',
      name: '北岛',
      tag: '2333',
      level: 503,
      profile: `${A}/profiles/beidao.png`,
      rank: { tier: 'master', name: '大师', lp: 212 },
      role: 'top',
      roleLabel: '上单',
      party: null,
      partyKind: null,
      note: '单带好手',
      champions: [86, 164, 62],
      recent: [
        { championId: 164, kda: [7, 2, 9], win: true, when: '40 分钟前' },
        { championId: 86, kda: [4, 5, 11], win: true, when: '3 小时前' },
        { championId: 62, kda: [2, 7, 6], win: false, when: '昨天 22:33' },
        { championId: 164, kda: [9, 1, 5], win: true, when: '昨天 20:48' },
      ],
      rankRecord: { solo: { tier: 'master', name: '大师', wins: 221, lp: 212 }, flex: { tier: 'diamond', name: '钻石 III', wins: 29, lp: 88 } },
      detail: { score: 2.83, participation: 62, damageShare: 20, goldShare: 20, csPerMin: 5.6 },
      mastery: [
        { championId: 86, level: 19, points: 178336 },
        { championId: 164, level: 19, points: 150570 },
        { championId: 62, level: 17, points: 117278 },
        { championId: 92, level: 14, points: 100273 },
      ],
      wallet: { rp: 0, blue: 95481, orange: 22608, mythic: 19 },
      collection: { championsOwned: 143, skinsOwned: 1390 },
      archive: [
        { championId: 164, win: false, kda: [3, 7, 2], cs: 234, damage: 14188, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], tags: ['金币', '击杀', '控制', '伤害'], queue: 'solo', duration: '32:48', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 62, win: false, kda: [1, 5, 5], cs: 268, damage: 26298, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'ignite'], tags: ['控制', '击杀', '金币', '承伤'], queue: 'solo', duration: '32:18', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 86, win: true, kda: [11, 1, 13], cs: 279, damage: 24303, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'teleport'], tags: ['四杀', '金币', '承伤', '控制', '伤害'], queue: 'flex', duration: '37:42', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 164, win: true, kda: [7, 5, 15], cs: 237, damage: 43782, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'ignite'], tags: ['承伤', '伤害', '伤害率', '金币'], queue: 'solo', duration: '22:01', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 62, win: false, kda: [8, 10, 9], cs: 32, damage: 37318, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'snowball'], tags: ['击杀', '伤害', '金币', '控制'], queue: 'aram', duration: '16:50', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 86, win: true, kda: [13, 3, 14], cs: 240, damage: 24989, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], tags: ['四杀', '承伤', '击杀', '伤害率', '伤害'], queue: 'normal', duration: '26:31', when: '2 天前', map: '召唤师峡谷' },
        { championId: 164, win: true, kda: [5, 1, 5], cs: 36, damage: 23244, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'snowball'], tags: ['承伤', '伤害率', '控制', '击杀'], queue: 'aram', duration: '18:02', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 35, l: 15, kda: 2.84 },
        100: { w: 65, l: 35, kda: 2.76 },
        200: { w: 126, l: 74, kda: 2.68 },
        500: { w: 292, l: 208, kda: 2.6 },
        1000: { w: 560, l: 440, kda: 2.52 },
      },
    },
    shanhai: {
      id: 'shanhai',
      name: '山海',
      tag: '0611',
      level: 377,
      profile: `${A}/profiles/shanhai.png`,
      rank: { tier: 'diamond', name: '钻石 I', lp: 74 },
      role: 'top',
      roleLabel: '上单',
      party: 'red-a',
      partyKind: 'inferred',
      note: '对线压制',
      champions: [92, 164, 86],
      recent: [
        { championId: 92, kda: [8, 3, 6], win: true, when: '1 小时前' },
        { championId: 164, kda: [3, 5, 8], win: false, when: '2 小时前' },
        { championId: 86, kda: [6, 2, 10], win: true, when: '昨天 23:25' },
        { championId: 92, kda: [4, 6, 4], win: false, when: '昨天 21:52' },
      ],
      rankRecord: { solo: { tier: 'diamond', name: '钻石 I', wins: 230, lp: 74 }, flex: { tier: 'emerald', name: '翡翠 I', wins: 51, lp: 72 } },
      detail: { score: 2.76, participation: 53, damageShare: 23, goldShare: 20, csPerMin: 6.8 },
      mastery: [
        { championId: 92, level: 19, points: 167419 },
        { championId: 164, level: 19, points: 141302 },
        { championId: 86, level: 17, points: 122553 },
        { championId: 62, level: 14, points: 88471 },
      ],
      wallet: { rp: 1300, blue: 176564, orange: 18777, mythic: 66 },
      collection: { championsOwned: 163, skinsOwned: 1165 },
      archive: [
        { championId: 86, win: false, kda: [2, 8, 8], cs: 259, damage: 26262, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], tags: ['金币', '控制', '击杀', '伤害'], queue: 'solo', duration: '27:44', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 92, win: false, kda: [7, 10, 4], cs: 207, damage: 17058, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'ignite'], tags: ['承伤', '伤害率', '控制', '伤害'], queue: 'solo', duration: '23:21', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 164, win: false, kda: [5, 8, 2], cs: 271, damage: 36180, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'teleport'], tags: ['金币', '承伤', '伤害率', '伤害'], queue: 'flex', duration: '23:50', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 86, win: true, kda: [7, 1, 14], cs: 263, damage: 23546, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'ignite'], tags: ['控制', '金币', '伤害率', '击杀'], queue: 'solo', duration: '36:14', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 92, win: false, kda: [1, 4, 4], cs: 44, damage: 31765, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'snowball'], tags: ['金币', '承伤', '击杀', '伤害'], queue: 'aram', duration: '21:19', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 164, win: true, kda: [9, 0, 4], cs: 208, damage: 35045, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], tags: ['三杀', '伤害', '承伤', '击杀', '伤害率'], queue: 'normal', duration: '24:59', when: '2 天前', map: '召唤师峡谷' },
        { championId: 86, win: true, kda: [10, 2, 4], cs: 18, damage: 32409, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'snowball'], tags: ['三杀', '控制', '伤害', '击杀', '金币'], queue: 'aram', duration: '16:41', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 32, l: 18, kda: 2.75 },
        100: { w: 60, l: 40, kda: 2.66 },
        200: { w: 116, l: 84, kda: 2.58 },
        500: { w: 273, l: 227, kda: 2.49 },
        1000: { w: 532, l: 468, kda: 2.42 },
      },
    },
    mist: {
      id: 'mist',
      name: 'Mist',
      tag: '9090',
      level: 445,
      profile: `${A}/profiles/mist.png`,
      rank: { tier: 'master', name: '大师', lp: 64 },
      role: 'jungle',
      roleLabel: '打野',
      party: 'red-a',
      partyKind: 'inferred',
      note: '野区入侵',
      champions: [64, 238, 11],
      recent: [
        { championId: 64, kda: [9, 3, 12], win: true, when: '55 分钟前' },
        { championId: 238, kda: [6, 4, 7], win: false, when: '2 小时前' },
        { championId: 11, kda: [11, 2, 8], win: true, when: '昨天 22:47' },
        { championId: 64, kda: [5, 6, 11], win: true, when: '昨天 20:59' },
      ],
      rankRecord: { solo: { tier: 'master', name: '大师', wins: 243, lp: 64 }, flex: { tier: 'diamond', name: '钻石 IV', wins: 13, lp: 42 } },
      detail: { score: 3.89, participation: 52, damageShare: 16, goldShare: 17, csPerMin: 5 },
      mastery: [
        { championId: 64, level: 19, points: 189377 },
        { championId: 238, level: 19, points: 169726 },
        { championId: 11, level: 17, points: 135833 },
        { championId: 120, level: 14, points: 106262 },
      ],
      wallet: { rp: 2650, blue: 64430, orange: 13085, mythic: 18 },
      collection: { championsOwned: 128, skinsOwned: 265 },
      archive: [
        { championId: 64, win: false, kda: [3, 7, 11], cs: 155, damage: 42586, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'smite'], tags: ['伤害', '控制', '承伤', '参团'], queue: 'solo', duration: '31:36', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 238, win: false, kda: [6, 9, 2], cs: 215, damage: 30079, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['ghost', 'smite'], tags: ['参团', '击杀', '金币', '伤害'], queue: 'solo', duration: '27:59', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 11, win: true, kda: [12, 2, 10], cs: 200, damage: 42744, items: [1055, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'smite'], tags: ['三杀', '参团', '伤害', '控制', '承伤'], queue: 'flex', duration: '38:23', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 64, win: true, kda: [8, 3, 4], cs: 206, damage: 22223, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['ghost', 'smite'], tags: ['金币', '控制', '伤害', '承伤'], queue: 'solo', duration: '36:37', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 238, win: true, kda: [7, 4, 7], cs: 49, damage: 16828, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['flash', 'snowball'], tags: ['四杀', '金币', '击杀', '参团', '承伤'], queue: 'aram', duration: '21:19', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 11, win: false, kda: [3, 8, 7], cs: 199, damage: 30905, items: [1055, 3047, 3078, 3071, 6333, 3053], spells: ['ghost', 'smite'], tags: ['伤害', '参团', '控制', '承伤'], queue: 'normal', duration: '35:08', when: '2 天前', map: '召唤师峡谷' },
        { championId: 64, win: false, kda: [5, 10, 5], cs: 31, damage: 35971, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'snowball'], tags: ['控制', '伤害', '参团', '金币'], queue: 'aram', duration: '16:13', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 34, l: 16, kda: 3.72 },
        100: { w: 64, l: 36, kda: 3.6 },
        200: { w: 123, l: 77, kda: 3.48 },
        500: { w: 287, l: 213, kda: 3.36 },
        1000: { w: 556, l: 444, kda: 3.27 },
      },
    },
    baizhou: {
      id: 'baizhou',
      name: '白昼',
      tag: '3001',
      level: 269,
      profile: `${A}/profiles/baizhou.png`,
      rank: { tier: 'emerald', name: '翡翠 II', lp: 88 },
      role: 'mid',
      roleLabel: '中单',
      party: null,
      partyKind: null,
      note: '英雄池深',
      champions: [777, 157, 103],
      recent: [
        { championId: 777, kda: [6, 5, 7], win: true, when: '2 小时前' },
        { championId: 157, kda: [2, 8, 4], win: false, when: '3 小时前' },
        { championId: 103, kda: [7, 3, 9], win: true, when: '昨天 23:15' },
        { championId: 777, kda: [3, 6, 6], win: false, when: '昨天 21:33' },
      ],
      rankRecord: { solo: { tier: 'emerald', name: '翡翠 II', wins: 285, lp: 88 }, flex: { tier: 'platinum', name: '铂金 I', wins: 50, lp: 58 } },
      detail: { score: 3.78, participation: 59, damageShare: 22, goldShare: 21, csPerMin: 6.1 },
      mastery: [
        { championId: 777, level: 19, points: 188498 },
        { championId: 157, level: 19, points: 168890 },
        { championId: 103, level: 17, points: 130800 },
        { championId: 84, level: 14, points: 108845 },
      ],
      wallet: { rp: 500, blue: 93166, orange: 10585, mythic: 64 },
      collection: { championsOwned: 169, skinsOwned: 906 },
      archive: [
        { championId: 157, win: true, kda: [14, 0, 9], cs: 198, damage: 38700, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'ignite'], tags: ['五杀', '控制', '伤害率', '金币', '参团'], queue: 'solo', duration: '37:30', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 103, win: false, kda: [6, 5, 5], cs: 259, damage: 37375, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], tags: ['金币', '控制', '击杀', '伤害'], queue: 'solo', duration: '36:43', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 777, win: false, kda: [8, 7, 11], cs: 206, damage: 24301, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], tags: ['伤害', '控制', '击杀', '参团'], queue: 'flex', duration: '32:54', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 157, win: true, kda: [10, 6, 6], cs: 241, damage: 26449, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], tags: ['伤害', '金币', '参团', '伤害率'], queue: 'solo', duration: '23:35', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 103, win: true, kda: [16, 0, 9], cs: 34, damage: 32974, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'snowball'], tags: ['参团', '击杀', '伤害', '伤害率'], queue: 'aram', duration: '15:45', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 777, win: true, kda: [5, 5, 4], cs: 245, damage: 31134, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'teleport'], tags: ['三杀', '参团', '金币', '控制', '伤害率'], queue: 'normal', duration: '36:15', when: '2 天前', map: '召唤师峡谷' },
        { championId: 157, win: false, kda: [3, 4, 10], cs: 22, damage: 19624, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'snowball'], tags: ['金币', '伤害', '击杀', '伤害率'], queue: 'aram', duration: '15:31', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 27, l: 23, kda: 3.1 },
        100: { w: 52, l: 48, kda: 3.02 },
        200: { w: 101, l: 99, kda: 2.94 },
        500: { w: 253, l: 247, kda: 2.86 },
        1000: { w: 503, l: 497, kda: 2.8 },
      },
    },
    xinghe: {
      id: 'xinghe',
      name: '一枕星河',
      tag: '7777',
      level: 392,
      profile: `${A}/profiles/xinghe.png`,
      rank: { tier: 'diamond', name: '钻石 III', lp: 31 },
      role: 'adc',
      roleLabel: '下路',
      party: 'red-b',
      partyKind: 'inferred',
      note: '后期大核',
      champions: [22, 145, 222],
      recent: [
        { championId: 22, kda: [5, 4, 10], win: true, when: '1 小时前' },
        { championId: 145, kda: [8, 5, 6], win: true, when: '3 小时前' },
        { championId: 222, kda: [1, 7, 3], win: false, when: '昨天 22:21' },
        { championId: 22, kda: [6, 2, 12], win: true, when: '昨天 20:44' },
      ],
      rankRecord: { solo: { tier: 'diamond', name: '钻石 III', wins: 270, lp: 31 }, flex: { tier: 'platinum', name: '铂金 I', wins: 74, lp: 66 } },
      detail: { score: 3.57, participation: 59, damageShare: 32, goldShare: 27, csPerMin: 8.1 },
      mastery: [
        { championId: 22, level: 19, points: 169106 },
        { championId: 145, level: 19, points: 140620 },
        { championId: 222, level: 17, points: 132534 },
        { championId: 202, level: 14, points: 119642 },
      ],
      wallet: { rp: 0, blue: 102886, orange: 5968, mythic: 9 },
      collection: { championsOwned: 153, skinsOwned: 442 },
      archive: [
        { championId: 222, win: true, kda: [8, 2, 4], cs: 247, damage: 20695, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['五杀', '双杀', '金币', '参团', '击杀'], queue: 'solo', duration: '34:55', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 22, win: true, kda: [10, 4, 5], cs: 279, damage: 21313, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], tags: ['双杀', '击杀', '伤害率', '伤害'], queue: 'solo', duration: '33:41', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 145, win: false, kda: [5, 5, 2], cs: 208, damage: 38648, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['伤害率', '参团', '伤害', '击杀'], queue: 'flex', duration: '27:37', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 222, win: false, kda: [6, 5, 9], cs: 202, damage: 41903, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['伤害', '伤害率', '击杀', '参团'], queue: 'solo', duration: '30:53', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 22, win: true, kda: [15, 1, 8], cs: 45, damage: 30044, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'snowball'], tags: ['参团', '双杀', '击杀', '金币'], queue: 'aram', duration: '16:45', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 145, win: false, kda: [1, 10, 11], cs: 235, damage: 24670, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['伤害率', '伤害', '金币', '双杀'], queue: 'normal', duration: '24:04', when: '2 天前', map: '召唤师峡谷' },
        { championId: 222, win: true, kda: [6, 2, 8], cs: 23, damage: 34060, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'snowball'], tags: ['伤害', '击杀', '双杀', '金币'], queue: 'aram', duration: '18:33', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 30, l: 20, kda: 3.38 },
        100: { w: 57, l: 43, kda: 3.3 },
        200: { w: 112, l: 88, kda: 3.2 },
        500: { w: 272, l: 228, kda: 3.1 },
        1000: { w: 534, l: 466, kda: 3.05 },
      },
    },
    naifu: {
      id: 'naifu',
      name: '奶芙',
      tag: '1204',
      level: 318,
      profile: `${A}/profiles/naifu.png`,
      rank: { tier: 'diamond', name: '钻石 IV', lp: 9 },
      role: 'support',
      roleLabel: '辅助',
      party: 'red-b',
      partyKind: 'inferred',
      note: '保护型辅助',
      champions: [350, 40, 89],
      recent: [
        { championId: 350, kda: [1, 2, 19], win: true, when: '50 分钟前' },
        { championId: 40, kda: [0, 4, 14], win: true, when: '2 小时前' },
        { championId: 89, kda: [2, 6, 8], win: false, when: '昨天 23:08' },
        { championId: 350, kda: [0, 3, 16], win: true, when: '昨天 21:26' },
      ],
      rankRecord: { solo: { tier: 'diamond', name: '钻石 IV', wins: 114, lp: 9 }, flex: { tier: 'emerald', name: '翡翠 I', wins: 27, lp: 72 } },
      detail: { score: 3.72, participation: 64, damageShare: 11, goldShare: 10, csPerMin: 1.7 },
      mastery: [
        { championId: 350, level: 19, points: 155242 },
        { championId: 40, level: 19, points: 127795 },
        { championId: 89, level: 17, points: 96946 },
        { championId: 497, level: 14, points: 78436 },
      ],
      wallet: { rp: 1300, blue: 57955, orange: 27609, mythic: 34 },
      collection: { championsOwned: 130, skinsOwned: 952 },
      archive: [
        { championId: 350, win: false, kda: [2, 8, 8], cs: 42, damage: 20200, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], tags: ['伤害', '治疗', '承伤', '参团'], queue: 'solo', duration: '22:29', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 40, win: false, kda: [1, 6, 10], cs: 41, damage: 9167, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'exhaust'], tags: ['控制', '治疗', '参团', '伤害'], queue: 'solo', duration: '23:18', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 89, win: true, kda: [0, 2, 21], cs: 30, damage: 8680, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'ignite'], tags: ['双杀', '承伤', '伤害', '参团', '控制'], queue: 'flex', duration: '32:23', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 350, win: false, kda: [1, 8, 12], cs: 63, damage: 13128, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'exhaust'], tags: ['金币', '伤害', '承伤', '治疗'], queue: 'solo', duration: '28:20', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 40, win: true, kda: [3, 3, 13], cs: 33, damage: 26059, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'snowball'], tags: ['金币', '伤害', '参团', '治疗'], queue: 'aram', duration: '20:28', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 89, win: true, kda: [4, 1, 12], cs: 53, damage: 16182, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], tags: ['四杀', '治疗', '金币', '参团', '伤害'], queue: 'normal', duration: '37:41', when: '2 天前', map: '召唤师峡谷' },
        { championId: 350, win: true, kda: [1, 5, 20], cs: 35, damage: 29863, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'snowball'], tags: ['治疗', '参团', '金币', '控制'], queue: 'aram', duration: '19:07', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 28, l: 22, kda: 3.86 },
        100: { w: 55, l: 45, kda: 3.74 },
        200: { w: 107, l: 93, kda: 3.62 },
        500: { w: 260, l: 240, kda: 3.5 },
        1000: { w: 515, l: 485, kda: 3.44 },
      },
    },
    yuni: {
      id: 'yuni',
      name: '芋泥啵啵',
      tag: '0808',
      level: 201,
      profile: `${A}/profiles/yuni.png`,
      rank: { tier: 'platinum', name: '铂金 II', lp: 54 },
      role: 'adc',
      roleLabel: '下路',
      note: '正在游戏中',
      status: 'inGame',
      champions: [222, 22, 145],
      recent: [
        { championId: 222, kda: [8, 4, 9], win: true, when: '1 小时前' },
        { championId: 22, kda: [4, 5, 11], win: true, when: '3 小时前' },
        { championId: 145, kda: [3, 7, 5], win: false, when: '昨天 23:20' },
        { championId: 222, kda: [11, 2, 10], win: true, when: '昨天 21:35' },
      ],
      rankRecord: { solo: { tier: 'platinum', name: '铂金 II', wins: 237, lp: 54 }, flex: { tier: 'gold', name: '黄金 II', wins: 15, lp: 51 } },
      detail: { score: 3.93, participation: 62, damageShare: 28, goldShare: 24, csPerMin: 6.9 },
      mastery: [
        { championId: 222, level: 19, points: 191594 },
        { championId: 22, level: 19, points: 171982 },
        { championId: 145, level: 17, points: 157804 },
        { championId: 202, level: 14, points: 142391 },
      ],
      wallet: { rp: 1300, blue: 47161, orange: 32889, mythic: 54 },
      collection: { championsOwned: 165, skinsOwned: 805 },
      archive: [
        { championId: 22, win: true, kda: [16, 2, 13], cs: 225, damage: 41005, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['五杀', '伤害', '伤害率', '击杀', '参团'], queue: 'solo', duration: '38:22', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 145, win: false, kda: [2, 9, 2], cs: 262, damage: 35486, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], tags: ['击杀', '参团', '金币', '双杀'], queue: 'solo', duration: '26:16', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 222, win: false, kda: [5, 5, 7], cs: 204, damage: 39886, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'heal'], tags: ['伤害率', '金币', '参团', '击杀'], queue: 'flex', duration: '30:17', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 22, win: true, kda: [15, 6, 8], cs: 247, damage: 24844, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['双杀', '击杀', '伤害', '金币'], queue: 'solo', duration: '35:40', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 145, win: false, kda: [6, 9, 6], cs: 16, damage: 16068, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'snowball'], tags: ['击杀', '伤害率', '伤害', '参团'], queue: 'aram', duration: '22:01', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 222, win: true, kda: [11, 6, 6], cs: 266, damage: 43549, items: [1055, 3006, 6673, 3031, 3036, 6676], spells: ['flash', 'barrier'], tags: ['伤害率', '金币', '击杀', '伤害'], queue: 'normal', duration: '36:42', when: '2 天前', map: '召唤师峡谷' },
        { championId: 22, win: false, kda: [1, 5, 6], cs: 34, damage: 32183, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'snowball'], tags: ['击杀', '伤害', '双杀', '伤害率'], queue: 'aram', duration: '23:40', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 26, l: 24, kda: 3.12 },
        100: { w: 53, l: 47, kda: 3.04 },
        200: { w: 103, l: 97, kda: 2.98 },
        500: { w: 258, l: 242, kda: 2.91 },
        1000: { w: 509, l: 491, kda: 2.86 },
      },
    },
    wanyin: {
      id: 'wanyin',
      name: '晚吟',
      tag: '4471',
      level: 244,
      profile: `${A}/profiles/wanyin.png`,
      rank: { tier: 'emerald', name: '翡翠 III', lp: 20 },
      role: 'mid',
      roleLabel: '中单',
      note: '正在游戏中',
      status: 'inGame',
      champions: [103, 84, 157],
      recent: [
        { championId: 103, kda: [9, 3, 8], win: true, when: '55 分钟前' },
        { championId: 84, kda: [7, 2, 6], win: true, when: '2 小时前' },
        { championId: 157, kda: [2, 8, 4], win: false, when: '昨天 22:50' },
        { championId: 103, kda: [6, 4, 12], win: true, when: '昨天 21:12' },
      ],
      rankRecord: { solo: { tier: 'emerald', name: '翡翠 III', wins: 152, lp: 20 }, flex: { tier: 'platinum', name: '铂金 II', wins: 83, lp: 34 } },
      detail: { score: 3.91, participation: 72, damageShare: 27, goldShare: 25, csPerMin: 6.8 },
      mastery: [
        { championId: 103, level: 19, points: 193870 },
        { championId: 84, level: 19, points: 168134 },
        { championId: 157, level: 17, points: 134964 },
        { championId: 238, level: 14, points: 144934 },
      ],
      wallet: { rp: 0, blue: 129621, orange: 20747, mythic: 28 },
      collection: { championsOwned: 145, skinsOwned: 706 },
      archive: [
        { championId: 157, win: true, kda: [16, 3, 16], cs: 267, damage: 21511, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'ignite'], tags: ['五杀', '金币', '击杀', '伤害率', '控制'], queue: 'solo', duration: '30:15', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 103, win: false, kda: [3, 7, 9], cs: 224, damage: 34145, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], tags: ['金币', '参团', '控制', '伤害率'], queue: 'solo', duration: '29:22', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 84, win: true, kda: [5, 0, 15], cs: 269, damage: 31147, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], tags: ['伤害率', '伤害', '击杀', '金币'], queue: 'flex', duration: '35:48', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 157, win: true, kda: [11, 1, 9], cs: 254, damage: 24796, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], tags: ['四杀', '击杀', '伤害率', '金币', '参团'], queue: 'solo', duration: '33:57', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 103, win: false, kda: [2, 7, 10], cs: 23, damage: 30745, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'snowball'], tags: ['伤害', '击杀', '伤害率', '参团'], queue: 'aram', duration: '16:47', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 84, win: false, kda: [7, 9, 11], cs: 266, damage: 37822, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'teleport'], tags: ['击杀', '伤害率', '金币', '控制'], queue: 'normal', duration: '34:27', when: '2 天前', map: '召唤师峡谷' },
        { championId: 157, win: false, kda: [5, 9, 5], cs: 47, damage: 17215, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'snowball'], tags: ['伤害率', '击杀', '金币', '伤害'], queue: 'aram', duration: '24:13', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 27, l: 23, kda: 3.74 },
        100: { w: 54, l: 46, kda: 3.66 },
        200: { w: 108, l: 92, kda: 3.58 },
        500: { w: 272, l: 228, kda: 3.49 },
        1000: { w: 541, l: 459, kda: 3.43 },
      },
    },
    yewan: {
      id: 'yewan',
      name: '七月流火',
      tag: '1902',
      level: 176,
      profile: `${A}/profiles/yewan.png`,
      rank: { tier: 'gold', name: '黄金 I', lp: 87 },
      role: 'top',
      roleLabel: '上单',
      note: '2 小时前在线',
      status: 'offline',
      champions: [86, 62, 92],
      recent: [
        { championId: 86, kda: [5, 4, 8], win: true, when: '2 小时前' },
        { championId: 62, kda: [1, 6, 5], win: false, when: '4 小时前' },
        { championId: 92, kda: [6, 5, 7], win: true, when: '昨天 23:30' },
        { championId: 86, kda: [3, 7, 6], win: false, when: '昨天 20:55' },
      ],
      rankRecord: { solo: { tier: 'gold', name: '黄金 I', wins: 183, lp: 87 }, flex: { tier: 'gold', name: '黄金 IV', wins: 82, lp: 18 } },
      detail: { score: 2.85, participation: 63, damageShare: 23, goldShare: 23, csPerMin: 6.8 },
      mastery: [
        { championId: 86, level: 19, points: 178010 },
        { championId: 62, level: 19, points: 161382 },
        { championId: 92, level: 17, points: 120586 },
        { championId: 164, level: 14, points: 90866 },
      ],
      wallet: { rp: 500, blue: 150221, orange: 7433, mythic: 43 },
      collection: { championsOwned: 145, skinsOwned: 1339 },
      archive: [
        { championId: 86, win: true, kda: [11, 3, 5], cs: 262, damage: 17523, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], tags: ['五杀', '击杀', '承伤', '金币', '伤害'], queue: 'solo', duration: '32:01', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 62, win: false, kda: [8, 4, 7], cs: 194, damage: 22430, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'ignite'], tags: ['击杀', '控制', '金币', '伤害'], queue: 'solo', duration: '28:31', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 92, win: true, kda: [15, 5, 16], cs: 257, damage: 43801, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'teleport'], tags: ['承伤', '控制', '伤害率', '击杀'], queue: 'flex', duration: '37:11', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 86, win: true, kda: [7, 3, 5], cs: 254, damage: 36684, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'ignite'], tags: ['双杀', '伤害', '伤害率', '击杀', '金币'], queue: 'solo', duration: '36:06', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 62, win: false, kda: [6, 7, 7], cs: 52, damage: 17683, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'snowball'], tags: ['控制', '击杀', '伤害', '承伤'], queue: 'aram', duration: '22:06', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 92, win: true, kda: [13, 4, 16], cs: 258, damage: 28708, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], tags: ['控制', '伤害', '承伤', '金币'], queue: 'normal', duration: '24:40', when: '2 天前', map: '召唤师峡谷' },
        { championId: 86, win: false, kda: [1, 5, 8], cs: 35, damage: 35747, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'snowball'], tags: ['金币', '控制', '伤害', '承伤'], queue: 'aram', duration: '19:38', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 24, l: 26, kda: 2.58 },
        100: { w: 47, l: 53, kda: 2.52 },
        200: { w: 96, l: 104, kda: 2.46 },
        500: { w: 238, l: 262, kda: 2.41 },
        1000: { w: 481, l: 519, kda: 2.37 },
      },
    },
    qiyue: {
      id: 'qiyue',
      name: '鱼丸粗面',
      tag: '5510',
      level: 159,
      profile: `${A}/profiles/qiyue.png`,
      rank: { tier: 'gold', name: '黄金 II', lp: 40 },
      role: 'support',
      roleLabel: '辅助',
      note: '昨天在线',
      status: 'offline',
      champions: [89, 350, 53],
      recent: [
        { championId: 89, kda: [0, 3, 14], win: true, when: '2 小时前' },
        { championId: 53, kda: [2, 5, 16], win: true, when: '3 小时前' },
        { championId: 350, kda: [0, 6, 9], win: false, when: '昨天 22:10' },
        { championId: 89, kda: [1, 4, 12], win: true, when: '昨天 20:40' },
      ],
      rankRecord: { solo: { tier: 'gold', name: '黄金 II', wins: 201, lp: 40 }, flex: { tier: 'gold', name: '黄金 IV', wins: 40, lp: 18 } },
      detail: { score: 3.95, participation: 52, damageShare: 10, goldShare: 14, csPerMin: 1.6 },
      mastery: [
        { championId: 89, level: 19, points: 191995 },
        { championId: 350, level: 19, points: 170305 },
        { championId: 53, level: 17, points: 143755 },
        { championId: 497, level: 14, points: 101083 },
      ],
      wallet: { rp: 1300, blue: 106790, orange: 33383, mythic: 54 },
      collection: { championsOwned: 147, skinsOwned: 1060 },
      archive: [
        { championId: 350, win: false, kda: [0, 6, 10], cs: 53, damage: 7198, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], tags: ['参团', '控制', '金币', '承伤'], queue: 'solo', duration: '37:07', when: '1 小时前', map: '召唤师峡谷' },
        { championId: 53, win: false, kda: [1, 3, 12], cs: 29, damage: 15411, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'exhaust'], tags: ['金币', '伤害', '治疗', '承伤'], queue: 'solo', duration: '22:16', when: '2 小时前', map: '召唤师峡谷' },
        { championId: 89, win: true, kda: [3, 2, 10], cs: 63, damage: 16007, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'ignite'], tags: ['参团', '承伤', '治疗', '控制'], queue: 'flex', duration: '22:38', when: '4 小时前', map: '召唤师峡谷' },
        { championId: 350, win: true, kda: [2, 4, 20], cs: 35, damage: 7250, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'exhaust'], tags: ['伤害', '参团', '金币', '承伤'], queue: 'solo', duration: '35:00', when: '昨天 22:10', map: '召唤师峡谷' },
        { championId: 53, win: true, kda: [1, 4, 18], cs: 37, damage: 37510, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'snowball'], tags: ['双杀', '参团', '承伤', '伤害', '控制'], queue: 'aram', duration: '17:51', when: '昨天 20:45', map: '屠夫之桥' },
        { championId: 89, win: true, kda: [1, 6, 15], cs: 41, damage: 10026, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], tags: ['伤害', '控制', '金币', '承伤'], queue: 'normal', duration: '31:48', when: '2 天前', map: '召唤师峡谷' },
        { championId: 350, win: false, kda: [2, 5, 15], cs: 49, damage: 34306, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'snowball'], tags: ['治疗', '伤害', '控制', '承伤'], queue: 'aram', duration: '18:15', when: '3 天前', map: '嚎哭深渊' },
      ],
      stats: {
        50: { w: 25, l: 25, kda: 3.36 },
        100: { w: 51, l: 49, kda: 3.3 },
        200: { w: 99, l: 101, kda: 3.24 },
        500: { w: 246, l: 254, kda: 3.19 },
        1000: { w: 493, l: 507, kda: 3.14 },
      },
    },
  };

  const friendOrder = ['zheyue', 'wudao', 'koi', 'beidao', 'yuni', 'wanyin', 'yewan', 'qiyue'];
  const friends = friendOrder.map((id) => {
    const p = players[id];
    return {
      id,
      name: p.name,
      tag: p.tag,
      profile: p.profile,
      rank: p.rank,
      roleLabel: p.roleLabel,
      status: p.status || 'online',
      note: p.note,
    };
  });

  const blueRoster = ['beidao', 'koi', 'self', 'wudao', 'zheyue'];
  const redRoster = ['shanhai', 'mist', 'baizhou', 'xinghe', 'naifu'];
  const initialParty = ['self', 'zheyue', 'wudao'];

  // 完整 20 手 BP 顺序：6 禁 → 6 选 → 4 禁 → 4 选；self 的禁用与选择由玩家亲自完成。
  const draftOrder = [
    { side: 'blue', type: 'ban', actorId: 'koi', autoChampion: 350 },
    { side: 'red', type: 'ban', actorId: 'shanhai', autoChampion: 17 },
    { side: 'blue', type: 'ban', actorId: 'self', manual: true },
    { side: 'red', type: 'ban', actorId: 'mist', autoChampion: 157 },
    { side: 'blue', type: 'ban', actorId: 'wudao', autoChampion: 711 },
    { side: 'red', type: 'ban', actorId: 'baizhou', autoChampion: 86 },
    { side: 'blue', type: 'pick', actorId: 'beidao', autoChampion: 164 },
    { side: 'red', type: 'pick', actorId: 'shanhai', autoChampion: 92 },
    { side: 'red', type: 'pick', actorId: 'mist', autoChampion: 64 },
    { side: 'blue', type: 'pick', actorId: 'koi', autoChampion: 120 },
    { side: 'blue', type: 'pick', actorId: 'self', manual: true },
    { side: 'red', type: 'pick', actorId: 'baizhou', autoChampion: 777 },
    { side: 'red', type: 'ban', actorId: 'xinghe', autoChampion: 22 },
    { side: 'blue', type: 'ban', actorId: 'beidao', autoChampion: 51 },
    { side: 'red', type: 'ban', actorId: 'naifu', autoChampion: 53 },
    { side: 'blue', type: 'ban', actorId: 'zheyue', autoChampion: 238 },
    { side: 'red', type: 'pick', actorId: 'xinghe', autoChampion: 202 },
    { side: 'blue', type: 'pick', actorId: 'wudao', autoChampion: 145 },
    { side: 'blue', type: 'pick', actorId: 'zheyue', autoChampion: 497 },
    { side: 'red', type: 'pick', actorId: 'naifu', autoChampion: 40 },
  ];

  const draft = {
    blueRoster,
    redRoster,
    order: draftOrder,
    localPlayerId: 'self',
    localTimerSeconds: 27,
    autoTurnDelayMs: 620,
    chat: {
      seed: [
        { kind: 'system', text: '已进入 BP，我方先禁用' },
        { kind: 'ally', playerId: 'zheyue', text: '中单阿卡丽，别禁' },
      ],
      onLocalBan: [
        { kind: 'ally', playerId: 'koi', text: '我盯着对面打野，放心' },
      ],
      onLocalPick: [
        { kind: 'ally', playerId: 'beidao', text: '中单拿阿卡丽吧，我来开团' },
      ],
      onDone: [
        { kind: 'system', text: '双方阵容已锁定，即将进入对局' },
        { kind: 'ally', playerId: 'zheyue', text: '阵容可以，稳住就能赢' },
      ],
      replies: ['收到', '没问题', '好，就这么打', 'OK，稳住', '好的'],
    },
  };

  const settlement = {
    outcome: 'win',
    scoreBlue: 24,
    scoreRed: 11,
    duration: '28:14',
    playedAt: '今天 21:46',
    teamGoldBlue: 56.4,
    teamGoldRed: 49.1,
    rows: [
      { team: 'blue', playerId: 'beidao', championId: 164, kda: [5, 4, 9], cs: 218, damage: 21840, gold: 12.8, spells: ['teleport', 'flash'], items: [3078, 3047, 3067, 2031], mvp: false },
      { team: 'blue', playerId: 'koi', championId: 120, kda: [6, 3, 12], cs: 189, damage: 19760, gold: 12.1, spells: ['smite', 'flash'], items: [3047, 3067, 3078, 1028], mvp: false },
      { team: 'blue', playerId: 'self', championId: null, kda: [9, 2, 11], cs: 214, damage: 32480, gold: 14.2, spells: ['flash', 'ignite'], items: [3157, 3089, 3006, 3133], mvp: true },
      { team: 'blue', playerId: 'wudao', championId: 145, kda: [4, 1, 14], cs: 246, damage: 27310, gold: 13.6, spells: ['flash', 'barrier'], items: [6673, 3006, 6672, 3031], mvp: false },
      { team: 'blue', playerId: 'zheyue', championId: 497, kda: [0, 1, 19], cs: 38, damage: 6940, gold: 8.7, spells: ['flash', 'exhaust'], items: [2031, 3067, 3047, 1028], mvp: false },
      { team: 'red', playerId: 'shanhai', championId: 92, kda: [2, 6, 4], cs: 204, damage: 17220, gold: 11.4, spells: ['teleport', 'flash'], items: [3078, 3047, 3133, 1055], mvp: false },
      { team: 'red', playerId: 'mist', championId: 64, kda: [4, 5, 6], cs: 176, damage: 15860, gold: 10.9, spells: ['smite', 'flash'], items: [3133, 3047, 3067, 1055], mvp: false },
      { team: 'red', playerId: 'baizhou', championId: 777, kda: [3, 4, 5], cs: 231, damage: 22410, gold: 12.2, spells: ['flash', 'teleport'], items: [6672, 3006, 6670, 3031], mvp: false },
      { team: 'red', playerId: 'xinghe', championId: 202, kda: [1, 4, 3], cs: 244, damage: 18930, gold: 11.6, spells: ['flash', 'heal'], items: [6670, 3006, 3031, 3036], mvp: false },
      { team: 'red', playerId: 'naifu', championId: 40, kda: [1, 5, 7], cs: 29, damage: 7420, gold: 8.1, spells: ['flash', 'heal'], items: [2031, 3067, 1028, 1056], mvp: false },
    ],
  };

  const opggRows = [
    { championId: 1, tier: 3, winRate: 51.24, pickRate: 4.12, banRate: 1.7, counters: [84, 157] },
    { championId: 11, tier: 3, winRate: 50.64, pickRate: 6.18, banRate: 9.4, counters: [64, 62] },
    { championId: 15, tier: 3, winRate: 50.86, pickRate: 5.62, banRate: 1.0, counters: [202, 360] },
    { championId: 17, tier: 4, winRate: 49.18, pickRate: 3.26, banRate: 5.8, counters: [85, 150] },
    { championId: 22, tier: 2, winRate: 52.46, pickRate: 9.34, banRate: 3.2, counters: [236, 360] },
    { championId: 38, tier: 4, winRate: 49.86, pickRate: 2.94, banRate: 1.1, counters: [157, 238] },
    { championId: 40, tier: 2, winRate: 52.06, pickRate: 7.68, banRate: 2.1, counters: [89, 53] },
    { championId: 51, tier: 2, winRate: 52.08, pickRate: 10.68, banRate: 5.2, counters: [145, 360] },
    { championId: 53, tier: 3, winRate: 50.74, pickRate: 8.34, banRate: 6.7, counters: [89, 350] },
    { championId: 61, tier: 3, winRate: 50.92, pickRate: 5.46, banRate: 1.6, counters: [84, 238] },
    { championId: 62, tier: 2, winRate: 52.36, pickRate: 5.18, banRate: 2.6, counters: [164, 150] },
    { championId: 64, tier: 1, winRate: 52.74, pickRate: 18.26, banRate: 24.6, counters: [120, 234] },
    { championId: 69, tier: 3, winRate: 51.08, pickRate: 3.68, banRate: 1.4, counters: [84, 105] },
    { championId: 81, tier: 3, winRate: 50.32, pickRate: 7.84, banRate: 1.6, counters: [145, 222] },
    { championId: 84, tier: 1, winRate: 53.26, pickRate: 11.42, banRate: 19.8, counters: [61, 711] },
    { championId: 85, tier: 3, winRate: 50.86, pickRate: 3.94, banRate: 1.2, counters: [164, 62] },
    { championId: 86, tier: 2, winRate: 51.84, pickRate: 6.42, banRate: 1.8, counters: [92, 164] },
    { championId: 89, tier: 1, winRate: 53.36, pickRate: 13.42, banRate: 8.6, counters: [40, 350] },
    { championId: 92, tier: 1, winRate: 53.48, pickRate: 9.64, banRate: 8.9, counters: [86, 875] },
    { championId: 103, tier: 2, winRate: 52.18, pickRate: 9.86, banRate: 5.6, counters: [84, 711] },
    { championId: 105, tier: 2, winRate: 52.44, pickRate: 6.58, banRate: 7.9, counters: [61, 84] },
    { championId: 115, tier: 4, winRate: 49.42, pickRate: 2.36, banRate: 0.6, counters: [84, 238] },
    { championId: 119, tier: 4, winRate: 49.64, pickRate: 3.18, banRate: 2.8, counters: [51, 202] },
    { championId: 120, tier: 2, winRate: 51.92, pickRate: 8.12, banRate: 3.8, counters: [234, 64] },
    { championId: 145, tier: 1, winRate: 53.04, pickRate: 16.28, banRate: 13.6, counters: [51, 22] },
    { championId: 150, tier: 3, winRate: 50.42, pickRate: 4.85, banRate: 0.9, counters: [92, 86] },
    { championId: 157, tier: 1, winRate: 52.64, pickRate: 12.34, banRate: 22.7, counters: [86, 875] },
    { championId: 161, tier: 3, winRate: 50.78, pickRate: 2.86, banRate: 0.5, counters: [84, 157] },
    { championId: 164, tier: 1, winRate: 53.12, pickRate: 8.76, banRate: 12.4, counters: [86, 875] },
    { championId: 202, tier: 1, winRate: 53.58, pickRate: 14.62, banRate: 9.8, counters: [145, 222] },
    { championId: 222, tier: 2, winRate: 52.72, pickRate: 11.86, banRate: 6.4, counters: [429, 236] },
    { championId: 234, tier: 2, winRate: 51.36, pickRate: 9.45, banRate: 4.7, counters: [11, 120] },
    { championId: 236, tier: 2, winRate: 51.94, pickRate: 10.24, banRate: 4.1, counters: [22, 51] },
    { championId: 238, tier: 2, winRate: 51.78, pickRate: 6.90, banRate: 7.4, counters: [64, 517] },
    { championId: 350, tier: 2, winRate: 52.24, pickRate: 9.12, banRate: 11.8, counters: [89, 53] },
    { championId: 360, tier: 2, winRate: 52.36, pickRate: 8.48, banRate: 4.6, counters: [22, 429] },
    { championId: 412, tier: 2, winRate: 51.88, pickRate: 11.26, banRate: 3.6, counters: [89, 40] },
    { championId: 429, tier: 3, winRate: 50.92, pickRate: 4.76, banRate: 2.2, counters: [22, 51] },
    { championId: 497, tier: 1, winRate: 52.86, pickRate: 10.58, banRate: 4.9, counters: [89, 412] },
    { championId: 517, tier: 3, winRate: 50.55, pickRate: 5.30, banRate: 2.4, counters: [64, 120] },
    { championId: 518, tier: 3, winRate: 50.66, pickRate: 3.42, banRate: 0.8, counters: [84, 711] },
    { championId: 711, tier: 1, winRate: 53.62, pickRate: 8.24, banRate: 11.3, counters: [84, 157] },
    { championId: 777, tier: 2, winRate: 51.52, pickRate: 7.80, banRate: 6.2, counters: [86, 875] },
    { championId: 875, tier: 2, winRate: 51.96, pickRate: 7.32, banRate: 3.1, counters: [150, 85] },
  ];

  const opggBuilds = {
    1: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.98, pickRate: 4.12, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'electrocute' },
        { id: 'alt', name: '高胜率', winRate: 52.41, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'summonaery' },
      ],
    },
    11: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.38, pickRate: 6.18, items: [1055, 3006, 6673, 3031, 3036, 6333], spells: ['flash', 'smite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 52.05, pickRate: 2.22, items: [1055, 3047, 6672, 3031, 6333, 3053], spells: ['ghost', 'smite'], rune: 'pressattack' },
      ],
    },
    15: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.51, pickRate: 5.62, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 52.27, pickRate: 2.20, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    17: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 49.01, pickRate: 3.26, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'summonaery' },
        { id: 'alt', name: '高胜率', winRate: 50.35, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'fleetfootwork' },
      ],
    },
    22: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.29, pickRate: 9.34, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 53.75, pickRate: 3.08, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    38: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 49.78, pickRate: 2.94, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 51.15, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], rune: 'electrocute' },
      ],
    },
    40: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.71, pickRate: 7.68, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'exhaust'], rune: 'summonaery' },
        { id: 'alt', name: '高胜率', winRate: 53.11, pickRate: 2.53, items: [6617, 3158, 3504, 4005, 3222, 2055], spells: ['flash', 'heal'], rune: 'arcanecomet' },
      ],
    },
    51: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.82, pickRate: 10.68, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 53.49, pickRate: 3.20, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    53: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.66, pickRate: 8.34, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], rune: 'grasp' },
        { id: 'alt', name: '高胜率', winRate: 51.91, pickRate: 3.00, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], rune: 'guardian' },
      ],
    },
    61: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.66, pickRate: 5.46, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'arcanecomet' },
        { id: 'alt', name: '高胜率', winRate: 52.09, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'summonaery' },
      ],
    },
    62: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.19, pickRate: 5.18, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.65, pickRate: 2.20, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], rune: 'pressattack' },
      ],
    },
    64: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.75, pickRate: 18.26, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'smite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.79, pickRate: 6.03, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['ghost', 'smite'], rune: 'pressattack' },
      ],
    },
    69: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.09, pickRate: 3.68, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 52.25, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'fleetfootwork' },
      ],
    },
    81: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.06, pickRate: 7.84, items: [1055, 3047, 3078, 3004, 6694, 3036], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 51.49, pickRate: 2.35, items: [1055, 3158, 3078, 3004, 4628, 3031], spells: ['flash', 'barrier'], rune: 'conqueror' },
      ],
    },
    84: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.27, pickRate: 11.42, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 54.31, pickRate: 3.43, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], rune: 'fleetfootwork' },
      ],
    },
    85: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.51, pickRate: 3.94, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'summonaery' },
        { id: 'alt', name: '高胜率', winRate: 52.03, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'electrocute' },
      ],
    },
    86: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.58, pickRate: 6.42, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.13, pickRate: 2.31, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], rune: 'pressattack' },
      ],
    },
    89: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.37, pickRate: 13.42, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], rune: 'grasp' },
        { id: 'alt', name: '高胜率', winRate: 54.53, pickRate: 4.83, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], rune: 'guardian' },
      ],
    },
    92: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.31, pickRate: 9.64, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 54.53, pickRate: 3.47, items: [1055, 3111, 3078, 3053, 3071, 6333], spells: ['flash', 'ignite'], rune: 'pressattack' },
      ],
    },
    103: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.10, pickRate: 9.86, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'arcanecomet' },
        { id: 'alt', name: '高胜率', winRate: 53.59, pickRate: 3.25, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'electrocute' },
      ],
    },
    105: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.09, pickRate: 6.58, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], rune: 'electrocute' },
        { id: 'alt', name: '高胜率', winRate: 53.61, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], rune: 'firststrike' },
      ],
    },
    115: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 49.07, pickRate: 2.36, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'arcanecomet' },
        { id: 'alt', name: '高胜率', winRate: 50.83, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'firststrike' },
      ],
    },
    119: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 49.65, pickRate: 3.18, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'pressattack' },
        { id: 'alt', name: '高胜率', winRate: 51.05, pickRate: 2.20, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'fleetfootwork' },
      ],
    },
    120: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.57, pickRate: 8.12, items: [1055, 3047, 6692, 3071, 6333, 3053], spells: ['flash', 'smite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 52.97, pickRate: 2.44, items: [1055, 3111, 3142, 3071, 3053, 4401], spells: ['ghost', 'smite'], rune: 'pressattack' },
      ],
    },
    145: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.69, pickRate: 16.28, items: [1055, 3006, 6673, 3115, 3089, 3157], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 54.21, pickRate: 5.37, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    150: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.07, pickRate: 4.85, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 51.71, pickRate: 2.20, items: [1055, 3111, 3078, 3053, 3071, 6333], spells: ['flash', 'ignite'], rune: 'fleetfootwork' },
      ],
    },
    157: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.47, pickRate: 12.34, items: [1055, 3006, 6673, 3031, 3036, 6333], spells: ['flash', 'ignite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.81, pickRate: 4.07, items: [1055, 3047, 6672, 3031, 6333, 3053], spells: ['flash', 'teleport'], rune: 'fleetfootwork' },
      ],
    },
    161: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.52, pickRate: 2.86, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'arcanecomet' },
        { id: 'alt', name: '高胜率', winRate: 51.95, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'summonaery' },
      ],
    },
    164: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.13, pickRate: 8.76, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 54.17, pickRate: 3.15, items: [1055, 3111, 3078, 3053, 3071, 6333], spells: ['flash', 'ignite'], rune: 'pressattack' },
      ],
    },
    202: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.41, pickRate: 14.62, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'fleetfootwork' },
        { id: 'alt', name: '高胜率', winRate: 54.87, pickRate: 4.82, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'ghost'], rune: 'pressattack' },
      ],
    },
    222: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.55, pickRate: 11.86, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 54.01, pickRate: 3.56, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    234: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.37, pickRate: 9.45, items: [1055, 3047, 6692, 3071, 6333, 6694], spells: ['flash', 'smite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 52.65, pickRate: 2.83, items: [1055, 3111, 3078, 3053, 3071, 6333], spells: ['flash', 'smite'], rune: 'pressattack' },
      ],
    },
    236: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.68, pickRate: 10.24, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'pressattack' },
        { id: 'alt', name: '高胜率', winRate: 52.99, pickRate: 3.69, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'fleetfootwork' },
      ],
    },
    238: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.70, pickRate: 6.90, items: [1055, 3111, 3142, 6692, 6694, 6333], spells: ['flash', 'ignite'], rune: 'electrocute' },
        { id: 'alt', name: '高胜率', winRate: 53.07, pickRate: 2.28, items: [1055, 3158, 3142, 6694, 3071, 3053], spells: ['flash', 'teleport'], rune: 'firststrike' },
      ],
    },
    350: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.89, pickRate: 9.12, items: [4005, 3158, 3504, 6617, 3222, 2055], spells: ['flash', 'heal'], rune: 'summonaery' },
        { id: 'alt', name: '高胜率', winRate: 53.53, pickRate: 3.28, items: [6617, 3158, 3504, 4005, 3222, 2055], spells: ['exhaust', 'heal'], rune: 'arcanecomet' },
      ],
    },
    360: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.01, pickRate: 8.48, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.41, pickRate: 2.54, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'pressattack' },
      ],
    },
    412: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.71, pickRate: 11.26, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], rune: 'guardian' },
        { id: 'alt', name: '高胜率', winRate: 52.93, pickRate: 3.72, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'exhaust'], rune: 'grasp' },
      ],
    },
    429: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.93, pickRate: 4.76, items: [1055, 3006, 6672, 3031, 3036, 6676], spells: ['flash', 'heal'], rune: 'pressattack' },
        { id: 'alt', name: '高胜率', winRate: 52.09, pickRate: 2.20, items: [1055, 3047, 6673, 3031, 6333, 3036], spells: ['flash', 'barrier'], rune: 'fleetfootwork' },
      ],
    },
    497: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 52.69, pickRate: 10.58, items: [1054, 3158, 3190, 3110, 4401, 2055], spells: ['flash', 'ignite'], rune: 'guardian' },
        { id: 'alt', name: '高胜率', winRate: 54.03, pickRate: 3.81, items: [1054, 3111, 3222, 3190, 3075, 2055], spells: ['flash', 'heal'], rune: 'summonaery' },
      ],
    },
    517: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.38, pickRate: 5.30, items: [1056, 3020, 4636, 3157, 3089, 4633], spells: ['flash', 'ignite'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 51.72, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 3100, 3089], spells: ['flash', 'teleport'], rune: 'fleetfootwork' },
      ],
    },
    518: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 50.58, pickRate: 3.42, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'electrocute' },
        { id: 'alt', name: '高胜率', winRate: 51.95, pickRate: 2.20, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'arcanecomet' },
      ],
    },
    711: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 53.36, pickRate: 8.24, items: [1056, 3020, 4633, 4636, 3089, 3157], spells: ['flash', 'teleport'], rune: 'electrocute' },
        { id: 'alt', name: '高胜率', winRate: 55.03, pickRate: 2.47, items: [1056, 3020, 3802, 3157, 4628, 3165], spells: ['flash', 'ignite'], rune: 'arcanecomet' },
      ],
    },
    777: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.35, pickRate: 7.80, items: [1055, 3006, 6673, 3031, 3036, 6333], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 52.69, pickRate: 2.34, items: [1055, 3047, 6672, 3031, 6333, 3053], spells: ['flash', 'ignite'], rune: 'fleetfootwork' },
      ],
    },
    875: {
      plans: [
        { id: 'popular', name: '主流出装', winRate: 51.61, pickRate: 7.32, items: [1054, 3047, 3078, 3071, 6333, 3053], spells: ['flash', 'teleport'], rune: 'conqueror' },
        { id: 'alt', name: '高胜率', winRate: 53.37, pickRate: 2.64, items: [1054, 3111, 3067, 3078, 3075, 3053], spells: ['flash', 'ignite'], rune: 'grasp' },
      ],
    },
  };

  const runes = {
    conqueror: { name: '征服者', tree: '精密', kind: 'keystone', icon: `${A}/runes/conqueror.png` },
    pressattack: { name: '强攻', tree: '精密', kind: 'keystone', icon: `${A}/runes/pressattack.png` },
    fleetfootwork: { name: '迅捷步法', tree: '精密', kind: 'keystone', icon: `${A}/runes/fleetfootwork.png` },
    absorblife: { name: '吸收生命力', tree: '精密', kind: 'minor', icon: `${A}/runes/absorblife.png` },
    presenceofmind: { name: '气定神闲', tree: '精密', kind: 'minor', icon: `${A}/runes/presenceofmind.png` },
    legendalacrity: { name: '传说：欢欣', tree: '精密', kind: 'minor', icon: `${A}/runes/legendalacrity.png` },
    legendhaste: { name: '传说：急速', tree: '精密', kind: 'minor', icon: `${A}/runes/legendhaste.png` },
    legendbloodline: { name: '传说：血统', tree: '精密', kind: 'minor', icon: `${A}/runes/legendbloodline.png` },
    coupdegrace: { name: '致命一击', tree: '精密', kind: 'minor', icon: `${A}/runes/coupdegrace.png` },
    cutdown: { name: '砍倒', tree: '精密', kind: 'minor', icon: `${A}/runes/cutdown.png` },
    electrocute: { name: '电刑', tree: '主宰', kind: 'keystone', icon: `${A}/runes/electrocute.png` },
    darkharvest: { name: '黑暗收割', tree: '主宰', kind: 'keystone', icon: `${A}/runes/darkharvest.png` },
    cheapshot: { name: '恶意中伤', tree: '主宰', kind: 'minor', icon: `${A}/runes/cheapshot.png` },
    suddenimpact: { name: '猛然冲击', tree: '主宰', kind: 'minor', icon: `${A}/runes/suddenimpact.png` },
    eyeballcollection: { name: '眼球收集器', tree: '主宰', kind: 'minor', icon: `${A}/runes/eyeballcollection.png` },
    treasurehunter: { name: '寻宝猎人', tree: '主宰', kind: 'minor', icon: `${A}/runes/treasurehunter.png` },
    relentlesshunter: { name: '无情猎手', tree: '主宰', kind: 'minor', icon: `${A}/runes/relentlesshunter.png` },
    arcanecomet: { name: '奥术彗星', tree: '巫术', kind: 'keystone', icon: `${A}/runes/arcanecomet.png` },
    summonaery: { name: '召唤：艾黎', tree: '巫术', kind: 'keystone', icon: `${A}/runes/summonaery.png` },
    manaflowband: { name: '法力流系带', tree: '巫术', kind: 'minor', icon: `${A}/runes/manaflowband.png` },
    transcendence: { name: '超然', tree: '巫术', kind: 'minor', icon: `${A}/runes/transcendence.png` },
    scorch: { name: '焦灼', tree: '巫术', kind: 'minor', icon: `${A}/runes/scorch.png` },
    gatheringstorm: { name: '风暴聚集', tree: '巫术', kind: 'minor', icon: `${A}/runes/gatheringstorm.png` },
    absolutefocus: { name: '绝对专注', tree: '巫术', kind: 'minor', icon: `${A}/runes/absolutefocus.png` },
    grasp: { name: '不灭之握', tree: '坚决', kind: 'keystone', icon: `${A}/runes/grasp.png` },
    guardian: { name: '守护者', tree: '坚决', kind: 'keystone', icon: `${A}/runes/guardian.png` },
    demolish: { name: '爆破', tree: '坚决', kind: 'minor', icon: `${A}/runes/demolish.png` },
    secondwind: { name: '复苏之风', tree: '坚决', kind: 'minor', icon: `${A}/runes/secondwind.png` },
    boneplating: { name: '骸骨镀层', tree: '坚决', kind: 'minor', icon: `${A}/runes/boneplating.png` },
    overgrowth: { name: '过度生长', tree: '坚决', kind: 'minor', icon: `${A}/runes/overgrowth.png` },
    revitalize: { name: '复苏', tree: '坚决', kind: 'minor', icon: `${A}/runes/revitalize.png` },
    conditioning: { name: '调节', tree: '坚决', kind: 'minor', icon: `${A}/runes/conditioning.png` },
    firststrike: { name: '先攻', tree: '启迪', kind: 'keystone', icon: `${A}/runes/firststrike.png` },
    magicalfootwear: { name: '神奇之鞋', tree: '启迪', kind: 'minor', icon: `${A}/runes/magicalfootwear.png` },
    biscuitdelivery: { name: '饼干配送', tree: '启迪', kind: 'minor', icon: `${A}/runes/biscuitdelivery.png` },
    cosmicinsight: { name: '星界洞悉', tree: '启迪', kind: 'minor', icon: `${A}/runes/cosmicinsight.png` },
    hextechflashtraption: { name: '海克斯闪现', tree: '启迪', kind: 'minor', icon: `${A}/runes/hextechflashtraption.png` },
    shard_adaptive: { name: '自适应之力', tree: '属性碎片', kind: 'shard', icon: `${A}/runes/shard_adaptive.png` },
    shard_haste: { name: '技能急速', tree: '属性碎片', kind: 'shard', icon: `${A}/runes/shard_haste.png` },
    shard_health: { name: '成长生命值', tree: '属性碎片', kind: 'shard', icon: `${A}/runes/shard_health.png` },
  };

  const runeTreeIcons = {
    '精密': `${A}/runes/tree_precision.png`,
    '主宰': `${A}/runes/tree_domination.png`,
    '巫术': `${A}/runes/tree_sorcery.png`,
    '坚决': `${A}/runes/tree_resolve.png`,
    '启迪': `${A}/runes/tree_whimsy.png`,
  };

  const itemNames = {
    1001: '速度之靴',
    1028: '红水晶',
    1031: '锁子甲',
    1054: '多兰之盾',
    1055: '多兰之刃',
    1056: '多兰之戒',
    2003: '生命药水',
    2031: '复用型药水',
    2033: '腐败药水',
    2055: '控制守卫',
    3004: '魔切',
    3006: '狂战士胫甲',
    3009: '轻灵之靴',
    3020: '法师之靴',
    3031: '无尽之刃',
    3036: '多米尼克领主的致意',
    3047: '铁板靴',
    3053: '斯特拉克的挑战护手',
    3067: '净蚀',
    3068: '日炎圣盾',
    3071: '黑色切割者',
    3075: '荆棘之甲',
    3078: '三相之力',
    3089: '灭世者的死亡之帽',
    3100: '巫妖之祸',
    3110: '冰霜之心',
    3111: '水银之靴',
    3115: '纳什之牙',
    3116: '瑞莱的冰晶节杖',
    3133: '考尔菲德的战锤',
    3142: '幽梦之灵',
    3157: '中娅沙漏',
    3158: '明朗之靴',
    3165: '莫雷洛秘典',
    3190: '钢铁烈阳之匣',
    3222: '米凯尔的祝福',
    3504: '炽热香炉',
    3802: '遗失的章节',
    4005: '帝国指令',
    4401: '自然之力',
    4628: '视界专注',
    4633: '卢登的伙伴',
    4636: '影焰',
    6333: '死亡之舞',
    6617: '月石再生器',
    6665: '冰脉护手',
    6670: '正午箭袋',
    6672: '海妖杀手',
    6673: '不朽盾弓',
    6676: '收集者',
    6692: '星蚀',
    6694: '赛瑞尔达的怨恨',
  };

  const opggChampionPages = {
    1: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 54.45, winRate: 51.5, games: 19 }, { spells: ['flash', 'teleport'], pickRate: 18.71, winRate: 52.3, games: 7 }, { spells: ['flash', 'barrier'], pickRate: 3.86, winRate: 51.92, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 55.83, winRate: 50.25, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 16.36, winRate: 53.04, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6.24, winRate: 50.33, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'electrocute', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 13.97, winRate: 49.06, games: 101 },
          { keystone: 'summonaery', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.2, winRate: 51.7, games: 20 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['absolutefocus', 'manaflowband'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.56, winRate: 49.8, games: 14 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.74, winRate: 51.33, games: 135 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.83, winRate: 51.06, games: 73 },
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.2, winRate: 53.29, games: 26 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.74, winRate: 51.16, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 17.26, winRate: 49.61, games: 4 },
      ],
      augments: [{ name: '魔法飞弹', pickRate: 23.7, winRate: 51.62, games: 21 }, { name: '终极刷新', pickRate: 19.16, winRate: 51.45, games: 17 }, { name: '狂徒豪气', pickRate: 10.3, winRate: 50.56, games: 9 }],
    },
    11: {
      spells: { ranked: [{ spells: ['flash', 'smite'], pickRate: 57.93, winRate: 50.3, games: 20 }, { spells: ['ghost', 'smite'], pickRate: 19.61, winRate: 51.53, games: 7 }, { spells: ['flash', 'ignite'], pickRate: 4.97, winRate: 51, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 57.62, winRate: 52.32, games: 24 }, { spells: ['snowball', 'clarity'], pickRate: 12.71, winRate: 52.38, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 3.01, winRate: 52.68, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.15, winRate: 50.12, games: 91 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.27, winRate: 48.96, games: 38 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.06, winRate: 49.41, games: 12 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 16.73, winRate: 53.43, games: 104 },
          { keystone: 'darkharvest', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.04, winRate: 51.81, games: 62 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.53, winRate: 53.45, games: 40 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.23, winRate: 50.23, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 10.77, winRate: 50.34, games: 3 },
      ],
      augments: [{ name: '急救用具', pickRate: 28.15, winRate: 50.91, games: 25 }, { name: '秘术冲拳', pickRate: 21.42, winRate: 50.41, games: 19 }, { name: '全心为你', pickRate: 6.52, winRate: 49.69, games: 6 }],
    },
    15: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 54.15, winRate: 52, games: 19 }, { spells: ['flash', 'barrier'], pickRate: 18.9, winRate: 51.16, games: 7 }, { spells: ['flash', 'ghost'], pickRate: 3.01, winRate: 50.68, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 58.63, winRate: 51.41, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 16.39, winRate: 50.97, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6.43, winRate: 51.73, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.59, winRate: 52.42, games: 61 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.1, winRate: 51.62, games: 21 },
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.05, winRate: 51.36, games: 14 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 27.25, winRate: 51.77, games: 169 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 8.41, winRate: 51.44, games: 52 },
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.25, winRate: 52.81, games: 33 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.05, winRate: 51.36, games: 19 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 18.95, winRate: 50.06, games: 5 },
      ],
      augments: [{ name: '终极刷新', pickRate: 35.33, winRate: 52.28, games: 32 }, { name: '狂徒豪气', pickRate: 17.79, winRate: 53.67, games: 16 }, { name: '魔法飞弹', pickRate: 6.2, winRate: 51.29, games: 6 }],
    },
    17: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 58.69, winRate: 47.07, games: 21 }, { spells: ['flash', 'ignite'], pickRate: 14.85, winRate: 49.05, games: 5 }, { spells: ['flash', 'ghost'], pickRate: 4.13, winRate: 48.13, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 60.35, winRate: 51.46, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 13.86, winRate: 51.67, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 5.6, winRate: 48.59, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.67, winRate: 46.99, games: 65 },
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.43, winRate: 47.62, games: 25 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.47, winRate: 47.49, games: 15 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.38, winRate: 52.75, games: 145 },
          { keystone: 'grasp', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.11, winRate: 51.12, games: 69 },
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.52, winRate: 51.21, games: 22 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.19, winRate: 49.49, games: 19 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 18.81, winRate: 49.5, games: 5 },
      ],
      augments: [{ name: '狂徒豪气', pickRate: 31.47, winRate: 48.47, games: 28 }, { name: '魔法飞弹', pickRate: 20.21, winRate: 49.94, games: 18 }, { name: '终极刷新', pickRate: 6.71, winRate: 51.37, games: 6 }],
    },
    22: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 54.76, winRate: 53.21, games: 19 }, { spells: ['flash', 'barrier'], pickRate: 17.96, winRate: 52.7, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 4.18, winRate: 50.36, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 51.57, winRate: 54.9, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 18.29, winRate: 50.77, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 6.31, winRate: 54.82, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.06, winRate: 50.63, games: 59 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.04, winRate: 52.04, games: 26 },
          { keystone: 'conqueror', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.16, winRate: 50.99, games: 8 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 26.37, winRate: 51.9, games: 163 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 12.02, winRate: 53.81, games: 75 },
          { keystone: 'conqueror', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.23, winRate: 53.42, games: 26 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 80.84, winRate: 53.85, games: 19 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 19.16, winRate: 51.45, games: 5 },
      ],
      augments: [{ name: '秘术冲拳', pickRate: 33.47, winRate: 53.04, games: 30 }, { name: '全心为你', pickRate: 18.38, winRate: 54.93, games: 17 }, { name: '急救用具', pickRate: 9.3, winRate: 53.57, games: 8 }],
    },
    38: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 60.67, winRate: 48.77, games: 21 }, { spells: ['flash', 'teleport'], pickRate: 12.52, winRate: 49.53, games: 4 }, { spells: ['flash', 'barrier'], pickRate: 4.99, winRate: 49.02, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 54.47, winRate: 51.5, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 14.16, winRate: 48.13, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 3.7, winRate: 50.67, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.15, winRate: 48.2, games: 49 },
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.07, winRate: 51.23, games: 33 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.28, winRate: 50.08, games: 9 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 27.15, winRate: 49.11, games: 168 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 7.74, winRate: 52.06, games: 48 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.71, winRate: 52.13, games: 35 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.71, winRate: 49.27, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 17.29, winRate: 50.23, games: 4 },
      ],
      augments: [{ name: '战争交响乐', pickRate: 33.06, winRate: 52.56, games: 30 }, { name: '穿针引线', pickRate: 13.06, winRate: 52.3, games: 12 }, { name: '尤里卡', pickRate: 5.33, winRate: 51.41, games: 5 }],
    },
    40: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 62.78, winRate: 52.98, games: 22 }, { spells: ['flash', 'exhaust'], pickRate: 15.41, winRate: 50.5, games: 5 }, { spells: ['flash', 'heal'], pickRate: 2.83, winRate: 53, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 60.19, winRate: 50.32, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 16.99, winRate: 50.61, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 3.75, winRate: 53.13, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'summonaery', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.97, winRate: 50.93, games: 73 },
          { keystone: 'arcanecomet', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.44, winRate: 53.25, games: 25 },
          { keystone: 'guardian', primary: ['boneplating', 'overgrowth', 'revitalize'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.99, winRate: 53.55, games: 10 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '精密', secondary: ['coupdegrace', 'cutdown'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 25.91, winRate: 54.97, games: 161 },
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.3, winRate: 52.06, games: 64 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.42, winRate: 53.33, games: 34 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 80.34, winRate: 52.42, games: 19 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 19.66, winRate: 50.47, games: 5 },
      ],
      augments: [{ name: '穿针引线', pickRate: 35.82, winRate: 51.74, games: 32 }, { name: '尤里卡', pickRate: 20.31, winRate: 51.68, games: 18 }, { name: '战争交响乐', pickRate: 7.74, winRate: 53.73, games: 7 }],
    },
    51: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 61.27, winRate: 53.04, games: 21 }, { spells: ['flash', 'barrier'], pickRate: 12.42, winRate: 52.33, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 4.71, winRate: 52.74, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 61.06, winRate: 52.13, games: 26 }, { spells: ['snowball', 'clarity'], pickRate: 16.45, winRate: 50.53, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6.2, winRate: 50.55, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.91, winRate: 52.93, games: 82 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.45, winRate: 52.72, games: 37 },
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.57, winRate: 52.56, games: 13 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 18.55, winRate: 54.09, games: 115 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.04, winRate: 51.86, games: 56 },
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.45, winRate: 53.3, games: 28 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.32, winRate: 52.14, games: 20 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 17.68, winRate: 51.64, games: 4 },
      ],
      augments: [{ name: '歌利亚巨人', pickRate: 27.29, winRate: 51.94, games: 25 }, { name: '循环往复', pickRate: 20.84, winRate: 53.43, games: 19 }, { name: '接二连三', pickRate: 7.55, winRate: 52.15, games: 7 }],
    },
    53: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 62.22, winRate: 49.79, games: 22 }, { spells: ['flash', 'exhaust'], pickRate: 18.73, winRate: 49.76, games: 7 }, { spells: ['flash', 'heal'], pickRate: 3.61, winRate: 48.41, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 63.3, winRate: 53.51, games: 27 }, { spells: ['snowball', 'clarity'], pickRate: 11.68, winRate: 53.81, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 4.33, winRate: 50.14, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'grasp', primary: ['secondwind', 'boneplating', 'overgrowth'], secondaryTree: '启迪', secondary: ['cosmicinsight', 'hextechflashtraption'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.69, winRate: 51.32, games: 66 },
          { keystone: 'guardian', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.36, winRate: 51.29, games: 33 },
          { keystone: 'conqueror', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.14, winRate: 51.7, games: 13 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['boneplating', 'overgrowth', 'revitalize'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.79, winRate: 50.86, games: 135 },
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.91, winRate: 51.34, games: 68 },
          { keystone: 'grasp', primary: ['demolish', 'secondwind', 'boneplating'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.33, winRate: 51.84, games: 33 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 87.04, winRate: 51.61, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 12.96, winRate: 50.02, games: 3 },
      ],
      augments: [{ name: '循环往复', pickRate: 30.81, winRate: 51.9, games: 28 }, { name: '接二连三', pickRate: 13.6, winRate: 51.98, games: 12 }, { name: '歌利亚巨人', pickRate: 9.15, winRate: 50.12, games: 8 }],
    },
    61: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 57.75, winRate: 49.47, games: 20 }, { spells: ['flash', 'teleport'], pickRate: 11.29, winRate: 48.52, games: 4 }, { spells: ['flash', 'barrier'], pickRate: 3.87, winRate: 51.28, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 58.34, winRate: 49.13, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 18.32, winRate: 51.44, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 3.66, winRate: 53.65, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'arcanecomet', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.92, winRate: 51.85, games: 63 },
          { keystone: 'summonaery', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.7, winRate: 49, games: 50 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.22, winRate: 50.2, games: 14 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 27.01, winRate: 52.77, games: 167 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.25, winRate: 52.22, games: 70 },
          { keystone: 'arcanecomet', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.64, winRate: 50.74, games: 35 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.72, winRate: 51.3, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 18.28, winRate: 50.15, games: 4 },
      ],
      augments: [{ name: '穿针引线', pickRate: 22.56, winRate: 51.58, games: 20 }, { name: '尤里卡', pickRate: 12.59, winRate: 49.88, games: 11 }, { name: '战争交响乐', pickRate: 9.64, winRate: 50.26, games: 9 }],
    },
    62: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 61.63, winRate: 51.12, games: 22 }, { spells: ['flash', 'ignite'], pickRate: 15.74, winRate: 50.57, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 4.33, winRate: 52.42, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 63.27, winRate: 54.14, games: 27 }, { spells: ['snowball', 'clarity'], pickRate: 15.03, winRate: 54.08, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 6.31, winRate: 54.74, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.24, winRate: 51.49, games: 52 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.7, winRate: 53.23, games: 34 },
          { keystone: 'fleetfootwork', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.06, winRate: 52.13, games: 13 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 25.82, winRate: 53.84, games: 160 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 8.7, winRate: 55.47, games: 54 },
          { keystone: 'fleetfootwork', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.1, winRate: 55.08, games: 32 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 83.73, winRate: 53.82, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 16.27, winRate: 52.38, games: 4 },
      ],
      augments: [{ name: '循环往复', pickRate: 26.34, winRate: 51.16, games: 24 }, { name: '接二连三', pickRate: 14.73, winRate: 53.5, games: 13 }, { name: '歌利亚巨人', pickRate: 8.52, winRate: 55.53, games: 8 }],
    },
    64: {
      spells: { ranked: [{ spells: ['flash', 'smite'], pickRate: 67.51, winRate: 51.59, games: 24 }, { spells: ['ghost', 'smite'], pickRate: 15.07, winRate: 51.83, games: 5 }, { spells: ['flash', 'ignite'], pickRate: 5.01, winRate: 52.93, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 55.09, winRate: 52.33, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 15.77, winRate: 52.47, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 5.58, winRate: 53.71, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 14.19, winRate: 52.48, games: 94 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.08, winRate: 52.92, games: 31 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.56, winRate: 53.92, games: 9 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 19.15, winRate: 55.01, games: 119 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '精密', secondary: ['presenceofmind', 'legendalacrity'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.99, winRate: 52.74, games: 68 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.47, winRate: 54.97, games: 28 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 88.78, winRate: 53, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 11.22, winRate: 52.66, games: 3 },
      ],
      augments: [{ name: '接二连三', pickRate: 35.89, winRate: 53.85, games: 32 }, { name: '歌利亚巨人', pickRate: 16.66, winRate: 52.35, games: 15 }, { name: '循环往复', pickRate: 10.99, winRate: 55.67, games: 10 }],
    },
    69: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 62.03, winRate: 49.18, games: 22 }, { spells: ['flash', 'teleport'], pickRate: 12.45, winRate: 48.69, games: 4 }, { spells: ['flash', 'barrier'], pickRate: 4.91, winRate: 49.5, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 62.02, winRate: 50.89, games: 26 }, { spells: ['snowball', 'clarity'], pickRate: 11.81, winRate: 53.33, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 5.93, winRate: 54.03, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.1, winRate: 50.15, games: 66 },
          { keystone: 'fleetfootwork', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.42, winRate: 51.65, games: 31 },
          { keystone: 'pressattack', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.36, winRate: 48.9, games: 13 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 27.58, winRate: 54.17, games: 171 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['cutdown', 'absorblife'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.29, winRate: 52.2, games: 70 },
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.49, winRate: 50.99, games: 40 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.69, winRate: 51.3, games: 22 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 10.31, winRate: 50.48, games: 2 },
      ],
      augments: [{ name: '珠光护手', pickRate: 33.04, winRate: 53.28, games: 30 }, { name: '量子计算', pickRate: 14.31, winRate: 52.85, games: 13 }, { name: '坚韧', pickRate: 10.95, winRate: 52.01, games: 10 }],
    },
    81: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 58.01, winRate: 48.22, games: 20 }, { spells: ['flash', 'barrier'], pickRate: 12.59, winRate: 51.13, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 5.22, winRate: 50.8, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 53.72, winRate: 52.4, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 18.72, winRate: 48.6, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 6.69, winRate: 51.65, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.62, winRate: 50.5, games: 76 },
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.98, winRate: 50.27, games: 29 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.14, winRate: 49.4, games: 14 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.95, winRate: 52.13, games: 148 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.74, winRate: 51.63, games: 73 },
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.94, winRate: 51.78, games: 37 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 88.38, winRate: 50.63, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 11.62, winRate: 49.39, games: 3 },
      ],
      augments: [{ name: '珠光护手', pickRate: 36.65, winRate: 53.21, games: 33 }, { name: '量子计算', pickRate: 14.95, winRate: 49.27, games: 13 }, { name: '坚韧', pickRate: 6.1, winRate: 52.42, games: 5 }],
    },
    84: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 62.62, winRate: 52.6, games: 22 }, { spells: ['flash', 'teleport'], pickRate: 14.56, winRate: 51.59, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 2.97, winRate: 50.8, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 58.68, winRate: 55.37, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 16.47, winRate: 52.3, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 5.33, winRate: 54.53, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 14.95, winRate: 53.54, games: 97 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.01, winRate: 52.6, games: 35 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.22, winRate: 52.64, games: 6 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 26.63, winRate: 53.58, games: 165 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.57, winRate: 55.01, games: 66 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.49, winRate: 54.02, games: 28 },
        ],
      },
      skills: [
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 86.66, winRate: 53.05, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 13.34, winRate: 52.71, games: 3 },
      ],
      augments: [{ name: '终极刷新', pickRate: 31.27, winRate: 54.9, games: 28 }, { name: '狂徒豪气', pickRate: 17.19, winRate: 54.99, games: 15 }, { name: '魔法飞弹', pickRate: 8.64, winRate: 54.87, games: 8 }],
    },
    85: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 65.69, winRate: 52.08, games: 23 }, { spells: ['flash', 'teleport'], pickRate: 17.33, winRate: 49.63, games: 6 }, { spells: ['flash', 'barrier'], pickRate: 4.12, winRate: 51.88, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 53.86, winRate: 52.95, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 16.05, winRate: 51.92, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 4.71, winRate: 52.25, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 8.7, winRate: 50.08, games: 52 },
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.34, winRate: 51.45, games: 33 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.38, winRate: 52.45, games: 6 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['presenceofmind', 'legendalacrity'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.78, winRate: 54.41, games: 147 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.9, winRate: 53.86, games: 74 },
          { keystone: 'arcanecomet', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.79, winRate: 53.09, games: 42 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.04, winRate: 50.27, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 10.96, winRate: 49.36, games: 3 },
      ],
      augments: [{ name: '坚韧', pickRate: 25.2, winRate: 52.79, games: 23 }, { name: '珠光护手', pickRate: 21.21, winRate: 52.58, games: 19 }, { name: '量子计算', pickRate: 8.87, winRate: 53.78, games: 8 }],
    },
    86: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 67.63, winRate: 51.03, games: 24 }, { spells: ['flash', 'ignite'], pickRate: 11.91, winRate: 53.08, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 3, winRate: 50.33, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 53.23, winRate: 50.51, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 11.99, winRate: 53.99, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 3.08, winRate: 50.71, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.3, winRate: 49.85, games: 60 },
          { keystone: 'pressattack', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.09, winRate: 51.67, games: 22 },
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.14, winRate: 52.43, games: 11 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 24.89, winRate: 51.36, games: 154 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.13, winRate: 53.47, games: 63 },
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.47, winRate: 53.18, games: 28 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 85.81, winRate: 51.99, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 14.19, winRate: 50.11, games: 3 },
      ],
      augments: [{ name: '急救用具', pickRate: 33.25, winRate: 52.44, games: 30 }, { name: '秘术冲拳', pickRate: 13.02, winRate: 54.49, games: 12 }, { name: '全心为你', pickRate: 7.36, winRate: 51.14, games: 7 }],
    },
    89: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 65.1, winRate: 52.24, games: 23 }, { spells: ['flash', 'exhaust'], pickRate: 19.81, winRate: 51.04, games: 7 }, { spells: ['flash', 'heal'], pickRate: 2.67, winRate: 54.68, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.28, winRate: 51.98, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 14.34, winRate: 53.83, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 3.41, winRate: 53.31, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'grasp', primary: ['revitalize', 'conditioning', 'demolish'], secondaryTree: '精密', secondary: ['legendalacrity', 'legendhaste'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 13.67, winRate: 52.53, games: 93 },
          { keystone: 'guardian', primary: ['demolish', 'secondwind', 'boneplating'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.93, winRate: 52.35, games: 31 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.64, winRate: 53.51, games: 11 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '精密', secondary: ['cutdown', 'absorblife'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 27.22, winRate: 53.38, games: 169 },
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 8.54, winRate: 53.17, games: 53 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '精密', secondary: ['presenceofmind', 'legendalacrity'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.94, winRate: 55.92, games: 24 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 85.41, winRate: 52.88, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 14.59, winRate: 51.95, games: 4 },
      ],
      augments: [{ name: '量子计算', pickRate: 24.16, winRate: 53.93, games: 22 }, { name: '坚韧', pickRate: 19.15, winRate: 55.48, games: 17 }, { name: '珠光护手', pickRate: 9.15, winRate: 55.83, games: 8 }],
    },
    92: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 59.52, winRate: 52.8, games: 21 }, { spells: ['flash', 'ignite'], pickRate: 11.01, winRate: 52.28, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 5.24, winRate: 54.86, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 49.69, winRate: 54.86, games: 21 }, { spells: ['snowball', 'clarity'], pickRate: 12.92, winRate: 52.55, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 4.87, winRate: 56.15, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.27, winRate: 54.76, games: 68 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.79, winRate: 54.9, games: 28 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.79, winRate: 53.97, games: 14 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 19.59, winRate: 55.74, games: 121 },
          { keystone: 'grasp', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.82, winRate: 54.26, games: 67 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.05, winRate: 54.46, games: 31 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 83.36, winRate: 54.22, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 16.64, winRate: 52.36, games: 4 },
      ],
      augments: [{ name: '狂徒豪气', pickRate: 37.03, winRate: 55.3, games: 33 }, { name: '魔法飞弹', pickRate: 18.19, winRate: 56.58, games: 16 }, { name: '终极刷新', pickRate: 8.89, winRate: 54.47, games: 8 }],
    },
    103: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 63.18, winRate: 52.88, games: 22 }, { spells: ['flash', 'teleport'], pickRate: 15.3, winRate: 50.82, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 2.22, winRate: 49.67, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 55.62, winRate: 51.65, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 14.6, winRate: 55.34, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 6.13, winRate: 53.81, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.71, winRate: 51.67, games: 65 },
          { keystone: 'electrocute', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '巫术', secondary: ['manaflowband', 'transcendence'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.87, winRate: 52.34, games: 24 },
          { keystone: 'summonaery', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.92, winRate: 51.58, games: 11 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 25.31, winRate: 51.82, games: 157 },
          { keystone: 'darkharvest', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 12.7, winRate: 53.9, games: 79 },
          { keystone: 'arcanecomet', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.6, winRate: 55.26, games: 22 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 80.2, winRate: 51.92, games: 19 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 19.8, winRate: 52.04, games: 5 },
      ],
      augments: [{ name: '坚韧', pickRate: 24.52, winRate: 54.57, games: 22 }, { name: '珠光护手', pickRate: 16.59, winRate: 54.51, games: 15 }, { name: '量子计算', pickRate: 7.62, winRate: 54.15, games: 7 }],
    },
    105: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 54.91, winRate: 50.76, games: 19 }, { spells: ['flash', 'teleport'], pickRate: 17.8, winRate: 53.73, games: 6 }, { spells: ['flash', 'barrier'], pickRate: 4.98, winRate: 51.02, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 57.95, winRate: 51.7, games: 24 }, { spells: ['snowball', 'clarity'], pickRate: 16.38, winRate: 53.83, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6.3, winRate: 51.77, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['manaflowband', 'transcendence'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 13.03, winRate: 52.43, games: 96 },
          { keystone: 'firststrike', primary: ['hextechflashtraption', 'magicalfootwear', 'biscuitdelivery'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.99, winRate: 50.3, games: 28 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.59, winRate: 51.1, games: 12 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 19.41, winRate: 55.44, games: 120 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.66, winRate: 55.81, games: 60 },
          { keystone: 'arcanecomet', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.62, winRate: 52.42, games: 22 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.5, winRate: 53.48, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 17.5, winRate: 51.72, games: 4 },
      ],
      augments: [{ name: '珠光护手', pickRate: 34.85, winRate: 54.14, games: 31 }, { name: '量子计算', pickRate: 12.46, winRate: 55.08, games: 11 }, { name: '坚韧', pickRate: 7.58, winRate: 54.64, games: 7 }],
    },
    115: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 60.55, winRate: 49.16, games: 21 }, { spells: ['flash', 'teleport'], pickRate: 15.61, winRate: 50.44, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 2.82, winRate: 46.99, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 63.25, winRate: 47.82, games: 27 }, { spells: ['snowball', 'clarity'], pickRate: 18.43, winRate: 49.07, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 4.86, winRate: 48.25, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'arcanecomet', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.5, winRate: 48.15, games: 83 },
          { keystone: 'firststrike', primary: ['cosmicinsight', 'hextechflashtraption', 'magicalfootwear'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.35, winRate: 49.53, games: 37 },
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.57, winRate: 47.34, games: 9 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 16.46, winRate: 52.85, games: 102 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['absolutefocus', 'manaflowband'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 8.46, winRate: 49.66, games: 52 },
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.07, winRate: 48.94, games: 38 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 85.79, winRate: 50.2, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 14.21, winRate: 48.09, games: 3 },
      ],
      augments: [{ name: '穿针引线', pickRate: 30.73, winRate: 49.61, games: 28 }, { name: '尤里卡', pickRate: 21.18, winRate: 48.68, games: 19 }, { name: '战争交响乐', pickRate: 7.81, winRate: 52.26, games: 7 }],
    },
    119: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 64.06, winRate: 47.79, games: 22 }, { spells: ['flash', 'barrier'], pickRate: 18.03, winRate: 49.92, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 4.49, winRate: 50.78, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 51.07, winRate: 50.17, games: 21 }, { spells: ['snowball', 'clarity'], pickRate: 16.95, winRate: 48.67, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 3.83, winRate: 50.93, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'pressattack', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.76, winRate: 47.62, games: 58 },
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.83, winRate: 49.53, games: 33 },
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.4, winRate: 48.97, games: 8 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 20.77, winRate: 49.27, games: 129 },
          { keystone: 'pressattack', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.42, winRate: 52.84, games: 71 },
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.64, winRate: 51.5, games: 41 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 80.48, winRate: 50.53, games: 19 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 19.52, winRate: 49.44, games: 5 },
      ],
      augments: [{ name: '量子计算', pickRate: 37.87, winRate: 49.8, games: 34 }, { name: '坚韧', pickRate: 20.26, winRate: 51.34, games: 18 }, { name: '珠光护手', pickRate: 9.93, winRate: 50.27, games: 9 }],
    },
    120: {
      spells: { ranked: [{ spells: ['flash', 'smite'], pickRate: 58.81, winRate: 52.21, games: 21 }, { spells: ['ghost', 'smite'], pickRate: 14.86, winRate: 50.72, games: 5 }, { spells: ['flash', 'ignite'], pickRate: 2.4, winRate: 51.1, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.08, winRate: 50.79, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 16.59, winRate: 50.54, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6.35, winRate: 50.99, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 15.03, winRate: 52.96, games: 116 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.65, winRate: 52.67, games: 25 },
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.25, winRate: 50.22, games: 9 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 17.08, winRate: 55.5, games: 106 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.5, winRate: 54.16, games: 65 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.64, winRate: 51.55, games: 29 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.43, winRate: 51.85, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 18.57, winRate: 51.24, games: 4 },
      ],
      augments: [{ name: '全心为你', pickRate: 23.28, winRate: 55.01, games: 21 }, { name: '急救用具', pickRate: 20.97, winRate: 53.13, games: 19 }, { name: '秘术冲拳', pickRate: 8.51, winRate: 51.24, games: 8 }],
    },
    145: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 62.3, winRate: 53.98, games: 22 }, { spells: ['flash', 'barrier'], pickRate: 14.36, winRate: 51.38, games: 5 }, { spells: ['flash', 'ghost'], pickRate: 3.5, winRate: 53.42, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 53.41, winRate: 51.4, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 16.62, winRate: 55.75, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 3.5, winRate: 51.29, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 14.46, winRate: 50.86, games: 76 },
          { keystone: 'pressattack', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.18, winRate: 52.83, games: 23 },
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.01, winRate: 54.36, games: 10 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 26.4, winRate: 54.08, games: 164 },
          { keystone: 'pressattack', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.26, winRate: 54.76, games: 57 },
          { keystone: 'conqueror', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.3, winRate: 56.59, games: 39 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 87.46, winRate: 53.09, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 12.54, winRate: 51.52, games: 3 },
      ],
      augments: [{ name: '接二连三', pickRate: 26.34, winRate: 55.88, games: 24 }, { name: '歌利亚巨人', pickRate: 20.02, winRate: 56.22, games: 18 }, { name: '循环往复', pickRate: 6.37, winRate: 52.78, games: 6 }],
    },
    150: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 60.65, winRate: 49.11, games: 21 }, { spells: ['flash', 'ignite'], pickRate: 18.51, winRate: 51.5, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 3.56, winRate: 51.01, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 60.65, winRate: 52.7, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 18.59, winRate: 53.21, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 4.84, winRate: 50.09, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 14.32, winRate: 51.9, games: 107 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.31, winRate: 51.21, games: 29 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.26, winRate: 51.44, games: 7 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 17.34, winRate: 51.87, games: 108 },
          { keystone: 'grasp', primary: ['revitalize', 'conditioning', 'demolish'], secondaryTree: '精密', secondary: ['coupdegrace', 'cutdown'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 7.35, winRate: 53.46, games: 46 },
          { keystone: 'fleetfootwork', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.11, winRate: 52.5, games: 38 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 86.48, winRate: 50.29, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 13.52, winRate: 50.17, games: 3 },
      ],
      augments: [{ name: '珠光护手', pickRate: 33.48, winRate: 51.08, games: 30 }, { name: '量子计算', pickRate: 15.37, winRate: 52.27, games: 14 }, { name: '坚韧', pickRate: 8.27, winRate: 52.11, games: 7 }],
    },
    157: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 55.27, winRate: 52.4, games: 19 }, { spells: ['flash', 'teleport'], pickRate: 16.95, winRate: 50.42, games: 6 }, { spells: ['flash', 'barrier'], pickRate: 3.2, winRate: 52.54, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 59.01, winRate: 52.15, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 13.4, winRate: 52.67, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 6.16, winRate: 55.34, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.3, winRate: 53.68, games: 71 },
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.63, winRate: 52.1, games: 46 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.17, winRate: 53.7, games: 6 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 18.31, winRate: 52.14, games: 114 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11, winRate: 53.01, games: 68 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.18, winRate: 55.27, games: 20 },
        ],
      },
      skills: [
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 86.61, winRate: 52.31, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 13.39, winRate: 51.07, games: 3 },
      ],
      augments: [{ name: '坚韧', pickRate: 36.73, winRate: 55.89, games: 33 }, { name: '珠光护手', pickRate: 17.19, winRate: 52.57, games: 15 }, { name: '量子计算', pickRate: 9.28, winRate: 53.05, games: 8 }],
    },
    161: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 59.89, winRate: 52.09, games: 21 }, { spells: ['flash', 'teleport'], pickRate: 15.31, winRate: 50.94, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 4.89, winRate: 51.49, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.37, winRate: 50.2, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 15.17, winRate: 50.93, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 5.6, winRate: 51.81, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'arcanecomet', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.16, winRate: 50.69, games: 50 },
          { keystone: 'summonaery', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.31, winRate: 51.77, games: 23 },
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.12, winRate: 48.78, games: 6 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['legendalacrity', 'legendhaste'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 19.28, winRate: 51.42, games: 120 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 12.94, winRate: 50.27, games: 80 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.34, winRate: 53.37, games: 33 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 88.77, winRate: 52.28, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 11.23, winRate: 49.63, games: 3 },
      ],
      augments: [{ name: '循环往复', pickRate: 33.4, winRate: 49.91, games: 30 }, { name: '接二连三', pickRate: 20.64, winRate: 52.64, games: 19 }, { name: '歌利亚巨人', pickRate: 6.5, winRate: 52.67, games: 6 }],
    },
    164: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 65.42, winRate: 53.9, games: 23 }, { spells: ['flash', 'ignite'], pickRate: 16.71, winRate: 53.08, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 5.02, winRate: 53.78, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 51.42, winRate: 54.15, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 12.79, winRate: 54.27, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 5.34, winRate: 54.04, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.82, winRate: 52.24, games: 68 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.68, winRate: 51.53, games: 37 },
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.53, winRate: 52.02, games: 10 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.63, winRate: 54.61, games: 147 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 12.59, winRate: 55.87, games: 78 },
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.36, winRate: 52.48, games: 27 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.93, winRate: 53.89, games: 22 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 10.07, winRate: 53.42, games: 2 },
      ],
      augments: [{ name: '战争交响乐', pickRate: 33.33, winRate: 52.69, games: 30 }, { name: '穿针引线', pickRate: 14.02, winRate: 55.86, games: 13 }, { name: '尤里卡', pickRate: 5.57, winRate: 55.39, games: 5 }],
    },
    202: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 67.32, winRate: 52.47, games: 24 }, { spells: ['flash', 'barrier'], pickRate: 12.21, winRate: 53.04, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 5.39, winRate: 54.3, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 59.53, winRate: 56.5, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 17.99, winRate: 55.77, games: 8 }, { spells: ['flash', 'clarity'], pickRate: 4.68, winRate: 54.55, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.62, winRate: 54.64, games: 58 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.75, winRate: 52.87, games: 24 },
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.27, winRate: 52.1, games: 12 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 25.51, winRate: 54.42, games: 158 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.54, winRate: 55.74, games: 65 },
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.32, winRate: 53.05, games: 27 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.27, winRate: 53.48, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 10.73, winRate: 52.48, games: 3 },
      ],
      augments: [{ name: '秘术冲拳', pickRate: 25, winRate: 56.64, games: 22 }, { name: '全心为你', pickRate: 12.25, winRate: 53.55, games: 11 }, { name: '急救用具', pickRate: 6.27, winRate: 56.54, games: 6 }],
    },
    222: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 65.14, winRate: 51.07, games: 23 }, { spells: ['flash', 'barrier'], pickRate: 18.8, winRate: 52.57, games: 7 }, { spells: ['flash', 'ghost'], pickRate: 3.1, winRate: 50.57, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.07, winRate: 54.2, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 11.17, winRate: 51.66, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 3.74, winRate: 53.16, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.32, winRate: 50.55, games: 74 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.62, winRate: 51.81, games: 24 },
          { keystone: 'fleetfootwork', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.55, winRate: 50.87, games: 17 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.1, winRate: 55.18, games: 143 },
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.47, winRate: 52.56, games: 59 },
          { keystone: 'conqueror', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.73, winRate: 53.99, games: 42 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 87.18, winRate: 52.55, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 12.82, winRate: 51.36, games: 3 },
      ],
      augments: [{ name: '歌利亚巨人', pickRate: 25.12, winRate: 54.31, games: 23 }, { name: '循环往复', pickRate: 17.67, winRate: 52.1, games: 16 }, { name: '接二连三', pickRate: 10.67, winRate: 52.2, games: 10 }],
    },
    234: {
      spells: { ranked: [{ spells: ['flash', 'smite'], pickRate: 60.95, winRate: 51.95, games: 21 }, { spells: ['ghost', 'smite'], pickRate: 14.96, winRate: 50.27, games: 5 }, { spells: ['flash', 'ignite'], pickRate: 2.75, winRate: 52.36, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 48.7, winRate: 54.48, games: 20 }, { spells: ['snowball', 'clarity'], pickRate: 12.76, winRate: 54.45, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 3.33, winRate: 50.79, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.37, winRate: 50.6, games: 68 },
          { keystone: 'pressattack', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.76, winRate: 49.18, games: 25 },
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.1, winRate: 52.96, games: 12 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '坚决', secondary: ['secondwind', 'boneplating'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 26, winRate: 53.05, games: 161 },
          { keystone: 'darkharvest', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.96, winRate: 51.16, games: 74 },
          { keystone: 'pressattack', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4, winRate: 52.46, games: 25 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.48, winRate: 51.22, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 18.52, winRate: 49.78, games: 4 },
      ],
      augments: [{ name: '歌利亚巨人', pickRate: 29.07, winRate: 53.61, games: 26 }, { name: '循环往复', pickRate: 15.29, winRate: 52.87, games: 14 }, { name: '接二连三', pickRate: 6.94, winRate: 54.05, games: 6 }],
    },
    236: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 65.13, winRate: 52.21, games: 23 }, { spells: ['flash', 'barrier'], pickRate: 16.23, winRate: 51.59, games: 6 }, { spells: ['flash', 'ghost'], pickRate: 2.46, winRate: 52.65, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 58.17, winRate: 53.9, games: 24 }, { spells: ['snowball', 'clarity'], pickRate: 11.21, winRate: 51.31, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 6.29, winRate: 52.31, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'pressattack', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.02, winRate: 53.04, games: 73 },
          { keystone: 'fleetfootwork', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.63, winRate: 53.07, games: 20 },
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.29, winRate: 53.32, games: 12 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.48, winRate: 52.21, games: 133 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.75, winRate: 54.54, games: 60 },
          { keystone: 'conqueror', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.92, winRate: 52.6, games: 31 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 85.76, winRate: 53.09, games: 21 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 14.24, winRate: 51.75, games: 3 },
      ],
      augments: [{ name: '循环往复', pickRate: 33.27, winRate: 52.56, games: 30 }, { name: '接二连三', pickRate: 16.71, winRate: 55.04, games: 15 }, { name: '歌利亚巨人', pickRate: 5.38, winRate: 53.9, games: 5 }],
    },
    238: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 54.44, winRate: 51.59, games: 19 }, { spells: ['flash', 'teleport'], pickRate: 12.51, winRate: 51.88, games: 4 }, { spells: ['flash', 'barrier'], pickRate: 4.57, winRate: 52.71, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 55.8, winRate: 51.58, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 14.29, winRate: 51.86, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 3.02, winRate: 51.04, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'electrocute', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['scorch', 'gatheringstorm'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.94, winRate: 51.18, games: 94 },
          { keystone: 'firststrike', primary: ['biscuitdelivery', 'cosmicinsight', 'hextechflashtraption'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.28, winRate: 53, games: 28 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['absolutefocus', 'manaflowband'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.62, winRate: 50.84, games: 8 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.42, winRate: 51.17, games: 133 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['presenceofmind', 'legendalacrity'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 8.01, winRate: 54.11, games: 50 },
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.33, winRate: 55.25, games: 33 },
        ],
      },
      skills: [
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 84.55, winRate: 53.23, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 15.45, winRate: 50.45, games: 4 },
      ],
      augments: [{ name: '接二连三', pickRate: 36.1, winRate: 53.38, games: 32 }, { name: '歌利亚巨人', pickRate: 14.66, winRate: 52.23, games: 13 }, { name: '循环往复', pickRate: 9.38, winRate: 50.98, games: 8 }],
    },
    350: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 59.97, winRate: 51.26, games: 21 }, { spells: ['flash', 'exhaust'], pickRate: 19.68, winRate: 49.72, games: 7 }, { spells: ['flash', 'heal'], pickRate: 2.6, winRate: 51.74, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 50.2, winRate: 54.53, games: 21 }, { spells: ['snowball', 'clarity'], pickRate: 12.17, winRate: 54.03, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 4.18, winRate: 52.69, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'summonaery', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.91, winRate: 51.69, games: 82 },
          { keystone: 'arcanecomet', primary: ['transcendence', 'scorch', 'gatheringstorm'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.52, winRate: 51.26, games: 18 },
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.96, winRate: 53.3, games: 12 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['secondwind', 'boneplating', 'overgrowth'], secondaryTree: '精密', secondary: ['legendalacrity', 'legendhaste'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 24.75, winRate: 54.4, games: 153 },
          { keystone: 'summonaery', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 12.17, winRate: 55.59, games: 75 },
          { keystone: 'grasp', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.55, winRate: 52.52, games: 22 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 89.39, winRate: 52.65, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 10.61, winRate: 52.01, games: 3 },
      ],
      augments: [{ name: '循环往复', pickRate: 27.31, winRate: 53.86, games: 25 }, { name: '接二连三', pickRate: 12.27, winRate: 51.36, games: 11 }, { name: '歌利亚巨人', pickRate: 7.21, winRate: 54.85, games: 6 }],
    },
    360: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 54.39, winRate: 50.67, games: 19 }, { spells: ['flash', 'barrier'], pickRate: 12.77, winRate: 50.01, games: 4 }, { spells: ['flash', 'ghost'], pickRate: 4.41, winRate: 50.15, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.51, winRate: 51.67, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 16.5, winRate: 52.06, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 5.28, winRate: 52.07, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['revitalize', 'conditioning'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.54, winRate: 53.44, games: 72 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.9, winRate: 52.18, games: 31 },
          { keystone: 'fleetfootwork', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.89, winRate: 52.09, games: 9 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 16.78, winRate: 54.06, games: 104 },
          { keystone: 'pressattack', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 7.13, winRate: 54.33, games: 44 },
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['conditioning', 'demolish'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.71, winRate: 53.67, games: 23 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 84.1, winRate: 52.68, games: 20 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 15.9, winRate: 52.06, games: 4 },
      ],
      augments: [{ name: '珠光护手', pickRate: 36.48, winRate: 54.36, games: 33 }, { name: '量子计算', pickRate: 15.75, winRate: 53.75, games: 14 }, { name: '坚韧', pickRate: 10.08, winRate: 52.01, games: 9 }],
    },
    412: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 63.37, winRate: 53.23, games: 22 }, { spells: ['flash', 'exhaust'], pickRate: 11.3, winRate: 51.57, games: 4 }, { spells: ['flash', 'heal'], pickRate: 4.24, winRate: 51.86, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 59.22, winRate: 53.08, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 13.77, winRate: 53.44, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 5.98, winRate: 52.67, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'guardian', primary: ['revitalize', 'conditioning', 'demolish'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 12.73, winRate: 51.8, games: 75 },
          { keystone: 'grasp', primary: ['demolish', 'secondwind', 'boneplating'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.92, winRate: 52.36, games: 33 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['legendalacrity', 'legendhaste'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.32, winRate: 50.36, games: 14 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '精密', secondary: ['legendbloodline', 'coupdegrace'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 24.62, winRate: 53.08, games: 153 },
          { keystone: 'summonaery', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 10.31, winRate: 51.19, games: 64 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '精密', secondary: ['cutdown', 'absorblife'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 6.5, winRate: 52.47, games: 40 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.85, winRate: 52.25, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 17.15, winRate: 51.08, games: 4 },
      ],
      augments: [{ name: '坚韧', pickRate: 23.51, winRate: 52.48, games: 21 }, { name: '珠光护手', pickRate: 16.87, winRate: 51.2, games: 15 }, { name: '量子计算', pickRate: 5.57, winRate: 54.91, games: 5 }],
    },
    429: {
      spells: { ranked: [{ spells: ['flash', 'heal'], pickRate: 54.16, winRate: 50.59, games: 19 }, { spells: ['flash', 'barrier'], pickRate: 13.72, winRate: 49.12, games: 5 }, { spells: ['flash', 'ghost'], pickRate: 5.31, winRate: 50.94, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 59.46, winRate: 51.6, games: 25 }, { spells: ['snowball', 'clarity'], pickRate: 14.71, winRate: 53.14, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 6.12, winRate: 51.89, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 14.75, winRate: 48.73, games: 91 },
          { keystone: 'fleetfootwork', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.66, winRate: 52.17, games: 32 },
          { keystone: 'conqueror', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.08, winRate: 51.24, games: 10 },
        ],
        aram: [
          { keystone: 'fleetfootwork', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.8, winRate: 51.86, games: 148 },
          { keystone: 'pressattack', primary: ['cutdown', 'absorblife', 'presenceofmind'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.13, winRate: 52.35, games: 57 },
          { keystone: 'conqueror', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.22, winRate: 53.55, games: 32 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 81.4, winRate: 50.44, games: 20 },
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 18.6, winRate: 51, games: 4 },
      ],
      augments: [{ name: '珠光护手', pickRate: 31.07, winRate: 50.16, games: 28 }, { name: '量子计算', pickRate: 18.69, winRate: 51.52, games: 17 }, { name: '坚韧', pickRate: 7.19, winRate: 54.14, games: 6 }],
    },
    497: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 55.37, winRate: 52.68, games: 19 }, { spells: ['flash', 'exhaust'], pickRate: 19.62, winRate: 50.53, games: 7 }, { spells: ['flash', 'heal'], pickRate: 2.22, winRate: 51.07, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 48.81, winRate: 55.35, games: 21 }, { spells: ['snowball', 'clarity'], pickRate: 15.37, winRate: 55.61, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 3.2, winRate: 53.38, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'guardian', primary: ['secondwind', 'boneplating', 'overgrowth'], secondaryTree: '启迪', secondary: ['cosmicinsight', 'hextechflashtraption'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 11.96, winRate: 51.84, games: 78 },
          { keystone: 'summonaery', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.99, winRate: 51.97, games: 37 },
          { keystone: 'grasp', primary: ['conditioning', 'demolish', 'secondwind'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.17, winRate: 54.21, games: 8 },
        ],
        aram: [
          { keystone: 'guardian', primary: ['boneplating', 'overgrowth', 'revitalize'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.58, winRate: 52.55, games: 134 },
          { keystone: 'summonaery', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.91, winRate: 56.11, games: 61 },
          { keystone: 'grasp', primary: ['demolish', 'secondwind', 'boneplating'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.49, winRate: 55.37, games: 28 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 82.17, winRate: 54.03, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 17.83, winRate: 53.03, games: 4 },
      ],
      augments: [{ name: '狂徒豪气', pickRate: 29.92, winRate: 53.2, games: 27 }, { name: '魔法飞弹', pickRate: 19.87, winRate: 52.51, games: 18 }, { name: '终极刷新', pickRate: 8.38, winRate: 54, games: 8 }],
    },
    517: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 55.7, winRate: 51.2, games: 19 }, { spells: ['flash', 'teleport'], pickRate: 15.58, winRate: 48.25, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 3.18, winRate: 49.03, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 48.45, winRate: 50.21, games: 20 }, { spells: ['snowball', 'clarity'], pickRate: 11.53, winRate: 51.6, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 6.12, winRate: 50.86, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['legendhaste', 'legendbloodline', 'coupdegrace'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.66, winRate: 49.64, games: 75 },
          { keystone: 'fleetfootwork', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '坚决', secondary: ['overgrowth', 'revitalize'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 4.62, winRate: 51.89, games: 26 },
          { keystone: 'pressattack', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.2, winRate: 49.11, games: 11 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 21.57, winRate: 52.48, games: 134 },
          { keystone: 'darkharvest', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '巫术', secondary: ['absolutefocus', 'manaflowband'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.33, winRate: 51.38, games: 70 },
          { keystone: 'arcanecomet', primary: ['scorch', 'gatheringstorm', 'absolutefocus'], secondaryTree: '主宰', secondary: ['cheapshot', 'suddenimpact'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.67, winRate: 51.07, games: 35 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 85.01, winRate: 50.95, games: 20 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 14.99, winRate: 50.42, games: 4 },
      ],
      augments: [{ name: '秘术冲拳', pickRate: 24.71, winRate: 52.12, games: 22 }, { name: '全心为你', pickRate: 13.45, winRate: 49.48, games: 12 }, { name: '急救用具', pickRate: 9.23, winRate: 52.36, games: 8 }],
    },
    518: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 57.15, winRate: 51.93, games: 20 }, { spells: ['flash', 'teleport'], pickRate: 13.73, winRate: 48.1, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 3.32, winRate: 50.05, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 61.6, winRate: 53.74, games: 26 }, { spells: ['snowball', 'clarity'], pickRate: 11.63, winRate: 52.84, games: 5 }, { spells: ['flash', 'clarity'], pickRate: 3.11, winRate: 51.86, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'electrocute', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.43, winRate: 51.94, games: 72 },
          { keystone: 'arcanecomet', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.26, winRate: 49.13, games: 32 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['coupdegrace', 'cutdown'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.13, winRate: 50.41, games: 7 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['cheapshot', 'suddenimpact', 'eyeballcollection'], secondaryTree: '精密', secondary: ['absorblife', 'presenceofmind'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 23.99, winRate: 51.31, games: 149 },
          { keystone: 'darkharvest', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '巫术', secondary: ['gatheringstorm', 'absolutefocus'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 7.91, winRate: 51.31, games: 49 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.34, winRate: 51.4, games: 21 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 80.78, winRate: 51.31, games: 19 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 19.22, winRate: 50.09, games: 5 },
      ],
      augments: [{ name: '战争交响乐', pickRate: 26.09, winRate: 50.8, games: 23 }, { name: '穿针引线', pickRate: 21.08, winRate: 51.07, games: 19 }, { name: '尤里卡', pickRate: 8.9, winRate: 53.28, games: 8 }],
    },
    711: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 63.84, winRate: 54.52, games: 22 }, { spells: ['flash', 'teleport'], pickRate: 12.64, winRate: 53.48, games: 4 }, { spells: ['flash', 'barrier'], pickRate: 4.11, winRate: 54.38, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 54.51, winRate: 55.72, games: 23 }, { spells: ['snowball', 'clarity'], pickRate: 17.85, winRate: 56.63, games: 7 }, { spells: ['flash', 'clarity'], pickRate: 6, winRate: 56.57, games: 3 }] },
      runes: {
        ranked: [
          { keystone: 'electrocute', primary: ['eyeballcollection', 'treasurehunter', 'relentlesshunter'], secondaryTree: '精密', secondary: ['cutdown', 'absorblife'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 13.04, winRate: 53.59, games: 97 },
          { keystone: 'arcanecomet', primary: ['absolutefocus', 'manaflowband', 'transcendence'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 3.68, winRate: 55.05, games: 19 },
          { keystone: 'darkharvest', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '精密', secondary: ['presenceofmind', 'legendalacrity'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 2.6, winRate: 54.6, games: 13 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['relentlesshunter', 'cheapshot', 'suddenimpact'], secondaryTree: '精密', secondary: ['legendhaste', 'legendbloodline'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 20.57, winRate: 53.83, games: 128 },
          { keystone: 'darkharvest', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['transcendence', 'scorch'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 7.54, winRate: 54.17, games: 47 },
          { keystone: 'arcanecomet', primary: ['gatheringstorm', 'absolutefocus', 'manaflowband'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 4.06, winRate: 52.9, games: 25 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 88.24, winRate: 54.9, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 11.76, winRate: 52.9, games: 3 },
      ],
      augments: [{ name: '全心为你', pickRate: 22.73, winRate: 55.35, games: 20 }, { name: '急救用具', pickRate: 15.88, winRate: 55.43, games: 14 }, { name: '秘术冲拳', pickRate: 6.77, winRate: 54.23, games: 6 }],
    },
    777: {
      spells: { ranked: [{ spells: ['flash', 'ignite'], pickRate: 56.53, winRate: 51.67, games: 20 }, { spells: ['flash', 'teleport'], pickRate: 14.87, winRate: 49.7, games: 5 }, { spells: ['flash', 'barrier'], pickRate: 4.33, winRate: 51.24, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 52.22, winRate: 53.9, games: 22 }, { spells: ['snowball', 'clarity'], pickRate: 14.95, winRate: 54.25, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 5.87, winRate: 52.19, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['absorblife', 'presenceofmind', 'legendalacrity'], secondaryTree: '坚决', secondary: ['demolish', 'secondwind'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 10.04, winRate: 51.25, games: 54 },
          { keystone: 'fleetfootwork', primary: ['legendalacrity', 'legendhaste', 'legendbloodline'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 6.28, winRate: 52.02, games: 40 },
          { keystone: 'pressattack', primary: ['legendbloodline', 'coupdegrace', 'cutdown'], secondaryTree: '坚决', secondary: ['boneplating', 'overgrowth'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.12, winRate: 49.53, games: 6 },
        ],
        aram: [
          { keystone: 'electrocute', primary: ['suddenimpact', 'eyeballcollection', 'treasurehunter'], secondaryTree: '巫术', secondary: ['absolutefocus', 'manaflowband'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 19.45, winRate: 52.8, games: 121 },
          { keystone: 'darkharvest', primary: ['treasurehunter', 'relentlesshunter', 'cheapshot'], secondaryTree: '精密', secondary: ['coupdegrace', 'cutdown'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 9.67, winRate: 53.25, games: 60 },
          { keystone: 'arcanecomet', primary: ['manaflowband', 'transcendence', 'scorch'], secondaryTree: '启迪', secondary: ['hextechflashtraption', 'magicalfootwear'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 5.29, winRate: 53.48, games: 33 },
        ],
      },
      skills: [
        { priority: ['Q', 'E', 'W'], order: 'QEWQQRQQEEREEWW', pickRate: 86.69, winRate: 52.93, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 13.31, winRate: 51.15, games: 3 },
      ],
      augments: [{ name: '尤里卡', pickRate: 35.85, winRate: 52.66, games: 32 }, { name: '战争交响乐', pickRate: 18.58, winRate: 50.97, games: 17 }, { name: '穿针引线', pickRate: 9.17, winRate: 50.67, games: 8 }],
    },
    875: {
      spells: { ranked: [{ spells: ['flash', 'teleport'], pickRate: 63.89, winRate: 51.41, games: 22 }, { spells: ['flash', 'ignite'], pickRate: 15.55, winRate: 50.61, games: 5 }, { spells: ['flash', 'ghost'], pickRate: 2.57, winRate: 50.24, games: 2 }], aram: [{ spells: ['flash', 'snowball'], pickRate: 61.71, winRate: 50.96, games: 26 }, { spells: ['snowball', 'clarity'], pickRate: 13.49, winRate: 51.42, games: 6 }, { spells: ['flash', 'clarity'], pickRate: 5.43, winRate: 52.21, games: 2 }] },
      runes: {
        ranked: [
          { keystone: 'conqueror', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['suddenimpact', 'eyeballcollection'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 9.67, winRate: 51.57, games: 58 },
          { keystone: 'grasp', primary: ['boneplating', 'overgrowth', 'revitalize'], secondaryTree: '启迪', secondary: ['biscuitdelivery', 'cosmicinsight'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 5.37, winRate: 53.33, games: 38 },
          { keystone: 'fleetfootwork', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['treasurehunter', 'relentlesshunter'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 1.47, winRate: 51.19, games: 9 },
        ],
        aram: [
          { keystone: 'conqueror', primary: ['presenceofmind', 'legendalacrity', 'legendhaste'], secondaryTree: '主宰', secondary: ['eyeballcollection', 'treasurehunter'], shards: ['shard_adaptive', 'shard_adaptive', 'shard_health'], pickRate: 17.32, winRate: 54.83, games: 107 },
          { keystone: 'grasp', primary: ['overgrowth', 'revitalize', 'conditioning'], secondaryTree: '启迪', secondary: ['magicalfootwear', 'biscuitdelivery'], shards: ['shard_haste', 'shard_health', 'shard_health'], pickRate: 11.74, winRate: 53.52, games: 73 },
          { keystone: 'fleetfootwork', primary: ['coupdegrace', 'cutdown', 'absorblife'], secondaryTree: '主宰', secondary: ['relentlesshunter', 'cheapshot'], shards: ['shard_haste', 'shard_adaptive', 'shard_health'], pickRate: 3.37, winRate: 51.42, games: 21 },
        ],
      },
      skills: [
        { priority: ['Q', 'W', 'E'], order: 'QWEQQRQQWWRWWEE', pickRate: 88.65, winRate: 53.37, games: 21 },
        { priority: ['E', 'Q', 'W'], order: 'EQWEEREEQQRQQWW', pickRate: 11.35, winRate: 51.53, games: 3 },
      ],
      augments: [{ name: '急救用具', pickRate: 25.27, winRate: 52.41, games: 23 }, { name: '秘术冲拳', pickRate: 16.63, winRate: 54.99, games: 15 }, { name: '全心为你', pickRate: 9.65, winRate: 55.15, games: 9 }],
    },
  };

  const opgg = {
    source: 'OP.GG',
    patch: '16.24',
    note: 'OP.GG 16.24 演示快照 · 正式版实时读取 OP.GG 数据',
    filters: {
      modes: [{ key: 'ranked', label: '排位' }, { key: 'aram', label: '极地大乱斗' }],
      regions: [{ key: 'kr', label: '韩国' }, { key: 'global', label: '全球' }, { key: 'cn', label: '中国' }],
      tiers: [{ key: 'emerald', label: '翡翠+' }, { key: 'diamond', label: '钻石+' }, { key: 'master', label: '大师+' }, { key: 'all', label: '全部段位' }],
      roles: [
        { key: 'all', label: '无' }, { key: 'top', label: '上单' }, { key: 'jungle', label: '打野' },
        { key: 'mid', label: '中单' }, { key: 'adc', label: '下路' }, { key: 'support', label: '辅助' },
      ],
    },
    rows: opggRows,
    builds: opggBuilds,
    championPages: opggChampionPages,
  };

  window.CLIENT_DEMO = {
    meta: {
      title: '客户端 · 比赛日作战台',
      version: '样张 0.1',
      updatedAt: '2026-12-22',
      note: '虚构玩家数据 · 本机客户端真实素材',
      stageOrder: ['lobby', 'search', 'draft', 'result'],
      stageNames: { lobby: '大厅', search: '匹配', draft: 'BP', result: '结算' },
    },
    assets: { base: A },
    loadCounts,
    defaultLoadCount: 50,
    account: {
      name: '晚风不渡',
      tag: '0520',
      level: 326,
      profile: `${A}/profiles/self.png`,
      rank: { tier: 'emerald', name: '翡翠 I', lp: 68 },
      status: '在线',
    },
    queues,
    defaultQueueId: 440,
    party: {
      maxSize: 5,
      slots: 5,
      initial: initialParty,
      localPlayerId: 'self',
    },
    friends,
    players,
    roster: { blue: blueRoster, red: redRoster },
    roleOptions,
    roles: { top: '上单', jungle: '打野', mid: '中单', adc: '下路', support: '辅助' },
    collectionTotals: { champions: 173, skins: 1971 },
    roleIcons: {
      top: `${A}/roles/top.svg`,
      jungle: `${A}/roles/jungle.svg`,
      mid: `${A}/roles/mid.svg`,
      adc: `${A}/roles/adc.svg`,
      support: `${A}/roles/support.svg`,
    },
    ranks: {
      iron: `assets/local/ranks/iron.png`,
      gold: `assets/local/ranks/gold.png`,
      platinum: `assets/local/ranks/platinum.png`,
      emerald: `assets/local/ranks/emerald.svg`,
      diamond: `assets/local/ranks/diamond.png`,
      master: `assets/local/ranks/master.png`,
      grandmaster: `assets/local/ranks/grandmaster.png`,
      challenger: `assets/local/ranks/challenger.png`,
    },
    champions,
    draft,
    settlement,
    spells: {
      flash: `${A}/spells/flash.png`,
      ignite: `${A}/spells/ignite.png`,
      teleport: `${A}/spells/teleport.png`,
      heal: `${A}/spells/heal.png`,
      barrier: `${A}/spells/barrier.png`,
      smite: `${A}/spells/smite.png`,
      exhaust: `${A}/spells/exhaust.png`,
      ghost: `${A}/spells/ghost.png`,
      snowball: `${A}/spells/snowball.png`,
      clarity: `${A}/spells/clarity.png`,
    },
    items: {
      1054: `${A}/items/1054.png`,
      1055: `${A}/items/1055.png`,
      1056: `${A}/items/1056.png`,
      1001: `${A}/items/1001.png`,
      3115: `${A}/items/3115.png`,
      1028: `${A}/items/1028.png`,
      1031: `${A}/items/1031.png`,
      2031: `${A}/items/2031.png`,
      3004: `${A}/items/3004.png`,
      3006: `${A}/items/3006.png`,
      3031: `${A}/items/3031.png`,
      3036: `${A}/items/3036.png`,
      3047: `${A}/items/3047.png`,
      3067: `${A}/items/3067.png`,
      3078: `${A}/items/3078.png`,
      3089: `${A}/items/3089.png`,
      3133: `${A}/items/3133.png`,
      3157: `${A}/items/3157.png`,
      3802: `${A}/items/3802.png`,
      6670: `${A}/items/6670.png`,
      6672: `${A}/items/6672.png`,
      6673: `${A}/items/6673.png`,
      2003: `${A}/items/2003.png`,
      2033: `${A}/items/2033.png`,
      2055: `${A}/items/2055.png`,
      3020: `${A}/items/3020.png`,
      3100: `${A}/items/3100.png`,
      3110: `${A}/items/3110.png`,
      3116: `${A}/items/3116.png`,
      3142: `${A}/items/3142.png`,
      3165: `${A}/items/3165.png`,
      3075: `${A}/items/3075.png`,
      3068: `${A}/items/3068.png`,
      3190: `${A}/items/3190.png`,
      3222: `${A}/items/3222.png`,
      3504: `${A}/items/3504.png`,
      4628: `${A}/items/4628.png`,
      6617: `${A}/items/6617.png`,
      6692: `${A}/items/6692.png`,
      6694: `${A}/items/6694.png`,
      6676: `${A}/items/6676.png`,
      4633: `${A}/items/4633.png`,
      4636: `${A}/items/4636.png`,
      3158: `${A}/items/3158.png`,
      3009: `${A}/items/3009.png`,
      3111: `${A}/items/3111.png`,
      3071: `${A}/items/3071.png`,
      6333: `${A}/items/6333.png`,
      3053: `${A}/items/3053.png`,
      6665: `${A}/items/6665.png`,
      4005: `${A}/items/4005.png`,
      4401: `${A}/items/4401.png`,
    },
    runes,
    runeTreeIcons,
    itemNames,
    spellNames: {
      flash: '闪现',
      ignite: '引燃',
      teleport: '传送',
      heal: '治疗术',
      barrier: '屏障',
      smite: '惩戒',
      exhaust: '虚弱',
      ghost: '疾跑',
      snowball: '标记（雪球）',
      clarity: '清晰术',
    },
    opgg,
    audio: {
      cues: {
        click: { file: `${A}/audio/click.mp3`, volume: 0.32, gap: 70 },
        locked: { file: `${A}/audio/locked.mp3`, volume: 0.35, gap: 120 },
        invite: { file: `${A}/audio/invite.mp3`, volume: 0.62, gap: 300 },
        revoke: { file: `${A}/audio/revoke.mp3`, volume: 0.42, gap: 300 },
        drawer: { file: `${A}/audio/drawer.mp3`, volume: 0.38, gap: 200 },
        'queue-start': { file: `${A}/audio/queue-start.mp3`, volume: 0.56, gap: 600 },
        'match-found': { file: `${A}/audio/match-found.mp3`, volume: 0.66, gap: 1200 },
        accept: { file: `${A}/audio/accept.mp3`, volume: 0.68, gap: 400 },
        decline: { file: `${A}/audio/decline.mp3`, volume: 0.55, gap: 600 },
        tick: { file: `${A}/audio/tick.mp3`, volume: 0.34, gap: 900 },
        'your-turn': { file: `${A}/audio/your-turn.mp3`, volume: 0.52, gap: 700 },
        'your-ban': { file: `${A}/audio/your-ban.mp3`, volume: 0.58, gap: 700 },
        'your-pick': { file: `${A}/audio/your-pick.mp3`, volume: 0.58, gap: 700 },
        select: { file: `${A}/audio/select.mp3`, volume: 0.3, gap: 90 },
        ban: { file: `${A}/audio/ban.mp3`, volume: 0.62, gap: 500 },
        lock: { file: `${A}/audio/lock.mp3`, volume: 0.72, gap: 500 },
        'ban-intro': { file: `${A}/audio/ban-intro.mp3`, volume: 0.42, gap: 1000 },
        'pick-intro': { file: `${A}/audio/pick-intro.mp3`, volume: 0.42, gap: 1000 },
        victory: { file: `${A}/audio/victory.mp3`, volume: 0.58, gap: 1500 },
        defeat: { file: `${A}/audio/defeat.mp3`, volume: 0.55, gap: 1500 },
        honor: { file: `${A}/audio/honor.mp3`, volume: 0.42, gap: 500 },
        'voice-84': { file: `${A}/audio/voice-84.mp3`, volume: 0.74, gap: 1200, voice: true },
        'voice-84-ban': { file: `${A}/audio/voice-84-ban.mp3`, volume: 0.72, gap: 1200, voice: true },
        'voice-103': { file: `${A}/audio/voice-103.mp3`, volume: 0.68, gap: 1200, voice: true },
        'voice-157': { file: `${A}/audio/voice-157.mp3`, volume: 0.64, gap: 1200, voice: true },
        'voice-238': { file: `${A}/audio/voice-238.mp3`, volume: 0.64, gap: 1200, voice: true },
        'voice-412': { file: `${A}/audio/voice-412.mp3`, volume: 0.58, gap: 1200, voice: true },
      },
    },
  };
})();
