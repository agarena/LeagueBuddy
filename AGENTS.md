# AGENTS.md

本文件供后续迭代（包括 AI 与开发者）遵守。接手任务先看 `git status`、`git log -5` 和本文件；有未提交改动先说明再动手。

## 当前版本状态（排查用户反馈用，每次更新/发版后必须同步本表）

| 项目 | 当前值 |
| --- | --- |
| 本地最新版本（源码 / 测试版） | **1.2.0**（对外发布版，已完整打包并同步到 `release/current/`） |
| 本地最新提交 | `main` 分支最新提交（单分支开发，不再列出旧分支；旧分支与临时 worktree 已清理） |
| 本地测试版产物 | `LeagueBuddy-1.2.0-202612251906-x64.zip`，117,964,526 B，SHA256 `B2413F11B1926D93062519165B3E7F4A11EFE922B49E2B7AEFC62CA7AF15A514`；已用 `release:current` 覆盖到 `release/current/LeagueBuddy/`（保留 `程序文件\userdata\`），桌面「LeagueBuddy 测试版」快捷方式启动验收通过 |
| 对外发布版（下载页当前版本） | **1.2.0**（2026-12-25 发布） |
| 线上安装包 | `LeagueBuddy-1.2.0-202612251906-x64.zip`，117,964,526 B，SHA256 `B2413F11B1926D93062519165B3E7F4A11EFE922B49E2B7AEFC62CA7AF15A514` |
| 内测版下载入口 | 当前无内测入口；入口页面版本保留在提交 `b26fc4c`，待需要时可原样加回（`tests/site.test.js` 的内测断言为存在才校验） |
| 线上版本信息来源 | `site/api/latest.json`（`version` / `publishedAt` / `downloadUrl` / `sha256` / `size`） |

规则：**本地代码/功能修改（内部更新）和对外发布完成后，必须同步更新上表，避免版本记录偏移**：
- 内部更新：递增第三位版本号，更新本地版本与本地测试版产物行；`对外发布版` 行和 `site/` 保持不动（除非同时上线）。
- 对外发布：递增第二位版本号，同时更新本地版本行与对外发布版行（版本、包名、大小、SHA256、发布日期）。
- 纯文档提交（只改说明文件、不改程序行为）不强制递增版本号，但若涉及版本描述必须与上表一致。
- 收到反馈时先确认用户版本号对应上表哪一行。不要只改 `package.json` 而漏掉本表。

## 提交纪律（务必遵守）

本项目模块多、上下文复杂、以「小块验证 + 连续迭代」方式推进。**任何阶段性成果都要及时提交，禁止让大量改动长期停留在未提交状态**：

- 每完成一个可独立验证的小块（功能 / 修复 / 文档 / 测试），通过验证后立即 `git commit`，不要攒到最后一次性提交。
- 提交前用 `git status` 核对改动范围，只暂存本次相关文件；发现不明来源改动先确认归属，不要覆盖。
- 提交前至少跑 `npm test`；涉及前端界面或打包时再跑 `npm run build`。验证不通过不提交。
- 提交信息用中文写清「改了什么、为什么」，一个提交聚焦一件事。
- 禁止提交凭据、密钥、真实用户隐私数据（如含真实昵称的导出图）和本地产物（`dist/`、`release/`、`userdata/` 等）。
- **未经用户明确同意，不要 `git push` 到远端，不要发布上线。**
- **只用单分支**：仓库只保留一条主线分支 `main`，所有改动直接提交到 `main`；不新建并行功能分支、实验分支、备份分支或临时 worktree，历史靠 `main` 上的提交留存。远程 `origin` 只在用户明确要求时手动推送。
- 工作区只保留唯一最新源码、唯一 `site/` 部署目录和唯一最新构建产物；实验原型、临时构建目录（`.tmp/`）、历史截图/计划稿等不留在工作区，历史靠 git 留存。旧版本产物移出项目隔离。

## 版本号口径（务必遵守）

- **对外发版必须递增第二位版本号（次版本号）**，例如 `1.0.0 → 1.1.0`；**内部更新递增第三位版本号（修订号）**，例如 `1.1.0 → 1.1.1`。
- **内部更新（本地修改，未上线）**：同步更新本地版本号 `package.json`、`package-lock.json` 根版本、`README.md`、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js`，并更新本文件顶部「当前版本状态」中的本地版本行（打包后补上测试版产物 zip 名）。**不要改动 `site/api/latest.json`、`site/index.html`、`site/changelog.html`**，它们只描述对外发布版，提前改会导致线上版本号与线上安装包不一致。
- **对外发版（上线）**：用户明确说「更新线上版 / 更新网站 / 更新 GitHub / 发布 x.y.z」等任何表示对外发布的指令，都视为一次完整的对外发版，必须同时更新 WorkBuddy 网站与 GitHub 两端（任何一端不得单独更新）。同步更新全部位置：`package.json`、`package-lock.json` 根版本、`site/api/latest.json`、`site/index.html`、`site/changelog.html`、`README.md`、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js`；`site/index.html` 还需同步下载文件名、大小、SHA256、发布日期；`site/api/latest.json` 的 `version` / `publishedAt` / `notes` / `downloadUrl` / `sha256` / `size` 必须与最终线上 zip 一致；同时更新 GitHub 上的同版本 tag、Release、更新说明与安装包（见下文「下载发布页与线上地址」）；最后同时更新本文件顶部「当前版本状态」的本地版本行与对外发布版行。两端必须使用同一个版本号、同一份便携版 zip（大小与 SHA256 一致）和同一份更新说明。
  `tests/release-stamp.test.js` 中的 `1.0.0` 只是包名解析用例，无需跟随。
- 每次更新版本记录后自检：本文件顶部表格的本地版本必须等于 `package.json` 的 `version`，对外发布版必须等于 `site/api/latest.json` 的 `version`。

## 连接与启动体验约定（只走 WeGame，行为完全对照 League Akari）

参考对象：League Akari `v1.5.1` / `dev`（GitHub `LeagueAkari/LeagueAkari`，当前 MIT；它曾于 v1.3.0–v1.4.3 使用 GPL-3.0，v1.4.4 起改回 MIT）。对照的是它的连接与启动体验，不能只做「能连上」的简化版：

- **只面向 WeGame 启动链路**，不走 TCLS 客户端。自动发现 WeGame / 英雄联盟安装位置：
  - 读 `HKCU\Software\Tencent\LOL` 的 `InstallPath`、`HKCU\wegame\DefaultIcon`，以及各盘符 `WeGameApps\英雄联盟`、常见 WeGame 安装目录/快捷方式/运行进程；
  - 识别 `WeGameLauncher\launcher.exe`、`Launcher\Client.exe`、`wegame.exe` 等可执行文件；用户指定路径可作为兜底并记住；
  - 找不到时展示明确原因和「选择 WeGame 位置」入口，而不是静默失败。
- **后台持续观测客户端进程（像 Akari 的 LeagueClientUx 轮询）**：
  - 定期读取 `LeagueClientUx.exe` 的 PID / 命令行（端口、token、region、rso platform id 等）；未连接时高频轮询，连接后降低频率；
  - 建立 LCU WebSocket 连接后监听关闭事件：游戏关闭、客户端退出或仅 UX 关闭时，**自动断开并清理连接状态、停止依赖该连接的界面状态**，不需要用户点任何按钮；
  - 游戏重新打开后，进程列表出现新客户端时**自动重新连接并刷新界面/数据**，无需手动刷新或点「重新连接」；
  - 兼容仅关闭 UX、LeagueClient 仍在运行的情况：缓存最后成功连接的凭据，在条件满足时尝试恢复连接一次；多个客户端时显示可连接列表，只有一个客户端时自动连接；
  - 连接过程中目标进程消失应立即停止尝试；连接失败（非连接被拒）要记录并向界面报告错误，不能无限卡在「连接中」。
- **启动入口**：未连接时首屏直接显示「启动 WeGame」快捷入口（带检测到的路径/图标，点击后脱离启动 WeGame 并提示启动结果），用户点一下即可；启动后继续由上述后台观测自动完成连接。已连接时显示当前召唤师与连接状态，可查看/切换客户端。
- 必须覆盖并验证三种场景，行为与 Akari 一致：
  1. 先启动英雄联盟（经 WeGame）再启动工具：工具启动后自动发现并连接，无需手动刷新。
  2. 先启动工具再启动英雄联盟：工具显示 WeGame 启动入口；点击启动 WeGame 并登录后自动连上；若用户自己从外部打开游戏，也能自动连上。
  3. 两者都已启动后：关闭游戏/客户端时工具自动进入未连接状态并停止相关逻辑；再次打开游戏时自动重新连接，全程无需额外操作。
- **报错提示规范**：
  - **已知问题**（如未启动客户端、未找到 WeGame、lockfile 为空、缺少读取凭据权限、提权被取消、启动失败、更新检查失败等）：给出用户可读的原因 + 明确解决步骤/对应按钮。
  - **未知问题**：显示错误摘要和可复制的完整错误信息（含错误码、时间、版本、系统/路径等现场信息，或指向 `startup.log`），提供「复制错误信息」按钮，便于用户发给我们排查；不得只弹无内容的失败或静默空白。

## 下载发布页与线上地址（务必遵守）

- 下载页源码在 **`site/`**（纯静态、双击可本地打开），主要文件：
  - `site/index.html`：首页、下载按钮、版本号、包名、大小、SHA256、发布日期
  - `site/changelog.html`：更新日志（网站更新 / 安装包更新）
  - `site/api/latest.json`：软件自动更新与线上校验读取的版本信息
  - `site/assets/downloads/`：安装包与可选语音模型包（`site/assets/downloads/` 被 `.gitignore` 忽略，不提交）
- 线上地址：**https://skin-advisor-58797.app.workbuddy.host/?sharecode=2SLFJLFSPC**
  - 站点由 WorkBuddy 托管（站点名「皮肤决策助手官网」，domainPrefix `skin-advisor-58797`），同目录覆盖发布，链接与 sharecode 不变。
  - 平台有分享码门禁：不带 `?sharecode=2SLFJLFSPC` 会 403；软件内置请求（`core/app-update.js`、`core/bili-map.js`、`site/api/latest.json` 的 `downloadUrl`）必须带 sharecode。
  - **桌面版 WorkBuddy 直接使用内置 `workbuddy_sites_deploy` 工具发布**（2026-12-25 用户明确说明并验证可用：此前“AI 不得自动发布”的 HC 限制是给外部 Agent 写的，桌面版 WorkBuddy 不受此限）。参数：`directory` 为 `site/` 绝对路径、`language=static`、`entryHtml=index.html`、`domainPrefix=skin-advisor-58797`、`userAskedToPublish=true`（仅在用户当次明确要求发布时置 true）；发布完成后必须运行 `npm run verify:online` 与公网独立检查。只有内置工具明确报错且不可重试时，才把 `site/` 交用户手动覆盖发布。
  - 提示：`workbuddy_sites_deploy` 为整目录打包上传；为控制上传体积（约 ≤255MB 上限）且不重复传未变化的模型包，可把模型包 zip 本地备份移出 `site/assets/downloads/` 再发布（远端已存在且覆盖不删除缺失文件，发布后仍须 HEAD 校验模型包 URL 返回 200 且大小一致）。
  - 当前发布工具的整目录覆盖只做覆盖/新增，**不会删除远端已存在但本地缺失的旧文件/旧安装包**；发布后若发现旧包仍可访问，如实告知用户，不要谎报已删除。
  - **未经用户明确同意，不得执行发布上线或 `git push`。**
- **对外发布必须同时更新网站与 GitHub 且版本一致（务必遵守）**：
  - 用户单独说「更新网站」或单独说「更新 GitHub」，都视为要求完整对外发版：必须在**同一发布批次**同时更新 WorkBuddy 网站与 GitHub（`agarena/LeagueBuddy`），不能只更新其中一端而让另一端停留在旧版本。
  - 两端必须使用**同一个版本号、同一份便携版 zip（大小与 SHA256 一致）、同一份更新说明**；GitHub 开源版源码（tag 对应提交）与网站版本文件也必须一致。
  - 同步内容至少包括：
    - **网站端**：同步 `site/`（`api/latest.json`、`index.html`、`changelog.html`、下载目录 zip）并完成 WorkBuddy 覆盖发布与 `npm run verify:online` 校验；
    - **GitHub 端**：把发布版本的 `main` 提交推送到 `origin`（`git push origin main`，若本地已有未发布的内部提交，按发布版本对应的提交推送，避免把未发布内部版本带到 GitHub 默认分支）；
    - 创建并推送与发布版本号一致的 tag（如 `v1.1.38`，与 `package.json`、`site/api/latest.json` 的 `version` 一致）；
    - 创建/更新对应的 GitHub Release，Release 标题、发布日期与更新说明必须与 `site/api/latest.json` 的 `notes`、`site/changelog.html` 当前版本条目一致，并设为 Latest；
    - 在 GitHub Release 附件中上传与站点完全相同的最终便携版 zip（大小、SHA256 一致）；语音模型包如有更新一并同步；
    - GitHub 仓库内版本文件（`package.json`、`README.md`、`site/api/latest.json` 等）已推送，GitHub 默认分支显示的版本与下载页一致。
  - 若用户只要求本地准备站点/打包、尚未明确说更新网站或 GitHub，则不要提前 `git push` 或发布上线；一旦用户明确说更新网站或更新 GitHub 中的任意一个，网站发布与 GitHub 同步都属于必做步骤，不得只做一端。
  - 发布完成后除 `npm run verify:online` 外，还要核对 GitHub 上的 tag / Release / 附件版本与线上站点一致（可用 `git ls-remote --tags origin`、`gh release view v<版本>` 或在 GitHub 页面确认）。

## 打包与发布流程（务必按顺序）

### 1. 打包便携版

- 打包命令：`npm run pack`（会先 `vite build`、`electron-builder --win --dir`，再由 `tools/package-portable.mjs` 组装便携目录、编译启动器与 `LeagueBuddyUpdater.exe`、打包 zip 并用 `tools/reorder-zip.py` 重排条目）。
- 产出：
  - `release/LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip`（时间戳为打包完成时的北京时间，可用 `PACK_STAMP=YYYYMMDDHHMM` 覆盖；已按发布规则重排，输出末尾会打印最终 SHA256）
  - 便携目录 `release/portable/LeagueBuddy/`（外层启动器 `LeagueBuddy.exe` + `使用说明.txt` + `程序文件/`；内层主程序固定为 `LeagueBuddyCore.exe`，`程序文件/LeagueBuddy.exe` 只是给旧版更新器校验用的转发入口，首次启动会被主程序清理；`程序文件/` 还含 `LeagueBuddyUpdater.exe`）
- 随后运行 `npm run release:current`（`tools/update-current.mjs`）：把产物覆盖到 `release/current/LeagueBuddy/` 并**保留 `程序文件\userdata\`**，把唯一 zip 放到 `release/current/` 并清理 `release/` 下其余目录/旧 zip。也可手动覆盖，但必须保留 `程序文件\userdata\`。
- 最终 `release/` 下只保留 **`release/current/`** 一份最新文件夹（`release/current/LeagueBuddy/`）和 **唯一一份**最新 zip（放在 `release/current/` 内）；清理 `release/win-unpacked`、`release/portable`、旧 zip、`.icon-ico` 等残留，不保留历史构建副本。
- 主包不包含本地语音模型（`resources/models/asr-zh` 的模型二进制）；打包前确认不会误打入主包，`tests/packaging.test.js` 有守护。

### 2. 对外发布的站点同步（需用户明确同意上线后执行）

1. 用 `npm run site:sync -- --zip release/current/LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip --notes "<更新说明>" [--releases-file <releases.json>]`（`tools/sync-release-site.mjs`）同步站点：复制最终 zip 到 `site/assets/downloads/`（只保留最新主包与模型包，删除旧主包）、重算大小/SHA256、稳妥更新 `site/api/latest.json`（保留 `schemaVersion:1` 与 `models`，可选写入 `releases`）、更新 `site/index.html` 与 `site/changelog.html` 当前版本条目，并把首页/版本 JSON/更新日志 mtime 对齐到包文件名时间戳。该工具不会上传或部署。更新说明可先写到文件再用 `--notes-file`，避免命令行转义问题。
2. 同步更新 README、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js` 等版本号（对外发版时这些位置必须与最终版本一致）。
3. **上传/发布前必须按已验证规则重排 zip 条目**（规避平台 WAF 对 PE 内容的拦截）：
   - 非 PE 文件在前；
   - `.exe` / `.dll` / `.node` 等 PE 条目按路径深度（斜杠数量）排序排在末尾，深路径 PE（如 sherpa-onnx / akari 原生模块）在最后；
   - 所有条目设置 UTF-8 标记 `flag_bits = 0x800`；
   - 重排后逐文件校验内容与重排前完全一致，**重排会改变 zip 字节，必须重新计算 SHA256 和大小**，并同步回 `site/api/latest.json`、`site/index.html`、`site/changelog.html`、`README.md` 等所有展示位置；
   - 文件名保持 `LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip`（不要加 `-main` 等后缀）。
4. 对齐时间戳：让 `site/index.html` 与 `site/api/latest.json` 的修改时间（上传后体现为 HTTP `Last-Modified`）与包文件名时间戳相差不超过 **2 小时**（必要时发布前用 `utime` 调整文件 mtime，不改内容）。
5. 部署网站：把更新后的 `site/` 整目录覆盖发布到 WorkBuddy 原站点（上传总量上限约 255MB，注意 `site/` 体积；桌面版 WorkBuddy 优先用内置 `workbuddy_sites_deploy` 直接覆盖发布，参数见上节）。
6. **同步更新 GitHub 上的版本**：无论用户说的是「更新网站」还是「更新 GitHub」，在用户确认对外发布后都必须完成本步骤：推送发布版本的 `main` 提交到 `origin`、推送与版本号一致的 tag（如 `v1.1.38`）、创建/更新 GitHub Release 并设为 Latest（说明与 `site/api/latest.json`、`site/changelog.html` 当前版本一致），并上传与站点相同的最终便携版 zip 到 Release 附件；核对仓库版本文件与 Release 版本均与下载页一致（详见「下载发布页与线上地址」）。不得只更新网站或只更新 GitHub 其中一端。
7. 发布后运行 **`npm run verify:online`**，必须全部通过（否则视为发布未完成）：
   - 线上首页与 `api/latest.json` 的 HTTP `Last-Modified` 与包文件名时间戳（`YYYYMMDDHHMM`，北京时间）相差不超过 2 小时；
   - 线上版本号、zip 文件名、大小、SHA256 必须与本地 `site/api/latest.json` 一致；
   - 首页引用最新包名并显示最新版本号；线上 zip 可访问且 `Content-Length` 与本地大小一致；
   - GitHub 上的 tag / Release / 附件版本与线上 `site/api/latest.json` 一致。
8. 建议再做一次公网独立取证（首页、latest.json、zip HEAD、changelog、旧文件残留情况，以及 GitHub Release/tag），把结果如实告诉用户。

## 唯一测试入口与交付纪律（务必遵守）

测试和交付一律以**最终打包产物**为准，按普通用户的真实使用方式验证（只通过桌面快捷方式打开应用、在界面上点点点）；不得要求用户运行命令行、脚本或开发模式。

- 桌面上只有一个测试入口：「**LeagueBuddy 测试版**」快捷方式，固定指向 `release\current\LeagueBuddy\LeagueBuddy.exe`。
- 测试快捷方式**不带自动退出参数**（用户已要求去掉启动时长限制），测试结束手动关闭窗口即可。
- 每次要让用户测试前，必须用**最新已提交代码**重新打包，并覆盖到 `release/current/LeagueBuddy/`；覆盖时保留 `程序文件\userdata\` 里的用户数据。桌面快捷方式不需要重建。
- 交付前确认：桌面快捷方式仍指向 `release/current/LeagueBuddy/LeagueBuddy.exe`，且该产物来自最新提交（打包内容与源码一致）；用与用户相同的入口打开程序并用截图/日志等证据确认新功能真实出现，没有证据不要声称「已完成/可以测试」。
- 启动异常日志固定写入 `程序文件\userdata\startup.log`，反馈问题时引导用户提供该文件。
- 便携版约定（1.1.56 起）：外层 `LeagueBuddy.exe` 与内层主程序 `LeagueBuddyCore.exe` 不同名；启动器传 `--from-launcher`，用户直接双击内层主程序时会自动转交外层启动器；首次启动在桌面创建一次 `LeagueBuddy.lnk`（记录在 `userdata/data/desktop-shortcut.json`，用户删除后不再检查、不再重建）；`docs/使用说明.txt` 保持精简（启动/连接/排查/数据位置，约 2KB），新增用户向说明前先确认是否真的必要。
- 任何要把文件保存到用户电脑供其打开的功能（导出 JSON、生成/下载图片等），必须先弹出系统「另存为」文件选择窗口让用户选保存位置；用户取消时不写文件。

## 常用验证入口（给 AI/开发者自检，不是给用户的操作方式）

- 全量测试：`npm test`（编译原生输入模块与 vendor 后运行 `tests/*.test.js`）
- 前端构建：`npm run build`（产物在 `dist/`）
- 下载页静态校验：`npm run test:site`（本机 Chrome 直接打开 `file://.../site/index.html`，跑交互与多视口截图，截图存 `.tmp/site-check/`）
- 线上发布校验：`npm run verify:online`（核对线上版本/文件名/大小/SHA256 一致，且 `Last-Modified` 与包文件名时间戳差 ≤ 2 小时）
- 打包便携版：`npm run pack`（产出 `release/portable/LeagueBuddy/` 与已重排的 `release/LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip`），随后运行 `npm run release:current` 覆盖 `release/current/` 并清理其余产物
- 快速同步测试版（不生成 zip）：`npm run sync:current`（vite build + electron-builder --dir，只把新 `app.asar` 覆盖到 `release/current/LeagueBuddy/程序文件/resources/`，保留 userdata，约 1 分钟；用户要求平时改动用它测试，只有用户明确说「打包」时才跑 `npm run pack`）
- 站点发布同步（不部署）：`npm run site:sync -- --zip <zip路径> --notes "<说明>"`；单独重排 zip：`npm run zip:reorder -- <zip路径>`
- 从源码启动已构建版本：`npm run start`（需要时再引导提权，不强制一开始就要管理员）
- 开发模式：`npm run dev`（合成演示数据：`http://127.0.0.1:5199/?mock=1`）

## 项目结构与已知注意点

```text
src/         React 界面
electron/    Electron 主进程、IPC 与系统集成（main.js 启动入口）
core/        数据访问、LCU 连接、分析、聊天、语音和购买逻辑
cli/         命令行入口
data/        随产品分发的静态数据
demo/        官网合成演示数据
site/        下载页源码（纯静态；assets/downloads/ 不入库）
resources/   本地语音模型与许可证
vendor/      League Akari 精选源码及原生输入模块
tools/       构建、模型准备、打包、发布校验和启动工具
tests/       自动化测试
build/       应用图标
```

- `tools/package-portable.mjs` 读取 `package.json` 版本并用 `tools/release-stamp.mjs` 生成北京时间戳；`PACK_UNPACKED` / `PACK_STAGE_DIR` 可绕开本机文件占用，但 `electron-builder` 固定输出 `release/win-unpacked`，二者需对齐。
- `package-portable.mjs` 搬运 Electron 运行时到 `程序文件/` 用的是 rename（移动语义），本次打包后 `release/win-unpacked` 会被搬空，下一次打包必须重新跑 `electron-builder`。
- 读取 asar 内文件一律用 `@electron/asar` 的 Node API，`asar extract-file` 的第二参数是输出路径，误用会覆盖当前目录的 `package.json`。
- 已知发布平台限制：WorkBuddy 覆盖发布不删除远端旧文件；旧包残留需如实说明。

## 客户端设计稿状态

- 旧的客户端高保真原型稿（`prototype/client/`）、配套素材重建脚本（`tools/prepare-client-demo-assets.py`、`tools/client-demo-assets.manifest.json`）以及旧客户端改版参考（`.tmp/room-redesign/`、`.tmp/room-audit/`、`.tmp/room-impl/`）已删除；后续会重新设计客户端设计稿。

## 待办需求记录

- 用户提出的未排期需求统一记录在 `docs/待办需求.md`（滚动条悬停变宽、低配对局/符文页黑屏、记住窗口大小、战利品三合一范围、战绩 MVP/SVP、高清屏字体等），实现或决定不做后同步更新该文件。

## 已屏蔽 / 暂缓功能（记录事实状态）

记录规则：只写实际状态、已知原因和后续安排；原因不明或未经确认的不要补写推测。改回、重做或恢复前先和用户确认。

- 总览页：本页面已隐藏（顶栏移除「总览」入口，`src/pages/OverviewPage.jsx` 未挂载，代码保留），后续重新安排。原因：该功能使用频率极低。原总览页的 AI 选皮肤顾问输入框已迁到「皮肤」页右上角。
- 对局页：`src/pages/BattlePage.jsx` 及海克斯大乱斗助手、喊话与语音工作台自 1.1.29 起未挂载，代码保留；后续需要时再统一接入设置。
- 战绩页顶部分析范围面板：已隐藏（模式口径说明、窗口条、同步状态横幅不再渲染，`src/components/match/ScopeBar.jsx` 保留）。原因：该区域用不到，刷新已合并到顶栏并自动刷新。后续单独优化。
- 战绩页「导出 JSON」「生成分享图」「Elo 实验室」：入口已屏蔽（处理函数与 `EloLabPage.jsx` 保留），后续单独优化。
- 顶栏统一刷新（已完成，不属于暂缓）：各页面单独的刷新按钮已移除，统一由顶栏「刷新」按钮刷新全部数据；悬停刷新按钮展示各数据源刷新频率、上次刷新时间与结果。
- 特殊模式建房：斗魂竞技场、云顶之弈、经典模式、轮换模式及其他非标准人机分组（`BUILDABLE_GROUPS` 之外的队列）在模式菜单标注「暂未支持」且不提供建房，`planAction('lobby:create')` 会直接拒绝；后续逐个测试通过后在 `core/client/room.js` 的 `BUILDABLE_GROUPS` 放开。
- 封号查询：顶栏「封号查询」页签已移除（`src/App.jsx` 不再挂载 `BanQueryPage`，页面文件 `src/pages/BanQueryPage.jsx`、IPC、preload、设置与本地存储保留），当前先搁置；恢复时把页签与 `BanQueryPageMemo` 重新挂回 `src/App.jsx`。页面、收藏、批量管理与本地存储已完成；当前接入第三方 4png / cseu 接口，需要填写对应的 Token / Key（4png 注册免费，免费与付费仅查询速率不同；旧的免密接口 `api.zai1.com` 已停用并提示迁移到 4png）。直连官方方案调研结论：腾讯游戏安全中心处罚查询接口 `https://gamesafe.qq.com/api/proxy/punish_query` 支持通过 `user_id` 传 QQ 号查询处罚/冻结记录，但需要有效的腾讯游戏安全中心登录态，未登录返回 `GsError -6 <auth failed>`，不是免鉴权公开接口。该直连方案未实现，封号查询当前先搁置。
- 匹配音乐：房间顶栏「匹配音乐」开关已移除（`AutomationSwitches.jsx` 不再渲染，`electron/in-game-service.js` 不再在匹配中静音客户端，设置项 `automation.queueMusic` 已删除），后续不再做。
- 房间底部「个人整体战绩 / 队伍合体战绩」条：已下线（`src/client/room/RoomScreen.jsx` 不再挂载 `TeamBar`，`TeamBar.jsx`、`useTeamSynergy.js` 与 `.lb-team*` 样式保留，房间布局去掉底部固定行），原因：用户反馈当前样式太丑、是减分项。后续重新设计后再决定是否放回，需求记录在 `docs/待办需求.md`。
