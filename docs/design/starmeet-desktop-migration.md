# StarMeet 台式机迁移计划

Status: Unreleased

**当前只准备 GitHub 交接。** 功能开发暂停，未在目标机安装、搬迁数据库或开启后台采集。以下以 Windows 台式机、PowerShell 和全新 SQLite 数据目录为默认方案。若需要保留原机的真实资料库或用户数据，先按下文的「已有数据」流程准备副本，再启动服务。

## 1. 从 GitHub 取回项目

| 交接物 | 用法 |
| --- | --- |
| [开发分支](https://github.com/gamesushi/memos/tree/feature/spaces-calendar) | 日常开发和运行。勿直接使用默认分支 `main` |
| [交接包分支](https://github.com/gamesushi/memos/tree/handoff/starmeet-desktop) | 离线备用，含 `StarMeet-handoff.zip`、SHA-256 和接手说明。无需合并到源码分支 |
| [阶段报告](./starmeet-handoff.md) · [开发计划](./shared-schedule.md) · [工作规则](../../AGENTS.md) | 了解功能边界、测试结果、已知风险与暂停状态 |

优先克隆开发分支。目标机准备 Git、Go 1.27.4、Node.js 24 和 pnpm 11.0.1。首次安装依赖需要网络。以下命令在新目录的父目录执行。已存在项目时先检查分支与本地改动，避免覆盖工作区。

```powershell
git -c core.autocrlf=false clone --branch feature/spaces-calendar --single-branch https://github.com/gamesushi/memos.git StarMeet
Set-Location StarMeet
git config --local core.autocrlf false
git status -sb
git log -7 --oneline --decorate
git merge-base --is-ancestor 07b26a5d3abc7a43bf3a4afa863486c808137916 HEAD
if ($LASTEXITCODE -ne 0) { throw "缺少 StarMeet 交接基线，请核对仓库和分支" }
go version
node --version
pnpm --version
```

交接包封存于 `07b26a5d3`，最后一个功能提交为 `2bf54fafa`，数据库版本为 `26.12.13`。本计划在封包后补充。包内「未推送」是封包时的历史说明。成功克隆并通过上述检查后，无需再次导入 `StarMeet-local.bundle`。后续若有新迁移，先按对应版本复核迁移说明。

**备用方式**　从交接包分支下载名为 `StarMeet-handoff.zip` 的文件。先核对哈希，再解压并读 `START-HERE.md`。解压后的 `source/` 是当时的跟踪文件快照，不含 Git 历史。预览可以直接打开 `StarMeet-mobile.html`。启动纯源码快照时，按阶段报告中无 Git 元数据的命令注入版本。增量包只适用于已有 `7bc39678b` 基线的仓库。

```powershell
$expected = "ddaed83cc27ac42c52cca9816ef714fe5879136d86df3a337ee00ef8eeffceb6"
if ((Get-FileHash -LiteralPath .\StarMeet-handoff.zip -Algorithm SHA256).Hash -ne $expected) { throw "交接包校验失败" }
```

## 2. 选择数据来源

**默认新建。** 目前尚未上线。原机「星空ライブ部」「星野澪」等属于演示样本，截图中的账号、演出、报名和足迹不会从 GitHub 自动恢复。真实 Eventernote 收录量、历史完整度和同步进度需在目标实例重新确认。空库首次启动后创建管理员、第二个测试账号和测试群，邀请对方加入。

**已有数据。** 只有需要保留真实资料时才采用。先确认原机实际使用的驱动、数据目录、配置和附件后端。停止原机写入，保留原库和当前程序版本。SQLite 停服后完整复制数据目录，包括存在的 WAL、SHM 与附件。MySQL 或 PostgreSQL 使用一致性备份恢复到独立测试库。另行核对外部附件存储、ICS 文件和配置路径。通过受控私有渠道搬运数据及必要密钥，禁止提交到 GitHub。不要把临时演示库当成真实资料库。

- 对恢复库先做隔离演练，再决定是否切换。避免两台机器同时对同一批任务同步、自动发布或推送。切换前比对群数、成员数、已发布日程、档案条数、历史游标及附件抽样。用第二个账号检查跨群访问和地点可见性。
- 服务启动会执行迁移。只允许对副本做首次升级验证。回退时停止新服务，恢复升级前的匹配版本、数据库、附件和配置。不要用旧二进制直接打开升级后的数据库。
- 下节命令只用于全新 SQLite 实例。已有数据时替换为已核准的目标目录和驱动配置。宿主环境、浏览器会话、Windows 计划任务和后台进程都不随 Git 迁移。

## 3. 在台式机本地试跑

在克隆得到的项目根目录打开两个 PowerShell 终端。先检查端口 8081 与 3001 是否空闲。后端仅监听本机，首次运行关闭 Eventernote 默认发现和回填。

**终端 A · 后端**

```powershell
$env:MEMOS_EVENTERNOTE_DISCOVERY = "off"
$data = Join-Path $env:LOCALAPPDATA "StarMeet\desktop-pilot"
if (Test-Path -LiteralPath $data) { throw "目标目录已存在，请确认是本次试用库后再复用" }
New-Item -ItemType Directory -Path $data | Out-Null
go run -buildvcs=true ./cmd/memos --addr 127.0.0.1 --port 8081 --driver sqlite --data "$data"
```

以后启动同一试用库时，在根目录重新设置上面两个变量，直接运行最后一行。数据保留在代码仓库之外。若台式机已有其他 Memos 实例，先检查是否继承了其他实例的 DSN、推送或配置环境变量。

**终端 B · 前端**

```powershell
Set-Location web
pnpm install --frozen-lockfile
$env:DEV_PROXY_SERVER = "http://127.0.0.1:8081"
pnpm exec vite --host 127.0.0.1 --port 3001 --strictPort
```

浏览器打开 `http://127.0.0.1:3001/`。原机的 `localhost:18351` 地址只用于当时的预览。台式机本机回环地址不能从另一台手机直接访问。真机联调、局域网访问和长期自启动方案等本地验收通过后另行决定，勿直接对公网开放开发服务器。

## 4. 验收与切换

| 顺序 | 检查 | 通过标准 |
| --- | --- | --- |
| A · 版本 | 核对分支、基线、工具链及启动日志 | 处于开发分支，包含封包基线，首次迁移成功，重启使用同一数据目录 |
| B · 核心流程 | 跑[阶段报告](./starmeet-handoff.md)的 13 个快速回归用例。另在 `web` 运行 `pnpm test` 和 `pnpm build` | 记录实际测试数量、失败和运行环境。不要照抄原机结果 |
| C · 手机体验 | 浏览器切换到 390 × 844，使用两个测试账号邀请、投稿审核、招募、撤回、返图、名片关注 | 日语界面可用，待审者看不到新招募地点，退出后失去群权限。Cosplay 保持隐藏 |
| D · 真实资料 | 待用户确认需要运行同步后，在后端终端设 `$env:MEMOS_EVENTERNOTE_DISCOVERY = "on"` 并重启，确保有群 | 检查最新收录、档案进度、失败状态和下次检查时间。抽样对照来源，重启后可续传。不要把虚构样本计入真实性验收 |
| E · 交付 | 记录目标提交、数据库版本、数据目录、备份位置、启用的来源和待解决问题 | 确认目标机可独立运行后再停用原机相关服务，保留可回退副本 |

默认发现开关不控制已启用的艺人订阅及其他群来源。恢复已有实例时要另外核对订阅和推送，按需暂停。后台发现与历史回填依赖后端进程，关机、睡眠或停止服务时无法持续工作。外站限流时保留退避，不要重复启动或绕过限制。自动收录不会自动发布到每个群，只有管理员主动授权的来源才会自动发布。

## 5. 给接手 AI 的说明

> 从 gamesushi/memos 的 feature/spaces-calendar 接手。先读 AGENTS.md、docs/design/starmeet-desktop-migration.md、docs/design/starmeet-handoff.md 和 docs/design/shared-schedule.md。核对提交和本机环境。当前目标是迁移与验证，保留 main，暂停功能开发。优先使用独立试用目录，勿覆盖旧库，勿上传数据或密钥。星野澪是虚构样本，真实资料需独立核实。先报告两账号验收和同步状态、遗留风险及回退方法。没有新指示不要发布、推送、启用外部任务或开展远征助手等新功能。
