# 战绩页重构实验

独立实验目录：所有实验产物（静态快照、素材缓存、分析文档、风格页、截图）都放在这里。主项目 `src/`、`electron/`、`core/`、`package.json`、`release/` 均不改动。

## 阶段状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 1 | 静态快照 + 浏览器现状回放（`http://127.0.0.1:5280/`） | 已完成 |
| 2 | 现状审计 + 模块重设计方案 | 已完成，已确认 |
| 3 | 风格设计（静态视觉 + 动态效果 + 大屏氛围）：`http://127.0.0.1:5280/redesign.html` | 已按反馈迭代（字号放大、对局卡片补齐信息、术语改为「个百分点」、时段「按星期 / 不分周几」切换与 00–06 自适应），等待确认 |
| 3+ | 全应用统一试验版（外壳 + 总览 + 皮肤）：`http://127.0.0.1:5280/showcase.html?tab=overview` / `?tab=skins` | 已交付；皮肤卡片已按原卡完整信息重排，等待确认 |
| 4 | 正式接入主项目（外壳/令牌 + 总览/皮肤，再分批次其余页面） | 等待阶段 3+ 确认后开始 |

文档：

- `analysis/01-current-audit.md`：现状逐块审计（真实数据证据、重复指标矩阵、缺失信息与口径限制）
- `analysis/02-module-proposal.md`：模块重设计方案（M0-M6、数据与图表结构、删除项、去重表）
- `analysis/03-style-direction.md`：阶段 3 风格与动效方向「Command Deck · 战术指挥台」（令牌、布局、动效清单、待确认项）
- `analysis/04-app-wide-consistency.md`：全应用风格一致性评估（主项目其它页面现状截图审计、优先级、共用层与推进顺序）
- `analysis/05-showcase-prototype.md`：全应用统一试验版说明（Command Deck 外壳 + 总览 + 皮肤、交互/验证/待确认）

## 页面入口

- 现状回放：`http://127.0.0.1:5280/`（顶部右侧有跳到风格方案的链接）
- 阶段 3 风格方案：`http://127.0.0.1:5280/redesign.html`
- 全应用统一试验版：`http://127.0.0.1:5280/showcase.html?tab=overview`（总览） / `?tab=skins`（皮肤）
- 主项目其他页面只读预览（审计用，mock 数据不修改主项目）：`http://127.0.0.1:5280/preview-other.html?mock=1&tab=overview`（`tab` 可换 `skins / activities / elo / poro / plans / chat / blueEssence`）

## 目录结构

```
experiments/matches-redesign/
├── index.html                     现状回放入口（只读引入主项目 MatchStatsPage）
├── redesign.html                  阶段 3 风格方案入口（战绩指挥台）
├── showcase.html                  全应用统一试验版入口（外壳 + 总览 + 皮肤）
├── preview-other.html             主项目其他页签只读预览（全应用风格审计）
├── vite.config.mjs                独立 Vite 配置（127.0.0.1:5280；忽略 .tmp/public/screenshots 监听）
├── src/
│   ├── main.jsx                   现状回放壳 + 跳转风格方案链接
│   ├── staticApi.js               静态快照 API 适配器（替代 window.lol 的读取接口）
│   ├── baseline.css               现状回放顶部实验标识条
│   └── redesign/                  阶段 3 重设计页面
│       ├── main.jsx / App.jsx     启动、模式切换编排、静态数据加载
│       ├── data.js                派生计算：KDA、滚动胜率、Wilson 区间、时段矩阵、英雄/队友过滤
│       ├── styles.css             Command Deck 设计令牌、布局、响应式与全部动效
│       └── components/            TopBar、ScopeBar、MetricsPanel、FormPanel、TimePanel、
│                                  ChampionPanel、TeammatesPanel、MatchLogPanel、
│                                  MatchRow、MatchDetail、ArchiveDrawer、Panel、
│                                  AnimatedNumber、Icons
├── scripts/
│   ├── snapshot.mjs               一次性生成四档模式静态 JSON + 缓存图标
│   ├── serve.mjs                  启动独立 Vite 服务
│   ├── verify-baseline.mjs        CDP 验证现状回放（模式切换/展开/全部对局）
│   ├── verify-redesign.mjs        CDP 验证风格方案（悬停、排序、详情、抽屉、模式切换、1280）
│   ├── verify-showcase.mjs        CDP 验证全应用试验版（外壳、总览 KPI/AI 输入、皮肤筛选/抽屉、1280）
│   ├── fetch-showcase-images.mjs  一次性缓存 22 张示例皮肤原画（Data Dragon 静态图）
│   └── capture-current-pages.mjs  截取主项目其他页签现状（screenshots/current-*.png）
├── analysis/                      阶段 2/3 文档
├── public/
│   ├── data/                      静态快照（gitignore，含本机真实数据）
│   └── game-assets/               缓存的英雄/装备/技能/符文/海克斯强化图标（gitignore）
└── screenshots/                   浏览器验证截图（gitignore，含真实昵称）
```

## 启动与验证（在项目根目录执行）

```bash
# 启动独立本地服务（127.0.0.1:5280）
node experiments/matches-redesign/scripts/serve.mjs

# 验证现状回放
node experiments/matches-redesign/scripts/verify-baseline.mjs

# 验证阶段 3 风格方案（四模式、悬停读数、展开详情、档案抽屉、1280 宽度）
node experiments/matches-redesign/scripts/verify-redesign.mjs

# 验证全应用统一试验版（外壳、总览 AI 输入、皮肤筛选/空态/抽屉、刷新反馈、1280）
node experiments/matches-redesign/scripts/verify-showcase.mjs

# 可选：一次性缓存示例皮肤原画（已有图片会跳过）
node experiments/matches-redesign/scripts/fetch-showcase-images.mjs

# 可选：重新生成本机静态快照（已有 assets.json 时跳过素材下载）
node experiments/matches-redesign/scripts/snapshot.mjs
# 指定其它数据目录：--data-dir <dir>；修复缺失素材：--repair-assets

# 可选：截取主项目其它页面现状用于全应用风格审计
node experiments/matches-redesign/scripts/capture-current-pages.mjs

# 可选：构建检查（产物在实验目录 dist/，已 gitignore）
npx vite build --config experiments/matches-redesign/vite.config.mjs
```

- 运行期只读 `public/data` 与 `public/game-assets`，不连接客户端、不访问外网、不写文件。
- 静态快照/图标缓存/截图/构建产物均通过本目录 `.gitignore` 排除，不提交真实玩家数据。
- 风格方案里的同步/导出/分享按钮在静态原型中只弹提示，不执行真实操作。

## 阶段 3 硬性要求（用户补充）

- 不只看静态好看：必须有载入、切换、筛选联动、图表绘制、展开收起等动态效果。
- 整体要有「数据分析师 / 战队教练看大屏」的指挥中心气质；当前交付方向为 `Command Deck · 战术指挥台`，详见 `analysis/03-style-direction.md`。
- 风格确认后才进入阶段 4 正式接入主项目。
