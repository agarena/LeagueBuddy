# AGENTS.md

## 提交纪律（务必遵守）

本项目模块多、上下文复杂、以「小块验证 + 连续迭代」的方式推进，**任何阶段性成果都要及时提交，禁止让大量改动长期停留在未提交状态**：

- 每完成一个可独立验证的小块（功能 / 修复 / 文档 / 测试），通过验证后立即 `git commit`，不要攒到最后一次性提交。
- 提交前用 `git status` 核对改动范围，只暂存本次相关文件；发现不明来源的改动先确认归属，不要覆盖。
- 提交前至少跑 `npm test`；涉及前端界面或打包时再跑 `npm run build`。验证不通过不提交。
- 提交信息用中文写清「改了什么、为什么」，一个提交聚焦一件事。
- 禁止提交凭据、密钥、真实用户隐私数据（如含真实昵称的导出图）和本地产物（`dist/`、`release/`、`userdata/` 等）。
- 未经用户明确同意，不要 `git push` 到远端。
- 接手任务时先看 `git status` 与 `git log -5`，确认当前基线；有未提交改动先说明再动手。

## 唯一测试入口与版本口径（务必遵守）

测试和交付一律以**最终打包产物**为准，按普通用户的真实使用方式验证（只通过桌面快捷方式打开应用、在界面上点点点）；不得要求用户运行命令行、脚本或开发模式。

- 桌面上只有一个测试入口：「LeagueBuddy 测试版」快捷方式，固定指向 `release/current/LeagueBuddy/LeagueBuddy.exe`（便携版结构：外层启动器 + `程序文件/`）。
- 测试快捷方式带测试专用参数 `--test-auto-exit=20`（单次启动最多 20 分钟自动正常退出，避免测试忘关占用文件）；该参数只加在快捷方式上，正常启动与正式发布不带参数、行为不变。
- 每次要让用户测试前，必须用**最新已提交代码**重新打包，并覆盖到 `release/current/LeagueBuddy/`；覆盖时保留 `程序文件/userdata/` 里的用户数据。桌面快捷方式不需要重建。
- `release/` 下只保留 `release/current/`（当前最新版文件夹与唯一一份最新 zip 安装包）。不得在 `release/`、项目根目录、`site/` 或其他位置并存其他可运行的旧版本/旧安装包；旧版本一律移出项目隔离。
- 产物只保留一份：重建时直接覆盖 `release/current/`，不保留历史构建副本或 `.icon-ico` 等打包残留；需要查看或重建历史版本时，通过 git 对应提交处理。
- 工作区只保留唯一最新源码、唯一 `site/` 部署目录和唯一最新构建产物；实验原型、临时构建目录（`.tmp/`）、历史截图/计划稿等不再使用的内容不留在工作区，历史靠 git 留存。
- 每次发布站点后必须运行 `npm run verify:online`：线上首页与 `api/latest.json` 的 HTTP `Last-Modified` 与包文件名时间戳（`YYYYMMDDHHMM`，北京时间）相差不得超过 2 小时，且线上版本号、zip 文件名、大小、SHA256 必须与本地一致。校验不通过视为发布未完成。
- 交付前确认：桌面快捷方式仍指向 `release/current/LeagueBuddy/LeagueBuddy.exe`，且该产物来自最新提交（打包内容与源码一致）。
- 任何要把文件保存到用户电脑供其打开的功能（导出 JSON、生成/下载图片等），必须先弹出系统「另存为」文件选择窗口让用户选保存位置；用户取消时不写文件。

## 版本号口径（务必遵守）

- **对外发版必须递增第二位版本号（次版本号）**，例如 `1.0.0 → 1.1.0`；**内部更新递增第三位版本号（修订号）**，例如 `1.1.0 → 1.1.1`。
- 发版时同步更新下列位置的版本号并重新打包：`package.json`、`package-lock.json` 根版本、`site/api/latest.json`、`site/index.html`、`site/changelog.html`、`README.md`、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js`。`tests/release-stamp.test.js` 中的 `1.0.0` 只是包名解析用例，无需跟随。

## 常用验证入口（给 AI/开发者自检，不是给用户的操作方式）

- 全量测试：`npm test`（编译原生输入模块与 vendor 后运行 `tests/*.test.js`）
- 前端构建：`npm run build`（产物在 `dist/`）
- 下载页静态校验：`npm run test:site`（本机 Chrome 直接打开 `file://.../site/index.html`，跑交互与多视口截图，截图存 `.tmp/site-check/`）
- 线上发布校验：`npm run verify:online`（核对线上版本/文件名/大小一致，且 `Last-Modified` 与包文件名时间戳差 ≤ 2 小时）
- 打包便携版：`npm run pack`（产出 `release/portable/LeagueBuddy/` 与 `release/LeagueBuddy-<版本>-<YYYYMMDDHHMM>-x64.zip`，随后需覆盖到 `release/current/`）
- 从源码启动已构建版本：`npm run start`（需管理员权限读取客户端连接信息）
- 开发模式：`npm run dev`（合成演示数据：`http://127.0.0.1:5199/?mock=1`）
