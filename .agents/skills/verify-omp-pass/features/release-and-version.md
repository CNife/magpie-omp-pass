# Release and version

`package.json` 的 SemVer 版本、`v<版本号>` tag 与 GitHub Release 对齐；Magpie 从 `github:CNife/magpie-omp-pass` 安装时跟随 `main` 最新 commit 更新，固定 tag 可钉住版本。

## Sub-features

- `package-version` `package.json` 的 `version` 符合 SemVer，且只在用户可见变更时递增。
- `release-tag` 当前发布提交有对应 `v<版本号>` tag，tag 的提交已在远端 `main`，GitHub Release 已发布。
- `release-check` 发版前 `bun run check` 通过且工作区干净。
- `pinned-install` 用户安装时可选择跟随 `main`，或用 `github:CNife/magpie-omp-pass#v<版本号>` 钉住 tag。

## How to get to it (user POV)

- 用户运行 `magpie plugin add github:CNife/magpie-omp-pass` 安装并跟随 `main` 更新。
- 用户运行 `magpie plugin add github:CNife/magpie-omp-pass#v0.1.0` 安装固定版本。
- 用户在 Magpie Plugins 页看到插件版本与发布日期（来自最新 Release 或 tag）。

## Driving it with control-omp-pass

Preconditions:

- 在仓库根目录执行，`REPO` 指向当前仓库。
- 发版改动已提交并推送 `main`。
- 已安装 `jq`、`git` 与登录好的 `gh`。

- **核对 `package.json` 版本。** 运行 `version="$(jq -r .version "$REPO/package.json")" && printf '%s\n' "$version" > "$OMP_VERIFY_EVIDENCE/release-version.txt" && cat "$OMP_VERIFY_EVIDENCE/release-version.txt"`，输出是 `X.Y.Z`。版本只在用户可见变更时递增；仅文档、CI、格式提交不递增。
- **核对 tag 指向当前发布提交。** 运行 `git -C "$REPO" tag --points-at HEAD > "$OMP_VERIFY_EVIDENCE/release-tag.txt"`，输出含 `v$version`。
- **核对远端 `main` 已有该提交。** 运行 `git -C "$REPO" ls-remote origin refs/heads/main` 与 `git -C "$REPO" rev-parse HEAD` 对比，commit 一致。
- **核对 GitHub Release 已发布。** 运行 `gh release view "v$version" --json tagName,publishedAt,isDraft,isPrerelease > "$OMP_VERIFY_EVIDENCE/release-gh.json"`，退出码 `0`，`tagName` 为 `v$version`，`isDraft` 与 `isPrerelease` 为 `false`。
- **核对工作区与检查。** 运行 `git -C "$REPO" status --porcelain` 输出为空；`cd "$REPO" && bun run check` 退出码 `0`。
- **核对 README 安装命令。** 运行 `grep -n "magpie plugin add github:CNife/magpie-omp-pass" "$REPO/README.md" > "$OMP_VERIFY_EVIDENCE/release-readme.txt"`，退出码 `0`；固定版本示例为 `github:CNife/magpie-omp-pass#v<版本号>`。

## Gotchas

- Magpie 判断 GitHub 插件更新看的是仓库 commit 是否变化，不是 `package.json` 版本；只改版本不 push 不会产生更新，push 任意提交到 `main` 就会出现 Update。
- tag 必须为 `v<版本号>` 且与 `package.json` 一致；Release 缺失时插件页日期退回最新 tag 或 commit 日期。
- 不要把 `package.json` 发布到 npm：用户安装方式就是 `github:CNife/magpie-omp-pass`，无需构建产物。
- `control-omp-pass launch` 安装的是本地仓库路径，不验证 GitHub 联网安装；钉 tag 安装需要真实网络，在隔离 `HOME` 下手动执行 `magpie plugin add` 验证。
