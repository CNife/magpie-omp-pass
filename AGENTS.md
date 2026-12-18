# magpie-omp-pass

OMP Pass（pass.omp.sh）的 magpie 供应商插件（非官方），单文件 Bun/ESM 实现，无运行时依赖。

## 工作区

- 入口 `index.mjs`，测试 `index.test.mjs`；改动后运行 `bun run check`，格式化用 `bun run format`。
- 新克隆执行 `git config core.hooksPath .githooks`；pre-commit 与 GitHub Actions 都跑 `bun run check`。
- 改源码或测试前运行 `ael contract <file>`；改 `.ael/`、签名或绑定后运行 `ael pin` 并复核 `.ael/ael.pins`。AEL CLI 需支持 `impl.Bind.unverified` 与 `impl.Gap`（CI 固定 `AEL_VERSION=0.3.0`），安装：`curl -fsSL https://ael.sh | sh`。
- 需要真实 Magpie 端到端验证（安装、OAuth/API Key 登录、模型列表、用量卡、token 续期）时，按 `.agents/skills/verify-omp-pass/SKILL.md` 执行。
- 交付采用 Push-to-Main：直接提交并推送 `main`，不开功能分支或 PR（优先于全局默认规则）。

## 版本与发布

- `package.json` 按 SemVer 升版本：bug 修 patch，新功能或行为变化升 minor，稳定后到 1.0.0；仅文档、CI 或格式变更不升。
- 发版：改版本 → `bun run check` → 提交并 push `main` → 推送 `v<版本号>` tag → `gh release create v<版本号> --generate-notes`。
- 发布仅走 GitHub 仓库：Magpie 安装 `github:CNife/magpie-omp-pass` 跟随 `main` commit 更新，固定版本用 `github:CNife/magpie-omp-pass#v<版本号>`；不发 npm、不构建产物。
- 发版后按 `.agents/skills/verify-omp-pass/features/release-and-version.md` 核对版本、tag、Release 与远端 `main`。

## 按需参考

- 本仓库的组件边界、不变量与架构决策以 `.ael/` 为准（已替代 `docs/adr/`）；新增或统一业务术语时按 `domain-modeling` 维护 `GLOSSARY.md`（尚无则懒创建）。
