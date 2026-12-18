# magpie-omp-pass

OMP Pass（pass.omp.sh）的 magpie 供应商插件（非官方），单文件 Bun/ESM 实现，无运行时依赖。

## 工作区

- 入口 `index.mjs`，测试 `index.test.mjs`。
- 验证：`bun run check`（`prettier --check . && eslint . && bun test`）；格式化 `bun run format`。
- 本地钩子：`git config core.hooksPath .githooks`，pre-commit 运行 `bun run lint` 与 `bun test`。
- CI：`.github/workflows/ci.yml` 在 push `main` 与 PR 上运行同一套检查。
- 交付：Push-to-Main，直接提交并推送 `main`（不走功能分支与 PR，此约定优先于全局默认规则）。
- 功能验证技能见 `.agents/skills/verify-omp-pass/SKILL.md`。

## 按需参考

- 术语与架构决策遵循 `domain-modeling`（`GLOSSARY[-MAP].md`、`docs/adr/`）。
