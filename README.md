# StarMeet 台式机交接入口

**[先读迁移计划](https://github.com/gamesushi/memos/blob/4c7e9f5fc94c9a32d3f9b33504eb0258e9688257/docs/design/starmeet-desktop-migration.md)**　·　[阶段报告](https://github.com/gamesushi/memos/blob/4c7e9f5fc94c9a32d3f9b33504eb0258e9688257/docs/design/starmeet-handoff.md)　·　[开发计划](https://github.com/gamesushi/memos/blob/4c7e9f5fc94c9a32d3f9b33504eb0258e9688257/docs/design/shared-schedule.md)　·　[源码分支](https://github.com/gamesushi/memos/tree/feature/spaces-calendar)

这是独立的交接资料分支。功能开发仍暂停，不要把此分支合入开发分支或 `main`。

## 首选方式 · 在台式机直接克隆源码

```powershell
git -c core.autocrlf=false clone --branch feature/spaces-calendar --single-branch https://github.com/gamesushi/memos.git StarMeet
Set-Location StarMeet
git config --local core.autocrlf false
git log -1 --oneline
```

迁移计划提交为 `4c7e9f5fc`。接手 AI 请先阅读 `AGENTS.md`、`docs/design/starmeet-desktop-migration.md`、`docs/design/starmeet-handoff.md` 和 `docs/design/shared-schedule.md`。先核对版本与目标机环境，再按迁移计划验证。保持 Cosplay 隐藏、用户隐私和原有的群权限。

## 备用方式 · 下载原始交接包

[下载 StarMeet-handoff.zip](https://github.com/gamesushi/memos/raw/refs/heads/handoff/starmeet-desktop/StarMeet-handoff.zip) · [SHA-256 校验文件](./SHA256SUMS)

ZIP 大小为 5,507,342 字节。解压后先读 `START-HERE.md`。包内有 `source/`、六屏离线预览 `StarMeet-mobile.html` 及 Git 增量。封包基线 `07b26a5d3` 包含最新功能 `2bf54fafa`，与本次迁移计划提交相比仅缺少后补的文档更新。「未推送」指封包时的状态。正常克隆后不需要导入增量。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\StarMeet-handoff.zip
```

预期 SHA-256 为 `ddaed83cc27ac42c52cca9816ef714fe5879136d86df3a337ee00ef8eeffceb6`。

## 数据与运行

GitHub 只交接程序与资料。截图中的星野澪及群友为虚构样本，压缩包未包含运行数据库、附件目录或机器配置。默认用独立 SQLite 目录先本地试跑。如需保留原机已采集资料、历史游标或群数据，按迁移计划另行备份和私下传送。请勿将数据库、密钥或个人数据提交到 GitHub。原机本地预览地址不会随仓库迁移。
