# magpie-omp-pass

OMP Pass（pass.omp.sh）的 magpie 供应商插件（非官方），单文件 Bun/ESM 实现，无运行时依赖。

## 工作区

- 入口 `index.mjs`，测试 `index.test.mjs`。
- 验证：`bun run check`（`prettier --check .`、`eslint .`、`ael check --strict`、`bun test`）；格式化 `bun run format`，单独跑规格检查用 `bun run spec`。
- 本地钩子：`git config core.hooksPath .githooks`，pre-commit 运行 `bun run check`。
- CI：`.github/workflows/ci.yml` 在 push `main` 与 PR 上运行同一套检查。
- AEL CLI：安装 `curl -fsSL https://ael.sh | sh`；CI 固定 `AEL_VERSION=0.3.0`，需要支持 `impl.Bind.unverified` 与 `impl.Gap` 的版本。
- 交付：Push-to-Main，直接提交并推送 `main`（不走功能分支与 PR，此约定优先于全局默认规则）。
- 功能验证技能见 `.agents/skills/verify-omp-pass/SKILL.md`。
- 系统规格在 `.ael/`：改动前读 `ael contract <file>`，改代码或绑定后跑 `ael check --strict`，签名或验证器变化用 `ael pin` 更新并复核。

## 版本与发布

- `package.json` 版本按 SemVer：修 bug 升 patch，新功能或可见行为变化升 minor，稳定后到 1.0.0；仅文档、CI 或格式不升版本。
- 发版：改 `package.json` 版本 → `bun run check` → 一个中文提交并 push `main` → 打并推送 `v<版本号>` tag → `gh release create v<版本号> --generate-notes`。
- 不发 npm、不构建发布产物；Magpie 安装 `github:CNife/magpie-omp-pass` 跟随 `main` 的 commit 判断更新，固定版本用 `github:CNife/magpie-omp-pass#v<版本号>`。
- 发版后用 `.agents/skills/verify-omp-pass/features/release-and-version.md` 核对版本、tag、Release 与远端 `main`。

## 按需参考

- 术语与架构决策遵循 `domain-modeling`（`GLOSSARY[-MAP].md`、`docs/adr/`）。
