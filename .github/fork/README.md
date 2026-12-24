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
- [check.mjs](check.mjs) 解析全部工作流。只允许 `orca-zcode-release.yml` 有 `schedule`。保留原文件的 PR、手动运行入口与已有手动参数名。分支过滤、任务条件、权限和参数含义仍需人工审查。
- [protected-files.json](protected-files.json) 记录发布工作流、三个发布脚本、保护工作流和检查脚本的 SHA-256。若同步意外修改这些文件，恢复原文件。确需修改时，逐项审查后再生成清单，并在同一个 PR 中列明原因。清单用于发现意外覆盖，不能替代代码审查。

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

[Orca Stackstone macOS](https://github.com/lt5227/orca/actions/workflows/orca-zcode-release.yml) 默认保持手动停用。只有仓库所有者明确要求时才启用。停用期间不会自动合并、打包或发布，手动运行也需要先启用。检查脚本只检查 Git 文件，GitHub 后台开关需单独核对。

1. 启用前先检查 `git fetch origin orca-stackstone` 和 `git rev-list --left-right --count origin/orca-stackstone...orca-stackstone` 的结果。左侧为仅远端存在的提交数，右侧为仅本地存在的提交数。先处理分叉，确认需要发布的自用改动已获准推送且在远端。云端读取远端分支，不包含本地提交。
2. 启用后，控制器每天北京时间 10:23、22:23 在 GitHub 上检查最新官方桌面稳定版，也可从 `main` 手动运行。跳过草稿和预发布版。版本、自用提交和已发布产物均未变化时跳过，手动强制重建除外。启用还会恢复发布控制器变更时的推送触发。
3. [整合脚本](../orca-zcode/integrate.mjs) 根据自用分支的 `config/orca-zcode-upstream.json` 和新稳定标签合并，保留自用增强及原有工作流和控制器。发生冲突就停止，按精确标签人工解决并核对版本和基线，不用重置覆盖自用分支。
4. 构建、测试或发布前校验失败时停止。成功后[发布脚本](../orca-zcode/publish.sh) 复核远端分支未前进，原子推送自用分支与标签，再发布 DMG。若推送成功后发布失败，先核对远端标签、草稿和已有资产。不要覆盖公开产物。

修改发布控制器时，另行安排两份控制器的同步和验证，不把整个 `main` 合入自用分支。构建、签名及故障恢复见[发布说明](../orca-zcode/README.md)。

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
