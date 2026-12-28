# lt5227/orca 维护指南

本指南只适用于 [lt5227/orca](https://github.com/lt5227/orca)。操作前用 `git status -sb`、`git remote -v` 和 `git worktree list` 核对仓库、分支和未提交的工作。单独使用工作树，避免切换其他任务正在使用的分支。

| 目的                     | 起点                                     | 更新目标                                           |
| ------------------------ | ---------------------------------------- | -------------------------------------------------- |
| 维护自动化、更新工作流   | Fork 最新的 `main`                       | 在 Fork 内开 PR 到 `lt5227/orca:main`              |
| 开发自用功能、升级正式版 | `orca-stackstone` 和其记录的官方稳定标签 | `lt5227/orca:orca-stackstone`                      |
| 贡献给官方               | 刚从 `stablyai/orca` 拉取的目标分支      | 从 Fork 独立的 `feat/*` 或 `fix/*` 分支向官方开 PR |

## 维护 Fork 的 main

保留 `main` 为默认分支。GitHub 只在默认分支上调度[定时任务](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。避免在这里执行整库 Sync fork、丢弃分叉提交、强制推送或合入自用分支。需要上游修复时，在维护分支上按需移植，检查工作流及其依赖的脚本。

1. 从最新的 Fork `main` 创建 `chore/*` 分支。确认 PR 的目标仓库为 **lt5227/orca**，目标分支为 `main`。
2. 运行下方本地检查并审核完整差异。按 [AGENTS.md](../../AGENTS.md) 执行推送前检查。
3. 更新分支到最新的 `main`，等待 GitHub Actions 的 **Fork workflow policy** 通过后合并。仓库规则只匹配 `refs/heads/main`，要求 PR 和这项检查，无额外人工审批要求。不要跳过检查。

### 检查内容

- [fork-policy.yml](../workflows/fork-policy.yml) 对所有以 Fork `main` 为目标的 PR 运行，使用目标分支的检查脚本验证候选合并结果。推送到 `main` 时与推送前版本复核，手动运行时与当前 `main` 比较。不要为必需检查加路径过滤。
- [check.mjs](check.mjs) 解析全部工作流。只允许 Linux 正式版同步工作流 `orca-stackstone-sync.yml` 有 `schedule`。macOS 仅保留手动入口。保留原文件的 PR、手动运行入口与已有手动参数名。分支过滤、任务条件、权限和参数含义仍需人工审查。
- [protected-files.json](protected-files.json) 记录同步和发布工作流、三个控制脚本、保护工作流和检查脚本的 SHA-256。若同步意外修改这些文件，恢复原文件。确需修改时，逐项审查后再生成清单，并在同一个 PR 中列明原因。清单用于发现意外覆盖，不能替代代码审查。

### 本地验证

在干净的 Fork `main` 工作树根目录运行，使用 Node 24 和已安装的项目依赖。下例假设 `origin` 指向 `lt5227/orca`，候选工作树位于相邻的 `orca-maintenance` 目录。先确认 `HEAD` 与远端最新提交号一致。

```sh
git fetch origin main
git rev-parse HEAD FETCH_HEAD
node .github/fork/check.mjs . ../orca-maintenance
git -C ../orca-maintenance diff --stat origin/main...HEAD
```

若需更新清单，在已安装依赖的候选工作树中用 `node .github/fork/check.mjs --fingerprints` 预览，把核对后的 JSON 保存到 `.github/fork/protected-files.json`，再运行检查。

## 升级 Orca Stackstone

[Linux 正式版同步](https://github.com/lt5227/orca/actions/workflows/orca-stackstone-sync.yml) 每天北京时间 10:23、22:23 从 Fork 的 `main` 检查官方桌面版发布记录。调度可能延迟。忽略草稿、预发布版和不符合 `vX.Y.Z` 的标签。只合入比当前基线更新的最高正式版，无新版时跳过合并和测试。

1. 手动运行默认勾选 `dry_run`，只合并和测试。维护工作流时可在 `chore/*` 分支试跑，只有在 `main` 上取消勾选并通过验证才能手动更新远端。云端只读取远端 `orca-stackstone`，不包含本地提交。
2. [规划脚本](../orca-zcode/plan.mjs) 优先校验 `config/orca-zcode-upstream.json` 的标签和提交。重建分支后若缺少该文件，只有同步任务可按 `package.json` 的版本寻找官方标签，并要求标签提交是当前产品提交的祖先。无法证明时停止。合并成功后在候选提交中写入新的基线。
3. [整合脚本](../orca-zcode/integrate.mjs) 以核实的提交作三方合并基线，保留产品分支的工作流和控制脚本。冲突文件列在运行摘要中。只读任务在 Ubuntu 上安装锁定依赖，运行类型检查、产品相对原基线新增和修改的桌面测试、会话回归测试及增量检查。
4. 只有验证成功，独立的写入任务才会重新生成候选提交。提交号须与测试结果相同，远端分支须仍在原位置。仅以普通快进方式更新 `orca-stackstone`。遇到冲突、标签变动、检查失败或分支前进就停止。冲突需按精确标签人工解决，同步更新版本与基线，验证后再推送。分支已前进时从最新提交重新运行。
5. 本地开发前运行 `git fetch origin orca-stackstone` 和 `git rev-list --left-right --count origin/orca-stackstone...orca-stackstone`。左侧是仅远端存在的提交数，右侧是仅本地存在的提交数。仅远端领先时，在干净的自用工作树中执行 `git merge --ff-only origin/orca-stackstone`。有分叉时先核对双方提交，禁止强推覆盖。

[Orca Stackstone macOS](https://github.com/lt5227/orca/actions/workflows/orca-zcode-release.yml) 保持手动停用。只有仓库所有者明确要求才启用，并从 `main` 手动打包远端自用分支已固定的版本。发布只推送新标签和产物，不更新分支。后台停用状态需在 GitHub 单独核对。

两个任务都使用 Fork `main` 的控制脚本。在 `main` 通过内部 PR 维护自动化，不把整个 `main` 合入自用分支。构建、签名及故障恢复见[发布说明](../orca-zcode/README.md)。

## 向官方贡献

确认官方目标分支后，从官方地址重新拉取。下面以官方 `main` 和 `fix/example` 为例。直接使用官方 URL 可避免依赖未配置或已过期的本地 `upstream` 引用。

```sh
git fetch https://github.com/stablyai/orca.git refs/heads/main
git worktree add -b fix/example ../orca-fix-example FETCH_HEAD
cd ../orca-fix-example
git branch --show-current
```

只实现或移植本次贡献的改动。遵循该工作树内的官方 `AGENTS.md`、`.github/CONTRIBUTING.md` 和 PR 模板。重新拉取官方目标后，立即保存其提交号用于比较，避免其他 fetch 改写 `FETCH_HEAD`。例如使用下面的命令检查完整提交范围。

```sh
git fetch https://github.com/stablyai/orca.git refs/heads/main
git log --oneline FETCH_HEAD..HEAD
git diff --name-status FETCH_HEAD...HEAD
git diff --check FETCH_HEAD...HEAD
```

确认差异仅含预期功能，不夹带 Fork 保护规则、版本号、自用增强或发布脚本。按官方要求运行针对性验证，推送前执行一次 `pnpm check:changed --base=<官方目标提交号>`。仅向 Fork 的对应贡献分支推送，PR 明确选择 `stablyai/orca` 和官方目标分支，按模板关联 Issue、说明验证与风险。官方 PR 的检查由官方仓库处理。
