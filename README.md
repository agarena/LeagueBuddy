# LeagueBuddy

Windows 桌面工具，用于查看英雄联盟藏品、比较皮肤、制定方案，以及执行明确确认的福利和聊天操作。

项目与 Riot Games、腾讯无关。LCU 不是公开接口，客户端更新后可能失效，使用风险请自行判断。

## 下载

当前版本 **v1.1.18**（本地内部更新，尚未发布到下载页）。启动日志与错误诊断已增强，启动页会先于主界面显示；支持自动发现 WeGame、未连接时一键启动 WeGame，以及 Akari 式的自动连接/断开与重连；运行数据统一写入便携目录 `userdata`（不可写时自动回退到用户本地目录），不再向安装目录或系统临时目录写缓存。下载页与更新日志源码在 `site/`（`index.html`、`changelog.html`），双击即可本地查看（纯静态、无外部请求）；发布时把安装包放到 `site/assets/downloads/` 并上传 `site/`。

- Windows 10 / 11 x64
- 已启动并登录英雄联盟国服客户端
- 便携版不需要 Node.js 或 Python，免安装

解压后运行 `LeagueBuddy.exe`，程序直接打开。读取客户端连接信息需要管理员权限时，界面会提示点「以管理员身份重启」。未购买代码签名证书，Windows SmartScreen 可能提示未知发布者。

关闭主窗口会同时退出后台胶囊进程，之后可以正常再次双击打开。启动异常会写入 `程序文件\userdata\startup.log`。

更新时关闭程序，解压新版本覆盖原目录，保留 `程序文件\userdata\`。卸载时删除整个文件夹。

> 构建产物不随仓库提交。源码与提交历史见 [GitHub](https://github.com/agarena/LeagueBuddy)；最新安装包以官方下载页为准。

## 功能

- 藏品总览、皮肤筛选与推荐值明细
- 活动皮肤识别、方案保存与分享口令
- 蓝色精粹商品预览、分批购买和价格复核
- 选人界面悬浮助手：队友近 50 场胜负/常用位置/当前英雄场次与评分/当前英雄出装倾向、敌方韩服梯队与克制建议
- 对局助手配置页：顶部可在「对局助手」与「海克斯大乱斗」之间切换；对局助手左侧实时预览桌面胶囊（匹配中 / 选人展开 / 对局中），右侧配置胶囊显示、赛前自动流程、预选预搬、喊话与语音、默认加载局数，保存并应用后才作用到真实胶囊；预设喊话与语音识别在页面下方的工作台。开关开启为荧光绿；延迟统一用秒；预选/预搬改为搜索勾选多选并支持拖动排序，数量不限
- 海克斯大乱斗助手：自动识别对局中的英雄与装备，在右侧手动补选海克斯，按「组合风险 / 推荐联动 / 单件相关」分组展示规则，支持按关键词与结论类型搜索全部攻略
- 桌面胶囊：小胶囊宽度贴合内容；点开后在下方隔开 8 像素弹出独立面板，双方按「上野中下辅」固定顺序对齐展示，卡片可拖动调整分路对位。选人时展示双方 5 人的近期战绩、常用位置、当前英雄表现、出装倾向、常用英雄与敌方克制英雄头像；我方卡片左侧显示当前亮出英雄头像，并显示玩家昵称与近期胜负，同队开黑用不同颜色的边框和「组队 / 疑似组队」标签区分；进入对局后保留胶囊，收起显示时间/比分/KDA，展开看双方 10 人并带敌方梯度与克制参考；选人/大厅/匹配阶段进入即预热全队数据，能拿到敌方标识时连敌方一起加载并显示近期战绩与疑似组队
- 战绩页只保留「战绩指挥台」与「详细战绩」两个视图，原「当前对局」并入对局胶囊
- 匹配中也能点开胶囊查看队伍成员：昵称、段位、近期胜负与场均评分、常用位置前二、常用英雄头像；聊天发送改用客户端聊天身份，失败时自动回退并给出具体报错，多行建议逐条发送
- 活动、魄罗福利、战绩、语音与聊天辅助
- 设置里可统一调整「默认加载局数」，战绩总览随当前场次与模式联动
- 数据默认保存在本机；语音默认识别在本机完成

藏品和皮肤数据通过 LCU 只读获取。魄罗领取/兑换、聊天发送及蓝色精粹购买会执行对应操作；程序不修改客户端文件、不代付。

## 从源码运行

需要 Windows x64、Node.js 22、Python 3、Visual Studio 2022 C++ Build Tools 和 .NET Framework 4。

```powershell
npm ci
npm run setup:models
npm run dev
```

开发环境需要管理员权限。不连接客户端时，可访问 `http://127.0.0.1:5199/?mock=1` 查看合成演示数据。

## 构建

```powershell
npm ci
npm run setup:models
npm test
npm run pack
```

产物位于 `release/LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip`（时间戳为打包完成时的北京时间）。构建脚本会编译 Windows 原生输入模块、生成前端、组装便携目录并生成 ZIP。

下载页校验：`npm run test:site`（开发期使用本机 Chrome 直接打开 `file://.../site/index.html`，检查资源、交互、视口并截图到 `.tmp/site-check/`）。

线上发布校验：`npm run verify:online`（读取线上首页与 `api/latest.json` 的 HTTP `Last-Modified`，要求与包文件名时间戳相差不超过 2 小时，并核对线上版本、文件名、大小与本地一致）。

语音模型首次运行 `setup:models` 时从上游下载，并按 `resources/models/asr-zh/MODEL.json` 校验 SHA256；模型不纳入 Git 仓库。

## 命令行

```powershell
node cli/lol.js status --json
node cli/lol.js collection --json
node cli/lol.js analyze --text "星之守护者 阿狸" --json
node cli/lol.js skin 103014 --json
node cli/lol.js plans --json
```

CLI 需要 Node.js 18+ 和已登录的客户端，权限不足时会请求提权重试。

## 目录

```text
src/         React 界面
electron/    Electron 主进程、IPC 与系统集成
core/        数据访问、分析、聊天、语音和购买逻辑
cli/         命令行入口
data/        随产品分发的静态数据
demo/        官网合成演示数据
site/        下载页源码（纯静态，可直接打开）
resources/   本地语音模型与许可证
vendor/      League Akari 精选源码及原生输入模块
tools/       构建、模型准备和启动工具
tests/       自动化测试
build/       应用图标
skills/      Agent Skill
```

## 许可

项目代码采用 [MIT](LICENSE)。第三方源码、模型、图标与数据分别遵循其原始许可，详见 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md) 和 [LICENSE](LICENSE) 中的数据来源声明。
