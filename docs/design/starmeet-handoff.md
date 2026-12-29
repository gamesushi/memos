# StarMeet 阶段报告与 AI 交接说明

Status: Unreleased

> 台式机接手请先看[迁移计划](./starmeet-desktop-migration.md)。源码在 `feature/spaces-calendar`，原始 ZIP 在 [handoff/starmeet-desktop](https://github.com/gamesushi/memos/tree/handoff/starmeet-desktop)。封包时的远端状态仅作历史记录。

**交接结论**　已完成日本「推し活」社区的本地试用版，覆盖邀请入群、发现和发布演出、约伴、返图、同好关注与观演回顾。已提供手机版截图。用户要求暂停开发，先完成交接。尚未上线，尚未确认下一轮功能。交接时只更新文档和交付材料，不改变产品行为。

## 先确认拿到的版本

报告以 2026-12-29 的功能提交为准。下表记录的是本地 Git 引用，未联网刷新远端。文档提交可能位于功能提交之后。

| 对象 | 快照 | 接手时的含义 |
| --- | --- | --- |
| 用户仓库 | [gamesushi/memos](https://github.com/gamesushi/memos) · `feature/spaces-calendar` | 工作分支。保留旧 `main`（`bcdbefe6c`）供对照 |
| 上游基线 | [usememos/memos](https://github.com/usememos/memos) · `d45e355df` | 从新版 Spaces 开发。未迁移旧 Group。该提交到功能基线有 16 个项目提交 |
| 本地记录的远端分支 | `7bc39678b50ef50fa744ad64e89638227e94969c` | 已有日语首页和快捷入口。若只拿到这个版本，会缺少下面 4 个功能提交 |
| 最近功能提交 | `2bf54fafa0dcae0f4844a4825d26780ac2654e02` | 交接时业务代码的核对点。未推送这 4 个提交，未打发布标签 |
| 数据库 | `26.12.13` | SQLite、MySQL、PostgreSQL。MariaDB 走 MySQL 驱动。不要让旧程序读取升级后的库 |

| 本地新增提交，按先后顺序 | 主要内容 |
| --- | --- |
| `7746e8270` | 群内同行、拍摄招募与活动结束后的照片分享 |
| `d034daa36` | 招募人审批、集合地点保护、名片和按活动分组的相册 |
| `dd294e97f` | 手机铃铛、申请与审核消息、集合提醒、返图通知及个人已读状态 |
| `2bf54fafa` | 同好关注与撤销、共同场次、按关注对象筛选群内动态 |

在已有 Git 仓库先读 [AGENTS.md](../../AGENTS.md) 和[开发计划](./shared-schedule.md)。用 `git status -sb` 检查现场，用 `git log -6 --oneline --decorate` 确认提交。用 `git merge-base --is-ancestor 2bf54fafa HEAD` 验证功能基线，退出码 0 表示已包含。若对象不存在，先恢复缺失的增量，勿重新实现一遍。不要重置工作区、覆盖别人改动或把旧 main 合入开发分支。

交接包的 `source/` 是含本文和计划书的完整 Git 跟踪文件快照，可直接阅读。另附的 `StarMeet-local.bundle` 仅供已有基线的 Git 仓库恢复未推送提交，包含 4 个功能提交和 1 个文档提交。两种接手方式选其一，具体操作见包内 `START-HERE.md`。

## 已交付与可见效果

手机演示使用虚构账号和场次。上次本机演示地址为 `http://localhost:18351/spaces/lives`，只有原机器服务仍在运行时才可用。新环境需要创建自己的群，路径中的 `lives` 是示例群标识。随交接包提供的 `StarMeet-mobile.html` 为六张 390 × 844 浏览器视口截图，可离线滑动查看。该文件不连接数据库。

| 手机入口 | 现有体验 | 注意事项 |
| --- | --- | --- |
| 群首页 → 探す → 開催予定 | 查看近期演出，搜艺人、场馆，打开群日程 | 管理组直接发布，成员投稿待审核。资料库收录不等于入群日历 |
| 参加予定 / トーク | 私人意向、推荐演出和相关群讨论 | 想去、购票、确定参加、同行报名和实际到场分别处理。报名不会自动设置计划 |
| 推し友 → 同行者募集 / 撮影仲間募集 | 约伴或拍摄应援物、纪念照，审核报名，查看集合时间和获准地点 | Cosplay 专用功能保持隐藏。招募发起人不占报名数，只有获准者计入 |
| 推し友 → 思い出写真 | 结束后发图、进公演相册、交流 | 相册显示已加载的群内图片。旧招募帖曾把地点写进正文，仍可能全群可见 |
| 推し友 → 推し名刺 → 同じ推し / フォロー中 / 新着 | 找同担，关注同好，展开共同场次数及最近三场，查看对方在本群的帖子 | 允许被关注默认关闭。关闭、撤卡或移除最后一位展示艺人会清除别人对该卡的关注 |
| 記録 → 公開範囲 | 按年查看场次、出演者、场馆。各群独立选择仅自己、仅统计或完整记录 | 默认私密。名片、个人记录和关注名单分别授权。管理员也不能越过个人设置 |
| 铃铛 → 推し活のお知らせ | 跨群汇总公演、推し友、写真，点击进入对应详情 | 社交消息为站内消息。日程 Web Push 另行配置，实机投递未验收 |

## 不能混淆的业务边界

- **三种关注。** 群管理员开启外部来源订阅才允许完整场次自动发布到该群。成员关注艺人用于个人推荐和群内新演出通知。成员关注同好只聚合已经有权限看的本群原帖。三个开关互不代替。
- **共享资料与私人内容。** 实例共享艺人、演出、场馆、历史档案和统计。群内日程、个人选择、讨论和附件仍按群校验。`#event/` 和 `#catalog/` 只用于找话题，不能代替权限条件。没有匿名资料库入口。
- **招募与地点。** 新招募先在线预留编号和地点，再走群内帖子流程。只有发起人和已获批成员可读精确地点。撤回后失去访问权。不能将地点复制进通知、公共帖头、日志或离线发件箱。用户自己写在正文的文字仍按群帖共享。
- **自动发现与历史回填。** 有群时默认启用新着及近期日期发现。历史任务按日本日期翻页、保存进度并重试，历史补全不发群消息。只有已收录记录参与统计，无全站覆盖率承诺。限流或拒绝访问后沿用退避。开发时可设 `MEMOS_EVENTERNOTE_DISCOVERY=off`，该开关不关闭已授权的艺人订阅。大规模对外使用前须复核来源许可。详见开发计划的「跨群共享资料库」。
- **容量目标。** 单群按 1,000 名成员设计。用户已明确千人同时提醒不必作为当前目标。成员搜索、名片展示的前端分批渲染不能证明网络分页或千人并发吞吐。

## 待处理风险与建议验收

**首要核对项是共同场次的类型过滤。** 代码审阅发现 `core/schedule/profile.go` 的 `FanHistory` 通过 `fanKind` 限定演唱会和漫展。`store/schedule_friends.go` 的 `attachSharedConcerts` 校验了双方已参加、对方 `DETAILS`、已结束、已发布且非重复，但没有同样的活动类型过滤。`SetFanPlan` 的服务端校验也未限制活动类型。若双方为普通日程写入 `ATTENDED`，该日程可能进入名片的数量和明细。本次只做静态核对，没有改代码，也未确认实际用户受到影响。

恢复开发后建议先用两个同群账号复现。让一人发布名片并设置完整足迹，两人分别将一场演唱会和一场普通日程标为已参加。预期只出现演唱会。把普通日程放在最新三条内，验证过滤在总数和前三条截取前完成。再分别验证仅统计、私密、撤回授权、退群、取消活动和重复系列。当前足迹对系列按首场计一次，名片排除系列，是否调整该差异留待确认。

其余待评审项按优先级排列。

1. 在真实手机上验证窄屏标签、弹窗返回、长标题换行、图片上传、软键盘遮挡和浏览器通知。演示中「参加予定」可能为空，需在日程详情主动记录个人意向。
2. 复核来源可用性、退避状态、历史游标、跨群隔离和数据库备份恢复。不要把离线解析测试当作外站当前可用的证明。
3. 推进试用前在与 CI 一致的环境复跑未通过的全量检查。候选方向包括优化移动导航、补充有授权的图片或远征助手。用户尚未选择，不要自动启动。

## 代码导航

下表前端组件默认位于 `web/src/components/CalendarView/`。公共协议入口为 `proto/api/space_service.proto`，Connect 适配位于 `server/api/connect_services.go`。

| 任务 | 服务和数据入口 | 前端入口 |
| --- | --- | --- |
| 邀请、审核、群日历 | `server/api/space_service.go`、`server/api/schedule_service.go`、`store/schedule.go` | `MobileFanHome.tsx`、`Schedule.tsx`、`starmeet.css` |
| 资料同步、历史、统计 | `core/schedule/` 下的 `feeds.go`、`discovery.go`、`archive.go`、`eventernote.go`，以及 `store/schedule_archive*.go` | `ScheduleFeeds.tsx`、`ScheduleCatalog.tsx`、`CatalogDetails.tsx` |
| 推荐、计划、足迹 | `core/schedule/recommend.go`、`profile.go`，`store/schedule_plan.go`、`schedule_profile.go` | `FanDiscovery.tsx`、`RecommendationFeed.tsx`、`FanProfile.tsx` |
| 招募、相册、名片 | `server/api/schedule_service_social.go`、`core/schedule/meetup.go`、`store/schedule_social.go`、`store/schedule_friends.go` | `MeetupBoard.tsx`、`EventDiscussion.tsx`、`EventAlbum.tsx`、`FanCards.tsx`、`FanFriendFeed.tsx` |
| 站内消息和提醒 | `server/api/schedule_reminder_service.go`、`core/schedule/activity.go`、`push.go`、`store/schedule_activity.go` | `web/src/components/Inbox/ScheduleNotices.tsx`、`web/src/hooks/useScheduleNotices.ts` |

修改前看仓库约定。UI 先读 `web/node_modules/@usememos/ui/llms.txt`。前端请求在 `web/src/hooks/`，同好文案在 `web/src/lib/fan-*.ts`。变更协议用 Buf 重新生成，勿手改生成文件。改表同步三种驱动的增量和 `LATEST.sql`，检查 SQLite 的移除成员、删除用户和删除群清理路径。新重型依赖、认证或令牌行为、Docker 或发布流程改动须先询问用户。

## 复现与验证

工具链按仓库锁定版本准备 Go 1.27.4、Node 24、pnpm 11.0.1。下面是 PowerShell 示例，两个终端均从仓库根目录开始。后端使用新的临时目录，避免读写旧版库。端口冲突时同步改代理地址。

**终端一，启动后端**

```powershell
$env:MEMOS_EVENTERNOTE_DISCOVERY = "off"
$data = Join-Path $env:TEMP ("starmeet-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $data | Out-Null
go run -buildvcs=true ./cmd/memos --addr 127.0.0.1 --port 8081 --data "$data"
```

若仅解压源码快照、没有 Git 元数据，用下面的命令替代最后一行。版本值对应本报告的功能基线，只用于本地演示。

```powershell
go run -buildvcs=false -ldflags "-X github.com/usememos/memos/internal/version.Version=26.12.29-dev.2bf54fa" ./cmd/memos --addr 127.0.0.1 --port 8081 --data "$data"
```

**终端二，启动前端**

```powershell
Set-Location web
pnpm install --frozen-lockfile
$env:DEV_PROXY_SERVER = "http://127.0.0.1:8081"
pnpm exec vite --host 127.0.0.1 --port 3001 --strictPort
```

打开 `http://127.0.0.1:3001/`。在空库创建首个管理员和第二个测试账号。建群、邀请并接受，再建一场过去的演出、一场未来的演出。用两个浏览器配置分别登录。过去的演出用于足迹和返图，未来的演出用于投稿、同行和提醒。空库不会自带演示数据。要复现构建及离线安装行为，使用带 Git 元数据的工作副本运行浏览器测试。

**快速核对命令**　在仓库根目录运行，使用临时测试库。交接时已验证下列 13 个用例所在的 4 个包通过。

```powershell
$env:MEMOS_EVENTERNOTE_DISCOVERY = "off"
$env:DRIVER = "sqlite"
go test -count=1 ./core/schedule ./server/api ./server/api/test ./store/test -run '^(TestScheduleModeration|TestScheduleReminderLifecycle|TestPrivateFanPlans|TestScheduleFanProfile|TestScheduleFanSocial|TestFanActivityWindow|TestMeetupDeadline|TestFanFollowing|TestFanActivity|TestScheduleCatalogDiscussionIsolation|TestDiscoveryWithoutSubscriptions|TestArchiveResumeAndSearch|TestScheduleRecommendations)$'
```

**上次功能开发的测试证据**　以下为功能基线开发期间的本地结果，不能据此判定发布就绪。交接时未重新执行整套回归。

| 验证项 | 结果和范围 |
| --- | --- |
| Web | 259 个文件、2,537 个单元测试通过。生产构建和 Chrome 浏览器 36 项通过，覆盖双账号 360 像素日语流程、报名、返图和离线安装。使用 `$env:PLAYWRIGHT_CHANNEL="chrome"`，本机缺默认 Playwright Chromium 版本 |
| 包体 | 离线安装测试计入的预缓存合计 4,452,853 字节，上限 4,456,448 字节。仅余 3,595 字节。名片文案和请求已随弹窗按需加载。扩展 UI 时复跑 `pnpm test:offline` |
| 类型和格式 | TypeScript 与统一为 LF 的临时副本 Biome 检查通过，后者 849 个文件。Windows 原检出目录曾有大量 CRLF 报错，不能写成原目录 `pnpm lint` 通过 |
| Go 与数据库 | `server/api`、`core/schedule` 竞态测试通过。SQLite、MySQL、MariaDB、PostgreSQL 的关注、动态和选定迁移测试通过。SQLite 的 `go test -short ./store/...` 复跑通过，短模式跳过容器升级 |
| 容量 | `TestSpaceThousandMembers` 通过。另用临时 SQLite 样本验证 1,000 张名片、999 个关注对象及共同场次，单次存储层读取约 25 毫秒。该样本未纳入仓库，无并发或端到端延迟结论 |

**仍需复验的命令**

- 根目录 `go test -v -race ./server/... ./core/...`。上次加了 `-p 3`，Windows 文件名引号、Unix 绝对路径夹具和临时 SQLite 文件锁导致部分失败。另有一次附件重命名失败，单项重跑通过。
- 根目录 `go test -v ./store/...`。上次使用 `DRIVER=sqlite`，两条旧版升级容器用例因 UID/GID 报错，缓存淘汰用例有波动。建议在 Linux 和可用 Docker 环境重跑，保留失败日志。
- `web` 下 `pnpm lint`、`pnpm test`、`pnpm build`、`pnpm test:offline`。优先在干净的 LF 检出目录复核。不要为解决本机换行符问题提交全仓格式化。
- 协议有变更时在 `proto` 下运行 `buf generate`、`buf lint`。线上来源核对、真实外部推送和真机测试需要独立环境，不能由当前结果代替。

## 可直接转交的任务说明

> 请先读 AGENTS.md、docs/design/starmeet-handoff.md 和 docs/design/shared-schedule.md。当前 StarMeet 处于日本手机端评审暂停期。核对功能提交 2bf54fafa、数据库 26.12.13 及工作区改动，告诉我你拿到的版本和风险。没有新的开发指示前只读检查，不新增功能、不推送、不发布。若我要求继续，先按指定方向处理，注意普通日程与共同观演的类型边界，保留群内权限、个人隐私和 Cosplay 隐藏策略。汇报改动、验证结果和仍需我决定的事项。
