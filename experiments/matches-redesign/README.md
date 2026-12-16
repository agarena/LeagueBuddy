# 战绩页重构实验

独立实验目录：所有实验产物（静态快照、素材缓存、分析文档、截图、后续风格页）都放在这里。主项目 `src/`、`electron/`、`core/`、`package.json`、`release/` 均不改动。

## 阶段状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 1 | 静态快照 + 浏览器现状回放（独立服务 `http://127.0.0.1:5280/`） | 已完成，等待确认 |
| 2 | 现状审计 + 模块重设计方案 | 已完成，见下方文档，等待确认 |
| 3 | 风格设计（静态视觉 + 动态效果 + 大屏氛围） | 等待模块方案确认后开始 |
| 4 | 正式接入主项目 | 最终确认后开始 |

分析文档：

- `analysis/01-current-audit.md`：现状逐块审计（含真实数据证据、重复指标矩阵、缺失信息与口径限制）
- `analysis/02-module-proposal.md`：模块重设计方案（M0-M6、数据与图表结构、删除项、去重表、待确认项）

## 阶段 3 硬性要求（用户补充）

风格设计不只是「静态看起来好看」：

- 必须有必要的动态效果：模式/筛选切换、数据载入过渡、图表入场绘制、悬停/联动、展开收起、加载与空状态反馈。
- 整体要有「数据分析师 / 战队教练看大屏」的指挥中心气质：等宽数字、基准线与置信区间表达、状态指示、清晰栅格、克制动效，动效服务于数据变化。
- 仍按约定提供可运行页面 + 截图到本目录，经确认后再接入主项目。

## 目录结构

```
experiments/matches-redesign/
├── index.html                 现状回放入口
├── vite.config.mjs            独立 Vite 配置（127.0.0.1:5280，内存中重写 lcu:// 素材地址）
├── src/
│   ├── main.jsx               只读引入主项目 MatchStatsPage + styles.css 回放现状
│   ├── staticApi.js           静态快照 API 适配器（替代 window.lol 的四个读取接口）
│   └── baseline.css           现状回放顶部实验标识条
├── scripts/
│   ├── snapshot.mjs           一次性生成四档模式静态 JSON + 下载并缓存图标素材
│   ├── serve.mjs              启动独立 Vite 服务
│   └── verify-baseline.mjs    Chrome CDP 自动验证模式切换/展开详情/查看更多
├── analysis/                  阶段 2 文档
├── public/
│   ├── data/                  静态快照（gitignore，含本机真实数据）
│   └── game-assets/           一次性缓存的英雄/装备/技能/符文/海克斯强化图标（gitignore）
└── screenshots/               浏览器验证截图（gitignore，含真实昵称）
```

## 启动与验证

在项目根目录执行：

```bash
# 1) （可选）重新生成本机静态快照；已有快照时素材会跳过，不会重复拉取
node experiments/matches-redesign/scripts/snapshot.mjs
#    指定其它数据目录：--data-dir <dir>；修复/补齐缺失素材：--repair-assets

# 2) 启动独立本地服务（127.0.0.1:5280）
node experiments/matches-redesign/scripts/serve.mjs

# 3) 浏览器实测交互（默认模式、切换单双/匹配、展开 10 人详情、全部对局）
node experiments/matches-redesign/scripts/verify-baseline.mjs
```

- 页面运行期只读 `public/data` 与 `public/game-assets`，不连接客户端、不访问外网、不写文件。
- 静态快照生成时会一次性访问客户端/公共静态游戏数据镜像（CommunityDragon、Data Dragon）补齐图标，之后不再抓取。
- 现状回放中的「同步战绩 / 导出 JSON / 生成分享图」按钮会返回明确的静态快照提示，不执行真实文件操作。
- 静态快照、图标缓存、截图均已通过本目录 `.gitignore` 排除，不提交真实玩家数据。
